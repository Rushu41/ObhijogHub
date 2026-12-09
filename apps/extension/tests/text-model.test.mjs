import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createTextModel, featurise } from '../lib/text-model.js'

// The model is trained in Python (tools/train_text_model.py); these checks make sure the extension
// computes the same features and scores. TEXT_MODEL_DIR lets the self-test model be checked too.
const dir = process.env.TEXT_MODEL_DIR ? pathToFileURL(process.env.TEXT_MODEL_DIR + '/') : new URL('../data/text-model/', import.meta.url)
const parityFile = process.env.TEXT_MODEL_DIR ? new URL('parity.json', dir) : new URL('./text-model-parity.json', import.meta.url)
const present = existsSync(new URL('model.json', dir))

test('features and scores match the Python trainer exactly', { skip: !present && 'no trained model yet' }, () => {
  const meta = JSON.parse(readFileSync(new URL('model.json', dir), 'utf8'))
  const bin = readFileSync(new URL('model.bin', dir))
  const model = createTextModel(meta, new Int8Array(bin.buffer, bin.byteOffset, bin.byteLength))
  assert.equal(bin.byteLength, meta.dim * meta.labels.length)
  for (const sample of JSON.parse(readFileSync(parityFile, 'utf8'))) {
    const { pairs } = featurise(sample.text, meta.dim)
    assert.equal(pairs.length, sample.n_features, sample.text)
    sample.features.forEach(([index, value], i) => {
      assert.equal(pairs[i][0], index, sample.text)
      assert.ok(Math.abs(pairs[i][1] - value) < 1e-6, sample.text)
    })
    const predicted = model.predict(sample.text)
    sample.p.forEach((p, i) => assert.ok(Math.abs(predicted[i].p - p) < 1e-5, `${sample.text}: ${predicted[i].p} vs ${p}`))
  }
})

test('scores map onto the detector levels at the measured thresholds', { skip: !present && 'no trained model yet' }, () => {
  const meta = JSON.parse(readFileSync(new URL('model.json', dir), 'utf8'))
  const model = createTextModel(meta, new Int8Array(meta.dim * meta.labels.length))
  for (const label of meta.labels) {
    const { possible, likely } = label.thresholds
    assert.ok(Math.abs(model.toScore(label.id, possible) - 0.4) < 1e-9)
    assert.ok(Math.abs(model.toScore(label.id, likely) - 0.7) < 1e-9)
    assert.equal(model.toScore(label.id, possible - 0.01), 0)
  }
})

test('the detector uses the model as a second opinion, never as the only reason for "likely"', { skip: (!present || process.env.TEXT_MODEL_DIR) && 'needs the shipped model' }, async () => {
  const { createDetector } = await import('../lib/detector.js')
  const lexicon = JSON.parse(readFileSync(new URL('../data/lexicon.json', import.meta.url), 'utf8'))
  const meta = JSON.parse(readFileSync(new URL('model.json', dir), 'utf8'))
  const bin = readFileSync(new URL('model.bin', dir))
  const model = createTextModel(meta, new Int8Array(bin.buffer, bin.byteOffset, bin.byteLength))
  const words = createDetector(lexicon)
  const both = createDetector(lexicon, model)
  assert.equal(both.usesModel, true)
  assert.ok(both.version.endsWith('+' + meta.version))
  assert.deepEqual(meta.fusion, { gate: 0.9, highRiskGate: 0.7 })
  // Fictional messages written for this test.
  for (const text of ['tore mere felbo', 'তোকে খুন করব', 'রাস্তায় পেলে তোকে দেখে নেব', 'tui ekta magi', 'কাল ক্লাসে দেখা হবে', 'ধন্যবাদ, ভালো থেকো']) {
    const alone = words.analyseText(text).labels
    for (const label of both.analyseText(text).labels) {
      if (!alone.length) assert.ok(label.score < 0.7, `${text}: model-only ${label.label} must stay "possible"`)
    }
  }
  assert.ok(both.analyseText('তোকে খুন করব').labels.some(l => l.label === 'threats' && l.score >= 0.4))
  assert.ok(both.analyseText('tore mere felbo').labels.some(l => l.label === 'threats' && l.score >= 0.4))
})

test('in a conversation, the model alone never flags people the word lists did not flag', { skip: (!present || process.env.TEXT_MODEL_DIR) && 'needs the shipped model' }, async () => {
  const { createDetector } = await import('../lib/detector.js')
  const lexicon = JSON.parse(readFileSync(new URL('../data/lexicon.json', import.meta.url), 'utf8'))
  const meta = JSON.parse(readFileSync(new URL('model.json', dir), 'utf8'))
  const bin = readFileSync(new URL('model.bin', dir))
  const detector = createDetector(lexicon, createTextModel(meta, new Int8Array(bin.buffer, bin.byteOffset, bin.byteLength)))
  // Fictional chat. On its own, the model reads the bystander's "someone report him" as a possible threat.
  const bystander = 'কেউ ওকে রিপোর্ট করো'
  assert.ok(detector.analyseConversation([{ id: 'x', text: bystander }])[0].labels.length > 0, 'unknown sender: kept for review')
  const [abuser, other] = detector.analyseConversation([
    { id: 'a', author: 'Fictional Abuser', text: 'রাস্তায় পেলে তোকে মেরে ফেলব' },
    { id: 'b', author: 'Bystander', text: bystander },
  ])
  assert.ok(abuser.labels.some(l => l.label === 'threats' && l.level === 'likely'))
  assert.deepEqual(other.labels, [])
})

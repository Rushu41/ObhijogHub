import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ANCHORS, createFaceModel, decode, suppress, tilesFor } from '../lib/face.js'

const dir = new URL('../data/face/', import.meta.url)
const graph = JSON.parse(readFileSync(new URL('blazeface.json', dir), 'utf8'))
const bin = readFileSync(new URL('blazeface.bin', dir))
const model = createFaceModel(graph, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))
const reference = JSON.parse(readFileSync(new URL('./face-reference.json', import.meta.url), 'utf8'))

test('the JavaScript engine gives the same output as ONNX Runtime', () => {
  // Same input formula as tools/export_blazeface.py.
  const data = new Float32Array(128 * 128 * 3)
  for (let i = 0; i < data.length; i++) data[i] = Math.fround(Math.sin(i * 0.013))
  const started = performance.now()
  const { regressors, scores } = model.run({ shape: [1, 128, 128, 3], data })
  const ms = performance.now() - started
  assert.deepEqual(regressors.shape, [1, 896, 16])
  assert.deepEqual(scores.shape, [1, 896, 1])
  const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`)
  reference.regressors_head.flat().forEach((v, i) => close(regressors.data[i], v, 1e-3))
  reference.scores_head.forEach((v, i) => close(scores.data[i], v, 1e-3))
  reference.scores_tail.forEach((v, i) => close(scores.data[896 - 60 + i], v, 1e-3))
  close(scores.data.reduce((s, v) => s + Math.abs(v), 0), reference.scores_sum, reference.scores_sum * 1e-4)
  close(regressors.data.reduce((s, v) => s + Math.abs(v), 0), reference.regressors_sum, reference.regressors_sum * 1e-4)
  assert.ok(ms < 1000, `one run took ${ms} ms`)
})

test('anchors, decoding and overlap removal', () => {
  assert.equal(ANCHORS.length, 896)
  assert.deepEqual(ANCHORS[0], [1 / 32, 1 / 32])
  assert.deepEqual(ANCHORS[512], [1 / 16, 1 / 16])
  const scores = { data: new Float32Array(896).fill(-10) }
  const regressors = { data: new Float32Array(896 * 16) }
  scores.data[0] = 3
  regressors.data.set([0, 0, 32, 32], 0)
  const [box, ...rest] = decode({ regressors, scores }, 0.5)
  assert.equal(rest.length, 0)
  assert.ok(Math.abs(box.w - 0.25) < 1e-6 && Math.abs(box.x - (1 / 32 - 0.125)) < 1e-6)
  const kept = suppress([{ x: 0, y: 0, w: 10, h: 10, score: 0.9 }, { x: 1, y: 1, w: 10, h: 10, score: 0.8 }, { x: 50, y: 50, w: 10, h: 10, score: 0.7 }])
  assert.equal(kept.length, 2)
})

test('tiles cover the whole picture at every size', () => {
  const tiles = tilesFor(1280, 900)
  for (const size of [256, 512, 900]) {
    const ts = tiles.filter(t => t.size === size)
    assert.ok(ts.some(t => t.x === 0 && t.y === 0) && ts.some(t => t.x + size === 1280 && t.y + size === 900))
  }
  assert.deepEqual(tilesFor(100, 80).map(t => t.size), [80, 80])
})

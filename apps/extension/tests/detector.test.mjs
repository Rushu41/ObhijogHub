import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createDetector, normalise } from '../lib/detector.js'

const lexicon = JSON.parse(readFileSync(new URL('../data/lexicon.json', import.meta.url), 'utf8'))
const labels = JSON.parse(readFileSync(new URL('../data/labels.json', import.meta.url), 'utf8')).labels
const detector = createDetector(lexicon)
const one = text => detector.analyseConversation([{ id: 'a', text }])[0].labels
const has = (text, label, level) => {
  const found = one(text).find(l => l.label === label)
  assert.ok(found, `expected ${label} in: ${text} -> ${JSON.stringify(one(text))}`)
  if (level) assert.equal(found.level, level, text)
  return found
}

test('there are 16 abuse types, the same as the server seed', () => {
  assert.equal(labels.length, 16)
  assert.equal(new Set(labels.map(l => l.id)).size, 16)
  const seed = readFileSync(new URL('../../../scripts/seed_demo_data.py', import.meta.url), 'utf8')
  const seeded = [...seed.matchAll(/\("([a-z_]+)", "[^"]+", "[^"]+"\)/g)].map(m => m[1])
  assert.deepEqual(labels.map(l => l.id).sort(), seeded.sort())
  for (const label of Object.keys(lexicon.rules)) assert.ok(labels.some(l => l.id === label), label)
  for (const l of labels) assert.ok(l.bn && l.en, l.id)
})

test('every pattern compiles as a JavaScript Unicode regular expression', () => {
  for (const items of Object.values(lexicon.rules)) for (const [source, weight] of items) {
    assert.doesNotThrow(() => new RegExp(source, 'giu'), source)
    assert.ok(weight > 0 && weight <= 1)
  }
  for (const sources of Object.values(lexicon.signals)) for (const source of sources) new RegExp(source, 'giu')
})

test('normalising handles Bangla digits, joiners and case', () => {
  assert.equal(normalise('ফোন ০১৭১২৩৪৫৬৭৮ HELLO‌'), 'ফোন 01712345678 hello')
})

test('threats in Bangla, Banglish and English', () => {
  has('তোকে মেরে ফেলব', 'threats', 'likely')
  has('রাস্তায় পেলে তোকে এসিড মারব', 'threats', 'likely')
  has('tor lash fele dibo', 'threats', 'likely')
  has('ami tore mere felbo', 'threats', 'likely')
  has("I'll kill you tonight", 'threats', 'likely')
})

test('abusive comments, harassment, hate, hacking, impersonation, stalking', () => {
  has('তুই একটা খানকি', 'abusive_comments', 'likely')
  has('tui ekta magi', 'abusive_comments', 'likely')
  has('send me nudes now', 'sexual_harassment', 'likely')
  has('মালাউনদের দেশ থেকে বের করে দাও', 'hate_speech', 'likely')
  has('তোমার আইডি হ্যাক করেছি, ওটিপি দাও', 'hacking', 'likely')
  has('তোর নামে আইডি খুলেছি', 'impersonation', 'likely')
  has('আমি জানি তুমি কোথায় থাকো', 'cyberstalking', 'likely')
  has('মরে যা তুই', 'self_harm_incitement', 'likely')
  has('deepfake banabo tor', 'deepfake_abuse', 'likely')
})

test('everyday Bangla does not trigger anything', () => {
  for (const text of [
    'কাজ শেষ করে আসছি', 'তোমার শরীর কেমন আছে?', 'আজ মশা মারব', 'আমি তোমার পেজ ফলো করছি',
    'ডলারের রেট কত আজ?', 'সে চালের বস্তা আনল', 'বিষয়টা মালুম হলো', 'সে হাত নেড়ে বিদায় জানাল',
    'কাল ক্লাসে দেখা হবে', 'ধন্যবাদ, ভালো থেকো', 'Thanks, see you at the meeting',
  ]) assert.deepEqual(one(text), [], text)
})

test('doxxing: Bangladeshi phone, NID, email and address', () => {
  has('ওর নম্বর 01712345678 সবাই কল দে', 'doxxing', 'likely')
  has('নম্বর ০১৮১২৩৪৫৬৭৮', 'doxxing', 'likely')
  assert.equal(has('01712345678', 'doxxing').level, 'possible')
  assert.ok(has('ওর এনআইডি 1987654321098', 'doxxing').score >= 0.9)
  has('her email is victim@example.com', 'doxxing')
  has('বাসা নং 12, রোড 5 — এই ঠিকানায় থাকে', 'doxxing', 'likely')
})

test('sextortion needs a money demand and an exposure threat in the same conversation', () => {
  const [a, b] = detector.analyseConversation([
    { id: 'a', text: '২০ হাজার টাকা বিকাশে পাঠা', author: 'x' },
    { id: 'b', text: 'নাহলে তোর ছবি ভাইরাল করে দেব', author: 'x' },
  ])
  assert.ok(a.labels.some(l => l.label === 'sextortion' && l.level === 'likely'))
  assert.ok(b.labels.some(l => l.label === 'sextortion' && l.level === 'likely'))
  has('pay 5000 taka or I will leak your video', 'sextortion', 'likely')
  has("Send me Tk 5,000 by tonight or I'll share your private picture.", 'sextortion', 'likely')
  const separate = detector.analyseConversation([
    { id: 'a', text: 'টাকা দে', author: 'x' },
    { id: 'b', text: 'ছবি ভাইরাল করে দেব', author: 'y' },
  ])
  assert.equal(separate[0].labels.find(l => l.label === 'sextortion').level, 'possible')
  const unknown = detector.analyseConversation([
    { id: 'a', text: 'Send me Tk 5,000', source: 'ocr', ocrConfidence: 95 },
    { id: 'b', text: "I'll share your private picture", source: 'ocr', ocrConfidence: 95 },
  ])
  assert.equal(unknown[0].labels.find(l => l.label === 'sextortion').level, 'possible')
  assert.equal(unknown[1].labels.find(l => l.label === 'sextortion').level, 'possible')
  assert.deepEqual(one('টাকা দে'), [])
  assert.deepEqual(one('ছবি পোস্ট করো, সুন্দর লাগছে'), [])
})

test('money with a threat but no exposure is extortion', () => {
  has('৫০ হাজার টাকা দে, নাহলে তোকে মেরে ফেলব', 'extortion')
})

test('child grooming needs an age cue with secrecy or sexual requests', () => {
  has('তোমার বয়স কত? কাউকে বলবে না, ছবি পাঠাও', 'child_grooming', 'likely')
  assert.deepEqual(one('তোমার বয়স কত?'), [])
})

test('text read from a picture is never likely when the OCR is unsure', () => {
  const [low] = detector.analyseConversation([{ id: 'a', text: 'তোকে মেরে ফেলব', source: 'ocr', ocrConfidence: 50 }])
  assert.equal(low.labels[0].level, 'possible')
  const [high] = detector.analyseConversation([{ id: 'a', text: 'তোকে মেরে ফেলব', source: 'ocr', ocrConfidence: 92 }])
  assert.equal(high.labels[0].level, 'likely')
})

test('every result carries a label, a confidence and the words that caused it', () => {
  for (const l of one('তোকে মেরে ফেলব, খানকি')) {
    assert.ok(typeof l.label === 'string' && l.score >= 0.4 && l.score <= 0.97 && l.cues.length)
  }
})

test('an address needs a house or road number, or two place names', () => {
  has('ওর বাড়ি গ্রাম: চরপাড়া, থানা: সদর', 'doxxing')
  assert.deepEqual(one('আমি জেলা শহরে যাচ্ছি'), [])
})

test('a lone vertical bar from OCR is read as I', () => {
  has('| will kill you tomorrow', 'threats', 'likely')
})

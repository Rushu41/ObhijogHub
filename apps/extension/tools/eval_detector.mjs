// Measures the whole on-device detector (word lists + text model) on rows written by
//   python tools/train_text_model.py ... --dump <file outside the repository>
// Usage: node tools/eval_detector.mjs <dump.json> [val|test] [setting ...], where a setting is none,
// gate or gate/highRiskGate (default: several).
// Choose settings on "val"; report "test" once, with the chosen settings.
import { readFileSync } from 'node:fs'
import { createDetector } from '../lib/detector.js'
import { createTextModel } from '../lib/text-model.js'

const [dumpPath, part = 'val', ...gateArgs] = process.argv.slice(2)
if (!dumpPath) { console.error('usage: node tools/eval_detector.mjs <dump.json> [val|test] [gate ...]'); process.exit(2) }
const here = new URL('..', import.meta.url)
const read = p => readFileSync(new URL(p, here))
const lexicon = JSON.parse(read('data/lexicon.json'))
const meta = JSON.parse(read('data/text-model/model.json'))
const bin = read('data/text-model/model.bin')
const dump = JSON.parse(readFileSync(dumpPath, 'utf8'))
const heads = dump.heads
const types = heads.filter(h => h !== 'any_abuse')

// Fictional everyday messages (written for this check; not from the datasets): how often the detector
// raises a false alarm on ordinary chat.
const EVERYDAY = ['কাজ শেষ করে আসছি', 'তোমার শরীর কেমন আছে?', 'আজ মশা মারব', 'আমি তোমার পেজ ফলো করছি', 'ডলারের রেট কত আজ?',
  'সে চালের বস্তা আনল', 'বিষয়টা মালুম হলো', 'সে হাত নেড়ে বিদায় জানাল', 'কাল ক্লাসে দেখা হবে', 'ধন্যবাদ, ভালো থেকো',
  'Thanks, see you at the meeting', 'ঠিক আছে, আমি নোট নিয়ে আসব', 'কেউ ওকে রিপোর্ট করো', 'ভাই এসব বন্ধ করো',
  'আমি অ্যাডমিনকে জানাচ্ছি', 'I will bring the notes tomorrow', 'See you at the library', 'আজকে খেলা দেখবি?',
  'kal class e dekha hobe', 'vai kemon acho', 'tumi ki bari jaccho?', 'মা রান্না করছে', 'পরীক্ষা কবে শুরু?',
  'অফিসে অনেক কাজ আজ', 'nice picture bro', 'জন্মদিনের শুভেচ্ছা!', 'ami tomake pore phone dibo', 'আপু ছবিটা সুন্দর হয়েছে',
  'রাতে খেয়েছ?', 'বাস ধরতে দেরি হবে', 'ok bhai thik ache', 'amra kal ghurte jabo', 'গ্রুপে নোটটা দিও', 'আম্মু ফোন দিয়েছিল']

function prf(tp, fp, fn) {
  const p = tp + fp ? tp / (tp + fp) : 0, r = tp + fn ? tp / (tp + fn) : 0
  return { precision: +p.toFixed(3), recall: +r.toFixed(3), f1: +(p + r ? 2 * p * r / (p + r) : 0).toFixed(3) }
}

function measure(detector, rows, minScore = 0.4) {
  const counts = Object.fromEntries(heads.map(h => [h, { tp: 0, fp: 0, fn: 0 }]))
  for (const row of rows) {
    const shown = detector.analyseText(row.text).labels.filter(l => l.score >= minScore)
    const on = new Set(shown.map(l => l.label))
    const predicted = { any_abuse: shown.length > 0, ...Object.fromEntries(types.map(t => [t, on.has(t)])) }
    heads.forEach((h, i) => {
      const y = row.y[i] === 1, yhat = predicted[h]
      if (y && yhat) counts[h].tp++
      else if (!y && yhat) counts[h].fp++
      else if (y && !yhat) counts[h].fn++
    })
  }
  const out = Object.fromEntries(heads.map(h => [h, prf(counts[h].tp, counts[h].fp, counts[h].fn)]))
  out.macro_f1_types = +(types.reduce((s, t) => s + out[t].f1, 0) / types.length).toFixed(3)
  return out
}

const rows = dump[part]
const groups = { all: rows, bangla: rows.filter(r => r.lang === 'bn'), banglish: rows.filter(r => r.lang === 'banglish'),
  target_female: rows.filter(r => r.gender === 'female'), target_male: rows.filter(r => r.gender === 'male') }
// Each setting is gate or gate/highRiskGate.
const gates = gateArgs.length ? gateArgs : [null, '0.8', '0.9', '0.9/0.8', '0.9/0.7', '0.95/0.8', '2']
const short = m => `macroF1=${m.macro_f1_types} any=${m.any_abuse.f1}/${m.any_abuse.recall} ` + types.map(t => `${t.split('_')[0]}=${m[t].f1}/${m[t].recall}`).join(' ')
const results = {}
for (const gate of gates) {
  const [g, h] = gate === null || gate === 'none' ? [] : gate.split('/').map(Number)
  const model = gate === null || gate === 'none' ? null : createTextModel({ ...meta, fusion: { gate: g, highRiskGate: h ?? g } }, new Int8Array(bin.buffer, bin.byteOffset, bin.byteLength))
  const detector = createDetector(lexicon, model)
  const alarms = EVERYDAY.filter(t => detector.analyseText(t).labels.some(l => l.score >= 0.4))
  const name = gate === null || gate === 'none' ? 'word lists only' : g > 1 ? 'model adds types only' : `gate ${gate}`
  results[name] = { everyday_false_alarms: `${alarms.length}/${EVERYDAY.length}` }
  console.log(`== ${part}: ${name} (false alarms on everyday chat: ${alarms.length}/${EVERYDAY.length})`)
  for (const [g, rs] of Object.entries(groups)) {
    if (!rs.length) continue
    const m = measure(detector, rs)
    results[name][g] = { rows: rs.length, ...m }
    console.log(`   ${g.padEnd(13)} ${String(rs.length).padStart(5)} rows  ${short(m)}`)
  }
}
if (process.env.EVAL_JSON) console.log(JSON.stringify(results))

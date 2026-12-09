// Compressed on-device text classifier (trained by tools/train_text_model.py).
// Features: hashed word unigrams and bigrams plus character 2–4-grams of the normalised text,
// weighted 1 + log(count) and scaled to unit length. Model: one logistic regression per abuse type,
// weights stored as 8-bit integers. It runs in the review tab; nothing is sent anywhere.
// Every result is a suggestion the victim confirms, and a reviewer checks it again.

import { normalise } from './detector.js'

const FNV_OFFSET = 2166136261
const FNV_PRIME = 16777619
const isWordChar = /[\p{L}\p{M}\p{N}_]/u

// FNV-1a over code points (not bytes), the same as tools/train_text_model.py.
function hash(kind, points) {
  let h = FNV_OFFSET
  h = Math.imul(h ^ kind.codePointAt(0), FNV_PRIME) >>> 0
  h = Math.imul(h ^ 0x3a, FNV_PRIME) >>> 0
  for (const p of points) h = Math.imul(h ^ p, FNV_PRIME) >>> 0
  return h
}

export function words(text) {
  const out = []
  let current = ''
  for (const ch of text) {
    if (isWordChar.test(ch)) current += ch
    else if (current) { out.push(current); current = '' }
  }
  if (current) out.push(current)
  return out
}

// Returns [index, value] pairs (sorted by index) and the word behind each word feature.
export function featurise(raw, dim) {
  const text = normalise(raw)
  const counts = new Map()
  const wordOf = new Map()
  const bump = (index, word) => { counts.set(index, (counts.get(index) || 0) + 1); if (word && !wordOf.has(index)) wordOf.set(index, word) }
  const mask = dim - 1
  const ws = words(text)
  ws.forEach((w, i) => {
    bump(hash('w', Array.from(w, c => c.codePointAt(0))) & mask, w)
    if (i + 1 < ws.length) bump(hash('b', Array.from(w + ' ' + ws[i + 1], c => c.codePointAt(0))) & mask, w + ' ' + ws[i + 1])
  })
  const points = Array.from(' ' + text + ' ', c => c.codePointAt(0))
  for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= points.length; i++) bump(hash('c', points.slice(i, i + n)) & mask)
  const pairs = [...counts].map(([index, count]) => [index, 1 + Math.log(count)]).sort((a, b) => a[0] - b[0])
  const norm = Math.sqrt(pairs.reduce((s, [, v]) => s + v * v, 0)) || 1
  for (const pair of pairs) pair[1] /= norm
  return { pairs, wordOf }
}

const sigmoid = z => 1 / (1 + Math.exp(-z))

// meta: model.json; weights: Int8Array of dim × labels (row-major by feature).
export function createTextModel(meta, weights) {
  const L = meta.labels.length
  function predict(raw) {
    const { pairs, wordOf } = featurise(raw, meta.dim)
    const sums = new Float64Array(L)
    const contributions = meta.labels.map(() => [])
    for (const [index, value] of pairs) {
      const row = index * L
      for (let l = 0; l < L; l++) {
        const w = weights[row + l]
        if (!w) continue
        sums[l] += w * value
        const word = wordOf.get(index)
        if (word) contributions[l].push([word, w * value * meta.labels[l].scale])
      }
    }
    return meta.labels.map((label, l) => ({
      label: label.id,
      p: sigmoid(label.bias + label.scale * sums[l]),
      // The words that pushed the score up most, shown to the victim as the reason.
      cues: contributions[l].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w]) => w),
    }))
  }
  // Maps a probability to the detector's 0–1 score so that the thresholds measured on held-out data
  // line up with "possible" (0.4) and "likely" (0.7).
  function toScore(label, p) {
    const { possible, likely } = meta.labels.find(l => l.id === label).thresholds
    if (p >= likely) return 0.7 + 0.27 * (p - likely) / Math.max(1e-6, 1 - likely)
    if (p >= possible) return 0.4 + 0.3 * (p - possible) / Math.max(1e-6, likely - possible)
    return 0
  }
  return { predict, toScore, version: meta.version, fusion: { gate: 0.9, highRiskGate: 0.7, ...meta.fusion }, types: meta.labels.map(l => l.id).filter(id => id !== 'any_abuse') }
}

export async function loadTextModel() {
  const [meta, buffer] = await Promise.all([
    fetch(chrome.runtime.getURL('data/text-model/model.json')).then(r => r.json()),
    fetch(chrome.runtime.getURL('data/text-model/model.bin')).then(r => r.arrayBuffer()),
  ])
  return createTextModel(meta, new Int8Array(buffer))
}

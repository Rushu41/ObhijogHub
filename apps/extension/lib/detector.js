// On-device abuse suggestions. Runs entirely in the extension; nothing is sent anywhere.
// Two parts: (1) word lists and patterns with hand-set weights, which cover all 16 types, personal
// details (doxxing) and conversation patterns such as sextortion; (2) when present, a compressed
// classifier trained on labelled Bangla and Banglish comments (lib/text-model.js) for abusive
// comments, sexual harassment, hate speech and threats. Their scores are combined. Every result is a
// suggestion the victim must confirm.

export const LIKELY = 0.7
export const POSSIBLE = 0.4
const BANGLA_DIGITS = /[০-৯]/g
const ZERO_WIDTH = /[​-‍﻿]/g
const PHONE = /(?<![0-9])(?:\+?880[- ]?|0)1[3-9][0-9]{2}[- ]?[0-9]{6}(?![0-9])/g
const NID = /(?<![0-9])(?:[0-9]{17}|[0-9]{13}|[0-9]{10})(?![0-9])/g
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi

export function normalise(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(ZERO_WIDTH, '')
    .replace(BANGLA_DIGITS, d => String(d.charCodeAt(0) - 0x09e6))
    // OCR often reads a lone capital I as a vertical bar.
    .replace(/(^|\s)[|l](?=\s)/g, '$1i')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const combine = weights => 1 - weights.reduce((rest, w) => rest * (1 - w), 1)
const round = value => Math.round(Math.min(0.97, value) * 100) / 100
const snippet = value => value.trim().slice(0, 40)

export function createDetector(lexicon, textModel = null) {
  const compile = source => new RegExp(source.normalize('NFC'), 'giu')
  const rules = Object.fromEntries(Object.entries(lexicon.rules).map(([label, items]) =>
    [label, items.map(([source, weight]) => ({ pattern: compile(source), weight }))]))
  const signals = Object.fromEntries(Object.entries(lexicon.signals).map(([name, sources]) =>
    [name, sources.map(compile)]))

  const found = (patterns, text) => {
    for (const pattern of patterns) {
      pattern.lastIndex = 0
      const match = pattern.exec(text)
      if (match) return snippet(match[0])
    }
    return null
  }

  function doxxing(text) {
    const hits = []
    const phones = text.match(PHONE) || []
    const ids = (text.match(NID) || []).filter(n => !/^8801[3-9]/.test(n) && !phones.some(p => p.replace(/\D/g, '').endsWith(n)))
    const emails = text.match(EMAIL) || []
    const doxxCue = found(signals.doxx_cue, text)
    const nidCue = found(signals.nid_cue, text)
    const places = new Set(signals.address_place.flatMap(pattern => text.match(pattern) || []))
    // A house or road number, or at least two place names (village and thana, for example).
    const addressPart = found(signals.address_part, text) || (places.size >= 2 ? [...places].join(', ') : null)
    const addressCue = found(signals.address_cue, text)
    if (phones.length) hits.push({ weight: doxxCue ? 0.75 : 0.55, cue: phones[0] })
    if (ids.length) hits.push({ weight: nidCue ? 0.9 : 0.5, cue: ids[0] })
    if (emails.length) hits.push({ weight: doxxCue || addressCue ? 0.7 : 0.5, cue: emails[0] })
    if (addressPart) hits.push({ weight: addressCue ? 0.75 : 0.5, cue: addressPart })
    return hits
  }

  // Scores one message on its own. Conversation-level patterns are added by analyseConversation.
  function analyseText(raw) {
    const text = normalise(raw)
    const scores = new Map()
    const add = (label, weight, cue) => {
      const entry = scores.get(label) || { weights: [], cues: [] }
      entry.weights.push(weight)
      for (const c of [].concat(cue || [])) if (!entry.cues.includes(c)) entry.cues.push(c)
      scores.set(label, entry)
    }
    if (!text) return { labels: [], flags: {} }
    for (const [label, items] of Object.entries(rules)) {
      for (const { pattern, weight } of items) {
        pattern.lastIndex = 0
        const match = pattern.exec(text)
        if (match) add(label, weight, snippet(match[0]))
      }
    }
    for (const hit of doxxing(text)) add('doxxing', hit.weight, hit.cue)
    const money = found(signals.money, text)
    const media = found(signals.media, text)
    const spread = found(signals.spread, text)
    const exposure = media && spread ? `${media} … ${spread}` : null
    const age = found(signals.age_cue, text)
    const secrecy = found(signals.secrecy_cue, text)
    const sexual = found(signals.sexual_cue, text)
    if (age && (secrecy || sexual)) add('child_grooming', secrecy && sexual ? 0.85 : 0.6, age)
    if (exposure && (scores.has('intimate_image_abuse') || scores.has('deepfake_abuse'))) add('intimate_image_abuse', 0.6, exposure)
    if (scores.has('threats') && scores.has('sexual_harassment')) add('sexual_harassment', 0.5)
    // Conversation patterns (extortion) use the word lists' threat cue only.
    const threat = scores.has('threats') ? scores.get('threats').cues[0] : null
    const flagged = scores.size > 0
    if (textModel) {
      // The model was trained on public comment datasets, which are mostly abusive; on everyday chat it
      // raises false alarms. So it is a second opinion: it adds types to a message the word lists already
      // flagged, and on its own it only suggests "possible" (to be confirmed) when it is very sure.
      const predictions = textModel.predict(raw)
      const any = predictions.find(r => r.label === 'any_abuse')
      const anyScore = any ? textModel.toScore('any_abuse', any.p) : 0
      // Threats must rarely be missed (NFR 2.7), so they need a lower any-abuse probability.
      const { gate, highRiskGate = gate } = textModel.fusion
      const sure = any && any.p >= gate
      const sureHighRisk = any && any.p >= highRiskGate
      if ((flagged && anyScore > 0) || sureHighRisk) {
        let typed = false
        for (const { label, p, cues } of predictions) {
          if (label === 'any_abuse') continue
          if (!flagged && !sure && label !== 'threats') continue
          let score = textModel.toScore(label, p)
          if (!flagged) score = Math.min(score, 0.69)
          if (score > 0) { add(label, score, cues); typed = true }
        }
        if (!typed && !flagged && sure) add('abusive_comments', Math.min(anyScore, 0.69), any.cues)
      }
    }
    const labels = [...scores].map(([label, { weights, cues }]) => ({ label, score: round(combine(weights)), cues }))
    return { labels, flags: { money, exposure, threat, modelOnly: !flagged && labels.length > 0 } }
  }

  // messages: [{ id, text, author?, source?, ocrConfidence? }] in on-screen order.
  // Sextortion needs a money demand and an exposure threat in the same conversation,
  // which may be in two different messages, so it is scored across the whole capture.
  function analyseConversation(messages) {
    const results = messages.map(message => ({ id: message.id, ...analyseText(message.text) }))
    const byId = new Map(results.map(r => [r.id, r]))
    const authorOf = new Map(messages.map(m => [m.id, (m.author || '').trim().toLowerCase()]))
    const sameAuthor = (a, b) => !authorOf.get(a) || !authorOf.get(b) || authorOf.get(a) === authorOf.get(b)
    const withFlag = name => results.filter(r => r.flags[name])
    const pair = (first, second, label, sameMessage, sameSender, otherSender) => {
      for (const a of first) for (const b of second) {
        const weight = a.id === b.id ? sameMessage : sameAuthor(a.id, b.id) ? sameSender : otherSender
        for (const [result, cue] of [[a, a.flags.money], [b, b.flags.exposure || b.flags.threat]]) {
          const existing = result.labels.find(l => l.label === label)
          if (existing) { existing.score = round(Math.max(existing.score, weight)); if (cue && !existing.cues.includes(cue)) existing.cues.push(cue) }
          else result.labels.push({ label, score: weight, cues: cue ? [cue] : [] })
        }
      }
    }
    pair(withFlag('money'), withFlag('exposure'), 'sextortion', 0.85, 0.75, 0.5)
    pair(withFlag('money'), withFlag('threat').filter(r => !r.flags.exposure), 'extortion', 0.75, 0.65, 0.45)
    // The model's own suggestions (nothing in the word lists) raise false alarms on everyday chat, so in a
    // conversation they are kept only for senders the word lists or a pattern already flagged; other
    // people's messages are not suggested on the model's word alone. Unknown senders (OCR) keep them.
    const flaggedSenders = new Set(results.filter(r => !r.flags.modelOnly && r.labels.length).map(r => authorOf.get(r.id)).filter(Boolean))
    for (const result of results) {
      const author = authorOf.get(result.id)
      if (result.flags.modelOnly && author && !flaggedSenders.has(author)) result.labels = []
    }
    for (const message of messages) {
      const result = byId.get(message.id)
      // Text read from a picture can be wrong, so OCR results are scaled down and never "likely" when unsure.
      const ocr = message.source === 'ocr' ? Math.max(0, Math.min(100, message.ocrConfidence ?? 0)) : null
      result.labels = result.labels
        .map(l => {
          const score = ocr === null ? l.score : round(l.score * Math.max(0.6, Math.min(1, ocr / 90)))
          const level = score >= LIKELY && (ocr === null || ocr >= 70) ? 'likely' : 'possible'
          return { ...l, score, level }
        })
        .filter(l => l.score >= POSSIBLE)
        .sort((a, b) => b.score - a.score)
      delete result.flags
    }
    return results
  }

  return { analyseText, analyseConversation, version: textModel ? `${lexicon.version}+${textModel.version}` : lexicon.version, usesModel: Boolean(textModel) }
}

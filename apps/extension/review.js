import { applyStrings, currentLang, dhakaTime, loadStrings, localDigits, setLang, t } from './lib/i18n.js'
import { createDetector, normalise } from './lib/detector.js'
import { addTextChunk, CAPTURE_KEYWORD, contextFor, normaliseTarget, PRODUCTION_ORIGIN, sha256Hex } from './lib/evidence.js'
import { readText, warmUp } from './lib/ocr.js'
import { findFacesInWorker } from './lib/face.js'
import { loadTextModel } from './lib/text-model.js'

const $ = id => document.getElementById(id)
const canvas = $('canvas')
const ctx = canvas.getContext('2d', { willReadFrequently: true })
const fetchJson = path => fetch(chrome.runtime.getURL(path)).then(r => r.json())

const state = {
  record: null,
  image: null,
  messages: [],
  contextCount: 4,
  contextExcluded: new Set(),
  ops: [],
  redo: [],
  mode: 'blur',
  hideOthers: true,
  faces: null,
  pkg: null,
  textSource: 'page',
  ocrUsed: false,
  labels: [],
  detector: null,
  lexiconVersion: '',
  highlight: null,
  status: null,
  busy: false,
}
let nextId = 1
const byId = id => state.messages.find(m => m.id === id)
const labelName = id => {
  const label = state.labels.find(l => l.id === id)
  return label ? label[currentLang()] : id
}

function setStatus(key, vars) {
  state.status = key ? { key, vars } : null
  $('status').textContent = key ? t(key, vars) : ''
}
const announce = text => { $('canvas-status').textContent = text }

// ----- messages and detection -------------------------------------------------------

function newMessage(fields) {
  return { id: 'm' + nextId++, text: '', author: null, profile: null, rect: null, nameRect: null, pictures: [], source: 'page', ocrConfidence: null,
    suggested: [], removed: new Set(), added: [], status: 'other', included: false, manual: false, dismissed: false, edited: false, ...fields }
}

function insertInOrder(message) {
  if (!message.rect) { state.messages.push(message); return }
  const at = state.messages.findIndex(m => m.rect && (m.rect.y > message.rect.y + 4 || (Math.abs(m.rect.y - message.rect.y) <= 4 && m.rect.x > message.rect.x)))
  if (at < 0) state.messages.push(message)
  else state.messages.splice(at, 0, message)
}

function analyse() {
  const results = state.detector.analyseConversation(state.messages.map(m => ({
    id: m.id, text: m.text, author: m.author,
    source: m.source === 'ocr' || m.source === 'box' ? 'ocr' : 'page',
    ocrConfidence: m.ocrConfidence,
  })))
  for (const result of results) {
    const message = byId(result.id)
    message.suggested = result.labels
    if (message.status === 'other' && result.labels.length && !message.dismissed) {
      message.status = 'flagged'
      message.included = result.labels[0].level === 'likely'
    }
  }
}

const finalLabels = m => [
  ...m.suggested.filter(l => !m.removed.has(l.label)).map(l => ({ label: l.label, confidence: l.score, level: l.level, by: 'device', cues: l.cues })),
  ...m.added.filter(id => !m.suggested.some(l => l.label === id && !m.removed.has(id))).map(id => ({ label: id, confidence: null, level: null, by: 'victim' })),
]
const levelOf = m => (m.manual ? 'manual' : m.suggested[0]?.level === 'likely' ? 'likely' : 'possible')
const flagged = () => state.messages.filter(m => m.status === 'flagged')

// ----- rendering --------------------------------------------------------------------

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of [].concat(children)) if (child) node.append(child)
  return node
}

function sourceText(m) {
  if (m.source === 'ocr') return t('sourceOcr', { c: m.ocrConfidence ?? 0 })
  return t({ page: 'sourcePage', selected: 'sourceSelected', box: 'sourceBox', typed: 'sourceTyped' }[m.source] || 'sourcePage')
}

function labelList(m) {
  const list = el('ul', { class: 'labels' })
  for (const label of finalLabels(m)) {
    const name = labelName(label.label)
    const text = label.by === 'device'
      ? `${name} ${localDigits(Math.round(label.confidence * 100))}%`
      : `${name} (${t('byYou')})`
    list.append(el('li', { class: 'chip ' + (label.level || 'victim') }, [
      el('span', { text }),
      el('button', { type: 'button', class: 'chip-remove', 'aria-label': t('removeLabel', { label: name }), text: '×',
        onclick: () => {
          if (label.by === 'device') m.removed.add(label.label)
          m.added = m.added.filter(id => id !== label.label)
          changed()
          renderMessages(`[data-id="${m.id}"] .add-label`)
        } }),
    ]))
  }
  return list
}

function messageCard(m) {
  const level = levelOf(m)
  const textId = `text-${m.id}`
  const linkId = `link-${m.id}`
  const addId = `add-${m.id}`
  const cues = [...new Set(m.suggested.filter(l => !m.removed.has(l.label)).flatMap(l => l.cues).filter(Boolean))]
  const select = el('select', { id: addId, class: 'add-label' }, [
    el('option', { value: '', text: t('chooseLabel') }),
    ...state.labels.map(l => el('option', { value: l.id, text: l[currentLang()] })),
  ])
  select.addEventListener('change', () => {
    if (!select.value) return
    m.removed.delete(select.value)
    if (!m.added.includes(select.value) && !m.suggested.some(l => l.label === select.value)) m.added.push(select.value)
    changed()
    renderMessages(`#${addId}`)
  })
  const textarea = el('textarea', { id: textId, rows: Math.min(6, Math.max(2, Math.ceil(m.text.length / 60))) })
  textarea.value = m.text
  let timer = null
  textarea.addEventListener('input', () => {
    m.text = textarea.value
    m.edited = true
    changed()
    clearTimeout(timer)
    timer = setTimeout(() => { analyse(); refreshCard(m); renderContext() }, 400)
  })
  const link = el('input', { id: linkId, type: 'url', spellcheck: 'false' })
  link.value = m.profile || ''
  link.addEventListener('input', () => { m.profile = link.value.trim() || null; changed() })
  const include = el('input', { type: 'checkbox', class: 'include' })
  include.checked = m.included
  include.addEventListener('change', () => { m.included = include.checked; changed(); draw(); renderContext(); renderBystanders() })
  return el('article', { class: `msg ${level}`, 'data-id': m.id, 'aria-labelledby': `head-${m.id}` }, [
    el('header', {}, [
      el('strong', { id: `head-${m.id}`, text: m.author || t('unknownSender') }),
      el('span', { class: `badge ${level}`, text: t(level) }),
    ]),
    el('p', { class: 'hint', text: sourceText(m) }),
    el('label', { for: textId, text: t('messageText') }),
    textarea,
    el('div', { class: 'label-area' }, [labelList(m), cues.length ? el('p', { class: 'hint why', text: t('why', { cues: cues.slice(0, 4).map(c => `“${c}”`).join(', ') }) }) : null]),
    el('label', { for: addId, text: t('addLabel') }),
    select,
    el('label', { for: linkId, text: t('profileLink') }),
    link,
    el('label', { class: 'check' }, [include, el('span', { text: t('include') })]),
    el('div', { class: 'actions' }, [
      m.rect ? el('button', { type: 'button', text: t('showOnPicture'), onclick: () => { state.highlight = m.id; draw(); canvas.scrollIntoView({ block: 'center', behavior: 'smooth' }) } }) : null,
      el('button', { type: 'button', class: 'link-button', text: t('removeMessage'),
        onclick: () => { m.status = 'other'; m.dismissed = true; m.included = false; changed(); renderAll(); $('flagged-title').focus() } }),
    ]),
  ])
}

function refreshCard(m) {
  const card = document.querySelector(`[data-id="${m.id}"]`)
  if (!card) return renderMessages()
  const level = levelOf(m)
  card.className = `msg ${level}`
  const badge = card.querySelector('.badge')
  badge.className = `badge ${level}`
  badge.textContent = t(level)
  const area = card.querySelector('.label-area')
  const cues = [...new Set(m.suggested.filter(l => !m.removed.has(l.label)).flatMap(l => l.cues).filter(Boolean))]
  area.replaceChildren(labelList(m), ...(cues.length ? [el('p', { class: 'hint why', text: t('why', { cues: cues.slice(0, 4).map(c => `“${c}”`).join(', ') }) })] : []))
  draw()
}

function renderMessages(focusSelector) {
  const list = $('flagged')
  const marked = flagged()
  list.replaceChildren(...(marked.length ? marked.map(messageCard) : [el('p', { class: 'hint', text: t('noFlagged') })]))
  const others = state.messages.filter(m => m.status === 'other')
  $('others-title').textContent = t('othersTitle', { n: others.length })
  $('others').hidden = !others.length
  $('other-list').replaceChildren(...others.map(m => el('li', {}, [
    el('span', { class: 'other-text', text: (m.author ? shownSender(m) + ': ' : '') + hideNames(m.text).slice(0, 220) }),
    el('button', { type: 'button', text: t('markAbusive'),
      onclick: () => { m.status = 'flagged'; m.included = true; m.manual = true; m.dismissed = false; changed(); renderAll(`[data-id="${m.id}"] textarea`) } }),
  ])))
  if (focusSelector) document.querySelector(focusSelector)?.focus()
}

function contextIds() {
  const order = state.messages.map(m => m.id)
  return contextFor(order, flagged().filter(m => m.included).map(m => m.id), state.contextCount)
}

function renderContext() {
  const included = flagged().filter(m => m.included)
  const ids = contextIds()
  $('context-note').textContent = !included.length ? t('contextNone') : ids.length < Math.min(state.contextCount, state.messages.length - included.length) ? t('contextShort') : ''
  $('context-list').replaceChildren(...ids.map(id => {
    const m = byId(id)
    const box = el('input', { type: 'checkbox', id: `ctx-${id}` })
    box.checked = !state.contextExcluded.has(id)
    box.addEventListener('change', () => { if (box.checked) state.contextExcluded.delete(id); else state.contextExcluded.add(id); changed() })
    return el('li', {}, [el('label', { class: 'check', for: `ctx-${id}` }, [box, el('span', { text: (m.author ? shownSender(m) + ': ' : '') + hideNames(m.text).slice(0, 200) })])])
  }))
}

function renderFacts() {
  const r = state.record
  $('fact-title').textContent = r.title || '—'
  $('fact-url').textContent = r.url || '—'
  $('fact-time').textContent = dhakaTime(r.captured_at)
  $('fact-source').textContent = t({ page: 'textFromPage', ocr: 'textFromOcr', 'page+ocr': 'textFromBoth', none: 'textFromNone' }[state.textSource])
  $('blur-count').textContent = t('blurCount', { n: blurredAreas() })
}

function renderAll(focusSelector) {
  applyStrings(document)
  if (state.status) setStatus(state.status.key, state.status.vars)
  renderFacts()
  renderMessages(focusSelector)
  renderBystanders()
  renderFaces()
  renderContext()
  draw()
}

// ----- other people (bystanders) ----------------------------------------------------------

// Everyone whose name is on the page but who sent none of the kept messages. Their names and pictures
// are hidden by default (the victim can turn this off), both on the picture and in the saved text.
function bystanders() {
  const kept = new Set(flagged().filter(m => m.included).map(m => m.author).filter(Boolean))
  const names = []
  for (const m of state.messages) if (m.author && !kept.has(m.author) && !names.includes(m.author)) names.push(m.author)
  return names
}

function bystanderAreas() {
  if (!state.hideOthers) return []
  const names = new Set(bystanders())
  const pad = Math.max(2, canvas.width / 450)
  return state.messages.filter(m => names.has(m.author))
    .flatMap(m => [m.nameRect, ...m.pictures].filter(Boolean))
    .map(r => ({ x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad }))
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Replaces other people's names with [#1], [#2]... when they are hidden.
function hideNames(text) {
  if (!state.hideOthers || !text) return text
  return bystanders().reduce((out, name, i) => out.replace(new RegExp(escapeRegExp(name), 'gu'), `[#${i + 1}]`), text)
}
function shownSender(m) {
  if (!m.author) return null
  const i = state.hideOthers ? bystanders().indexOf(m.author) : -1
  return i < 0 ? m.author : t('hiddenPerson', { n: String(i + 1) })
}

function renderBystanders() {
  const n = bystanders().length
  $('hide-others').checked = state.hideOthers
  $('hide-others').disabled = !n
  $('hide-others-text').textContent = t('hideOthers', { n })
}
$('hide-others').addEventListener('change', () => {
  state.hideOthers = $('hide-others').checked
  changed(); renderContext(); renderMessages(); draw()
  announce(t(state.hideOthers ? 'othersHidden' : 'othersShown'))
})

// ----- faces ----------------------------------------------------------------------------------

const blurredAreas = () => state.ops.reduce((n, op) => n + (op.areas ? op.areas.length : 1), 0)
const facesBlurred = () => state.ops.some(op => op.kind === 'faces')

function renderFaces() {
  const button = $('blur-faces')
  const n = state.faces ? state.faces.length : 0
  $('face-status').textContent = state.faces === null ? t('facesLooking') : n ? t('facesFound', { n }) : t('facesNone')
  button.hidden = !n
  button.disabled = facesBlurred()
  button.textContent = t('blurFaces', { n })
}

async function scanFaces() {
  renderFaces()
  const started = performance.now()
  try {
    state.faces = await findFacesInWorker(state.image, state.image.naturalWidth, state.image.naturalHeight)
  } catch (error) {
    state.faces = []
    console.warn('face finder failed', error)
  }
  document.body.dataset.faces = String(state.faces.length)
  document.body.dataset.facesMs = String(Math.round(performance.now() - started))
  renderFaces()
  draw()
  announce($('face-status').textContent)
}

$('blur-faces').addEventListener('click', () => {
  if (!state.faces?.length || facesBlurred()) return
  state.ops.push({ type: 'pixelate', kind: 'faces', areas: state.faces.map(({ x, y, w, h }) => ({ x, y, w, h })) })
  state.redo = []
  updateHistoryButtons(); changed(); draw(); renderFaces()
  announce(t('blurCount', { n: blurredAreas() }))
})

// ----- picture, blur and boxes ------------------------------------------------------------

// Pixelates with large blocks and coarse colours, so blurred names cannot be read back.
function pixelate(target, op) {
  const x = Math.max(0, Math.floor(op.x))
  const y = Math.max(0, Math.floor(op.y))
  const w = Math.min(target.canvas.width - x, Math.ceil(op.w))
  const h = Math.min(target.canvas.height - y, Math.ceil(op.h))
  if (w < 1 || h < 1) return
  const block = Math.max(16, Math.min(64, Math.round(Math.max(w, h) / 6)))
  const image = target.getImageData(x, y, w, h)
  const d = image.data
  for (let by = 0; by < h; by += block) for (let bx = 0; bx < w; bx += block) {
    const sum = [0, 0, 0]
    let n = 0
    for (let yy = by; yy < Math.min(h, by + block); yy++) for (let xx = bx; xx < Math.min(w, bx + block); xx++) {
      const i = (yy * w + xx) * 4
      sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++
    }
    const colour = sum.map(s => Math.round(s / n / 32) * 32)
    for (let yy = by; yy < Math.min(h, by + block); yy++) for (let xx = bx; xx < Math.min(w, bx + block); xx++) {
      const i = (yy * w + xx) * 4
      d[i] = colour[0]; d[i + 1] = colour[1]; d[i + 2] = colour[2]; d[i + 3] = 255
    }
  }
  target.putImageData(image, x, y)
}

function paintBase(target) {
  target.drawImage(state.image, 0, 0)
  for (const op of state.ops) for (const area of op.areas || [op]) pixelate(target, area)
  for (const area of bystanderAreas()) pixelate(target, area)
}

const drawing = { anchor: null, cursor: null, pointer: null }
function draw() {
  if (!state.image) return
  paintBase(ctx)
  const unit = Math.max(1, canvas.width / 900)
  for (const m of flagged()) {
    if (!m.rect) continue
    const level = levelOf(m)
    ctx.save()
    ctx.lineWidth = (m.id === state.highlight ? 6 : 3) * unit
    ctx.strokeStyle = level === 'manual' ? '#1d4ed8' : level === 'likely' ? '#c81e1e' : '#b77900'
    if (level === 'possible' || !m.included) ctx.setLineDash([10 * unit, 6 * unit])
    ctx.strokeRect(m.rect.x - 3 * unit, m.rect.y - 3 * unit, m.rect.w + 6 * unit, m.rect.h + 6 * unit)
    ctx.restore()
  }
  if (state.faces && !facesBlurred()) {
    ctx.save()
    ctx.lineWidth = 3 * unit
    ctx.setLineDash([8 * unit, 5 * unit])
    ctx.strokeStyle = '#6b21a8'
    for (const f of state.faces) ctx.strokeRect(f.x, f.y, f.w, f.h)
    ctx.restore()
  }
  const preview = drawing.pointer || (drawing.anchor && drawing.cursor ? { a: drawing.anchor, b: drawing.cursor } : null)
  if (preview) {
    ctx.save()
    ctx.lineWidth = 2 * unit
    ctx.setLineDash([6 * unit, 4 * unit])
    ctx.strokeStyle = state.mode === 'blur' ? '#111' : '#1d4ed8'
    const r = boxFrom(preview.a, preview.b)
    ctx.strokeRect(r.x, r.y, r.w, r.h)
    ctx.restore()
  }
  if (drawing.cursor && document.activeElement === canvas) {
    ctx.save()
    ctx.strokeStyle = '#b35c00'
    ctx.lineWidth = 2 * unit
    const { x, y } = drawing.cursor
    ctx.beginPath(); ctx.moveTo(x - 12 * unit, y); ctx.lineTo(x + 12 * unit, y); ctx.moveTo(x, y - 12 * unit); ctx.lineTo(x, y + 12 * unit); ctx.stroke()
    ctx.restore()
  }
}

const boxFrom = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
function toImage(event) {
  const box = canvas.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(canvas.width, (event.clientX - box.left) * canvas.width / box.width)),
    y: Math.max(0, Math.min(canvas.height, (event.clientY - box.top) * canvas.height / box.height)),
  }
}

function updateHistoryButtons() {
  if (state.faces) renderFaces()
  $('undo').disabled = !state.ops.length
  $('redo').disabled = !state.redo.length
  $('clear-blur').disabled = !state.ops.length
  $('blur-count').textContent = t('blurCount', { n: blurredAreas() })
}

async function finishBox(rect) {
  if (rect.w < 6 || rect.h < 6) return
  if (state.mode === 'blur') {
    state.ops.push({ type: 'pixelate', ...rect })
    state.redo = []
    updateHistoryButtons()
    changed()
    draw()
    announce(t('blurCount', { n: blurredAreas() }))
    return
  }
  setStatus('boxReading')
  let text = ''
  let confidence = null
  try {
    const parts = await readText(state.image, rect, { singleBlock: true })
    text = parts.map(p => p.text).join(' ').trim()
    confidence = parts.length ? Math.round(parts.reduce((s, p) => s + p.confidence, 0) / parts.length) : null
    state.ocrUsed = true
  } catch (error) {
    setStatus('ocrFailed', { reason: error.message })
  }
  const message = newMessage({ text, rect, source: 'box', ocrConfidence: confidence, status: 'flagged', included: true, manual: true })
  insertInOrder(message)
  analyse()
  changed()
  setStatus(text ? 'boxAdded' : 'boxEmpty')
  renderAll(`[data-id="${message.id}"] textarea`)
}

canvas.addEventListener('pointerdown', event => {
  if (!state.image || event.button !== 0) return
  const point = toImage(event)
  drawing.pointer = { a: point, b: point }
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', event => {
  if (!drawing.pointer) return
  drawing.pointer.b = toImage(event)
  draw()
})
canvas.addEventListener('pointerup', event => {
  if (!drawing.pointer) return
  drawing.pointer.b = toImage(event)
  const rect = boxFrom(drawing.pointer.a, drawing.pointer.b)
  drawing.pointer = null
  draw()
  void finishBox(rect)
})
canvas.addEventListener('focus', () => {
  if (!drawing.cursor) drawing.cursor = { x: canvas.width / 2, y: canvas.height / 2 }
  draw()
})
canvas.addEventListener('blur', () => draw())
canvas.addEventListener('keydown', event => {
  if (!drawing.cursor) return
  const box = canvas.getBoundingClientRect()
  const step = (event.shiftKey ? 50 : 10) * canvas.width / Math.max(1, box.width)
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
  if (moves[event.key]) {
    event.preventDefault()
    drawing.cursor = {
      x: Math.max(0, Math.min(canvas.width, drawing.cursor.x + moves[event.key][0])),
      y: Math.max(0, Math.min(canvas.height, drawing.cursor.y + moves[event.key][1])),
    }
    draw()
    announce(t('cursorAt', { x: Math.round(drawing.cursor.x), y: Math.round(drawing.cursor.y) }))
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    if (!drawing.anchor) { drawing.anchor = { ...drawing.cursor }; announce(t('cornerSet')) }
    else { const rect = boxFrom(drawing.anchor, drawing.cursor); drawing.anchor = null; draw(); void finishBox(rect) }
  } else if (event.key === 'Escape' && drawing.anchor) {
    drawing.anchor = null
    draw()
  }
})

function undo() {
  if (!state.ops.length) return
  state.redo.push(state.ops.pop())
  updateHistoryButtons(); changed(); draw()
  announce(t('blurCount', { n: blurredAreas() }))
}
function redo() {
  if (!state.redo.length) return
  state.ops.push(state.redo.pop())
  updateHistoryButtons(); changed(); draw()
  announce(t('blurCount', { n: blurredAreas() }))
}
$('undo').addEventListener('click', undo)
$('redo').addEventListener('click', redo)
$('clear-blur').addEventListener('click', () => {
  state.redo = [...state.ops].reverse()
  state.ops = []
  updateHistoryButtons(); changed(); draw()
})
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || /^(TEXTAREA|INPUT|SELECT)$/.test(event.target.tagName)) return
  const key = event.key.toLowerCase()
  if (key === 'z' && !event.shiftKey) { event.preventDefault(); undo() }
  else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); redo() }
})
for (const radio of document.querySelectorAll('input[name="mode"]')) {
  radio.addEventListener('change', () => { state.mode = radio.value; if (state.mode === 'mark') warmUp() })
}

// ----- OCR fallback ---------------------------------------------------------------------

async function ocrMessages() {
  const parts = await readText(state.image)
  state.ocrUsed = true
  return parts.map(p => newMessage({ text: p.text, rect: p.rect, source: 'ocr', ocrConfidence: p.confidence }))
}

$('ocr-more').addEventListener('click', async () => {
  const button = $('ocr-more')
  button.disabled = true
  setStatus('statusReading')
  try {
    const known = state.messages.map(m => normalise(m.text))
    const fresh = (await ocrMessages()).filter(m => {
      const text = normalise(m.text)
      return text.length >= 4 && !known.some(k => k.includes(text) || text.includes(k))
    })
    fresh.forEach(insertInOrder)
    state.textSource = state.textSource === 'none' ? 'ocr' : 'page+ocr'
    analyse()
    changed()
    renderAll()
    setStatus('ocrAdded', { n: fresh.length })
  } catch (error) {
    setStatus('ocrFailed', { reason: error.message })
  }
  button.disabled = false
})

// ----- manual messages and context ----------------------------------------------------------

$('manual').addEventListener('submit', event => {
  event.preventDefault()
  const text = $('manual-text').value.trim()
  if (!text) return
  const message = newMessage({ text, source: 'typed', status: 'flagged', included: true, manual: true })
  state.messages.push(message)
  $('manual-text').value = ''
  analyse()
  changed()
  renderAll(`[data-id="${message.id}"] textarea`)
})
$('context-count').addEventListener('change', () => {
  state.contextCount = Number($('context-count').value)
  changed()
  renderContext()
})

// ----- package, approval and hand-off -------------------------------------------------------

// Any change after "Prepare" throws the package away, so what is approved is always what is sent.
function changed() {
  const had = Boolean(state.pkg)
  state.pkg = null
  $('approve').checked = false
  $('send').disabled = true
  $('download').disabled = true
  $('package').hidden = true
  $('package-hash').textContent = ''
  delete document.body.dataset.sha256
  $('package-status').textContent = had ? t('packageStale') : ''
}

const hiddenIndex = m => (state.hideOthers && m.author ? bystanders().indexOf(m.author) + 1 : 0) || null
const validLink = value => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) ? u.href : null } catch { return null } }

function buildMetadata() {
  const order = state.messages.map(m => m.id)
  const position = id => order.indexOf(id) + 1
  const included = flagged().filter(m => m.included)
  const context = contextIds().filter(id => !state.contextExcluded.has(id)).map(byId)
  return {
    schema: 'obhijoghub.capture/1',
    page_url: state.record.url,
    page_title: state.record.title,
    captured_at: state.record.captured_at,
    text_source: state.textSource,
    messages: included.map(m => ({
      position: position(m.id),
      text: hideNames(m.text),
      sender: m.author,
      profile_link: m.profile ? validLink(m.profile) : null,
      source: m.source,
      ocr_confidence: m.ocrConfidence,
      edited_by_victim: m.edited,
      marked_by_victim: m.manual,
      labels: finalLabels(m).map(({ cues, ...label }) => label),
    })),
    context: context.map(m => ({ position: position(m.id), text: hideNames(m.text), sender: hiddenIndex(m) ? null : m.author, sender_hidden: hiddenIndex(m), source: m.source })),
    blurred_areas: blurredAreas(),
    faces_found: state.faces ? state.faces.length : null,
    face_finder: state.faces ? 'BlazeFace short-range (Google MediaPipe, Apache-2.0), run on this device' : null,
    // Other people's names were replaced by [#n] and their names and pictures pixelated.
    bystanders_hidden: state.hideOthers ? bystanders().length : 0,
    bystander_areas_blurred: bystanderAreas().length,
    detector: {
      name: state.detector.usesModel ? 'obhijoghub-on-device-rules+classifier' : 'obhijoghub-on-device-rules',
      version: state.lexiconVersion,
      note: state.detector.usesModel
        ? 'Word lists plus a compressed classifier trained on public labelled Bangla and Banglish comments (see the extension docs for measured accuracy). The victim confirmed these suggestions before sending; a reviewer must still check them.'
        : 'Word-list suggestions with hand-set scores. The victim confirmed them before sending; a reviewer must still check them.',
    },
    ocr: state.ocrUsed ? 'Tesseract.js 7.0.0, tessdata_fast ben+eng, run on this device' : null,
    extension_version: chrome.runtime.getManifest().version,
    prepared_at: new Date().toISOString(),
  }
}

$('prepare').addEventListener('click', async () => {
  const button = $('prepare')
  button.disabled = true
  try {
    const out = document.createElement('canvas')
    out.width = state.image.naturalWidth
    out.height = state.image.naturalHeight
    paintBase(out.getContext('2d', { willReadFrequently: true }))
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'))
    const meta = buildMetadata()
    const bytes = addTextChunk(new Uint8Array(await blob.arrayBuffer()), CAPTURE_KEYWORD, JSON.stringify(meta))
    const sha256 = await sha256Hex(bytes)
    state.pkg = { bytes, sha256, meta }
    $('package-counts').textContent = (meta.messages.length ? '' : t('pictureOnly') + ' ') + t('packageCounts', { a: meta.messages.length, b: meta.context.length, c: meta.blurred_areas + meta.bystander_areas_blurred })
    $('package-hash').textContent = sha256
    $('package-size').textContent = localDigits((bytes.length / 1024).toFixed(0)) + ' KB'
    $('package').hidden = false
    $('package-status').textContent = t('packageReady')
    document.body.dataset.sha256 = sha256
    $('approve').focus()
  } finally {
    button.disabled = false
  }
})

$('approve').addEventListener('change', () => {
  const ok = $('approve').checked && Boolean(state.pkg)
  $('send').disabled = !ok
  $('download').disabled = !ok
})
for (const radio of document.querySelectorAll('input[name="target"]')) {
  radio.addEventListener('change', () => { $('local-row').hidden = radio.value !== 'local' || !radio.checked })
}

function targetOrigin() {
  const local = document.querySelector('input[name="target"]:checked').value === 'local'
  return local ? normaliseTarget($('local-url').value) : PRODUCTION_ORIGIN
}

function bytesToBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

$('send').addEventListener('click', async () => {
  if (!$('approve').checked || !state.pkg) return
  const target = targetOrigin()
  if (!target) { $('send-status').textContent = t('badLocalUrl'); $('local-url').focus(); return }
  $('send').disabled = true
  const result = await chrome.runtime.sendMessage({ type: 'handoff', png_base64: bytesToBase64(state.pkg.bytes), sha256: state.pkg.sha256, target })
    .catch(error => ({ ok: false, error: error.message }))
  $('send-status').textContent = result?.ok ? t('sent') : result?.error === 'too_large' ? t('sendTooLarge') : t('sendFailed', { reason: result?.error || '' })
  $('send').disabled = false
})

$('download').addEventListener('click', () => {
  if (!$('approve').checked || !state.pkg) return
  const url = URL.createObjectURL(new Blob([state.pkg.bytes], { type: 'image/png' }))
  const stamp = state.record.captured_at.replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
  el('a', { href: url, download: `obhijoghub-capture-${stamp}.png` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  $('send-status').textContent = t('downloaded')
})

$('lang').addEventListener('click', async () => {
  await setLang(currentLang() === 'bn' ? 'en' : 'bn')
  renderAll()
  $('package-status').textContent = state.pkg ? t('packageReady') : ''
})

// ----- start ------------------------------------------------------------------------------

async function start() {
  // The trained classifier is optional: without it the word lists still cover every type.
  const [lexicon, labels, , textModel] = await Promise.all([fetchJson('data/lexicon.json'), fetchJson('data/labels.json'), loadStrings(), loadTextModel().catch(() => null)])
  state.detector = createDetector(lexicon, textModel)
  state.lexiconVersion = state.detector.version
  if (state.detector.usesModel) document.querySelector('[data-i18n="aiNote"]')?.setAttribute('data-i18n', 'aiNoteModel')
  state.labels = labels.labels
  applyStrings(document)
  const id = location.hash.slice(1)
  const key = 'capture:' + id
  const record = /^[A-Za-z0-9_-]{43}$/.test(id) ? (await chrome.storage.session.get(key))[key] : null
  if (!record) {
    setStatus('expired')
    for (const node of document.querySelectorAll('.layout button, .layout input, .layout select, .layout textarea')) node.disabled = true
    return
  }
  state.record = record
  state.image = new Image()
  state.image.src = record.screenshot
  await state.image.decode()
  canvas.width = state.image.naturalWidth
  canvas.height = state.image.naturalHeight
  const scale = state.image.naturalWidth / (record.page?.viewport?.width || state.image.naturalWidth)
  const scaled = r => (r ? { x: r.x * scale, y: r.y * scale, w: r.w * scale, h: r.h * scale } : null)
  setStatus('statusReading')
  renderFacts()
  draw()

  if (record.page?.readable) {
    for (const block of record.page.blocks) {
      state.messages.push(newMessage({
        text: block.text,
        author: block.author,
        profile: block.profile,
        rect: scaled(block.rect),
        nameRect: scaled(block.nameRect),
        pictures: (block.pictures || []).map(scaled),
        source: block.selected ? 'selected' : 'page',
        status: block.selected ? 'flagged' : 'other',
        included: block.selected,
        manual: block.selected,
      }))
    }
    state.textSource = 'page'
    $('ocr-more').hidden = false
  } else {
    // Automatic fallback when the page text cannot be read (canvas apps, images, blocked pages).
    setStatus('statusOcr')
    try {
      state.messages.push(...await ocrMessages())
      state.textSource = state.messages.length ? 'ocr' : 'none'
    } catch (error) {
      state.textSource = 'none'
      setStatus('ocrFailed', { reason: error.message })
    }
  }
  analyse()
  const found = flagged().filter(m => !m.manual).length
  setStatus(!state.messages.length ? 'statusNoText' : found ? 'statusFound' : 'statusNone', { n: found })
  renderAll()
  const ms = Date.now() - Date.parse(record.captured_at)
  document.body.dataset.resultsMs = String(ms)
  $('timing').textContent = t('timing', { s: Math.round(ms / 100) / 10 })
  updateHistoryButtons()
  $('main').focus()
  // Faces are looked for after the results are on screen, so they never delay them.
  void scanFaces()
}

start().catch(error => setStatus('ocrFailed', { reason: error.message }))

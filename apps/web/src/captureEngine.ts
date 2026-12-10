// On-device capture utilities for the standalone web app / PWA.
// Runs 100% locally in the browser: OCR (Tesseract.js), BlazeFace face finder,
// 16-type Bangla/English/Banglish abuse detector, coarse bystander pixelation,
// and PNG iTXt metadata packaging compatible with the browser extension.

export type Rect = { x: number; y: number; w: number; h: number }
export type FaceBox = Rect & { score: number }

export type DetectedLabel = {
  label: string
  score: number
  level: 'likely' | 'possible'
  cues: string[]
  by?: 'device' | 'victim'
}

export type CaptureInputMessage = {
  id: string
  text: string
  author?: string
  source?: 'text' | 'ocr' | 'manual'
  ocrConfidence?: number
  rect?: Rect | null
}

export type AnalysedMessage = {
  id: string
  labels: DetectedLabel[]
}

export type WebDetector = {
  analyseConversation: (messages: CaptureInputMessage[]) => AnalysedMessage[]
  version: string
  usesModel: boolean
}

export type SharedPayload = {
  title: string
  text: string
  url: string
  file: File | null
}

export function parseCaptureShareParams(): { shareId: string | null; title: string; text: string; url: string } {
  const hash = window.location.hash.slice(1)
  const qIndex = hash.indexOf('?')
  const params = new URLSearchParams(qIndex >= 0 ? hash.slice(qIndex + 1) : window.location.search)
  const shareId = params.get('share')
  const title = params.get('title') || ''
  const text = params.get('text') || ''
  const url = params.get('url') || ''
  if (qIndex >= 0) {
    window.history.replaceState(null, '', '#capture-tool')
  }
  return { shareId, title, text, url }
}

export async function claimSharedPayload(shareId: string): Promise<SharedPayload | null> {
  if (!('serviceWorker' in navigator)) return null
  const reg = await navigator.serviceWorker.ready.catch(() => null)
  const controller = navigator.serviceWorker.controller || reg?.active
  if (!controller) return null
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => resolve(null), 4000)
    channel.port1.onmessage = event => {
      window.clearTimeout(timer)
      const data = event.data
      if (!data?.ok || !data.share) { resolve(null); return }
      const { title = '', text = '', url = '', fileName, fileType, fileBuffer } = data.share
      const file = fileBuffer
        ? new File([fileBuffer], fileName || 'shared-screenshot.png', { type: fileType || 'image/png' })
        : null
      resolve({ title, text, url, file })
    }
    controller.postMessage({ type: 'obhijoghub.claim-share', id: shareId }, [channel.port2])
  })
}

export function validHttpUrl(value: string): string | null {
  try {
    const u = new URL(value.trim())
    return /^https?:$/.test(u.protocol) ? u.href : null
  } catch {
    return null
  }
}

export function contextFor(order: string[], flagged: string[], count = 4): string[] {
  const wanted = Math.max(3, Math.min(5, Number(count) || 4))
  const chosen = new Set<string>()
  const flaggedSet = new Set(flagged)
  for (const id of flagged) {
    const at = order.indexOf(id)
    if (at < 0) continue
    let before = Math.ceil(wanted / 2)
    let after = wanted - before
    const availBefore = at
    const availAfter = order.length - at - 1
    if (availBefore < before) { after += before - availBefore; before = availBefore }
    if (availAfter < after) { before = Math.min(availBefore, before + after - availAfter); after = availAfter }
    for (let i = at - before; i <= at + after; i++) {
      if (i !== at && i >= 0 && i < order.length && !flaggedSet.has(order[i])) chosen.add(order[i])
    }
  }
  return order.filter(id => chosen.has(id))
}

export function parseConversationLines(raw: string): { id: string; author: string; text: string }[] {
  const lines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  return lines.map((line, index) => {
    const match = /^([^:ঃ]{1,40})[:ঃ]\s+(.+)$/.exec(line)
    if (match && !/^https?$/i.test(match[1].trim())) {
      return { id: `m-${index + 1}`, author: match[1].trim(), text: match[2].trim() }
    }
    return { id: `m-${index + 1}`, author: '', text: line }
  })
}

// Fallback minimal on-device detector if /assets/capture/lexicon.json is absent.
function fallbackDetector(): WebDetector {
  const rules: [string, RegExp, number][] = [
    ['threats', /(?:খুন|মেরে ফেলব|kill you|acid|অ্যাসিড|শেষ করে দেব|দেখে নেব|mere felbo)/i, 0.8],
    ['sextortion', /(?:নগ্ন|ছবি ভাইরাল|video viral|leak|ব্ল্যাকমেইল|blackmail)/i, 0.65],
    ['doxxing', /(?:\+?880[- ]?|0)1[3-9][0-9]{2}[- ]?[0-9]{6}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, 0.6],
    ['sexual_harassment', /(?:রাতের জন্য|নগ্ন ছবি পাঠা|send nudes|ধর্ষণ|rape)/i, 0.8],
    ['abusive_comments', /(?:কুত্তা|হারামি|বাজে মেয়ে|stupid|idiot|bitch|slut|শালা|মাগী)/i, 0.72],
    ['hacking', /(?:অ্যাকাউন্ট হ্যাক|hacked your|otp দাও|পাসওয়ার্ড দে)/i, 0.75],
    ['impersonation', /(?:ফেক আইডি|fake id|নকল অ্যাকাউন্ট|impersonat)/i, 0.65],
    ['cyberstalking', /(?:তোর বাসার নিচে|following you|প্রতিদিন দেখি|stalk)/i, 0.65],
  ]
  const moneyRe = /(?:টাকা|বিকাশ|নগদ|bkash|nagad|taka|money|pay|send \d+)/i
  const exposeRe = /(?:ভাইরাল|ছড়িয়ে|viral|leak|share|post|গ্রুপে|family)/i

  return {
    version: 'web-fallback-1',
    usesModel: false,
    analyseConversation(messages) {
      const hasMoney = messages.some(m => moneyRe.test(m.text))
      const hasExpose = messages.some(m => exposeRe.test(m.text))
      return messages.map(m => {
        const labels: DetectedLabel[] = []
        for (const [label, pattern, weight] of rules) {
          const hit = pattern.exec(m.text)
          if (hit) {
            const ocr = m.source === 'ocr' ? Math.max(0, Math.min(100, m.ocrConfidence ?? 65)) : null
            const score = ocr === null ? weight : Math.round(weight * Math.max(0.6, Math.min(1, ocr / 90)) * 100) / 100
            if (score >= 0.4) {
              labels.push({
                label,
                score,
                level: score >= 0.7 && (ocr === null || ocr >= 70) ? 'likely' : 'possible',
                cues: [hit[0].slice(0, 40)],
                by: 'device',
              })
            }
          }
        }
        if (hasMoney && hasExpose && (moneyRe.test(m.text) || exposeRe.test(m.text))) {
          if (!labels.some(l => l.label === 'sextortion')) {
            labels.push({ label: 'sextortion', score: 0.75, level: 'likely', cues: ['money + exposure'], by: 'device' })
          }
        }
        return { id: m.id, labels: labels.sort((a, b) => b.score - a.score) }
      })
    },
  }
}

let detectorPromise: Promise<WebDetector> | null = null

export function loadWebDetector(): Promise<WebDetector> {
  if (detectorPromise) return detectorPromise
  detectorPromise = (async () => {
    try {
      const detectorUrl = '/assets/capture/detector.js'
      const [detMod, lexiconRes] = await Promise.all([
        import(/* @vite-ignore */ detectorUrl),
        fetch('/assets/capture/lexicon.json'),
      ])
      if (!lexiconRes.ok || typeof detMod.createDetector !== 'function') return fallbackDetector()
      const lexicon = await lexiconRes.json()
      let textModel = null
      try {
        const modelModUrl = '/assets/capture/text-model.js'
        const [modelMod, metaRes, binRes] = await Promise.all([
          import(/* @vite-ignore */ modelModUrl),
          fetch('/assets/capture/text-model/model.json'),
          fetch('/assets/capture/text-model/model.bin'),
        ])
        if (metaRes.ok && binRes.ok && typeof modelMod.createTextModel === 'function') {
          const [meta, buf] = await Promise.all([metaRes.json(), binRes.arrayBuffer()])
          textModel = modelMod.createTextModel(meta, new Int8Array(buf))
        }
      } catch {
        // Lexicon-only fallback is still full 16-type Bangla/English/Banglish.
      }
      const det = detMod.createDetector(lexicon, textModel)
      return {
        version: det.version,
        usesModel: Boolean(det.usesModel),
        analyseConversation(messages: CaptureInputMessage[]) {
          const results: AnalysedMessage[] = det.analyseConversation(messages)
          return results.map(r => ({
            id: r.id,
            labels: r.labels.map(l => ({ ...l, by: 'device' as const })),
          }))
        },
      }
    } catch {
      return fallbackDetector()
    }
  })()
  return detectorPromise
}

// ----- On-device Tesseract.js OCR (same-origin /assets/capture/tesseract/) -----

type TesseractWorker = {
  setParameters: (params: Record<string, string>) => Promise<void>
  recognize: (
    image: HTMLCanvasElement,
    options: Record<string, unknown>,
    output: Record<string, boolean>,
  ) => Promise<{ data: { blocks?: { paragraphs?: { lines?: { text?: string; confidence?: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[] }[] }[] } }>
}

declare global {
  interface Window {
    Tesseract?: {
      createWorker: (langs: string[], oem: number, options: Record<string, unknown>) => Promise<TesseractWorker>
    }
  }
}

let tesseractScriptPromise: Promise<void> | null = null
let ocrWorkerPromise: Promise<TesseractWorker> | null = null

function loadTesseractScript(): Promise<void> {
  if (window.Tesseract) return Promise.resolve()
  if (tesseractScriptPromise) return tesseractScriptPromise
  const pending: Promise<void> = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = '/assets/capture/tesseract/tesseract.min.js'
    script.async = true
    script.onload = () => (window.Tesseract ? resolve() : reject(new Error('OCR script loaded without Tesseract')))
    script.onerror = () => reject(new Error('On-device OCR assets are unavailable'))
    document.head.appendChild(script)
  }).catch(err => {
    tesseractScriptPromise = null
    throw err
  })
  tesseractScriptPromise = pending
  return pending
}

async function getOcrWorker(): Promise<TesseractWorker> {
  if (ocrWorkerPromise) return ocrWorkerPromise
  ocrWorkerPromise = (async () => {
    await loadTesseractScript()
    const base = new URL('/assets/capture/tesseract/', window.location.origin).href
    return window.Tesseract!.createWorker(['ben', 'eng'], 1, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'core',
      langPath: base + 'lang',
      workerBlobURL: false,
      gzip: false,
      cacheMethod: 'none',
    })
  })().catch(err => {
    ocrWorkerPromise = null
    throw err
  })
  return ocrWorkerPromise
}

type OcrLine = { text: string; confidence: number; x0: number; y0: number; x1: number; y1: number }

function groupOcrLines(lines: OcrLine[]): OcrLine[][] {
  const groups: OcrLine[][] = []
  for (const line of lines) {
    const last = groups.at(-1)?.at(-1)
    const height = last ? Math.max(last.y1 - last.y0, line.y1 - line.y0) : 0
    if (last && line.y0 - last.y1 < height * 0.6 && Math.abs(line.x0 - last.x0) < height * 1.5) {
      groups.at(-1)!.push(line)
    } else {
      groups.push([line])
    }
  }
  return groups
}

export async function runWebOcr(
  source: HTMLImageElement | HTMLCanvasElement,
  region: Rect | null = null,
  singleBlock = false,
): Promise<{ text: string; confidence: number; rect: Rect }[]> {
  const width = 'naturalWidth' in source ? source.naturalWidth : source.width
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height
  const box = region || { x: 0, y: 0, w: width, h: height }
  const scale = Math.max(1, Math.min(3, 2400 / Math.max(box.w, 1), 2))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(box.w * scale))
  canvas.height = Math.max(1, Math.round(box.h * scale))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height)
  const worker = await getOcrWorker()
  await worker.setParameters({ tessedit_pageseg_mode: singleBlock ? '6' : '3', preserve_interword_spaces: '1' })
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true })
  const lines: OcrLine[] = (data.blocks || [])
    .flatMap(b => b.paragraphs || [])
    .flatMap(p => p.lines || [])
    .map(l => ({
      text: (l.text || '').replace(/\s+/g, ' ').trim(),
      confidence: l.confidence ?? 0,
      x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1,
    }))
    .filter(l => l.text.length >= 2)
    .sort((a, b) => a.y0 - b.y0)
  return groupOcrLines(lines)
    .map(group => {
      const minX = Math.min(...group.map(l => l.x0))
      const minY = Math.min(...group.map(l => l.y0))
      const maxX = Math.max(...group.map(l => l.x1))
      const maxY = Math.max(...group.map(l => l.y1))
      return {
        text: group.map(l => l.text).join(' '),
        confidence: Math.round(group.reduce((sum, l) => sum + l.confidence, 0) / group.length),
        rect: {
          x: box.x + minX / scale,
          y: box.y + minY / scale,
          w: (maxX - minX) / scale,
          h: (maxY - minY) / scale,
        },
      }
    })
    .filter(p => p.confidence >= 30)
}

// ----- On-device BlazeFace face finder (same-origin Worker) -----

export async function findFacesOnDevice(source: HTMLImageElement | HTMLCanvasElement): Promise<FaceBox[]> {
  const width = 'naturalWidth' in source ? source.naturalWidth : source.width
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height
  const [graphRes, binRes, bitmap] = await Promise.all([
    fetch('/assets/capture/face/blazeface.json'),
    fetch('/assets/capture/face/blazeface.bin'),
    createImageBitmap(source),
  ])
  if (!graphRes.ok || !binRes.ok) {
    bitmap.close()
    throw new Error('Face finder model is unavailable')
  }
  const [graph, buffer] = await Promise.all([graphRes.json(), binRes.arrayBuffer()])
  const worker = new Worker('/assets/capture/face-worker.js', { type: 'module' })
  try {
    return await new Promise<FaceBox[]>((resolve, reject) => {
      worker.onmessage = event => {
        if (event.data?.error) reject(new Error(event.data.error))
        else resolve(event.data?.faces || [])
      }
      worker.onerror = event => reject(new Error(event.message || 'Face worker failed'))
      worker.postMessage({ graph, buffer, bitmap, width, height }, [buffer, bitmap])
    })
  } finally {
    worker.terminate()
  }
}

// ----- Irreversible coarse pixelation (>=16px mosaic blocks) -----

export function pixelateRect(ctx: CanvasRenderingContext2D, rect: Rect, block = 18) {
  const cw = ctx.canvas.width
  const ch = ctx.canvas.height
  const x = Math.max(0, Math.floor(rect.x))
  const y = Math.max(0, Math.floor(rect.y))
  const w = Math.min(cw - x, Math.ceil(rect.w))
  const h = Math.min(ch - y, Math.ceil(rect.h))
  if (w < 2 || h < 2) return
  const cell = Math.max(16, block)
  const img = ctx.getImageData(x, y, w, h)
  const data = img.data
  for (let by = 0; by < h; by += cell) {
    for (let bx = 0; bx < w; bx += cell) {
      const bw = Math.min(cell, w - bx)
      const bh = Math.min(cell, h - by)
      let r = 0, g = 0, b = 0, n = 0
      for (let py = by; py < by + bh; py++) {
        for (let px = bx; px < bx + bw; px++) {
          const i = (py * w + px) * 4
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
        }
      }
      const ar = Math.round(r / n), ag = Math.round(g / n), ab = Math.round(b / n)
      for (let py = by; py < by + bh; py++) {
        for (let px = bx; px < bx + bw; px++) {
          const i = (py * w + px) * 4
          data[i] = ar; data[i + 1] = ag; data[i + 2] = ab; data[i + 3] = 255
        }
      }
    }
  }
  ctx.putImageData(img, x, y)
}

// ----- PNG iTXt packaging & SHA-256 (compatible with apps/extension/lib/evidence.js) -----

export const CAPTURE_KEYWORD = 'ObhijogHub-Capture'
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export function addTextChunk(png: Uint8Array, keyword: string, text: string): Uint8Array {
  if (!PNG_SIGNATURE.every((b, i) => png[i] === b)) throw new Error('Not a PNG file')
  const encoder = new TextEncoder()
  const keyBytes = encoder.encode(keyword)
  const textBytes = encoder.encode(text)
  const data = new Uint8Array(keyBytes.length + 5 + textBytes.length)
  data.set(keyBytes, 0)
  data.set(textBytes, keyBytes.length + 5)
  const type = encoder.encode('iTXt')
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  chunk.set(type, 4)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)))
  const iend = png.length - 12
  if (new TextDecoder().decode(png.subarray(iend + 4, iend + 8)) !== 'IEND') {
    throw new Error('PNG has no IEND chunk at the end')
  }
  const out = new Uint8Array(png.length + chunk.length)
  out.set(png.subarray(0, iend))
  out.set(chunk, iend)
  out.set(png.subarray(iend), iend + chunk.length)
  return out
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// Renders a clean high-contrast PNG when the victim captured pasted text / shared link without a screenshot.
export function renderTextCaptureCanvas(
  flagged: { sender: string; text: string; labels: string[] }[],
  context: { sender: string; text: string }[],
  meta: { pageUrl: string; capturedAt: string },
): HTMLCanvasElement {
  const width = 960
  const pad = 36
  const maxWidth = width - pad * 2
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = 1200
  const ctx = canvas.getContext('2d')!

  const wrap = (text: string, font: string): string[] => {
    ctx.font = font
    const words = text.split(/\s+/)
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      const test = line ? `${line} ${word}` : word
      if (ctx.measureText(test).width > maxWidth - 24 && line) {
        lines.push(line)
        line = word
      } else {
        line = test
      }
    }
    if (line) lines.push(line)
    return lines.length ? lines : ['']
  }

  type Block = { kind: 'head' | 'flagged' | 'context'; header: string; lines: string[]; footer?: string }
  const blocks: Block[] = []
  for (const m of flagged) {
    blocks.push({
      kind: 'flagged',
      header: m.sender || 'Flagged message',
      lines: wrap(m.text, '18px system-ui, sans-serif'),
      footer: m.labels.length ? `Suggested: ${m.labels.join(', ')}` : undefined,
    })
  }
  for (const c of context) {
    blocks.push({
      kind: 'context',
      header: c.sender || 'Context message',
      lines: wrap(c.text, '16px system-ui, sans-serif'),
    })
  }

  let height = 140
  for (const b of blocks) {
    height += 34 + b.lines.length * 26 + (b.footer ? 24 : 0) + 20
  }
  canvas.height = Math.max(420, Math.min(3600, height + 40))

  ctx.fillStyle = '#f6fbfa'
  ctx.fillRect(0, 0, width, canvas.height)
  ctx.fillStyle = '#083d43'
  ctx.fillRect(0, 0, width, 88)
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 24px system-ui, sans-serif'
  ctx.fillText('ObhijogHub · Approved Text Capture', pad, 38)
  ctx.font = '14px system-ui, sans-serif'
  ctx.fillStyle = '#c8f1ec'
  ctx.fillText(`Captured: ${meta.capturedAt}${meta.pageUrl ? ` · ${meta.pageUrl.slice(0, 80)}` : ''}`, pad, 66)

  let y = 114
  for (const b of blocks) {
    const boxH = 30 + b.lines.length * 26 + (b.footer ? 24 : 0) + 12
    ctx.fillStyle = b.kind === 'flagged' ? '#fff4f2' : '#ffffff'
    ctx.strokeStyle = b.kind === 'flagged' ? '#c83a2b' : '#c9d9d7'
    ctx.lineWidth = b.kind === 'flagged' ? 2 : 1
    ctx.fillRect(pad, y, maxWidth, boxH)
    ctx.strokeRect(pad, y, maxWidth, boxH)
    ctx.fillStyle = b.kind === 'flagged' ? '#8f1f14' : '#315457'
    ctx.font = 'bold 14px system-ui, sans-serif'
    ctx.fillText(b.header, pad + 14, y + 22)
    ctx.fillStyle = '#102427'
    ctx.font = b.kind === 'flagged' ? '18px system-ui, sans-serif' : '16px system-ui, sans-serif'
    let ly = y + 48
    for (const l of b.lines) {
      ctx.fillText(l, pad + 14, ly)
      ly += 26
    }
    if (b.footer) {
      ctx.fillStyle = '#5a6d70'
      ctx.font = '13px system-ui, sans-serif'
      ctx.fillText(b.footer, pad + 14, ly)
    }
    y += boxH + 14
  }
  return canvas
}

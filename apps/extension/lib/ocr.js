// Bangla and English OCR that runs inside the extension. The engine, its WebAssembly core
// and the language data are all bundled in vendor/tesseract, so no file is fetched from
// the internet (the extension's content security policy blocks that anyway).
/* global Tesseract */

let workerPromise = null

function getWorker() {
  if (!workerPromise) {
    const base = chrome.runtime.getURL('vendor/tesseract/')
    workerPromise = Tesseract.createWorker(['ben', 'eng'], 1, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'core',
      langPath: base + 'lang',
      workerBlobURL: false,
      gzip: false,
      cacheMethod: 'none',
    }).catch(error => { workerPromise = null; throw error })
  }
  return workerPromise
}

// Loads the engine in the background so the first real OCR is faster.
export function warmUp() { getWorker().catch(() => {}) }

// Reads text from a region of the screenshot. Small screen text is enlarged first,
// because Tesseract is trained on text that is larger than most web fonts.
export async function readText(source, region = null, { singleBlock = false } = {}) {
  const box = region || { x: 0, y: 0, w: source.width, h: source.height }
  const scale = Math.max(1, Math.min(3, 2400 / Math.max(box.w, 1), 2))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(box.w * scale)
  canvas.height = Math.round(box.h * scale)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height)
  const worker = await getWorker()
  await worker.setParameters({ tessedit_pageseg_mode: singleBlock ? '6' : '3', preserve_interword_spaces: '1' })
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true })
  const lines = (data.blocks || [])
    .flatMap(block => block.paragraphs || [])
    .flatMap(paragraph => paragraph.lines || [])
    .map(line => ({
      text: (line.text || '').replace(/\s+/g, ' ').trim(),
      confidence: line.confidence ?? 0,
      x0: line.bbox.x0, y0: line.bbox.y0, x1: line.bbox.x1, y1: line.bbox.y1,
    }))
    .filter(line => line.text.length >= 2)
    .sort((a, b) => a.y0 - b.y0)
  return groupLines(lines).map(group => ({
    text: group.map(line => line.text).join(' '),
    confidence: Math.round(group.reduce((sum, line) => sum + line.confidence, 0) / group.length),
    rect: {
      x: box.x + Math.min(...group.map(l => l.x0)) / scale,
      y: box.y + Math.min(...group.map(l => l.y0)) / scale,
      w: (Math.max(...group.map(l => l.x1)) - Math.min(...group.map(l => l.x0))) / scale,
      h: (Math.max(...group.map(l => l.y1)) - Math.min(...group.map(l => l.y0))) / scale,
    },
  })).filter(p => p.confidence >= 30)
}

// Tesseract's paragraphs often join separate chat messages, which would mix up who said what.
// Lines are kept together only when they sit close below each other and start at the same place.
export function groupLines(lines) {
  const groups = []
  for (const line of lines) {
    const last = groups.at(-1)?.at(-1)
    const height = last ? Math.max(last.y1 - last.y0, line.y1 - line.y0) : 0
    if (last && line.y0 - last.y1 < height * 0.6 && Math.abs(line.x0 - last.x0) < height * 1.5) groups.at(-1).push(line)
    else groups.push([line])
  }
  return groups
}

// On-device face finder for the blur tool: Google's BlazeFace short-range model (Apache-2.0),
// run by the small engine below. It needs no WebAssembly or other runtime: the model uses only
// 8 basic operations. Faces it finds are only suggestions; the victim decides what to blur.

// ----- tensors and operations (NCHW, float32) ------------------------------------------------

const size = shape => shape.reduce((a, b) => a * b, 1)
const tensor = (shape, data = new Float32Array(size(shape))) => ({ shape, data })

function conv(x, w, b, attrs) {
  const [, C, H, W] = x.shape
  const [O, Cg, kh, kw] = w.shape
  const group = attrs.group || 1
  const [sh, sw] = attrs.strides || [1, 1]
  const [pt, pl, pb, pr] = attrs.pads || [0, 0, 0, 0]
  const OH = Math.floor((H + pt + pb - kh) / sh) + 1
  const OW = Math.floor((W + pl + pr - kw) / sw) + 1
  const out = tensor([1, O, OH, OW])
  const xd = x.data, wd = w.data, od = out.data
  const plane = OH * OW, inPlane = H * W
  const perGroup = O / group
  if (kh === 1 && kw === 1 && sh === 1 && sw === 1 && group === 1 && !pt && !pl) {
    // Pointwise: out[o] = b[o] + sum_c w[o, c] * x[c], four input channels per pass.
    for (let o = 0; o < O; o++) {
      const base = o * plane, wo = o * C
      od.fill(b ? b.data[o] : 0, base, base + plane)
      let c = 0
      for (; c + 3 < C; c += 4) {
        const k0 = wd[wo + c], k1 = wd[wo + c + 1], k2 = wd[wo + c + 2], k3 = wd[wo + c + 3]
        const x0 = c * plane, x1 = x0 + plane, x2 = x1 + plane, x3 = x2 + plane
        for (let p = 0; p < plane; p++) od[base + p] += k0 * xd[x0 + p] + k1 * xd[x1 + p] + k2 * xd[x2 + p] + k3 * xd[x3 + p]
      }
      for (; c < C; c++) {
        const k = wd[wo + c], xb = c * plane
        for (let p = 0; p < plane; p++) od[base + p] += k * xd[xb + p]
      }
    }
    return out
  }
  // Any other convolution: add each kernel tap over the whole output range it can reach,
  // so the inner loop has no edge checks.
  for (let o = 0; o < O; o++) {
    const base = o * plane
    od.fill(b ? b.data[o] : 0, base, base + plane)
    const g = Math.floor(o / perGroup)
    for (let cg = 0; cg < Cg; cg++) {
      const xb = (g * Cg + cg) * inPlane
      for (let ky = 0; ky < kh; ky++) {
        const oy0 = Math.max(0, Math.ceil((pt - ky) / sh)), oy1 = Math.min(OH, Math.floor((H - 1 + pt - ky) / sh) + 1)
        for (let kx = 0; kx < kw; kx++) {
          const k = wd[((o * Cg + cg) * kh + ky) * kw + kx]
          if (k === 0) continue
          const ox0 = Math.max(0, Math.ceil((pl - kx) / sw)), ox1 = Math.min(OW, Math.floor((W - 1 + pl - kx) / sw) + 1)
          for (let oy = oy0; oy < oy1; oy++) {
            const row = xb + (oy * sh - pt + ky) * W - pl + kx, orow = base + oy * OW
            if (sw === 1) for (let ox = ox0; ox < ox1; ox++) od[orow + ox] += k * xd[row + ox]
            else for (let ox = ox0; ox < ox1; ox++) od[orow + ox] += k * xd[row + ox * sw]
          }
        }
      }
    }
  }
  return out
}

function maxPool(x, attrs) {
  const [, C, H, W] = x.shape
  const [kh, kw] = attrs.kernel_shape
  const [sh, sw] = attrs.strides || attrs.kernel_shape
  const OH = Math.floor((H - kh) / sh) + 1, OW = Math.floor((W - kw) / sw) + 1
  const out = tensor([1, C, OH, OW])
  for (let c = 0; c < C; c++) for (let oy = 0; oy < OH; oy++) for (let ox = 0; ox < OW; ox++) {
    let m = -Infinity
    for (let ky = 0; ky < kh; ky++) for (let kx = 0; kx < kw; kx++) m = Math.max(m, x.data[(c * H + oy * sh + ky) * W + ox * sw + kx])
    out.data[(c * OH + oy) * OW + ox] = m
  }
  return out
}

function pad(x, pads) {
  const n = x.shape.length
  if (n === 4 && pads.every((p, i) => p === 0 || i === 1 || i === 5)) {
    // Only extra (zero) channels before or after: copy the existing channels in one block.
    const shape = [x.shape[0], x.shape[1] + pads[1] + pads[5], x.shape[2], x.shape[3]]
    const out = tensor(shape)
    out.data.set(x.data, pads[1] * x.shape[2] * x.shape[3])
    return out
  }
  const shape = x.shape.map((d, i) => d + pads[i] + pads[i + n])
  const out = tensor(shape)
  const strides = s => s.map((_, i) => size(s.slice(i + 1)))
  const si = strides(x.shape), so = strides(shape)
  for (let i = 0; i < x.data.length; i++) {
    let rest = i, j = 0
    for (let d = 0; d < n; d++) { const q = Math.floor(rest / si[d]); rest -= q * si[d]; j += (q + pads[d]) * so[d] }
    out.data[j] = x.data[i]
  }
  return out
}

function transpose(x, perm) {
  const shape = perm.map(p => x.shape[p])
  const key = perm.join('')
  if (x.shape.length === 4 && x.shape[0] === 1 && (key === '0312' || key === '0231')) {
    // NHWC -> NCHW or back.
    const out = tensor(shape)
    const [, A, B, C] = x.shape
    if (key === '0312') { for (let a = 0; a < A; a++) for (let b = 0; b < B; b++) for (let c = 0; c < C; c++) out.data[(c * A + a) * B + b] = x.data[(a * B + b) * C + c] }
    else { for (let a = 0; a < A; a++) for (let b = 0; b < B; b++) for (let c = 0; c < C; c++) out.data[(b * C + c) * A + a] = x.data[(a * B + b) * C + c] }
    return out
  }
  const out = tensor(shape)
  const n = shape.length
  const si = x.shape.map((_, i) => size(x.shape.slice(i + 1)))
  const so = shape.map((_, i) => size(shape.slice(i + 1)))
  for (let j = 0; j < out.data.length; j++) {
    let rest = j, i = 0
    for (let d = 0; d < n; d++) { const q = Math.floor(rest / so[d]); rest -= q * so[d]; i += q * si[perm[d]] }
    out.data[j] = x.data[i]
  }
  return out
}

function reshape(x, target) {
  const shape = target.map((d, i) => (d === 0 ? x.shape[i] : d))
  const known = shape.filter(d => d !== -1).reduce((a, b) => a * b, 1)
  return { shape: shape.map(d => (d === -1 ? x.data.length / known : d)), data: x.data }
}

function concat(xs, axis) {
  const shape = [...xs[0].shape]
  shape[axis] = xs.reduce((s, x) => s + x.shape[axis], 0)
  const out = tensor(shape)
  const outer = size(shape.slice(0, axis))
  let offset = 0
  for (const x of xs) {
    const chunk = size(x.shape.slice(axis))
    const outChunk = size(shape.slice(axis))
    for (let o = 0; o < outer; o++) out.data.set(x.data.subarray(o * chunk, (o + 1) * chunk), o * outChunk + offset)
    offset += chunk
  }
  return out
}

function add(a, b) {
  if (a.data.length !== b.data.length) throw new Error('face model: unexpected broadcast')
  const out = tensor(a.shape)
  for (let i = 0; i < out.data.length; i++) out.data[i] = a.data[i] + b.data[i]
  return out
}

function relu(x) {
  const out = tensor(x.shape)
  for (let i = 0; i < out.data.length; i++) out.data[i] = x.data[i] > 0 ? x.data[i] : 0
  return out
}

// ----- the model --------------------------------------------------------------------------

export function createFaceModel(graph, buffer) {
  const weights = {}
  for (const [name, w] of Object.entries(graph.weights)) {
    weights[name] = w.values ? { shape: w.shape, values: w.values } : tensor(w.shape, new Float32Array(buffer, w.offset, w.length))
  }
  const run = input => {
    const env = { [graph.input]: input }
    const get = name => env[name] || weights[name]
    for (const node of graph.nodes) {
      const [a, b, c] = node.inputs.map(get)
      let out
      switch (node.op) {
        case 'Conv': out = conv(a, b, c, node.attrs); break
        case 'Relu': out = relu(a); break
        case 'Add': out = add(a, b); break
        case 'Pad': out = pad(a, b.values); break
        case 'MaxPool': out = maxPool(a, node.attrs); break
        case 'Transpose': out = transpose(a, node.attrs.perm); break
        case 'Reshape': out = reshape(a, b.values); break
        case 'Concat': out = concat(node.inputs.map(get), node.attrs.axis); break
        default: throw new Error('face model: unsupported operation ' + node.op)
      }
      env[node.outputs[0]] = out
    }
    return { regressors: env.regressors, scores: env.classificators }
  }
  return { run }
}

// 896 anchors: a 16 × 16 grid with 2 per cell, then an 8 × 8 grid with 6 per cell (MediaPipe's
// short-range settings, fixed anchor size).
export const ANCHORS = (() => {
  const list = []
  for (const [grid, per] of [[16, 2], [8, 6]]) {
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) for (let k = 0; k < per; k++) list.push([(x + 0.5) / grid, (y + 0.5) / grid])
  }
  return list
})()

// Turns model output into boxes in the 0–1 space of the 128 × 128 input.
export function decode({ regressors, scores }, threshold) {
  const found = []
  for (let i = 0; i < ANCHORS.length; i++) {
    const raw = Math.max(-100, Math.min(100, scores.data[i]))
    const score = 1 / (1 + Math.exp(-raw))
    if (score < threshold) continue
    const r = regressors.data.subarray(i * 16, i * 16 + 4)
    const cx = r[0] / 128 + ANCHORS[i][0], cy = r[1] / 128 + ANCHORS[i][1]
    const w = r[2] / 128, h = r[3] / 128
    found.push({ x: cx - w / 2, y: cy - h / 2, w, h, score })
  }
  return found
}

const iou = (a, b) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = x * y
  return inter / (a.w * a.h + b.w * b.h - inter || 1)
}

export function suppress(boxes, threshold = 0.3) {
  const kept = []
  for (const box of [...boxes].sort((a, b) => b.score - a.score)) {
    // A box mostly inside a stronger one (the same face seen in two tiles) is dropped too.
    const inside = k => { const x = Math.max(0, Math.min(k.x + k.w, box.x + box.w) - Math.max(k.x, box.x)); const y = Math.max(0, Math.min(k.y + k.h, box.y + box.h) - Math.max(k.y, box.y)); return x * y > 0.6 * box.w * box.h }
    if (!kept.some(k => iou(k, box) > threshold || inside(k))) kept.push(box)
  }
  return kept
}

// Pixels (RGBA, 128 × 128) to the model's input: RGB scaled to -1…1, laid out 1 × 128 × 128 × 3.
export function toInput(rgba) {
  const input = tensor([1, 128, 128, 3])
  for (let p = 0, q = 0; p < 128 * 128; p++, q += 4) {
    input.data[p * 3] = rgba[q] / 127.5 - 1
    input.data[p * 3 + 1] = rgba[q + 1] / 127.5 - 1
    input.data[p * 3 + 2] = rgba[q + 2] / 127.5 - 1
  }
  return input
}

// The short-range model expects a face to fill a good part of its input, so a screenshot is read in
// overlapping square tiles at three sizes. Faces smaller than about 40 px on a 900 px-high
// screenshot are missed; those are usually profile pictures, which are hidden separately.
export function tilesFor(width, height, sizes = [256, 512, 1024]) {
  const tiles = []
  const short = Math.min(width, height)
  for (const s of sizes) {
    const t = Math.min(s, short)
    const step = Math.round(t * 0.65)
    const xs = [], ys = []
    for (let x = 0; ; x += step) { xs.push(Math.min(x, width - t)); if (x + t >= width) break }
    for (let y = 0; ; y += step) { ys.push(Math.min(y, height - t)); if (y + t >= height) break }
    for (const y of ys) for (const x of xs) tiles.push({ x, y, size: t })
    if (t === short) break
  }
  return tiles
}

// Reads the model from the extension's own files (never from the network).
export async function loadFaceFiles() {
  const [graph, buffer] = await Promise.all([
    fetch(chrome.runtime.getURL('data/face/blazeface.json')).then(r => r.json()),
    fetch(chrome.runtime.getURL('data/face/blazeface.bin')).then(r => r.arrayBuffer()),
  ])
  return { graph, buffer }
}

// Runs the search in a background worker, so the review screen stays responsive meanwhile.
export async function findFacesInWorker(image, width, height) {
  const [{ graph, buffer }, bitmap] = await Promise.all([loadFaceFiles(), createImageBitmap(image)])
  const worker = new Worker(new URL('./face-worker.js', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = event => (event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.faces))
      worker.onerror = event => reject(new Error(event.message || 'face worker failed'))
      worker.postMessage({ graph, buffer, bitmap, width, height }, [buffer, bitmap])
    })
  } finally {
    worker.terminate()
  }
}

// Finds faces in an image (anything drawImage accepts). Returns boxes in image pixels, a little
// larger than the face itself.
export function findFaces(model, image, width, height, { threshold = 0.6 } = {}) {
  const canvas = new OffscreenCanvas(128, 128)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const boxes = []
  // High-density screens give large screenshots; tile a copy at most 900 px on its short side so the
  // work stays about the same (≈55 tiles) on every screen.
  const k = Math.min(1, 900 / Math.min(width, height))
  for (const t of tilesFor(Math.round(width * k), Math.round(height * k))) {
    const tile = { x: t.x / k, y: t.y / k, size: t.size / k }
    ctx.drawImage(image, tile.x, tile.y, tile.size, tile.size, 0, 0, 128, 128)
    const found = decode(model.run(toInput(ctx.getImageData(0, 0, 128, 128).data)), threshold)
    for (const f of found) {
      // Ignore boxes cut by the tile edge; a neighbouring tile sees the whole face.
      if (f.x < -0.05 || f.y < -0.05 || f.x + f.w > 1.05 || f.y + f.h > 1.05) continue
      boxes.push({ x: tile.x + f.x * tile.size, y: tile.y + f.y * tile.size, w: f.w * tile.size, h: f.h * tile.size, score: f.score })
    }
  }
  return suppress(boxes).map(b => {
    const grow = 0.25
    const x = Math.max(0, b.x - b.w * grow), y = Math.max(0, b.y - b.h * grow * 1.4)
    return { x, y, w: Math.min(width - x, b.w * (1 + 2 * grow)), h: Math.min(height - y, b.h * (1 + 2.4 * grow)), score: b.score }
  })
}

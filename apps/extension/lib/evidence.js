// Pure helpers for building the approved evidence package. No browser APIs, so Node tests can run them.

// Picks the messages around each flagged one as context: half before, half after,
// borrowing from the other side when one side runs out.
export function contextFor(order, flagged, count) {
  const wanted = Math.max(3, Math.min(5, Number(count) || 4))
  const chosen = new Set()
  const flaggedSet = new Set(flagged)
  for (const id of flagged) {
    const at = order.indexOf(id)
    if (at < 0) continue
    let before = Math.ceil(wanted / 2)
    let after = wanted - before
    const available = { before: at, after: order.length - at - 1 }
    if (available.before < before) { after += before - available.before; before = available.before }
    if (available.after < after) { before = Math.min(available.before, before + after - available.after); after = available.after }
    for (let i = at - before; i <= at + after; i++) {
      if (i !== at && i >= 0 && i < order.length && !flaggedSet.has(order[i])) chosen.add(order[i])
    }
  }
  return order.filter(id => chosen.has(id))
}

export function isProfileLink(href, pageUrl) {
  try {
    const url = new URL(href, pageUrl)
    if (!/^https?:$/.test(url.protocol)) return false
    const path = url.pathname.toLowerCase()
    if (/\/(hashtag|photo|photos|video|videos|watch|posts|status|groups|events|search|share|sharer|l\.php|login|help|policies|settings|notifications|messages\/t)\b/.test(path) && !/profile\.php/.test(path)) return false
    if (path === '/' || path === '') return false
    return true
  } catch { return false }
}

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes) {
  let crc = 0xffffffff
  for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
export const CAPTURE_KEYWORD = 'ObhijogHub-Capture'

// Adds an uncompressed UTF-8 text chunk (iTXt) before IEND, so the confirmed text and
// page details are sealed inside the same file, and hashed together with the picture.
export function addTextChunk(png, keyword, text) {
  if (!PNG_SIGNATURE.every((b, i) => png[i] === b)) throw new Error('Not a PNG file')
  const encoder = new TextEncoder()
  const data = new Uint8Array([...encoder.encode(keyword), 0, 0, 0, 0, 0, ...encoder.encode(text)])
  const type = encoder.encode('iTXt')
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  chunk.set(type, 4)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)))
  const iend = png.length - 12
  if (new TextDecoder().decode(png.subarray(iend + 4, iend + 8)) !== 'IEND') throw new Error('PNG has no IEND chunk at the end')
  const out = new Uint8Array(png.length + chunk.length)
  out.set(png.subarray(0, iend))
  out.set(chunk, iend)
  out.set(png.subarray(iend), iend + chunk.length)
  return out
}

export function readTextChunk(png, keyword) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const decoder = new TextDecoder()
  for (let at = 8; at + 12 <= png.length;) {
    const length = view.getUint32(at)
    const type = decoder.decode(png.subarray(at + 4, at + 8))
    if (type === 'iTXt') {
      const data = png.subarray(at + 8, at + 8 + length)
      const end = data.indexOf(0)
      if (decoder.decode(data.subarray(0, end)) === keyword) {
        let rest = end + 3 // null, compression flag, compression method
        rest = data.indexOf(0, rest) + 1 // language tag
        rest = data.indexOf(0, rest) + 1 // translated keyword
        return decoder.decode(data.subarray(rest))
      }
    }
    if (type === 'IEND') break
    at += 12 + length
  }
  return null
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export const PRODUCTION_ORIGIN = 'https://web-sigma-six-yaayevjq50.vercel.app'
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):[0-9]{2,5}$/

export function normaliseTarget(value) {
  try {
    const origin = new URL(String(value).trim()).origin
    return origin === PRODUCTION_ORIGIN || LOCAL_ORIGIN.test(origin) ? origin : null
  } catch { return null }
}

export const TRANSFER_TTL_MS = 10 * 60 * 1000
export const TRANSFER_ID = /^[A-Za-z0-9_-]{43}$/

// A transfer can be claimed once, before it expires, only by the web-app tab the
// extension opened for it, and only from the web-app origin the victim chose.
export function checkClaim(record, message, sender, now) {
  if (!message || message.type !== 'obhijoghub.claim' || !TRANSFER_ID.test(String(message.id || ''))) return 'bad_request'
  if (!record) return 'not_found'
  if (now > record.expires_at) return 'expired'
  if (!sender || sender.origin !== record.target_origin) return 'wrong_origin'
  if (!sender.tab || sender.tab.id !== record.tab_id) return 'wrong_tab'
  return null
}

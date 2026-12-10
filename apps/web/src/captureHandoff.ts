// Receives an approved capture from the ObhijogHub browser extension.
// The extension opens this page with a one-time transfer id in the URL fragment (which
// browsers never send to a server). This page asks the extension for the capture over
// Chrome's extension messaging; the extension hands it over once, only to the tab it
// opened, and only for the web-app address the victim chose. Nothing is uploaded until
// the victim approves it again here.

export const EXTENSION_IDS = String(import.meta.env.VITE_EXTENSION_IDS || 'immjbfaeopgenoeipakjccnnjngaolnp')
  .split(',').map(id => id.trim()).filter(id => /^[a-p]{32}$/.test(id))
export const CAPTURE_KEYWORD = 'ObhijogHub-Capture'
const TRANSFER_ID = /^[A-Za-z0-9_-]{43}$/

export type CaptureLabel = { label: string; confidence: number | null; level: 'likely' | 'possible' | null; by: 'device' | 'victim' }
export type CaptureMessage = { position: number; text: string; sender: string | null; sender_hidden?: number | null; source: string; labels?: CaptureLabel[] }
export type CaptureDetails = {
  schema: string; page_url: string; page_title: string; captured_at: string; text_source: string
  capture_mode?: 'area' | 'tab'
  messages: CaptureMessage[]; context: CaptureMessage[]; blurred_areas: number; bystanders_hidden?: number; bystander_areas_blurred?: number
  detector: { name: string; version: string; note: string }; ocr: string | null; extension_version: string
}
export type Claimed = { bytes: Uint8Array; sha256: string; details: CaptureDetails | null }

type Runtime = { sendMessage: (id: string, message: unknown, callback: (response: unknown) => void) => void; lastError?: { message?: string } }
const runtime = () => (globalThis as unknown as { chrome?: { runtime?: Runtime } }).chrome?.runtime

let taken: string | null | undefined

// Read once per page load: React runs effects twice in development, and the id is removed from the address below.
export function takeTransferId(): string | null {
  if (taken !== undefined) return taken
  const match = /^#capture=([A-Za-z0-9_-]{43})$/.exec(window.location.hash)
  // Remove the id at once so it does not stay in history or get copied with the address.
  if (window.location.hash.startsWith('#capture')) window.history.replaceState(null, '', '#capture')
  taken = match ? match[1] : null
  return taken
}

export async function sha256Hex(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export function readCaptureDetails(png: Uint8Array): CaptureDetails | null {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const decoder = new TextDecoder()
  for (let at = 8; at + 12 <= png.length;) {
    const length = view.getUint32(at)
    const type = decoder.decode(png.subarray(at + 4, at + 8))
    if (type === 'iTXt') {
      const data = png.subarray(at + 8, at + 8 + length)
      const end = data.indexOf(0)
      if (decoder.decode(data.subarray(0, end)) === CAPTURE_KEYWORD) {
        let rest = data.indexOf(0, end + 3) + 1
        rest = data.indexOf(0, rest) + 1
        try { return JSON.parse(decoder.decode(data.subarray(rest))) as CaptureDetails } catch { return null }
      }
    }
    if (type === 'IEND') break
    at += 12 + length
  }
  return null
}

function ask(extensionId: string, id: string): Promise<{ ok: boolean; error?: string; png_base64?: string; sha256?: string } | null> {
  return new Promise(resolve => {
    const api = runtime()
    if (!api) return resolve(null)
    try {
      api.sendMessage(extensionId, { type: 'obhijoghub.claim', id }, response => {
        // lastError means no installed extension with this id is allowed to talk to this page.
        resolve(api.lastError ? null : response as { ok: boolean })
      })
    } catch { resolve(null) }
  })
}

const pending = new Map<string, Promise<Claimed>>()

// React may run the effect twice in development; the transfer can be claimed only once, so share the promise.
export function claimCapture(id: string): Promise<Claimed> {
  if (!TRANSFER_ID.test(id)) return Promise.reject(new Error('bad_request'))
  if (!pending.has(id)) pending.set(id, (async () => {
    for (const extensionId of EXTENSION_IDS) {
      const response = await ask(extensionId, id)
      if (!response) continue
      if (!response.ok || !response.png_base64 || !response.sha256) throw new Error(response.error || 'failed')
      const binary = atob(response.png_base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      if (await sha256Hex(bytes) !== response.sha256) throw new Error('hash_mismatch')
      return { bytes, sha256: response.sha256, details: readCaptureDetails(bytes) }
    }
    throw new Error('no_extension')
  })())
  return pending.get(id)!
}

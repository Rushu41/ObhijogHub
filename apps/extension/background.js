// Service worker. It does nothing on its own: every action starts from the user's click
// (the popup) or from the review page the user is working in. It never reads tabs in the
// background and has no host permissions.
import { readVisiblePage } from './lib/page-reader.js'
import { checkClaim, normaliseTarget, sha256Hex, TRANSFER_ID, TRANSFER_TTL_MS } from './lib/evidence.js'

const session = chrome.storage.session
const EXTENSION_ORIGIN = new URL(chrome.runtime.getURL('/')).origin

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64ToBytes(value) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function removeExpired() {
  const all = await session.get(null)
  const now = Date.now()
  const stale = Object.entries(all).filter(([key, value]) => key.startsWith('transfer:') && value.expires_at < now).map(([key]) => key)
  if (stale.length) await session.remove(stale)
}

// Called only after the user clicks the toolbar button (or its keyboard shortcut),
// which is what grants activeTab for this one tab.
export async function captureTab(tabId) {
  const tab = await chrome.tabs.get(tabId)
  let screenshot = null
  // The browser sometimes cannot read the frame back while it is still painting; try again shortly.
  for (let attempt = 1; !screenshot; attempt++) {
    try {
      screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
    } catch (error) {
      if (attempt >= 3 || !/readback|busy|exceeds/i.test(String(error?.message))) throw error
      await new Promise(resolve => setTimeout(resolve, 400 * attempt))
    }
  }
  let page = null
  let readError = null
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: readVisiblePage })
    page = result?.result || null
  } catch (error) {
    // Browser pages, the Web Store and some viewers cannot be read; the review page falls back to OCR.
    readError = String(error?.message || error).slice(0, 200)
  }
  const id = randomId()
  const record = {
    id,
    captured_at: new Date().toISOString(),
    url: page?.url || tab.url || '',
    title: page?.title || tab.title || '',
    page,
    read_error: readError,
    screenshot,
  }
  try {
    await session.set({ ['capture:' + id]: record })
  } catch {
    // Session storage holds 10 MB. Very large screens can exceed it as PNG, so keep a high-quality JPEG instead.
    try {
      record.screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 92 })
      await session.set({ ['capture:' + id]: record })
    } catch {
      throw new Error('capture_too_large')
    }
  }
  const review = await chrome.tabs.create({ url: chrome.runtime.getURL('review.html#' + id), index: tab.index + 1 })
  await session.set({ ['review-tab:' + review.id]: id })
  return { ok: true, id }
}
// Lets the automated browser test start a capture without clicking the toolbar, which
// automation cannot do. It grants nothing: the call still needs activeTab for that tab.
globalThis.captureTab = captureTab

async function createTransfer({ png_base64, sha256, target }) {
  const origin = normaliseTarget(target)
  if (!origin) return { ok: false, error: 'bad_target' }
  const bytes = base64ToBytes(png_base64)
  if (await sha256Hex(bytes) !== sha256) return { ok: false, error: 'hash_mismatch' }
  await removeExpired()
  const id = randomId()
  const key = 'transfer:' + id
  const record = { id, target_origin: origin, tab_id: null, expires_at: Date.now() + TRANSFER_TTL_MS, png_base64, sha256 }
  try {
    await session.set({ [key]: record })
  } catch {
    return { ok: false, error: 'too_large' }
  }
  // The id travels in the URL fragment, which browsers never send to the server.
  const tab = await chrome.tabs.create({ url: `${origin}/#capture=${id}` })
  await session.set({ [key]: { ...record, tab_id: tab.id } })
  return { ok: true }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(EXTENSION_ORIGIN)) return false
  const run = message?.type === 'capture' ? captureTab(message.tabId)
    : message?.type === 'handoff' ? createTransfer(message)
    : null
  if (!run) return false
  run.then(sendResponse, error => sendResponse({ ok: false, error: String(error?.message || error) }))
  return true
})

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  (async () => {
    const id = String(message?.id || '')
    if (!TRANSFER_ID.test(id)) return { ok: false, error: 'bad_request' }
    const key = 'transfer:' + id
    let record = (await session.get(key))[key]
    // The web app can ask before the extension has stored which tab it opened.
    for (let i = 0; record && record.tab_id === null && i < 30; i++) {
      await new Promise(resolve => setTimeout(resolve, 100))
      record = (await session.get(key))[key]
    }
    const error = checkClaim(record, message, sender, Date.now())
    if (error) {
      if (error === 'expired') await session.remove(key)
      return { ok: false, error }
    }
    await session.remove(key)
    return { ok: true, png_base64: record.png_base64, sha256: record.sha256, extension_version: chrome.runtime.getManifest().version }
  })().then(sendResponse, () => sendResponse({ ok: false, error: 'failed' }))
  return true
})

chrome.tabs.onRemoved.addListener(async tabId => {
  const key = 'review-tab:' + tabId
  const id = (await session.get(key))[key]
  if (id) await session.remove([key, 'capture:' + id])
})

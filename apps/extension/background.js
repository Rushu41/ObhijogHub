// Service worker. It does nothing on its own: every action starts from the user's click
// (the popup) or from the review page the user is working in. It never reads tabs in the
// background and has no host permissions.
import { readVisiblePage } from './lib/page-reader.js'
import { selectRegion } from './lib/select-region.js'
import { checkClaim, normaliseTarget, sha256Hex, TRANSFER_ID, TRANSFER_TTL_MS } from './lib/evidence.js'

const session = chrome.storage.session
const EXTENSION_ORIGIN = new URL(chrome.runtime.getURL('/')).origin
const capturingTabs = new Set()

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

async function cropScreenshot(dataUrl, region, type = 'image/png') {
  const image = await createImageBitmap(new Blob([base64ToBytes(dataUrl.split(',')[1])], { type: 'image/png' }))
  try {
    const x = Math.ceil(region.left * image.width)
    const y = Math.ceil(region.top * image.height)
    const width = Math.floor(region.right * image.width) - x
    const height = Math.floor(region.bottom * image.height) - y
    if (width <= 0 || height <= 0) throw new Error('empty_capture_area')
    const canvas = new OffscreenCanvas(width, height)
    canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, width, height)
    const blob = await canvas.convertToBlob({ type, quality: 0.92 })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += 0x4000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x4000))
    }
    return 'data:' + blob.type + ';base64,' + btoa(binary)
  } finally {
    image.close()
  }
}

async function removeExpired() {
  const all = await session.get(null)
  const now = Date.now()
  const stale = Object.entries(all).filter(([key, value]) => key.startsWith('transfer:') && value.expires_at < now).map(([key]) => key)
  if (stale.length) await session.remove(stale)
}

// Called only after the user clicks the toolbar button (or its keyboard shortcut),
// which is what grants activeTab for this one tab.
export async function captureTab(tabId, area) {
  const tab = await chrome.tabs.get(tabId)
  if (capturingTabs.has(tabId)) throw new Error('capture_in_progress')
  capturingTabs.add(tabId)
  let changed = false
  const onActivated = info => { if (info.windowId === tab.windowId && info.tabId !== tabId) changed = true }
  const onUpdated = (id, update) => { if (id === tabId && (update.url || update.status === 'loading')) changed = true }
  async function checkTab() {
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
    if (changed || active?.id !== tabId || active.url !== tab.url) throw new Error('active_tab_changed')
  }
  chrome.tabs.onActivated.addListener(onActivated)
  chrome.tabs.onUpdated.addListener(onUpdated)
  try {
    await checkTab()
    let region = null
    if (area) {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId }, func: selectRegion, args: [area.instructions, area.cancelLabel],
      })
      if (!result?.result) return { ok: true, canceled: true }
      region = result.result
    }
    let screenshot = null
    // Chrome sometimes cannot read the frame while it is still painting.
    for (let attempt = 1; !screenshot; attempt++) {
      await checkTab()
      try {
        screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
      } catch (error) {
        if (attempt >= 3 || !/readback|busy|exceeds/i.test(String(error?.message))) throw error
        await new Promise(resolve => setTimeout(resolve, 400 * attempt))
      }
    }
    const capturedAt = new Date().toISOString()
    await checkTab()
    let page = null
    let readError = null
    if (!region) {
      try {
        const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: readVisiblePage })
        page = result?.result || null
      } catch (error) {
        readError = String(error?.message || error).slice(0, 200)
      }
    }
    // For area capture, the review uses OCR on the selected pixels only.
    const id = randomId()
    const record = {
      id,
      captured_at: capturedAt,
      url: page?.url || tab.url || '',
      title: page?.title || tab.title || '',
      page,
      read_error: readError,
      cropped: Boolean(region),
      screenshot: region ? await cropScreenshot(screenshot, region) : screenshot,
    }
    const key = 'capture:' + id
    await checkTab()
    try {
      await session.set({ [key]: record })
    } catch {
      // Keep the existing JPEG fallback for large images, without expanding a chosen area.
      record.screenshot = region
        ? await cropScreenshot(screenshot, region, 'image/jpeg')
        : await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 92 })
      await checkTab()
      try {
        await session.set({ [key]: record })
      } catch {
        throw new Error('capture_too_large')
      }
    }
    const review = await chrome.tabs.create({ url: chrome.runtime.getURL('review.html#' + id), windowId: tab.windowId, index: tab.index + 1 })
    await session.set({ ['review-tab:' + review.id]: id })
    return { ok: true, id }
  } finally {
    capturingTabs.delete(tabId)
    chrome.tabs.onActivated.removeListener(onActivated)
    chrome.tabs.onUpdated.removeListener(onUpdated)
  }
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
  const run = message?.type === 'capture' ? captureTab(message.tabId, message.area)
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

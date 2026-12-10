import { applyStrings, currentLang, loadStrings, setLang, t } from './lib/i18n.js'

const status = document.getElementById('status')
const full = document.getElementById('capture')
const region = document.getElementById('capture-area')

await loadStrings()
applyStrings(document)
document.getElementById('lang').addEventListener('click', () => setLang(currentLang() === 'bn' ? 'en' : 'bn'))

async function capture(area) {
  full.disabled = region.disabled = true
  status.textContent = t(area ? 'selectArea' : 'capturing')
  try {
    // Opening this popup (click or shortcut) is what grants activeTab for the current tab only.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) throw new Error('no_tab')
    const result = await chrome.runtime.sendMessage({
      type: 'capture', tabId: tab.id,
      area: area ? { instructions: t('selectArea'), cancelLabel: t('cancelArea') } : undefined,
    })
    if (!result?.ok) throw new Error(result?.error || 'failed')
    if (result.canceled) status.textContent = ''
    else window.close()
  } catch (error) {
    const reason = String(error?.message || error)
    status.textContent = reason === 'capture_too_large' ? t('captureTooLarge')
      : reason === 'active_tab_changed' ? t('tabChanged')
      : reason === 'capture_in_progress' ? t('captureInProgress')
      : /cannot be scripted|chrome:\/\/|edge:\/\/|Cannot access|permission/i.test(reason) ? t('restrictedPage')
      : t('captureFailed', { reason })
  } finally {
    full.disabled = region.disabled = false
  }
}

full.addEventListener('click', () => void capture(false))
region.addEventListener('click', () => void capture(true))

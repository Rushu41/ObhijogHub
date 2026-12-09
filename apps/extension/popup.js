import { applyStrings, currentLang, loadStrings, setLang, t } from './lib/i18n.js'

const status = document.getElementById('status')
const button = document.getElementById('capture')

await loadStrings()
applyStrings(document)
document.getElementById('lang').addEventListener('click', () => setLang(currentLang() === 'bn' ? 'en' : 'bn'))

button.addEventListener('click', async () => {
  button.disabled = true
  status.textContent = t('capturing')
  try {
    // Opening this popup (click or shortcut) is what grants activeTab for the current tab only.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) throw new Error('no_tab')
    const result = await chrome.runtime.sendMessage({ type: 'capture', tabId: tab.id })
    if (!result?.ok) throw new Error(result?.error || 'failed')
    window.close()
  } catch (error) {
    const reason = String(error?.message || error)
    status.textContent = reason === 'capture_too_large' ? t('captureTooLarge')
      : /cannot be scripted|chrome:\/\/|edge:\/\/|Cannot access|permission/i.test(reason) ? t('restrictedPage')
      : t('captureFailed', { reason })
    button.disabled = false
  }
})

// Interface text lives in i18n/bn.json and i18n/en.json. Bangla is the default.
const strings = {}
let lang = 'bn'

export async function loadStrings() {
  const [bn, en, stored] = await Promise.all([
    fetch(chrome.runtime.getURL('i18n/bn.json')).then(r => r.json()),
    fetch(chrome.runtime.getURL('i18n/en.json')).then(r => r.json()),
    chrome.storage.local.get('lang'),
  ])
  strings.bn = bn
  strings.en = en
  lang = stored.lang === 'en' ? 'en' : 'bn'
  return lang
}

export const currentLang = () => lang

export async function setLang(next) {
  lang = next === 'en' ? 'en' : 'bn'
  await chrome.storage.local.set({ lang })
  applyStrings(document)
}

export function localDigits(value) {
  return lang === 'bn' ? String(value).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[d]) : String(value)
}

export function t(key, vars = {}) {
  const template = strings[lang]?.[key] ?? strings.en?.[key] ?? key
  return template.replace(/\{(\w+)\}/g, (_, name) => (name in vars ? (typeof vars[name] === 'number' ? localDigits(vars[name]) : String(vars[name])) : ''))
}

export function applyStrings(root) {
  document.documentElement.lang = lang
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n)
  for (const el of root.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel))
}

export function dhakaTime(iso) {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'medium',
  }).format(new Date(iso))
}

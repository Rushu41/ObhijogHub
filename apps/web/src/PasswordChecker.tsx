/**
 * Password Exposure Checker — k-anonymity via HIBP Pwned Passwords API.
 *
 * Privacy guarantees:
 *  - The password is never sent anywhere.
 *  - The full SHA-1 hash is never sent anywhere.
 *  - Only the first 5 hex characters of the SHA-1 are sent to HIBP.
 *  - The browser makes the HIBP request directly (HIBP supports CORS).
 *  - Suffix matching happens locally in the browser.
 *  - The password is cleared from state immediately after hashing.
 *  - Nothing is persisted: no localStorage, no sessionStorage, no cookie.
 *  - The OvijogHub backend never receives or logs the password or hash.
 */

import { useRef, useState } from 'react'
import { exposureText, type Lang } from './locales'
import PasswordInput from './PasswordInput'

const HIBP_URL = 'https://api.pwnedpasswords.com/range/'

/** SHA-1 of the UTF-8 encoding of `password`, returned as uppercase hex. */
export async function sha1Hex(password: string): Promise<string> {
  const encoded = new TextEncoder().encode(password)
  const buffer = await crypto.subtle.digest('SHA-1', encoded)
  return Array.from(new Uint8Array(buffer))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

/**
 * Query HIBP with the first 5 characters of the hash only.
 * Returns the count for the matching suffix, or 0 if not found.
 * Throws if the request fails or the response is malformed.
 */
export async function queryHibp(prefix: string, suffix: string): Promise<number> {
  const response = await fetch(`${HIBP_URL}${prefix}`, {
    headers: { 'Add-Padding': 'true' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`HIBP returned ${response.status}`)
  const text = await response.text()
  for (const line of text.split('\n')) {
    const [lineSuffix, countStr] = line.trim().split(':')
    if (!lineSuffix || !countStr) continue
    const count = parseInt(countStr, 10)
    if (isNaN(count) || count === 0) continue   // ignore padded zero-count entries
    if (lineSuffix.toUpperCase() === suffix.toUpperCase()) return count
  }
  return 0
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'found'; count: number }
  | { kind: 'notFound' }
  | { kind: 'error'; message: string }

export default function PasswordChecker({ lang }: { lang: Lang }) {
  const t = exposureText[lang]
  const [state, setState] = useState<CheckState>({ kind: 'idle' })
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleCheck() {
    const input = inputRef.current
    if (!input) return
    const password = input.value          // read exactly once, do not normalize/trim
    if (!password) return

    setState({ kind: 'checking' })

    let hash: string
    try {
      hash = await sha1Hex(password)
    } catch {
      input.value = ''
      setState({ kind: 'error', message: t.pwError })
      return
    }

    const prefix = hash.slice(0, 5)      // sent to HIBP
    const suffix = hash.slice(5)         // kept local only
    // @ts-expect-error intentional clear
    hash = null

    // Clear the input before the network request so the value is gone
    // from the DOM regardless of whether the request succeeds.
    input.value = ''

    try {
      const count = await queryHibp(prefix, suffix)
      setState(count > 0 ? { kind: 'found', count } : { kind: 'notFound' })
    } catch {
      setState({ kind: 'error', message: t.pwError })
    }
  }

  function handleClear() {
    if (inputRef.current) inputRef.current.value = ''
    setState({ kind: 'idle' })
  }

  return <section className="workspace-section" id="password-checker">
    <h2>{t.pwTitle}</h2>
    <p>{t.pwIntro}</p>
    <p className="hint">{t.pwPrivacy}</p>
    <div className="pw-checker-form">
      <label htmlFor="pw-check-input">{t.pwLabel}</label>
      <PasswordInput id="pw-check-input" ref={inputRef} autoComplete="off" maxLength={1000}
        showLabel={t.pwShow} hideLabel={t.pwHide} disabled={state.kind === 'checking'} />
      <div className="button-row" style={{ marginTop: '0.75rem' }}>
        <button type="button" className="primary" disabled={state.kind === 'checking'}
          onClick={() => void handleCheck()}>
          {state.kind === 'checking' ? t.pwChecking : t.pwCheck}
        </button>
        <button type="button" className="secondary" onClick={handleClear}
          disabled={state.kind === 'checking'}>{t.pwClear}</button>
      </div>
    </div>
    {state.kind === 'found' && <div className="workspace-section danger-zone pw-result" role="alert" aria-live="assertive">
      <strong>{t.pwFound(state.count)}</strong>
      <p>{t.pwFoundWarn}</p>
      <h3>{t.recommendations}</h3>
      <ul><li>{t.pwRec1}</li><li>{t.pwRec2}</li><li>{t.pwRec3}</li><li>{t.pwRec4}</li><li>{t.pwRec5}</li></ul>
    </div>}
    {state.kind === 'notFound' && <div className="workspace-section pw-result success-note" role="status" aria-live="polite">
      <p><strong>{t.pwNotFound}</strong></p>
      <p className="hint">{t.pwNotFoundNote}</p>
    </div>}
    {state.kind === 'error' && <div className="pw-result" role="alert" aria-live="assertive">
      <p className="error">{state.message}</p>
      <button type="button" className="text-button" onClick={() => setState({ kind: 'idle' })}>{t.pwRetry}</button>
    </div>}
    <p className="hint" style={{ marginTop: '1rem' }}>
      <a href="https://haveibeenpwned.com/Passwords" target="_blank" rel="noreferrer">{t.pwAttribution} ↗</a>
    </p>
  </section>
}

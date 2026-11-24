import { createContext, useContext, useEffect, useId, useRef, useState, type FormHTMLAttributes, type ReactNode } from 'react'
import { problem, ui, type Lang } from './locales'

export const CaseRefresh = createContext(0)

export function Form({ lang, children, ...props }: FormHTMLAttributes<HTMLFormElement> & { lang: Lang }) {
  const [invalid, setInvalid] = useState<HTMLInputElement | null>(null)
  const errorId = useId()
  useEffect(() => {
    if (!invalid) return
    const previous = invalid.getAttribute('aria-describedby')
    invalid.setAttribute('aria-invalid', 'true')
    invalid.setAttribute('aria-describedby', [previous, errorId].filter(Boolean).join(' '))
    return () => {
      invalid.removeAttribute('aria-invalid')
      if (previous) invalid.setAttribute('aria-describedby', previous)
      else invalid.removeAttribute('aria-describedby')
    }
  }, [invalid, errorId])
  const t = ui[lang]
  const validity = invalid?.validity
  const message = validity?.valueMissing ? (invalid?.type === 'checkbox' ? t.confirm : t.required)
    : validity?.tooShort || validity?.tooLong ? `${t.fieldLength} (${Math.max(0, invalid?.minLength ?? 0)}–${invalid?.maxLength === -1 ? '∞' : invalid?.maxLength}).`
    : t.format
  return <form {...props} onInvalid={event => {
    event.preventDefault()
    const field = event.target as HTMLInputElement
    if (field === event.currentTarget.querySelector('input:invalid, select:invalid, textarea:invalid')) {
      setInvalid(field)
      field.focus()
    }
  }} onInput={() => { if (invalid?.validity.valid) setInvalid(null) }}>
    {children}
    {invalid && !invalid.validity.valid && <p id={errorId} role="alert" className="error">
      {invalid.labels?.[0]?.textContent} — {message}
    </p>}
  </form>
}

export function Resource<T>({ lang, load, version = 0, children, onError }: {
  lang: Lang; load: (signal: AbortSignal) => Promise<T>; version?: number
  children: (value: T) => ReactNode; onError?: (error: unknown, retry: () => void) => ReactNode
}) {
  const caseRefresh = useContext(CaseRefresh)
  const loader = useRef(load)
  const [state, setState] = useState<{ value: T } | { error: unknown } | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => { loader.current = load }, [load])
  useEffect(() => {
    const controller = new AbortController()
    setState(null)
    loader.current(controller.signal).then(value => {
      if (!controller.signal.aborted) setState({ value })
    }).catch(error => { if (!controller.signal.aborted) setState({ error }) })
    return () => controller.abort()
  }, [version, retry, caseRefresh])
  if (!state) return <p className="loading-line" role="status">{ui[lang].loading}</p>
  if ('error' in state) return <>{onError?.(state.error, () => setRetry(n => n + 1)) ?? <div className="load-error"><p className="error" role="alert">{problem(state.error, lang)}</p>
    <button className="secondary" onClick={() => setRetry(n => n + 1)}>{ui[lang].retry}</button></div>}</>
  return <>{children(state.value)}</>
}

export function useAction(lang: Lang) {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [notice, setNotice] = useState<keyof typeof ui.en | null>(null)
  const [version, setVersion] = useState(0)
  async function run(action: () => Promise<void | keyof typeof ui.en>, refresh = true) {
    if (locked.current) return
    locked.current = true
    setBusy(true); setNotice(null); setError(null)
    try {
      const result = await action()
      setNotice(result || 'updated')
      if (refresh) setVersion(n => n + 1)
    } catch (cause) { setError(cause) }
    finally { locked.current = false; setBusy(false) }
  }
  const feedback = <>{busy && <p role="status">{ui[lang].loading}</p>}
    {error != null && <p role="alert" className="error">{problem(error, lang)}</p>}
    {notice && <p role="status" className="success-note">{ui[lang][notice]}</p>}</>
  return { run, busy, version, feedback }
}

export function useFeedbackError(lang: Lang): [string, (error: unknown) => void] {
  const [cause, setCause] = useState<unknown>(null)
  const message = typeof cause === 'string' ? cause : cause == null ? '' : problem(cause, lang)
  return [message, setCause]
}

import { Form, useFeedbackError } from './Feedback'
import type { CitizenSession } from './api'
import { useState, type FormEvent } from 'react'
import { citizenApi } from './api'
import { authText, ui, type Lang } from './locales'
import PasswordInput from './PasswordInput'

export default function CitizenAuth({ lang, onAuthenticated }: { lang: Lang; onAuthenticated: (session: CitizenSession) => void }) {
  const t = authText[lang]
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useFeedbackError(lang)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError(t.invalidEmail); return }
    if (password.length < 12) { setError(t.shortPassword); return }
    setBusy(true)
    try {
      const session = await citizenApi.authenticate(mode, {
        email, password,
      })
      onAuthenticated(session)
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  return <section className="work-panel auth-panel">
    <div className="panel-heading"><span className="eyebrow">{mode === 'login' ? t.login : t.register}</span><h1>{t.title}</h1><p>{t.intro}</p></div>
    <div className="auth-tabs" role="group" aria-label={t.title}>
      <button disabled={busy} aria-pressed={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError('') }}>{t.login}</button>
      <button disabled={busy} aria-pressed={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError('') }}>{t.register}</button>
    </div>
    <Form lang={lang} onSubmit={submit}>
      <label htmlFor="citizen-email">{t.email}</label><input id="citizen-email" name="email" type="email" autoComplete="email" required />
      <label htmlFor="citizen-password">{t.password}<small id="citizen-password-hint">{t.passwordHint}</small></label><PasswordInput id="citizen-password" name="password" minLength={12} aria-describedby="citizen-password-hint" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required showLabel={ui[lang].showPassword} hideLabel={ui[lang].hidePassword} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.busy : mode === 'login' ? t.login : t.register}</button>
    </Form>
    <p className="policy-note">{t.policy}</p>
  </section>
}

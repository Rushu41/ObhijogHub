import { useState, type FormEvent } from 'react'
import { post } from './api'
import type { Lang } from './locales'
import PasswordInput from './PasswordInput'

export type CitizenSession = {
  token: string
  email: string
  expires_in_seconds: number
  onboarding_required: boolean
}

const words = {
  bn: {
    title: 'নাগরিক অ্যাকাউন্ট', intro: 'প্রতিবেদন তৈরি করতে একটি যাচাইকৃত নাগরিক অ্যাকাউন্ট প্রয়োজন।',
    login: 'প্রবেশ করুন', register: 'নতুন অ্যাকাউন্ট', email: 'ইমেইল', password: 'পাসওয়ার্ড',
    passwordHint: 'অন্তত ১২ অক্ষর; ইমেইলের পাসওয়ার্ড ব্যবহার করবেন না।', busy: 'অপেক্ষা করুন…',
    invalidEmail: 'সঠিক ইমেইল ঠিকানা লিখুন।', shortPassword: 'পাসওয়ার্ডে অন্তত ১২টি অক্ষর থাকতে হবে।',
    policy: 'পাঁচটি মানব-পর্যালোচনায় মিথ্যা প্রমাণিত প্রতিবেদন ৩০ দিনের মধ্যে হলে অ্যাকাউন্ট স্থগিত ও আইনগত পর্যালোচনার জন্য চিহ্নিত হতে পারে। এটি স্বয়ংক্রিয় পুলিশ অভিযোগ নয়।',
  },
  en: {
    title: 'Citizen account', intro: 'A verified citizen account is required to create a report.',
    login: 'Sign in', register: 'Create account', email: 'Email', password: 'Password',
    passwordHint: 'At least 12 characters. Do not use your email password.', busy: 'Working…',
    invalidEmail: 'Enter a valid email address.', shortPassword: 'Password must contain at least 12 characters.',
    policy: 'Five reports confirmed false by human reviewers within 30 days may suspend the account and flag it for legal review. This does not automatically contact police.',
  },
}

export default function CitizenAuth({ lang, onAuthenticated }: { lang: Lang; onAuthenticated: (session: CitizenSession) => void }) {
  const t = words[lang]
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError(t.invalidEmail); return }
    if (password.length < 12) { setError(t.shortPassword); return }
    setBusy(true)
    try {
      const session = await post<CitizenSession>(`/citizens/${mode}`, {
        email, password,
      })
      onAuthenticated(session)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  return <section className="work-panel auth-panel">
    <div className="panel-heading"><span className="eyebrow">{mode === 'login' ? t.login : t.register}</span><h1>{t.title}</h1><p>{t.intro}</p></div>
    <div className="auth-tabs" role="tablist" aria-label={t.title}>
      <button role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError('') }}>{t.login}</button>
      <button role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError('') }}>{t.register}</button>
    </div>
    <form onSubmit={submit} noValidate>
      <label htmlFor="citizen-email">{t.email}</label><input id="citizen-email" name="email" type="email" autoComplete="email" required />
      <label htmlFor="citizen-password">{t.password}<small id="citizen-password-hint">{t.passwordHint}</small></label><PasswordInput id="citizen-password" name="password" minLength={12} aria-describedby="citizen-password-hint" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required showLabel={lang === 'bn' ? 'পাসওয়ার্ড দেখুন' : 'Show password'} hideLabel={lang === 'bn' ? 'পাসওয়ার্ড লুকান' : 'Hide password'} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.busy : mode === 'login' ? t.login : t.register}</button>
    </form>
    <p className="policy-note">{t.policy}</p>
  </section>
}

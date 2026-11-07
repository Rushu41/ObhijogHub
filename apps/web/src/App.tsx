import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { post } from './api'
import { copy, type Lang } from './locales'
import CaseWorkspace from './CaseWorkspace'
import ReviewerWorkspace from './ReviewerWorkspace'
import SupportDirectory from './SupportDirectory'
import AdminWorkspace from './AdminWorkspace'
import PoliceWorkspace from './PoliceWorkspace'
import CitizenAuth, { type CitizenSession } from './CitizenAuth'
import CitizenOnboarding from './CitizenOnboarding'
import WitnessPortal from './WitnessPortal'
import PasswordInput from './PasswordInput'

const HeroScene = lazy(() => import('./HeroScene'))

type View = 'home' | 'citizen' | 'onboarding' | 'report' | 'created' | 'track' | 'witness' | 'staff'
type Created = { complaint_id: string; passphrase: string; warning: string }
type Case = {
  complaint_id: string; title: string; description: string; status: string
  severity: string; privacy_level: number; created_at: string
  assigned_officer_id: string | null
  events: { status: string; at: string; reason: string }[]
}
type Staff = { token: string; role: string; expires_in_seconds: number }
type Credentials = { complaint_id: string; passphrase: string }

function date(value: string, lang: Lang) {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
    timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value))
}

export default function App() {
  const [lang, setLang] = useState<Lang>('bn')
  const [view, setView] = useState<View>('home')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<Created | null>(null)
  const [tracked, setTracked] = useState<Case | null>(null)
  const [credentials, setCredentials] = useState<Credentials | null>(null)
  const [staff, setStaff] = useState<Staff | null>(null)
  const [citizen, setCitizen] = useState<CitizenSession | null>(null)
  const t = copy[lang]

  useEffect(() => {
    const viewName = view === 'home' ? t.name : view === 'witness' ? (lang === 'bn' ? 'সাক্ষীর বক্তব্য' : 'Witness statement') : view === 'staff' ? t.staff : view === 'track' ? t.track : t.report
    document.title = `${viewName} · ${t.name}`
    document.documentElement.lang = lang === 'bn' ? 'bn' : 'en'
  }, [lang, t, view])

  useEffect(() => {
    if (view !== 'home' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    document.documentElement.classList.add('motion-ready')
    let observer: IntersectionObserver | undefined
    const frame = window.requestAnimationFrame(() => {
      const nextObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return
          entry.target.classList.add('is-visible')
          nextObserver.unobserve(entry.target)
        })
      }, { threshold: 0.14, rootMargin: '0px 0px -7% 0px' })
      observer = nextObserver
      document.querySelectorAll<HTMLElement>('[data-reveal]').forEach(element => nextObserver.observe(element))
    })
    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      document.documentElement.classList.remove('motion-ready')
    }
  }, [view])

  function navigate(next: View) {
    setError('')
    setTracked(null)
    setCredentials(null)
    if (view === 'created') setCreated(null)
    setView(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function startReport() {
    if (!citizen) navigate('citizen')
    else if (citizen.onboarding_required) navigate('onboarding')
    else navigate('report')
  }

  async function createCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      if (!citizen) throw new Error(lang === 'bn' ? 'প্রথমে নাগরিক অ্যাকাউন্টে প্রবেশ করুন।' : 'Sign in to your citizen account first.')
      const data = await post<Created>('/citizens/cases', {
        title: String(form.get('title')).trim(),
        description: String(form.get('description')).trim(),
        targeted_person: form.get('targeted_person') === 'on',
        safety_signals: form.getAll('safety_signals'),
      }, citizen.token)
      setCreated(data)
      setView('created')
      window.scrollTo({ top: 0 })
    } catch (cause) { setError(cause instanceof Error ? cause.message : t.error) }
    finally { setBusy(false) }
  }

  async function trackCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError(''); setTracked(null)
    try {
      const nextCredentials = {
        complaint_id: String(form.get('complaint_id')).trim().toUpperCase(),
        passphrase: String(form.get('passphrase')).trim(),
      }
      setTracked(await post<Case>('/cases/track', nextCredentials))
      setCredentials(nextCredentials)
    } catch (cause) { setError(cause instanceof Error ? cause.message : t.error) }
    finally { setBusy(false) }
  }

  async function refreshTracked() {
    if (credentials) setTracked(await post<Case>('/cases/track', credentials))
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      setStaff(await post<Staff>('/staff/login', {
        email: String(form.get('email')).trim(), password: String(form.get('password')),
        totp_code: String(form.get('code')).trim(),
      }))
    } catch (cause) { setError(cause instanceof Error ? cause.message : t.error) }
    finally { setBusy(false) }
  }

  async function signOut() {
    if (staff) await post('/staff/logout', {}, staff.token).catch(() => undefined)
    setStaff(null)
  }

  async function citizenSignOut() {
    if (citizen) await post('/citizens/logout', {}, citizen.token).catch(() => undefined)
    setCitizen(null); navigate('home')
  }

  return <div className="site">
    <a className="skip" href="#main">{lang === 'bn' ? 'মূল অংশে যান' : 'Skip to content'}</a>
    <header className="header">
      <button className="brand" onClick={() => navigate('home')} aria-label={t.name}>
        <span className="mark" aria-hidden="true"><span /></span>
        <span><strong>{t.name}</strong><small>OBHIJUGHUB</small></span>
      </button>
      <nav aria-label={lang === 'bn' ? 'প্রধান' : 'Main'}>
        <button onClick={startReport} className={['citizen', 'onboarding', 'report'].includes(view) ? 'active' : ''}>{t.report}</button>
        <button onClick={() => navigate('track')} className={view === 'track' ? 'active' : ''}>{t.track}</button>
        <button onClick={() => navigate('witness')} className={view === 'witness' ? 'active' : ''}>{lang === 'bn' ? 'সাক্ষী' : 'Witness'}</button>
        <button onClick={() => navigate('staff')} className={view === 'staff' ? 'active' : ''}>{t.staff}</button>
      </nav>
      {citizen && <button className="citizen-chip" onClick={() => void citizenSignOut()} title={lang === 'bn' ? 'নাগরিক অ্যাকাউন্ট থেকে প্রস্থান' : 'Sign out of citizen account'}>{citizen.email}<span>×</span></button>}
      <button className="language" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{t.switchLang}</button>
    </header>

    <div className="prototype"><span className="dot" />{t.prototype}</div>
    <main id="main" className="main">
      {view === 'home' && <>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">{lang === 'bn' ? 'নিরাপদে শুরু করুন' : 'A safer first step'}</span>
            <h1>{t.intro}</h1>
            <p>{t.introBody}</p>
            <div className="hero-actions"><button className="primary" onClick={startReport}>{t.report}<span aria-hidden="true">↗</span></button><button className="secondary" onClick={() => navigate('track')}>{t.track}</button></div>
            <ul className="hero-trust" aria-label={lang === 'bn' ? 'গোপনীয়তা নীতি' : 'Privacy principles'}>
              <li>{lang === 'bn' ? 'এনক্রিপ্টেড পরিচয়' : 'Encrypted identity'}</li>
              <li>{lang === 'bn' ? 'মানব পর্যালোচনা' : 'Human reviewed'}</li>
              <li>{lang === 'bn' ? 'সম্মতি-নির্ভর' : 'Consent led'}</li>
            </ul>
          </div>
          <div className="hero-art" aria-hidden="true">
            <Suspense fallback={<div className="hero-scene"><div className="scene-fallback"><div className="scene-fallback-shield"><span>✓</span></div></div></div>}><HeroScene /></Suspense>
            <div className="art-label">{lang === 'bn' ? 'আপনার পরিচয় · আপনার নিয়ন্ত্রণ' : 'Your identity · your control'}</div>
          </div>
        </section>
        <section className="levels" aria-label={lang === 'bn' ? 'গোপনীয়তার স্তর' : 'Privacy levels'}>
          <article data-reveal><span className="level-no">01</span><h2>{t.anonymous}</h2><p>{t.anonymousText}</p></article>
          <article data-reveal><span className="level-no">02</span><h2>{t.confidential}</h2><p>{t.confidentialText}</p></article>
          <article data-reveal><span className="level-no">03</span><h2>{t.verified}</h2><p>{t.verifiedText}</p></article>
        </section>
        <SupportDirectory lang={lang} />
      </>}

      {view === 'citizen' && <CitizenAuth lang={lang} onAuthenticated={session => { setCitizen(session); setView(session.onboarding_required ? 'onboarding' : 'report') }} />}

      {view === 'onboarding' && citizen && <CitizenOnboarding lang={lang} session={citizen} onComplete={() => { setCitizen({ ...citizen, onboarding_required: false }); setView('report') }} />}

      {view === 'witness' && <WitnessPortal lang={lang} />}

      {view === 'report' && <section className="work-panel">
        <div className="panel-heading"><span className="eyebrow">{t.anonymous}</span><h1>{t.report}</h1><p>{t.anonymousText}</p></div>
        <form onSubmit={createCase} autoComplete="off" noValidate>
          <label htmlFor="title">{t.title}<small>{t.titleHint}</small></label>
          <input id="title" name="title" required minLength={4} maxLength={180} />
          <label htmlFor="description">{t.description}<small>{t.descriptionHint}</small></label>
          <textarea className="resize-none" id="description" name="description" required minLength={20} maxLength={5000} rows={7} />
          <fieldset className="signals"><legend>{lang === 'bn' ? 'তাৎক্ষণিক নিরাপত্তার বিষয় (যদি প্রযোজ্য হয়)' : 'Immediate safety concerns (if applicable)'}</legend>
            {([['threat_to_life', 'প্রাণনাশের হুমকি', 'Threat to life'], ['sextortion', 'ছবি/ভিডিও দিয়ে ব্ল্যাকমেইল', 'Sextortion'], ['intimate_image', 'ব্যক্তিগত ছবি অপব্যবহার', 'Intimate-image abuse'], ['sexual_deepfake', 'যৌন ডিপফেক', 'Sexual deepfake'], ['under_18', 'লক্ষ্য ব্যক্তি ১৮ বছরের নিচে', 'Targeted person is under 18'], ['self_harm', 'নিজের ক্ষতির আশঙ্কা', 'Concern about self-harm']] as const).map(([value, bn, en]) => <label className="check" key={value}><input type="checkbox" name="safety_signals" value={value} /><span>{lang === 'bn' ? bn : en}</span></label>)}
            <p className="signal-hint">{lang === 'bn' ? 'এই বিষয়গুলোর কোনোটি থাকলে ফর্ম শেষ করার আগে নিচের জরুরি সহায়তার তথ্য দেখুন।' : 'If any apply, review the immediate-help information below before finishing this form.'}</p>
          </fieldset>
          <label className="check"><input type="checkbox" name="targeted_person" required /><span>{t.target}</span></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary form-submit" disabled={busy}>{busy ? t.saving : t.submit}<span aria-hidden="true">↗</span></button>
        </form>
      </section>}

      {view === 'created' && created && <section className="work-panel success" aria-live="polite">
        <span className="eyebrow">{lang === 'bn' ? 'প্রতিবেদন তৈরি হয়েছে' : 'Report created'}</span>
        <h1>{t.saved}</h1>
        <div className="credential"><span>{t.caseId}</span><strong>{created.complaint_id}</strong></div>
        <div className="credential"><span>{t.passphrase}</span><strong className="passphrase">{created.passphrase}</strong></div>
        <p className="warning">{t.passWarning}</p>
        <button className="secondary" onClick={() => navigate('track')}>{t.track}</button>
      </section>}

      {view === 'track' && <section className="work-panel">
        <div className="panel-heading"><span className="eyebrow">{t.privacy}</span><h1>{t.track}</h1><p>{t.passWarning}</p></div>
        <form onSubmit={trackCase} autoComplete="off" noValidate>
          <label htmlFor="complaint_id">{t.caseId}</label><input id="complaint_id" name="complaint_id" required />
          <label htmlFor="passphrase">{t.passphrase}</label><PasswordInput id="passphrase" name="passphrase" required showLabel={lang === 'bn' ? 'পাসফ্রেজ দেখুন' : 'Show passphrase'} hideLabel={lang === 'bn' ? 'পাসফ্রেজ লুকান' : 'Hide passphrase'} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary form-submit" disabled={busy}>{busy ? t.saving : t.lookup}<span aria-hidden="true">↗</span></button>
        </form>
        {tracked && <div className="case-detail" aria-live="polite">
          <div className="case-head"><div><small>{tracked.complaint_id}</small><h2>{tracked.title}</h2></div><span className="status-chip">{tracked.status}</span></div>
          <dl><div><dt>{t.severity}</dt><dd>{tracked.severity}</dd></div><div><dt>{t.privacy}</dt><dd>{tracked.privacy_level}</dd></div></dl>
          <p>{tracked.description}</p><h3>{t.timeline}</h3>
          <ol className="timeline">{tracked.events.map((event, i) => <li key={`${event.at}-${i}`}><strong>{event.status}</strong><time>{date(event.at, lang)}</time><p>{event.reason}</p></li>)}</ol>
          {credentials && <CaseWorkspace lang={lang} credentials={credentials} privacyLevel={tracked.privacy_level} assignedOfficerId={tracked.assigned_officer_id} severity={tracked.severity} status={tracked.status} onCaseChanged={refreshTracked} citizenToken={citizen?.token || null} />}
        </div>}
      </section>}

      {view === 'staff' && <section className="work-panel staff-panel">
        <div className="panel-heading"><span className="eyebrow">{t.staff}</span><h1>{staff ? t.staffShell : t.login}</h1><p>{staff ? t.staffShellText : t.prototype}</p></div>
        {staff ? <div><div className="credential"><span>{t.staffShell}</span><strong>{staff.role}</strong></div><button className="secondary" onClick={signOut}>{t.logout}</button>{staff.role === 'administrator' && <AdminWorkspace lang={lang} staff={staff} />}{(staff.role === 'reviewer' || staff.role === 'administrator') && <ReviewerWorkspace lang={lang} staff={staff} />}{(staff.role === 'officer' || staff.role === 'supervisor') && <PoliceWorkspace lang={lang} staff={staff} />}</div> :
          <form onSubmit={signIn} autoComplete="off" noValidate>
            <label htmlFor="email">{t.email}</label><input id="email" name="email" type="email" required autoComplete="username" />
            <label htmlFor="password">{t.password}</label><PasswordInput id="password" name="password" required autoComplete="current-password" showLabel={lang === 'bn' ? 'পাসওয়ার্ড দেখুন' : 'Show password'} hideLabel={lang === 'bn' ? 'পাসওয়ার্ড লুকান' : 'Hide password'} />
            <label htmlFor="code">{t.code}</label><input id="code" name="code" inputMode="numeric" pattern="[0-9]{6}" required />
            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary form-submit" disabled={busy}>{busy ? t.saving : t.login}<span aria-hidden="true">↗</span></button>
          </form>}
      </section>}
    </main>

    <aside className="help" aria-label={t.help}><div><span className="help-icon">✳</span><div><strong>{t.help}</strong><p>{t.emergency}</p><small>{t.helpNote} <a href="https://telecom-police.portal.gov.bd/pages/static-pages/695e3b0cc4774958d7b72321" target="_blank" rel="noreferrer">{t.source999}</a> · <a href="https://dwa.gov.bd/pages/static-pages/6922df3b933eb65569e20bc3" target="_blank" rel="noreferrer">{t.source109}</a></small></div></div></aside>
    <footer><p>{t.notLegal}</p><span>OBHIJUGHUB · 2026</span></footer>
  </div>
}

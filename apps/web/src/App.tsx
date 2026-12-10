import ErrorBoundary from './ErrorBoundary'
import { Form, useFeedbackError } from './Feedback'
import type { Created, Case, Staff, Credentials } from './api'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { caseActions, citizenApi, onSessionExpired, post } from './api'
import { safetySignals, copy, dateTime, eventText, exposureText, statusLabel, ui, type Lang } from './locales'
import { studioText } from './captureStudioLocales'
import CaseWorkspace from './CaseWorkspace'
import SupportDirectory from './SupportDirectory'
import CitizenAuth from './CitizenAuth'
import type { CitizenSession } from './api'
import CitizenOnboarding from './CitizenOnboarding'
import WitnessPortal from './WitnessPortal'
import PasswordInput from './PasswordInput'

const ReviewerWorkspace = lazy(() => import('./ReviewerWorkspace'))
const PoliceWorkspace = lazy(() => import('./PoliceWorkspace'))
const AdminWorkspace = lazy(() => import('./AdminWorkspace'))
const HeroScene = lazy(() => import('./HeroScene'))
const ExposureCheck = lazy(() => import('./ExposureCheck'))
const CaptureImport = lazy(() => import('./CaptureImport'))
const CaptureStudio = lazy(() => import('./CaptureStudio'))
const AssistantChat = lazy(() => import('./AssistantChat'))

type View = 'home' | 'citizen' | 'onboarding' | 'report' | 'created' | 'track' | 'witness' | 'staff' | 'exposure' | 'capture' | 'capture-tool'

function Shield() {
  return <div className="hero-scene"><div className="scene-fallback"><div className="scene-fallback-shield"><span>✓</span></div></div></div>
}

function HeroArt() {
  const host = useRef<HTMLDivElement>(null)
  const [animate, setAnimate] = useState(false)
  useEffect(() => {
    const target = host.current
    if (!target || !('IntersectionObserver' in window)) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let entered = false
    const update = () => setAnimate(entered && !motion.matches)
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { entered = true; update(); observer.disconnect() }
    })
    observer.observe(target)
    motion.addEventListener('change', update)
    return () => { observer.disconnect(); motion.removeEventListener('change', update) }
  }, [])
  return <div ref={host} className="scene-stage">{animate ? <ErrorBoundary fallback={<Shield />}><Suspense fallback={<Shield />}><HeroScene /></Suspense></ErrorBoundary> : <Shield />}</div>
}

export default function App() {
  const [lang, setLang] = useState<Lang>('bn')
  const [view, setView] = useState<View>(() => {
    const route = window.location.hash.slice(1)
    if (route === 'report') return 'citizen'
    if (route === 'exposure') return 'citizen'
    // Standalone web capture & PWA share target opens #capture-tool (optionally ?share=...).
    if (route === 'capture-tool' || route.startsWith('capture-tool?')) return 'capture-tool'
    // The browser extension opens #capture=<one-time id> to hand over approved evidence.
    if (route.startsWith('capture')) return 'capture'
    return route === 'track' || route === 'witness' || route === 'staff' ? route : 'home'
  })
  const [postLoginView, setPostLoginView] = useState<View | null>(() => window.location.hash.slice(1) === 'exposure' ? 'exposure' : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useFeedbackError(lang)
  const [created, setCreated] = useState<Created | null>(null)
  const [tracked, setTracked] = useState<Case | null>(null)
  const [credentials, setCredentials] = useState<Credentials | null>(null)
  const [studioCredentials, setStudioCredentials] = useState<Credentials | null>(null)
  const [staff, setStaff] = useState<Staff | null>(null)
  const [citizen, setCitizen] = useState<CitizenSession | null>(null)
  const [savedPass, setSavedPass] = useState(false)
  const [expired, setExpired] = useState(false)
  const generation = useRef(0)
  const heading = useRef<HTMLElement>(null)
  const renderGeneration = generation.current
  const t = copy[lang]

  useEffect(() => {
    if (tracked?.complaint_id) document.getElementById('tracked-title')?.focus({ preventScroll: true })
  }, [tracked?.complaint_id])

  const previousView = useRef(view)
  useEffect(() => {
    if (previousView.current !== view) heading.current?.focus({ preventScroll: true })
    previousView.current = view
  }, [view])

  useEffect(() => {
    function endSession(token: string) {
      if (token === citizen?.token) {
        generation.current++
        setCitizen(null)
        setExpired(true)
        setView(current => current === 'report' || current === 'onboarding' ? 'citizen' : current)
      }
      if (token === staff?.token) { setStaff(null); setExpired(true) }
    }
    return onSessionExpired(endSession)
  }, [citizen?.token, staff?.token])

  const citizenToken = citizen?.token
  const citizenLifetime = citizen?.expires_in_seconds
  useEffect(() => {
    if (!citizenToken || !citizenLifetime) return
    const timer = window.setTimeout(() => {
      generation.current++
      setCitizen(null); setExpired(true)
      setView(current => current === 'report' || current === 'onboarding' ? 'citizen' : current)
    }, citizenLifetime * 1000)
    return () => window.clearTimeout(timer)
  }, [citizenToken, citizenLifetime])


  useEffect(() => {
    const viewName = view === 'home' ? t.name : view === 'witness' ? (ui[lang].witnessTitle) : view === 'staff' ? t.staff : view === 'exposure' ? exposureText[lang].nav : view === 'capture-tool' ? studioText[lang].nav : view === 'track' ? t.track : t.report
    document.title = `${viewName} · ${t.name}`
    document.documentElement.lang = lang
  }, [lang, t, view])

  useEffect(() => {
    if (view !== 'home' || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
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

  function navigate(next: View, updateHistory = true) {
    if (busy) return
    if (view === 'created' && !savedPass && !window.confirm(t.passWarning)) {
      if (!updateHistory) window.history.pushState(null, '', '#report')
      return
    }
    generation.current++
    setExpired(false)
    setError('')
    setTracked(null)
    setCredentials(null)
    if (next !== 'capture-tool') setStudioCredentials(null)
    if (view === 'created') setCreated(null)
    if (updateHistory) {
      const route = ['citizen', 'onboarding', 'created'].includes(next) ? (postLoginView === 'exposure' ? 'exposure' : 'report') : next
      if (window.location.hash !== '#' + route) window.history.pushState(null, '', '#' + route)
    }
    setView(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  useEffect(() => {
    function followLocation() {
      const hash = window.location.hash.slice(1)
      if (hash === 'support') {
        if (view !== 'home') navigate('home', false)
        requestAnimationFrame(() => document.getElementById('support')?.scrollIntoView())
        return
      }
      if (hash === 'main') return
      if (hash === 'report') { setPostLoginView(null); navigate(!citizen ? 'citizen' : citizen.onboarding_required ? 'onboarding' : 'report', false) }
      else if (hash === 'exposure') { setPostLoginView('exposure'); navigate(citizen ? 'exposure' : 'citizen', false); return }
      else if (hash === 'capture-tool' || hash.startsWith('capture-tool?')) { navigate('capture-tool', false); return }
      else navigate(hash === 'track' || hash === 'staff' || hash === 'witness' ? hash : 'home', false)
    }
    window.addEventListener('popstate', followLocation)
    return () => window.removeEventListener('popstate', followLocation)
  })

  useEffect(() => {
    if (view !== 'created' || savedPass) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [view, savedPass])

  function startReport() {
    setPostLoginView(null)
    if (!citizen) navigate('citizen')
    else if (citizen.onboarding_required) navigate('onboarding')
    else navigate('report')
  }

  function goExposureCheck() {
    setPostLoginView('exposure')
    navigate(citizen ? 'exposure' : 'citizen')
  }

  async function createCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      if (!citizen) throw new Error(ui[lang].signInFirst)
      const data = await citizenApi.report({
        title: String(form.get('title')).trim(),
        description: String(form.get('description')).trim(),
        targeted_person: form.get('targeted_person') === 'on',
        safety_signals: form.getAll('safety_signals').map(String),
      }, citizen.token)
      setSavedPass(false)
      setCreated(data)
      setView('created')
      window.scrollTo({ top: 0 })
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function trackCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    generation.current++
    setBusy(true); setError(''); setTracked(null); setCredentials(null)
    try {
      const nextCredentials = {
        complaint_id: String(form.get('complaint_id')).trim().toUpperCase(),
        passphrase: String(form.get('passphrase')).trim(),
      }
      setTracked(await caseActions.track(nextCredentials))
      setCredentials(nextCredentials)
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function refreshTracked() {
    if (!credentials) return
    const current = generation.current
    const data = await caseActions.track(credentials)
    if (generation.current === current) setTracked(data)
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      setExpired(false)
      setError('')
      setStaff(await post<Staff>('/staff/login', {
        email: String(form.get('email')).trim(), password: String(form.get('password')),
        totp_code: String(form.get('code')).trim(),
      }))
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function signOut() {
    if (!staff) return
    setBusy(true)
    try { await post('/staff/logout', {}, staff.token); setStaff(null) }
    catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function citizenSignOut() {
    if (!citizen || busy) return
    if (created && !savedPass && !window.confirm(t.passWarning)) return
    setBusy(true)
    try {
      await citizenApi.signOut(citizen.token)
      generation.current++
      setCitizen(null); setTracked(null); setCreated(null); setCredentials(null)
      setExpired(false); setError(''); setView('home'); window.history.replaceState(null, '', '#home')
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  return <div className="site">
    <a className="skip" href="#main" onClick={event => { event.preventDefault(); heading.current?.focus(); heading.current?.scrollIntoView() }}>{ui[lang].skip}</a>
    <header className="header">
      <button disabled={busy} className="brand" onClick={() => navigate('home')} aria-label={t.name}>
        <span className="mark" aria-hidden="true"><span /></span>
        <span><strong>{t.name}</strong><small>OBHIJUGHUB</small></span>
      </button>
      <nav aria-label={ui[lang].mainNav}>
        <button disabled={busy} onClick={startReport} className={['citizen', 'onboarding', 'report'].includes(view) ? 'active' : ''}>{t.report}</button>
        <button disabled={busy} onClick={() => navigate('track')} className={view === 'track' ? 'active' : ''}>{t.track}</button>
        <button disabled={busy} onClick={() => navigate('capture-tool')} className={view === 'capture-tool' ? 'active' : ''}>{studioText[lang].nav}</button>
        <button disabled={busy} onClick={() => navigate('witness')} className={view === 'witness' ? 'active' : ''}>{ui[lang].witness}</button>
        <button disabled={busy} onClick={goExposureCheck} className={view === 'exposure' ? 'active' : ''}>{exposureText[lang].nav}</button>
        <button disabled={busy} onClick={() => navigate('staff')} className={view === 'staff' ? 'active' : ''}>{t.staff}</button>
      </nav>
      {citizen && <button disabled={busy} className="citizen-chip" onClick={() => void citizenSignOut()} title={ui[lang].citizenLogout}>{citizen.email}<span>×</span></button>}
      <button className="language" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{t.switchLang}</button>
    </header>

    {error && !['report', 'track'].includes(view) && !(view === 'staff' && !staff) && <p role="alert" className="error">{error}</p>}
    <div className="prototype"><span className="dot" />{t.prototype}</div>
    <main id="main" className="main" ref={heading} tabIndex={-1}>
      {expired && <p className="warning" role="alert">{ui[lang].expired}</p>}
      {view === 'home' && <>
        <section className="hero">
          <div className="hero-copy">
            <h1>{t.intro}</h1>
            <p>{t.introBody}</p>
            <div className="hero-actions"><button className="primary" onClick={startReport}>{t.report}<span aria-hidden="true">↗</span></button><button className="secondary" onClick={() => navigate('track')}>{t.track}</button></div>
            <a className="hero-support" href="#support">{ui[lang].resources}</a>
          </div>
          <div className="hero-art" aria-hidden="true">
            <HeroArt />
          </div>
        </section>
        <section className="levels" aria-label={ui[lang].privacyLevels}>
          <article data-reveal><h2>{t.anonymous}</h2><p>{t.anonymousText}</p></article>
          <article data-reveal><h2>{t.confidential}</h2><p>{t.confidentialText}</p></article>
          <article data-reveal><h2>{t.verified}</h2><p>{t.verifiedText}</p></article>
        </section>
        <section className="report-guide"><h2>{ui[lang].how}</h2><p>{ui[lang].steps}</p></section>
        <SupportDirectory lang={lang} />
      </>}

      {view === 'citizen' && <CitizenAuth lang={lang} onAuthenticated={session => {
        if (renderGeneration !== generation.current) return
        setExpired(false); setCitizen(session)
        if (postLoginView === 'exposure') { setView('exposure'); window.history.replaceState(null, '', '#exposure') }
        else setView(session.onboarding_required ? 'onboarding' : 'report')
      }} />}

      {view === 'onboarding' && citizen && <CitizenOnboarding lang={lang} session={citizen} onComplete={() => { if (renderGeneration !== generation.current) return; setCitizen({ ...citizen, onboarding_required: false }); setView('report') }} />}

      {view === 'witness' && <WitnessPortal lang={lang} />}

      {view === 'capture' && <Suspense fallback={<p role="status">{ui[lang].loading}</p>}><CaptureImport lang={lang} /></Suspense>}

      {view === 'capture-tool' && <Suspense fallback={<p role="status">{ui[lang].loading}</p>}><CaptureStudio lang={lang} defaultCredentials={studioCredentials} /></Suspense>}

      {view === 'exposure' && citizen && <Suspense fallback={<p role="status">{ui[lang].loading}</p>}>
        <ExposureCheck lang={lang} token={citizen.token} accountEmail={citizen.email} />
      </Suspense>}

      {view === 'report' && <section className="work-panel">
        <div className="panel-heading"><span className="eyebrow">{t.anonymous}</span><h1>{t.report}</h1><p>{t.anonymousText}</p></div>
        <Form lang={lang} onSubmit={createCase} autoComplete="off">
          <label htmlFor="title">{t.title}<small>{t.titleHint}</small></label>
          <input id="title" name="title" required minLength={4} maxLength={180} />
          <label htmlFor="description">{t.description}<small>{t.descriptionHint}</small></label>
          <textarea className="resize-none" id="description" name="description" required minLength={20} maxLength={5000} rows={7} />
          <fieldset className="signals"><legend>{ui[lang].safetyConcerns}</legend>
            {safetySignals.map(([value, bn, en]) => <label className="check" key={value}><input type="checkbox" name="safety_signals" value={value} /><span>{lang === 'bn' ? bn : en}</span></label>)}
            <p className="signal-hint">{ui[lang].safetyHint}</p>
          </fieldset>
          <label className="check"><input type="checkbox" name="targeted_person" required /><span>{t.target}</span></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary form-submit" disabled={busy}>{busy ? t.saving : t.submit}<span aria-hidden="true">↗</span></button>
        </Form>
      </section>}

      {view === 'created' && created && <section className="work-panel success" aria-live="polite">
        <span className="eyebrow">{ui[lang].created}</span>
        <h1>{t.saved}</h1>
        <div className="credential"><span>{t.caseId}</span><strong>{created.complaint_id}</strong></div>
        <div className="credential"><span>{t.passphrase}</span><strong className="passphrase">{created.passphrase}</strong></div>
        <p className="warning">{t.passWarning}</p>
        <label className="check"><input type="checkbox" checked={savedPass} onChange={e => setSavedPass(e.target.checked)} /><span>{ui[lang].savedPass}</span></label>
        <button className="secondary" disabled={!savedPass} onClick={() => navigate('track')}>{t.track}</button>
      </section>}

      {view === 'track' && <section className="work-panel">
        <div className="panel-heading"><h1>{tracked ? ui[lang].caseActions : t.track}</h1>
          {tracked ? <button className="secondary" onClick={() => {
            generation.current++; setCredentials(null); setTracked(null); setError('')
            requestAnimationFrame(() => document.getElementById('complaint_id')?.focus())
          }}>{ui[lang].anotherCase}</button> : <p>{ui[lang].caseHelp}</p>}
        </div>
        {!tracked && <Form lang={lang} onSubmit={trackCase} autoComplete="off">
          <label htmlFor="complaint_id">{t.caseId}</label><input id="complaint_id" name="complaint_id" required />
          <label htmlFor="passphrase">{t.passphrase}</label><PasswordInput id="passphrase" name="passphrase" required showLabel={ui[lang].showPhrase} hideLabel={ui[lang].hidePhrase} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary form-submit" disabled={busy}>{busy ? t.saving : t.lookup}<span aria-hidden="true">↗</span></button>
        </Form>}
        {tracked && <div className="case-detail">
          <div className="case-head"><div><small>{tracked.complaint_id}</small><h2 id="tracked-title" tabIndex={-1}>{tracked.title}</h2></div><span className="status-chip">{statusLabel(tracked.status, lang)}</span></div>
          <dl><div><dt>{t.severity}</dt><dd>{statusLabel(tracked.severity, lang)}</dd></div><div><dt>{t.privacy}</dt><dd>{tracked.privacy_level}</dd></div></dl>
          <p>{tracked.description}</p><h3>{t.timeline}</h3>
          <ol className="timeline">{tracked.events.map((event, i) => <li key={`${event.at}-${i}`}><strong>{statusLabel(event.status, lang)}</strong><time>{dateTime(event.at, lang)}</time><p>{eventText(event.reason, lang)}</p></li>)}</ol>
          {credentials && <CaseWorkspace key={credentials.complaint_id} lang={lang} credentials={credentials} privacyLevel={tracked.privacy_level} assignedOfficerId={tracked.assigned_officer_id} severity={statusLabel(tracked.severity, lang)} status={statusLabel(tracked.status, lang)} onCaseChanged={refreshTracked} citizenToken={citizen?.token || null} onOpenCaptureStudio={() => { setStudioCredentials(credentials); navigate('capture-tool') }} />}
        </div>}
      </section>}

      {view === 'staff' && <section className="work-panel staff-panel">
        <div className="panel-heading"><span className="eyebrow">{t.staff}</span><h1>{staff ? t.staffShell : t.login}</h1><p>{staff ? t.staffShellText : t.prototype}</p></div>
        {staff ? <Suspense fallback={<p role="status">{ui[lang].loading}</p>}><div><div className="credential"><span>{t.staffShell}</span><strong>{staff.role}</strong></div><button disabled={busy} className="secondary" onClick={signOut}>{t.logout}</button>{staff.role === 'administrator' && <AdminWorkspace lang={lang} staff={staff} />}{(staff.role === 'reviewer' || staff.role === 'administrator') && <ReviewerWorkspace lang={lang} staff={staff} />}{(staff.role === 'officer' || staff.role === 'supervisor') && <PoliceWorkspace lang={lang} staff={staff} />}</div></Suspense> :
          <Form lang={lang} onSubmit={signIn} autoComplete="off">
            <label htmlFor="email">{t.email}</label><input id="email" name="email" type="email" required autoComplete="username" />
            <label htmlFor="password">{t.password}</label><PasswordInput id="password" name="password" required autoComplete="current-password" showLabel={ui[lang].showPassword} hideLabel={ui[lang].hidePassword} />
            <label htmlFor="code">{t.code}</label><input id="code" name="code" inputMode="numeric" pattern="[0-9]{6}" required />
            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary form-submit" disabled={busy}>{busy ? t.saving : t.login}<span aria-hidden="true">↗</span></button>
          </Form>}
      </section>}
    </main>

    <aside className="help" aria-label={t.help}><div><span className="help-icon">✳</span><div><strong>{t.help}</strong><p>{t.emergency}</p><small>{t.helpNote} <a href="https://telecom-police.portal.gov.bd/pages/static-pages/695e3b0cc4774958d7b72321" target="_blank" rel="noreferrer">{t.source999}</a> · <a href="https://dwa.gov.bd/pages/static-pages/6922df3b933eb65569e20bc3" target="_blank" rel="noreferrer">{t.source109}</a></small></div></div></aside>
    <footer><p>{t.notLegal}</p><span>OBHIJUGHUB · 2026</span></footer>
    {view !== 'staff' && <Suspense fallback={null}><AssistantChat lang={lang} /></Suspense>}
  </div>
}

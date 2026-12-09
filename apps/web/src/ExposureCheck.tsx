import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, exposureApi, type ExposureAlertItem, type ExposureResult, type MonitoredDomainItem, type MonitoredEmailItem } from './api'
import { exposureText, type Lang } from './locales'
import { Form } from './Feedback'
import PasswordChecker from './PasswordChecker'

type Props = { lang: Lang; token: string; accountEmail: string }

function errorText(cause: unknown, t: typeof exposureText['bn']): string {
  if (cause instanceof ApiError) {
    if (cause.status === 429) return t.rateLimited
    if (cause.status === 503) return t.providerDown
    if (cause.message) return cause.message
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export default function ExposureCheck({ lang, token, accountEmail }: Props) {
  const t = exposureText[lang]
  const [email, setEmail] = useState(accountEmail)
  const [confirmed, setConfirmed] = useState(false)
  const [saveResult, setSaveResult] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<ExposureResult | null>(null)
  const [monitoring, setMonitoring] = useState<MonitoredEmailItem[]>([])
  const [monitoringAuthorized, setMonitoringAuthorized] = useState(false)
  const [alerts, setAlerts] = useState<ExposureAlertItem[]>([])
  const [domains, setDomains] = useState<MonitoredDomainItem[]>([])
  const [newDomain, setNewDomain] = useState('')
  const [domainTokens, setDomainTokens] = useState<Record<string, { host: string; type: string; value: string }>>({})
  const [notice, setNotice] = useState('')

  async function refreshMonitoring() {
    const data = await exposureApi.listMonitoring(token)
    setMonitoring(data.items)
    setMonitoringAuthorized(data.monitoring_authorized)
  }
  async function refreshAlerts() {
    setAlerts((await exposureApi.listAlerts(token)).items)
  }
  async function refreshDomains() {
    setDomains((await exposureApi.listDomains(token)).items)
  }
  useEffect(() => { void refreshMonitoring(); void refreshAlerts(); void refreshDomains() }, [token])

  async function checkEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(''); setResult(null)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError(t.invalidEmail); return }
    if (!confirmed) { setError(t.needConfirm); return }
    setBusy(true)
    try { setResult(await exposureApi.checkEmail(email, confirmed, saveResult, token)) }
    catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  async function enableMonitoring() {
    setBusy(true); setError('')
    try {
      const response = await exposureApi.enableMonitoring(accountEmail, token)
      if (response.warning) setNotice(response.warning)
      await refreshMonitoring()
    } catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  async function setStatus(id: string, status: string) {
    setBusy(true); setError('')
    try { await exposureApi.setMonitoringStatus(id, status, token); await refreshMonitoring() }
    catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  async function deleteSubscription(id: string) {
    setBusy(true); setError('')
    try { await exposureApi.deleteMonitoring(id, token); await refreshMonitoring() }
    catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  async function registerDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const created = await exposureApi.createDomain(newDomain.trim(), token)
      setDomainTokens(previous => ({ ...previous, [created.id]: { host: created.verification_host, type: created.verification_record_type, value: created.verification_record_value } }))
      setNewDomain('')
      await refreshDomains()
    } catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  async function verifyDomain(id: string) {
    setBusy(true); setError('')
    try {
      const outcome = await exposureApi.verifyDomain(id, token)
      if (!outcome.verified) setError(t.verificationFailed)
      await refreshDomains()
    } catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  async function regenerateToken(id: string) {
    setBusy(true); setError('')
    try {
      const regenerated = await exposureApi.regenerateDomainToken(id, token)
      setDomainTokens(previous => ({ ...previous, [id]: { host: '@', type: 'TXT', value: regenerated.verification_record_value } }))
    } catch (cause) { setError(errorText(cause, t)) }
    finally { setBusy(false) }
  }

  const formattedDate = (value: string | null) => value ? new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka',
  }).format(new Date(value)) : t.neverChecked

  return <section className="work-panel exposure-panel">
    <div className="panel-heading"><h1>{t.title}</h1><p>{t.intro}</p></div>
    <Form lang={lang} onSubmit={checkEmail} autoComplete="off">
      <label htmlFor="exposure-email">{t.emailLabel}</label>
      <input id="exposure-email" type="email" required value={email} onChange={event => setEmail(event.target.value)} maxLength={320} />
      <label className="check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>{t.confirm}</span></label>
      <label className="check"><input type="checkbox" checked={saveResult} onChange={event => setSaveResult(event.target.checked)} /><span>{t.saveResult}</span></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.checking : t.check}</button>
    </Form>

    {result && <section className="workspace-section" aria-live="polite">
      {result.breach_count > 0 ? <>
        <h2>{t.breachesFound(result.breach_count)}</h2>
        <ul className="message-list">
          {result.breaches.map((breach, index) => <li key={`${breach.name}-${index}`} className="status-chip">
            <strong>{breach.name}</strong>
            {breach.breach_date && <div><small>{t.breachDate}: {breach.breach_date}</small></div>}
            {breach.exposed_categories.length > 0 && <div><small>{t.exposedTypes}: {breach.exposed_categories.join(', ')}</small></div>}
            {breach.verified !== null && <div><small>{breach.verified ? t.verified : t.unverified}</small></div>}
            {breach.reference_url && <div><a href={breach.reference_url} target="_blank" rel="noreferrer">{t.reference} ↗</a></div>}
          </li>)}
        </ul>
        <h3>{t.recommendations}</h3>
        <ul><li>{t.rec1}</li><li>{t.rec2}</li><li>{t.rec3}</li></ul>
      </> : <>
        <p>{t.noExposure}</p>
        <p className="hint">{t.noExposureNote}</p>
      </>}
      <p className="hint">{result.attribution} <a href={result.attribution_url} target="_blank" rel="noreferrer">xposedornot.com ↗</a></p>
    </section>}

    <PasswordChecker lang={lang} />

    <section className="workspace-section">
      <h2>{t.monitoring}</h2>
      <p>{t.monitoringIntro}</p>
      {notice && <p className="warning" role="status">{notice}</p>}
      {!monitoringAuthorized && <p className="warning">{t.monitoringUnauthorizedWarning}</p>}
      {monitoring.length === 0 && <button className="secondary" disabled={busy} onClick={() => void enableMonitoring()}>{t.enableMonitoring}</button>}
      <ul className="message-list">
        {monitoring.map(item => <li key={item.id}>
          <div><strong>{item.email}</strong> · {t.monitoringStatus}: {item.status}</div>
          <div><small>{t.lastChecked}: {formattedDate(item.last_checked_at)}</small></div>
          <div><small>{t.nextCheck}: {formattedDate(item.next_check_at)}</small></div>
          <div className="button-row">
            {item.status !== 'paused' && <button className="text-button" disabled={busy} onClick={() => void setStatus(item.id, 'paused')}>{t.pauseMonitoring}</button>}
            {item.status === 'paused' && <button className="text-button" disabled={busy} onClick={() => void setStatus(item.id, 'active')}>{t.resumeMonitoring}</button>}
            <button className="text-button" disabled={busy} onClick={() => void deleteSubscription(item.id)}>{t.deleteMonitoring}</button>
          </div>
        </li>)}
      </ul>
    </section>

    <section className="workspace-section">
      <h2>{t.alerts}</h2>
      {alerts.length ? <ul className="message-list">{alerts.map(alert => <li key={alert.id}><small>{formattedDate(alert.created_at)}</small><p>{alert.text}</p></li>)}</ul> : <p>{t.noAlerts}</p>}
    </section>

    <section className="workspace-section">
      <h2>{t.domains}</h2>
      <p>{t.domainIntro}</p>
      <Form lang={lang} onSubmit={registerDomain} autoComplete="off">
        <label htmlFor="exposure-domain">{t.domainLabel}</label>
        <input id="exposure-domain" required value={newDomain} onChange={event => setNewDomain(event.target.value)} maxLength={255} placeholder="example.com" />
        <button className="secondary" disabled={busy}>{t.registerDomain}</button>
      </Form>
      <ul className="message-list">
        {domains.map(domain => <li key={domain.id}>
          <div><strong>{domain.domain}</strong> · {domain.status === 'verified' ? t.verified_ : t.pending}</div>
          {domainTokens[domain.id] && <div className="credential">
            <p>{t.dnsInstruction}</p>
            <div><span>{t.host}</span><strong>{domainTokens[domain.id].host}</strong></div>
            <div><span>{t.recordType}</span><strong>{domainTokens[domain.id].type}</strong></div>
            <div><span>{t.value}</span><strong className="passphrase">{domainTokens[domain.id].value}</strong></div>
          </div>}
          <div className="button-row">
            {domain.status !== 'verified' && <button className="text-button" disabled={busy} onClick={() => void verifyDomain(domain.id)}>{t.verifyDomain}</button>}
            {domain.status !== 'verified' && <button className="text-button" disabled={busy} onClick={() => void regenerateToken(domain.id)}>{t.regenerateToken}</button>}
          </div>
          {domain.status === 'verified' && <p className="hint">{t.providerUnauthorized}</p>}
        </li>)}
      </ul>
    </section>
  </section>
}

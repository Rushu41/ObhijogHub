import { useState, type FormEvent } from 'react'
import { Form, useFeedbackError } from './Feedback'
import { publicApi, type Invite } from './api'
import { dateTime, statusLabel, ui, witnessText, type Lang } from './locales'

export default function WitnessPortal({ lang }: { lang: Lang }) {
  const t = witnessText[lang]
  const [token, setToken] = useState('')
  const [invite, setInvite] = useState<Invite | null>(null)
  const [sent, setSent] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [evidenceBusy, setEvidenceBusy] = useState(false)
  const [evidenceNotice, setEvidenceNotice] = useState('')
  const [error, setError] = useFeedbackError(lang)
  const [evidenceError, setEvidenceError] = useFeedbackError(lang)

  async function refreshInvite(rawToken: string) {
    const fresh = await publicApi.invitation(rawToken)
    setInvite(fresh)
    return fresh
  }

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(''); setEvidenceError(''); setEvidenceNotice('')
    try {
      await refreshInvite(token)
      setSent(false)
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await publicApi.statement({
        token,
        statement: String(form.get('statement')).trim(),
        contact: String(form.get('contact')).trim(),
        contact_consent: form.get('consent') === 'on',
        truth_attested: form.get('truth') === 'on',
      })
      setSent(true)
      await refreshInvite(token)
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(false)
    }
  }

  async function uploadEvidence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (data.get('approved') !== 'true') return
    data.set('token', token)
    setEvidenceBusy(true); setEvidenceError(''); setEvidenceNotice('')
    try {
      const result = await publicApi.witnessEvidence(data)
      form.reset()
      setEvidenceNotice(result.duplicate ? ui[lang].duplicateFile : `${t.sealedEvidence} SHA-256 ${result.sha256.slice(0, 16)}…`)
      await refreshInvite(token)
    } catch (cause) {
      setEvidenceError(cause)
    } finally {
      setEvidenceBusy(false)
    }
  }

  return (
    <section className="work-panel">
      <div className="panel-heading">
        <span className="eyebrow">{t.title}</span>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
        <p>{ui[lang].voluntary}</p>
      </div>

      {!invite ? (
        <Form lang={lang} onSubmit={lookup}>
          <label htmlFor="witness-token">{t.token}</label>
          <input
            id="witness-token"
            autoComplete="off"
            minLength={20}
            maxLength={200}
            value={token}
            onChange={event => setToken(event.target.value.trim())}
            required
          />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.open}</button>
        </Form>
      ) : (
        <>
          <div className="witness-status-card" data-testid="witness-case-status">
            <div className="case-head">
              <div>
                <small>{invite.complaint_id}</small>
                <h2>{invite.case_title}</h2>
              </div>
              {invite.case_status && (
                <span className="status-chip" data-testid="witness-status-chip">
                  {statusLabel(invite.case_status, lang)}
                </span>
              )}
            </div>
            <dl>
              <div>
                <dt>{t.caseStatus}</dt>
                <dd>{invite.case_status ? statusLabel(invite.case_status, lang) : '—'}</dd>
              </div>
              {invite.case_updated_at && (
                <div>
                  <dt>{t.updatedAt}</dt>
                  <dd>{dateTime(invite.case_updated_at, lang)}</dd>
                </div>
              )}
              <div>
                <dt>{ui[lang].expires}</dt>
                <dd>{dateTime(invite.expires_at, lang)}</dd>
              </div>
            </dl>
            <p className="studio-hint">{t.limitedNotice}</p>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true); setError('')
                void refreshInvite(token).catch(setError).finally(() => setBusy(false))
              }}
            >
              {t.refreshStatus}
            </button>
          </div>

          {sent || invite.status === 'submitted' ? (
            <p className="success-note" role="status">{sent ? t.sent : ui[lang].used}</p>
          ) : (
            <Form lang={lang} onSubmit={submit}>
              <label htmlFor="witness-statement">{t.statement}</label>
              <textarea
                className="resize-none"
                id="witness-statement"
                name="statement"
                minLength={20}
                maxLength={8000}
                rows={7}
                required
              />
              <label htmlFor="witness-contact">{t.contact}</label>
              <input id="witness-contact" name="contact" maxLength={320} required={consent} />
              <label className="check">
                <input type="checkbox" name="consent" checked={consent} onChange={e => setConsent(e.target.checked)} />
                <span>{t.consent}</span>
              </label>
              <label className="check">
                <input type="checkbox" name="truth" required />
                <span>{t.truth}</span>
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.send}</button>
            </Form>
          )}

          <section className="workspace-section witness-evidence">
            <h3>{t.evidenceTitle}</h3>
            <p>{t.evidenceIntro}</p>
            {invite.evidence.length > 0 ? (
              <ul className="evidence-list" data-testid="witness-evidence-list">
                {invite.evidence.map(item => (
                  <li key={item.evidence_id}>
                    <strong>{item.filename}</strong>
                    <small>SHA-256 {item.sha256}</small>
                    <small>{dateTime(item.local_sealed_at, lang)} · {item.timestamp_status}</small>
                    {item.integrity_failed && <p className="error">{ui[lang].integrity}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t.noEvidence}</p>
            )}

            {invite.can_upload_evidence ? (
              <Form lang={lang} onSubmit={uploadEvidence}>
                <label htmlFor="witness-evidence-file">
                  {t.chooseEvidence}
                  <small>{ui[lang].limits}</small>
                </label>
                <input
                  id="witness-evidence-file"
                  name="file"
                  type="file"
                  accept="image/png,image/jpeg,application/pdf,video/mp4,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.m4a"
                  required
                />
                <label htmlFor="witness-source-url">{ui[lang].sourceUrl}</label>
                <input id="witness-source-url" name="source_url" type="url" />
                <label className="check">
                  <input type="checkbox" name="approved" value="true" required />
                  <span>{t.approveEvidence}</span>
                </label>
                {evidenceError && <p className="error" role="alert">{evidenceError}</p>}
                {evidenceNotice && <p className="success-note" data-testid="witness-evidence-notice">{evidenceNotice}</p>}
                <button className="secondary" disabled={evidenceBusy}>
                  {evidenceBusy ? t.busy : t.uploadEvidence}
                </button>
              </Form>
            ) : (
              <p className="warning">{t.closedNoUpload}</p>
            )}
          </section>

          <button
            className="secondary"
            disabled={busy || evidenceBusy}
            onClick={() => {
              setInvite(null); setSent(false); setConsent(false); setToken('')
              setError(''); setEvidenceError(''); setEvidenceNotice('')
            }}
          >
            {ui[lang].replaceToken}
          </button>
        </>
      )}
    </section>
  )
}

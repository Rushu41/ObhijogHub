import { Form, useFeedbackError } from './Feedback'
import type { Invite } from './api'
import { useState, type FormEvent } from 'react'
import { publicApi } from './api'
import { dateTime, witnessText, ui, type Lang } from './locales'

export default function WitnessPortal({ lang }: { lang: Lang }) {
  const t = witnessText[lang]
  const [token, setToken] = useState('')
  const [invite, setInvite] = useState<Invite | null>(null)
  const [sent, setSent] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useFeedbackError(lang)

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try { setInvite(await publicApi.invitation(token)); setSent(false) }
    catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await publicApi.statement({ token, statement: String(form.get('statement')).trim(), contact: String(form.get('contact')).trim(), contact_consent: form.get('consent') === 'on', truth_attested: form.get('truth') === 'on' })
      setSent(true)
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }
  return <section className="work-panel">
    <div className="panel-heading"><span className="eyebrow">{t.title}</span><h1>{t.title}</h1><p>{t.intro}</p><p>{ui[lang].voluntary}</p></div>
    {!invite ? <Form lang={lang} onSubmit={lookup}><label htmlFor="witness-token">{t.token}</label><input id="witness-token" autoComplete="off" minLength={20} maxLength={200} value={token} onChange={event => setToken(event.target.value.trim())} required />{error && <p className="error" role="alert">{error}</p>}<button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.open}</button></Form> : sent || invite.status === 'submitted' ? <p className="success-note" role="status">{sent ? t.sent : ui[lang].used}</p> : <Form lang={lang} onSubmit={submit}><div className="credential"><span>{invite.complaint_id}</span><strong>{invite.case_title}</strong><small>{ui[lang].expires} · {dateTime(invite.expires_at, lang)}</small></div><label htmlFor="witness-statement">{t.statement}</label><textarea className="resize-none" id="witness-statement" name="statement" minLength={20} maxLength={8000} rows={7} required /><label htmlFor="witness-contact">{t.contact}</label><input id="witness-contact" name="contact" maxLength={320} required={consent} /><label className="check"><input type="checkbox" name="consent" checked={consent} onChange={e => setConsent(e.target.checked)} /><span>{t.consent}</span></label><label className="check"><input type="checkbox" name="truth" required /><span>{t.truth}</span></label>{error && <p className="error" role="alert">{error}</p>}<button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.send}</button></Form>}
    {invite && <button className="secondary" disabled={busy} onClick={() => { setInvite(null); setSent(false); setConsent(false); setToken(''); setError('') }}>{ui[lang].replaceToken}</button>}
  </section>
}

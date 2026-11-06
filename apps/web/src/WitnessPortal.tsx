import { useState, type FormEvent } from 'react'
import { post } from './api'
import type { Lang } from './locales'

type Invite = { status: string; complaint_id: string; case_title: string; expires_at: string }

const words = {
  bn: { title: 'সাক্ষীর বক্তব্য', intro: 'আমন্ত্রণের গোপন টোকেন লিখুন। মামলার ন্যূনতম তথ্যই দেখানো হবে।', token: 'সাক্ষী টোকেন', open: 'আমন্ত্রণ দেখুন', statement: 'আপনি নিজে কী দেখেছেন লিখুন', contact: 'আপনার ফোন বা ইমেইল (ঐচ্ছিক)', consent: 'এই মামলায় নিযুক্ত কর্মকর্তা প্রয়োজনে আমার সঙ্গে যোগাযোগ করতে পারবেন', truth: 'আমার জানা ও বিশ্বাস অনুযায়ী এই বক্তব্য সত্য ও সঠিক।', send: 'বক্তব্য জমা দিন', sent: 'আপনার বক্তব্য সংরক্ষিত হয়েছে।', busy: 'অপেক্ষা করুন…' },
  en: { title: 'Witness statement', intro: 'Enter the private invitation token. Only minimum case context is displayed.', token: 'Witness token', open: 'Open invitation', statement: 'Describe only what you personally saw', contact: 'Your phone or email (optional)', consent: 'The officer assigned to this case may contact me if needed', truth: 'To the best of my knowledge and belief, this statement is true and accurate.', send: 'Submit statement', sent: 'Your statement has been preserved.', busy: 'Working…' },
}

export default function WitnessPortal({ lang }: { lang: Lang }) {
  const t = words[lang]
  const [token, setToken] = useState('')
  const [invite, setInvite] = useState<Invite | null>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try { setInvite(await post<Invite>('/witness/invitation', { token })); setSent(false) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await post('/witness/statement', { token, statement: String(form.get('statement')).trim(), contact: String(form.get('contact')).trim(), contact_consent: form.get('consent') === 'on', truth_attested: form.get('truth') === 'on' })
      setSent(true)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  return <section className="work-panel">
    <div className="panel-heading"><span className="eyebrow">{t.title}</span><h1>{t.title}</h1><p>{t.intro}</p></div>
    {!invite ? <form onSubmit={lookup} noValidate><label htmlFor="witness-token">{t.token}</label><input id="witness-token" value={token} onChange={event => setToken(event.target.value.trim())} required />{error && <p className="error" role="alert">{error}</p>}<button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.open}</button></form> : sent ? <p className="success-note" role="status">{t.sent}</p> : <form onSubmit={submit} noValidate><div className="credential"><span>{invite.complaint_id}</span><strong>{invite.case_title}</strong></div><label htmlFor="witness-statement">{t.statement}</label><textarea className="resize-none" id="witness-statement" name="statement" minLength={20} maxLength={8000} rows={7} required /><label htmlFor="witness-contact">{t.contact}</label><input id="witness-contact" name="contact" /><label className="check"><input type="checkbox" name="consent" /><span>{t.consent}</span></label><label className="check"><input type="checkbox" name="truth" required /><span>{t.truth}</span></label>{error && <p className="error" role="alert">{error}</p>}<button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.send}</button></form>}
  </section>
}

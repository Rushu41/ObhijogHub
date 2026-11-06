import { useEffect, useState, type FormEvent } from 'react'
import { API, get, post } from './api'
import type { Lang } from './locales'

type Credentials = { complaint_id: string; passphrase: string }
type Message = { id: string; sender_role: string; body: string; at: string }
type Evidence = { evidence_id: string; filename: string; sha256: string; size: number; timestamp_status: string; integrity_failed: boolean }
type Props = { lang: Lang; credentials: Credentials; privacyLevel: number; assignedOfficerId: string | null; severity: string; status: string; onCaseChanged: () => Promise<void>; citizenToken: string | null }
type Draft = { version: number; text_bn: string; text_en: string; approved: boolean; disclaimer: string }
type Consent = { id: string; recipient_staff_id: string; fields: string; purpose: string; revoked: boolean }
type Witness = { id: string; status: string; label: string | null; relationship: string | null; statement: string | null; contact_consent: boolean; submitted_at: string | null }

const words = {
  bn: { messages: 'বার্তা', noMessages: 'এখনো কোনো বার্তা নেই।', send: 'বার্তা পাঠান',
    message: 'আপনার বার্তা', evidence: 'প্রমাণ সংরক্ষণ', select: 'ফাইল বাছুন',
    approve: 'আমি এই ফাইলটি জমা দিতে অনুমোদন দিচ্ছি', upload: 'অনুমোদিত ফাইল সংরক্ষণ করুন',
    noEvidence: 'এখনো কোনো প্রমাণ সংরক্ষিত হয়নি।', download: 'যাচাই করে ডাউনলোড',
    localTime: 'স্থানীয় সার্ভার সময়; বিশ্বস্ত টাইমস্ট্যাম্প নেই',
    demo: 'ডেভেলপমেন্ট ডেমো: এই OTP ফোনে পাঠানো হয় না; এখানে দেখানো হয়।',
    upgrade: 'পরিচয়ের স্তর উন্নত করুন', phone: 'মোবাইল নম্বর', startOtp: 'ডেমো OTP তৈরি করুন',
    otp: 'OTP কোড', verify: 'কোড যাচাই করুন', level: 'নতুন স্তর', name: 'নাম (স্তর ৩)',
    representative: 'প্রতিনিধির লিখিত অনুমোদনের বিবরণ (ঐচ্ছিক)', saveIdentity: 'পরিচয় সংরক্ষণ করুন',
    done: 'পরিচয়ের স্তর পরিবর্তিত হয়েছে।', loading: 'অপেক্ষা করুন…',
    draft: 'অভিযোগের খসড়া', approveDraft: 'খসড়া অনুমোদন করুন', draftWarning: 'প্রতিটি তথ্য যাচাই করুন। মিথ্যা অভিযোগের আইনগত পরিণতি হতে পারে। এটি আইনগত পরামর্শ নয়।',
    downloadPack: 'PDF প্রতিবেদন ডাউনলোড', consent: 'পরিচয় প্রকাশের সম্মতি',
    consentNote: 'শুধু আপনার মামলায় নিযুক্ত কর্মকর্তাকে নির্দিষ্ট উদ্দেশ্যে পরিচয় দেখানো হবে।',
    purpose: 'কেন পরিচয় প্রয়োজন', fields: 'যে তথ্য দেখাতে চান', grant: 'সম্মতি দিন', revoke: 'সম্মতি প্রত্যাহার',
    witnesses: 'সাক্ষী আমন্ত্রণ', witnessLabel: 'সাক্ষীকে চিনতে আপনার দেওয়া নাম', relationship: 'ঘটনার সঙ্গে সম্পর্ক', inviteWitness: 'গোপন সাক্ষী টোকেন তৈরি করুন', witnessToken: 'এই টোকেন সাক্ষীকে ব্যক্তিগতভাবে দিন', noWitnesses: 'এখনো কোনো সাক্ষী আমন্ত্রণ নেই।',
    raiseSeverity: 'গুরুত্ব বাড়ানোর অনুরোধ', severityReason: 'কেন জরুরি হয়েছে', requestRaise: 'গুরুত্ব বাড়ান',
    reopen: 'বন্ধ হওয়া প্রতিবেদন পুনরায় খুলুন (৩০ দিনের মধ্যে)', reopenReason: 'পুনরায় খোলার কারণ', requestReopen: 'পুনরায় খুলুন',
  },
  en: { messages: 'Case messages', noMessages: 'No messages yet.', send: 'Send message',
    message: 'Your message', evidence: 'Preserve evidence', select: 'Choose a file',
    approve: 'I approve submitting this file', upload: 'Preserve approved file',
    noEvidence: 'No evidence has been preserved yet.', download: 'Verify and download',
    localTime: 'Local server time; no trusted timestamp',
    demo: 'Development demo: the OTP is shown here and is not sent to the phone.',
    upgrade: 'Upgrade identity level', phone: 'Mobile number', startOtp: 'Create demo OTP',
    otp: 'OTP code', verify: 'Verify code', level: 'New level', name: 'Name (Level 3)',
    representative: 'Written representative authorisation details (optional)', saveIdentity: 'Save identity',
    done: 'Identity level updated.', loading: 'Working…',
    draft: 'Complaint draft', approveDraft: 'Approve draft', draftWarning: 'Check every statement. A false complaint may have legal consequences. This is not legal advice.',
    downloadPack: 'Download PDF report pack', consent: 'Identity disclosure consent',
    consentNote: 'Only the officer assigned to your case can view the selected fields for the stated purpose.',
    purpose: 'Purpose of disclosure', fields: 'Fields to disclose', grant: 'Grant consent', revoke: 'Revoke consent',
    witnesses: 'Witness invitations', witnessLabel: 'Private label for this witness', relationship: 'Relationship to the incident', inviteWitness: 'Create private witness token', witnessToken: 'Share this token privately with the witness', noWitnesses: 'No witness invitations yet.',
    raiseSeverity: 'Raise case severity', severityReason: 'Why this is more urgent', requestRaise: 'Raise severity',
    reopen: 'Reopen a closed case (within 30 days)', reopenReason: 'Reason for reopening', requestReopen: 'Reopen case',
  },
}

export default function CaseWorkspace({ lang, credentials, privacyLevel, assignedOfficerId, severity, status, onCaseChanged, citizenToken }: Props) {
  const t = words[lang]
  const [messages, setMessages] = useState<Message[]>([])
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [challenge, setChallenge] = useState('')
  const [developmentCode, setDevelopmentCode] = useState('')
  const [verified, setVerified] = useState(false)
  const [level, setLevel] = useState(privacyLevel)
  const [done, setDone] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [consents, setConsents] = useState<Consent[]>([])
  const [currentSeverity, setCurrentSeverity] = useState(severity)
  const [currentStatus, setCurrentStatus] = useState(status)
  const [witnesses, setWitnesses] = useState<Witness[]>([])
  const [witnessToken, setWitnessToken] = useState('')

  async function refresh() {
    const [m, e, d, c] = await Promise.all([
      post<{ items: Message[] }>('/cases/messages/list', credentials),
      post<{ items: Evidence[] }>('/evidence/certificate', credentials),
      post<Draft>('/cases/draft', credentials).catch(() => null),
      post<{ items: Consent[] }>('/cases/consent/list', credentials),
    ])
    setMessages(m.items)
    setEvidence(e.items)
    setDraft(d)
    setConsents(c.items)
  }
  useEffect(() => { void refresh().catch(() => setError('Could not load case activity.')) }, [credentials.complaint_id, credentials.passphrase])
  useEffect(() => { if (citizenToken) void refreshWitnesses() }, [citizenToken, credentials.complaint_id])

  async function refreshWitnesses() {
    if (!citizenToken) return
    const result = await get<{ items: Witness[] }>(`/citizens/cases/${credentials.complaint_id}/witnesses`, citizenToken)
    setWitnesses(result.items)
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = event.currentTarget
    try {
      await post('/cases/messages', { ...credentials, body: String(new FormData(form).get('body')).trim() })
      form.reset(); await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = event.currentTarget
    const data = new FormData(form)
    data.set('complaint_id', credentials.complaint_id)
    data.set('passphrase', credentials.passphrase)
    data.set('approved', 'true')
    try {
      const response = await fetch(`${API}/api/v1/evidence/upload`, { method: 'POST', body: data, cache: 'no-store' })
      if (!response.ok) throw new Error((await response.json()).detail || `Upload failed (${response.status})`)
      form.reset(); await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function download(item: Evidence) {
    setError('')
    try {
      const response = await fetch(`${API}/api/v1/evidence/${item.evidence_id}/download`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials), cache: 'no-store',
      })
      if (!response.ok) throw new Error((await response.json()).detail || 'Verification failed')
      const url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = item.filename
      anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  async function startOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const phone = String(new FormData(event.currentTarget).get('phone')).trim()
      const result = await post<{ challenge_id: string; development_code: string }>('/cases/identity/otp/start', { ...credentials, phone })
      setChallenge(result.challenge_id); setDevelopmentCode(result.development_code)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await post('/cases/identity/otp/verify', { ...credentials, challenge_id: challenge,
        code: String(new FormData(event.currentTarget).get('code')) })
      setVerified(true)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function upgrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    const nextLevel = Number(form.get('level'))
    try {
      await post('/cases/identity/upgrade', { ...credentials, challenge_id: challenge,
        level: nextLevel, name: String(form.get('name') || '').trim() || null,
        representative: String(form.get('representative') || '').trim() || null })
      setLevel(nextLevel); setDone(true); await onCaseChanged()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function approveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await post('/cases/draft/approve', { ...credentials,
        text_bn: String(form.get('text_bn')), text_en: String(form.get('text_en')) })
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function downloadPack() {
    setError('')
    try {
      const response = await fetch(`${API}/api/v1/cases/report-pack`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials), cache: 'no-store',
      })
      if (!response.ok) throw new Error((await response.json()).detail || 'Report pack unavailable')
      const url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a'); anchor.href = url
      anchor.download = `${credentials.complaint_id}.pdf`; anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  async function grantConsent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!assignedOfficerId) return
    setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await post('/cases/consent/grant', { ...credentials,
        recipient_staff_id: assignedOfficerId,
        purpose: String(form.get('purpose')).trim(), fields: String(form.get('fields')) })
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function revokeConsent(id: string) {
    setBusy(true); setError('')
    try { await post('/cases/consent/revoke', { ...credentials, consent_id: id }); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function raise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = event.currentTarget
    try {
      const result = await post<{ severity: string }>('/cases/severity/raise', {
        ...credentials, severity: String(new FormData(form).get('severity')),
        reason: String(new FormData(form).get('reason')).trim(),
      })
      setCurrentSeverity(result.severity); form.reset(); await onCaseChanged()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function reopen(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const result = await post<{ status: string }>('/cases/reopen', {
        ...credentials, reason: String(new FormData(event.currentTarget).get('reason')).trim(),
      })
      setCurrentStatus(result.status); await onCaseChanged()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function inviteWitness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!citizenToken) return
    setBusy(true); setError(''); setWitnessToken('')
    const form = event.currentTarget
    const data = new FormData(form)
    try {
      const result = await post<{ witness_token: string }>(`/citizens/cases/${credentials.complaint_id}/witnesses`, {
        label: String(data.get('label')).trim(), relationship: String(data.get('relationship')).trim(),
      }, citizenToken)
      setWitnessToken(result.witness_token); form.reset(); await refreshWitnesses()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  return <div className="workspace">
    {error && <p className="error" role="alert">{error}</p>}
    {citizenToken && <section className="workspace-section"><h3>{t.witnesses}</h3>{witnessToken && <div className="credential witness-token"><span>{t.witnessToken}</span><strong>{witnessToken}</strong></div>}{witnesses.length ? <ul className="message-list">{witnesses.map(item => <li key={item.id}><strong>{item.label || item.relationship || item.id}</strong><small>{item.status}{item.submitted_at ? ` · ${new Date(item.submitted_at).toLocaleString()}` : ''}</small>{item.statement && <p>{item.statement}</p>}</li>)}</ul> : <p>{t.noWitnesses}</p>}<form onSubmit={inviteWitness} noValidate><label htmlFor="witness-label">{t.witnessLabel}</label><input id="witness-label" name="label" maxLength={200} /><label htmlFor="witness-relationship">{t.relationship}</label><input id="witness-relationship" name="relationship" maxLength={200} /><button className="secondary" disabled={busy}>{t.inviteWitness}</button></form></section>}
    {currentStatus === 'Closed' ? <section className="workspace-section"><h3>{t.reopen}</h3><form onSubmit={reopen} noValidate><label htmlFor="reopen-reason">{t.reopenReason}</label><textarea className="resize-none" id="reopen-reason" name="reason" minLength={5} maxLength={500} required rows={3} /><button className="secondary" disabled={busy}>{t.requestReopen}</button></form></section> : currentSeverity !== 'Critical' && <section className="workspace-section"><h3>{t.raiseSeverity}</h3><form onSubmit={raise} noValidate><label htmlFor="victim-severity">{t.raiseSeverity}</label><select id="victim-severity" name="severity" defaultValue="" required> <option value="" disabled>{currentSeverity}</option>{['Medium', 'High', 'Critical'].filter(value => ['Low', 'Medium', 'High', 'Critical'].indexOf(value) > ['Low', 'Medium', 'High', 'Critical'].indexOf(currentSeverity)).map(value => <option key={value}>{value}</option>)}</select><label htmlFor="severity-reason">{t.severityReason}</label><textarea className="resize-none" id="severity-reason" name="reason" minLength={5} maxLength={500} required rows={3} /><button className="secondary" disabled={busy}>{t.requestRaise}</button></form></section>}
    <section className="workspace-section"><h3>{t.messages}</h3>
      {messages.length ? <ul className="message-list">{messages.map(m => <li key={m.id}><small>{m.sender_role} · {new Date(m.at).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-BD', { timeZone: 'Asia/Dhaka' })}</small><p>{m.body}</p></li>)}</ul> : <p>{t.noMessages}</p>}
      <form onSubmit={send} noValidate><label htmlFor="case-message">{t.message}</label><textarea className="resize-none" id="case-message" name="body" required maxLength={3000} rows={3} /><button className="secondary" disabled={busy}>{busy ? t.loading : t.send}</button></form>
    </section>
    <section className="workspace-section"><h3>{t.evidence}</h3>
      {evidence.length ? <ul className="evidence-list">{evidence.map(item => <li key={item.evidence_id}><strong>{item.filename}</strong><small>SHA-256 {item.sha256}</small><small>{t.localTime}</small><button className="secondary" onClick={() => void download(item)} disabled={item.integrity_failed}>{t.download}</button></li>)}</ul> : <p>{t.noEvidence}</p>}
      <form onSubmit={upload} noValidate><label htmlFor="case-file">{t.select}</label><input id="case-file" name="file" type="file" accept="image/png,image/jpeg,application/pdf,video/mp4" required /><label htmlFor="source-url">{lang === 'bn' ? 'উৎসের লিংক (ঐচ্ছিক)' : 'Source URL (optional)'}</label><input id="source-url" name="source_url" type="url" /><label className="check"><input type="checkbox" required /><span>{t.approve}</span></label><button className="secondary" disabled={busy}>{busy ? t.loading : t.upload}</button></form>
    </section>
    {draft && <section className="workspace-section"><h3>{t.draft}</h3><p className="warning">{t.draftWarning}</p>
      {draft.approved ? <button className="secondary" onClick={() => void downloadPack()}>{t.downloadPack}</button> :
        <form onSubmit={approveDraft} noValidate><label htmlFor="draft-bn">বাংলা</label><textarea className="resize-none" id="draft-bn" name="text_bn" defaultValue={draft.text_bn} minLength={20} required rows={8} /><label htmlFor="draft-en">English</label><textarea className="resize-none" id="draft-en" name="text_en" defaultValue={draft.text_en} minLength={20} required rows={8} /><label className="check"><input type="checkbox" required /><span>{t.draftWarning}</span></label><button className="secondary" disabled={busy}>{t.approveDraft}</button></form>}
    </section>}
    {assignedOfficerId && level >= 2 && <section className="workspace-section"><h3>{t.consent}</h3><p>{t.consentNote}</p>
      {consents.filter(c => !c.revoked).map(c => <div className="credential" key={c.id}><span>{c.purpose} · {c.fields}</span><button className="secondary" onClick={() => void revokeConsent(c.id)} disabled={busy}>{t.revoke}</button></div>)}
      <form onSubmit={grantConsent} noValidate><label htmlFor="consent-purpose">{t.purpose}</label><input id="consent-purpose" name="purpose" minLength={10} required /><label htmlFor="consent-fields">{t.fields}</label><select id="consent-fields" name="fields"><option value="phone">{t.phone}</option>{level >= 3 && <><option value="name">{t.name}</option><option value="phone,name">{t.phone} + {t.name}</option></>}</select><button className="secondary" disabled={busy}>{t.grant}</button></form>
    </section>}
    {level < 3 && <section className="workspace-section"><h3>{t.upgrade}</h3><p className="warning">{t.demo}</p>
      {!challenge && <form onSubmit={startOtp} noValidate><label htmlFor="phone">{t.phone}</label><input id="phone" name="phone" inputMode="tel" required /><button className="secondary" disabled={busy}>{t.startOtp}</button></form>}
      {challenge && !verified && <form onSubmit={verifyOtp} noValidate><p>{t.demo} <strong>{developmentCode}</strong></p><label htmlFor="otp-code">{t.otp}</label><input id="otp-code" name="code" inputMode="numeric" pattern="[0-9]{6}" required /><button className="secondary" disabled={busy}>{t.verify}</button></form>}
      {verified && !done && <form onSubmit={upgrade} noValidate><label htmlFor="level">{t.level}</label><select id="level" name="level" defaultValue={level < 2 ? '2' : '3'}><option value="2" disabled={level >= 2}>2 · Confidential</option><option value="3">3 · Verified</option></select><label htmlFor="name">{t.name}</label><input id="name" name="name" /><label htmlFor="representative">{t.representative}</label><textarea className="resize-none" id="representative" name="representative" rows={2} /><button className="secondary" disabled={busy}>{t.saveIdentity}</button></form>}
      {done && <p role="status">{t.done}</p>}
    </section>}
  </div>
}

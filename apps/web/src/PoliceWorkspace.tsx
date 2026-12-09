import { useEffect, useRef, useState, type FormEvent } from 'react'
import { API, ApiError, forensicsApi, get, post } from './api'
import { ForensicsPanel } from './EvidenceForensics'
import type { Lang } from './locales'

type Item = { id: string; complaint_id: string; severity: string; status: string }
type Witness = { id: string; label: string | null; relationship: string | null; statement: string | null; contact_consent: boolean; truth_attested: boolean }
type Evidence = { id: string; filename: string; sha256: string; derivative_available: boolean; forensics_available?: boolean }
const words = {
  bn: { title: 'পুলিশ পাইলট সারি', disabled: 'পাইলট বন্ধ অথবা ইউনিট কনফিগার করা হয়নি। কোনো বাস্তব পুলিশ সংযোগ নেই।', pilotNotice: 'এটি শুধু অভ্যন্তরীণ পাইলট কর্মপ্রবাহ। অবস্থা বদলালে কোনো বাহ্যিক পুলিশ বা প্ল্যাটফর্মে তথ্য পাঠানো হয় না।', loading: 'পাইলটের অবস্থা দেখা হচ্ছে…', retry: 'আবার চেষ্টা করুন', hide: 'সংবেদনশীল তথ্য আড়াল করুন', claim: 'কেস গ্রহণ করুন', action: 'অবস্থা হালনাগাদ', reason: 'কারণ', save: 'পরবর্তী ধাপ সংরক্ষণ', identity: 'সম্মতি যাচাই করে পরিচয় দেখুন', identityNote: 'পরিচয় শুধু নিযুক্ত কর্মকর্তা এবং সক্রিয় সম্মতিতে দেখা যায়; প্রতিবার দেখার ঘটনা লগ হয়।', empty: 'এই ইউনিটে কোনো কেস নেই।', witnesses: 'সাক্ষীর বক্তব্য দেখুন', contact: 'সাক্ষীর সম্মত যোগাযোগ দেখুন', noWitnesses: 'কোনো জমা দেওয়া সাক্ষীর বক্তব্য নেই।', evidence: 'প্রমাণের তালিকা', evidenceNote: 'শুধু পরিচয়মুক্ত ছবি দেখানো হয়। প্রতিবার দেখার ঘটনা অডিটে যুক্ত হয়; মূল ফাইল প্রকাশ করা হয় না।', noEvidence: 'এই কেসে কোনো প্রমাণ নেই।', noDerivative: 'এই ফাইলের পরিচয়মুক্ত ছবি নেই।', revealEvidence: 'ছবি দেখতে ক্লিক করুন', hideEvidence: 'ছবি আড়াল করুন' },
  en: { title: 'Police pilot queue', disabled: 'The pilot is disabled or no unit is configured. There is no live police integration.', pilotNotice: 'Internal partner pilot workflow only. Changing a status sends nothing to an external police or platform system.', loading: 'Checking pilot availability…', retry: 'Retry', hide: 'Hide sensitive details', claim: 'Claim case', action: 'Update status', reason: 'Reason', save: 'Save next step', identity: 'Check consent and reveal identity', identityNote: 'Only the assigned officer can view identity with active consent. Every view is logged.', empty: 'No cases for this unit.', witnesses: 'View witness statements', contact: 'Reveal consented witness contact', noWitnesses: 'No witness statements have been submitted.', evidence: 'Evidence list', evidenceNote: 'Only a sanitised image is shown. Each reveal is audited; the original file is never made public.', noEvidence: 'No evidence for this case.', noDerivative: 'No sanitised image is available for this file.', revealEvidence: 'Reveal image deliberately', hideEvidence: 'Hide image' },
}
const next: Record<string, string> = { 'Claimed': 'Investigation started', 'Investigation started': 'Platform request sent', 'Platform request sent': 'Action taken', 'Action taken': 'Closed' }

export default function PoliceWorkspace({ lang, staff }: { lang: Lang; staff: { token: string } }) {
  const t = words[lang]
  const [items, setItems] = useState<Item[]>([])
  const [disabled, setDisabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [identity, setIdentity] = useState<{ caseId: string; fields: Record<string, string> } | null>(null)
  const [witnesses, setWitnesses] = useState<Record<string, Witness[]>>({})
  const [witnessContact, setWitnessContact] = useState<{ caseId: string; value: string } | null>(null)
  const [evidence, setEvidence] = useState<Record<string, Evidence[]>>({})
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const imageUrls = useRef<Set<string>>(new Set())
  const pendingReveal = useRef<AbortController | null>(null)
  function clearEvidence() {
    pendingReveal.current?.abort()
    pendingReveal.current = null
    imageUrls.current.forEach(url => URL.revokeObjectURL(url))
    imageUrls.current.clear()
    setEvidence({}); setRevealed({})
  }
  async function refresh() {
    setLoading(true); setError(''); setIdentity(null); setWitnessContact(null); setWitnesses({}); clearEvidence()
    try { setItems((await get<{ items: Item[] }>('/police/queue', staff.token)).items); setDisabled(false) }
    catch (cause) {
      setItems([])
      if (cause instanceof ApiError && cause.status === 503) { setDisabled(true) }
      else { setDisabled(false); setError(cause instanceof Error ? cause.message : String(cause)) }
    } finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [staff.token])
  useEffect(() => () => { pendingReveal.current?.abort(); imageUrls.current.forEach(url => URL.revokeObjectURL(url)); imageUrls.current.clear() }, [])
  async function claim(id: string) {
    setBusy(true); setError('')
    try { await post(`/police/cases/${id}/claim`, {}, staff.token); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function update(event: FormEvent<HTMLFormElement>, id: string, status: string) {
    event.preventDefault(); setBusy(true); setError('')
    const reason = String(new FormData(event.currentTarget).get('reason')).trim()
    try { await post(`/police/cases/${id}/action`, { status, reason }, staff.token); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function showIdentity(id: string) {
    setBusy(true); setError(''); setIdentity(null); setWitnessContact(null)
    try { setIdentity({ caseId: id, fields: await post<Record<string, string>>(`/police/cases/${id}/identity`, {}, staff.token) }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function showWitnesses(id: string) {
    setBusy(true); setError(''); setIdentity(null); setWitnessContact(null)
    try {
      const result = await get<{ items: Witness[] }>(`/police/cases/${id}/witnesses`, staff.token)
      setWitnesses(previous => ({ ...previous, [id]: result.items }))
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function showWitnessContact(caseId: string, witnessId: string) {
    setBusy(true); setError(''); setIdentity(null); setWitnessContact(null)
    try { setWitnessContact({ caseId, value: (await post<{ contact: string }>(`/police/cases/${caseId}/witnesses/${witnessId}/contact`, {}, staff.token)).contact }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function showEvidence(caseId: string) {
    setBusy(true); setError(''); setIdentity(null); setWitnessContact(null); clearEvidence()
    try {
      const result = await get<{ items: Evidence[] }>(`/police/cases/${encodeURIComponent(caseId)}/evidence`, staff.token)
      setEvidence({ [caseId]: result.items })
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function revealEvidence(caseId: string, item: Evidence) {
    if (!item.derivative_available) return
    setBusy(true); setError('')
    const controller = new AbortController()
    pendingReveal.current = controller
    try {
      const response = await fetch(`${API}/api/v1/police/cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(item.id)}/reveal`, {
        method: 'POST', headers: { Authorization: `Bearer ${staff.token}` }, cache: 'no-store', signal: controller.signal,
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(typeof body.detail === 'string' ? body.detail : `Reveal failed (${response.status})`)
      }
      const blob = await response.blob()
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      imageUrls.current.add(url)
      setRevealed(previous => ({ ...previous, [item.id]: url }))
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { if (pendingReveal.current === controller) pendingReveal.current = null; setBusy(false) }
  }
  function hideEvidence(evidenceId: string) {
    const url = revealed[evidenceId]
    if (url) { URL.revokeObjectURL(url); imageUrls.current.delete(url) }
    setRevealed(previous => { const next = { ...previous }; delete next[evidenceId]; return next })
  }
  return <div className="review-workspace">
    <h2>{t.title}</h2><p className="privacy-note">{t.pilotNotice}</p>
    {loading && <p role="status">{t.loading}</p>}
    {disabled && <p className="warning" role="status">{t.disabled}</p>}
    {error && <p className="error" role="alert">{error} <button className="text-button" onClick={() => void refresh()}>{t.retry}</button></p>}
    {!loading && !disabled && !error && !items.length && <p>{t.empty}</p>}
    {items.map(item => <section className="workspace-section" key={item.id}>
      <h3>{item.complaint_id} · {item.severity}</h3><p>{item.status}</p>
      {item.status === 'Sent to unit' && <button className="secondary" disabled={busy} onClick={() => void claim(item.id)}>{t.claim}</button>}
      {next[item.status] && <form onSubmit={event => void update(event, item.id, next[item.status])} noValidate><label htmlFor={`reason-${item.id}`}>{t.reason}</label><input id={`reason-${item.id}`} name="reason" required minLength={5} /><button className="secondary" disabled={busy}>{t.save}: {next[item.status]}</button></form>}
      {item.status !== 'Sent to unit' && <>
        <p className="privacy-note">{t.identityNote}</p>
        <div className="button-row"><button className="secondary" disabled={busy} onClick={() => void showIdentity(item.id)}>{t.identity}</button><button className="secondary" disabled={busy} onClick={() => void showWitnesses(item.id)}>{t.witnesses}</button><button className="secondary" disabled={busy} onClick={() => void showEvidence(item.id)}>{t.evidence}</button></div>
        {witnesses[item.id] && (witnesses[item.id].length ? <ul className="message-list">{witnesses[item.id].map(witness => <li key={witness.id}><strong>{witness.label || witness.relationship || witness.id}</strong><small>{witness.truth_attested ? 'truth attested' : 'not attested'}</small>{witness.statement && <p>{witness.statement}</p>}<button className="text-button" disabled={!witness.contact_consent || busy} onClick={() => void showWitnessContact(item.id, witness.id)}>{t.contact}</button></li>)}</ul> : <p>{t.noWitnesses}</p>)}
        {evidence[item.id] && <div><p className="privacy-note">{t.evidenceNote}</p>{evidence[item.id].length ? <ul className="evidence-list">{evidence[item.id].map(file => <li key={file.id}><strong>{file.filename}</strong><small>SHA-256 {file.sha256}</small>{file.derivative_available ? revealed[file.id] ? <><img className="revealed-evidence" src={revealed[file.id]} alt={file.filename} /><button className="text-button" onClick={() => hideEvidence(file.id)}>{t.hideEvidence}</button></> : <button className="secondary" disabled={busy} onClick={() => void revealEvidence(item.id, file)}>{t.revealEvidence}</button> : <small>{t.noDerivative}</small>}{file.forensics_available && <ForensicsPanel lang={lang} load={() => forensicsApi.staff('police', item.id, file.id, staff.token)} loadMap={() => forensicsApi.staffMap('police', item.id, file.id, staff.token)} />}</li>)}</ul> : <p>{t.noEvidence}</p>}</div>}
      </>}
      {identity?.caseId === item.id && <div className="credential" role="status"><span>{t.identity}</span>{Object.entries(identity.fields).map(([field, value]) => <strong key={field}>{field}: {value}</strong>)}<button className="text-button" onClick={() => setIdentity(null)}>{t.hide}</button></div>}
      {witnessContact?.caseId === item.id && <div className="credential" role="status"><span>{t.contact}</span><strong>{witnessContact.value}</strong><button className="text-button" onClick={() => setWitnessContact(null)}>{t.hide}</button></div>}
    </section>)}
  </div>
}

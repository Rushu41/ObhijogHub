import { useEffect, useState, type FormEvent } from 'react'
import { get, post } from './api'
import type { Lang } from './locales'

type Item = { id: string; complaint_id: string; severity: string; status: string }
type Witness = { id: string; label: string | null; relationship: string | null; statement: string | null; contact_consent: boolean; truth_attested: boolean }
const words = {
  bn: { title: 'পুলিশ পাইলট সারি', disabled: 'পাইলট বন্ধ অথবা ইউনিট কনফিগার করা হয়নি। কোনো বাস্তব পুলিশ সংযোগ নেই।', claim: 'কেস গ্রহণ করুন', action: 'অবস্থা হালনাগাদ', reason: 'কারণ', save: 'পরবর্তী ধাপ সংরক্ষণ', identity: 'সম্মতি যাচাই করে পরিচয় দেখুন', identityNote: 'পরিচয় শুধু নিযুক্ত কর্মকর্তা এবং সক্রিয় সম্মতিতে দেখা যায়; প্রতিবার দেখার ঘটনা লগ হয়।', empty: 'এই ইউনিটে কোনো কেস নেই।', witnesses: 'সাক্ষীর বক্তব্য দেখুন', contact: 'সাক্ষীর সম্মত যোগাযোগ দেখুন', noWitnesses: 'কোনো জমা দেওয়া সাক্ষীর বক্তব্য নেই।' },
  en: { title: 'Police pilot queue', disabled: 'The pilot is disabled or no unit is configured. There is no live police integration.', claim: 'Claim case', action: 'Update status', reason: 'Reason', save: 'Save next step', identity: 'Check consent and reveal identity', identityNote: 'Only the assigned officer can view identity with active consent. Every view is logged.', empty: 'No cases for this unit.', witnesses: 'View witness statements', contact: 'Reveal consented witness contact', noWitnesses: 'No witness statements have been submitted.' },
}
const next: Record<string, string> = { 'Claimed': 'Investigation started', 'Investigation started': 'Platform request sent', 'Platform request sent': 'Action taken', 'Action taken': 'Closed' }

export default function PoliceWorkspace({ lang, staff }: { lang: Lang; staff: { token: string } }) {
  const t = words[lang]
  const [items, setItems] = useState<Item[]>([])
  const [disabled, setDisabled] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [identity, setIdentity] = useState<Record<string, string> | null>(null)
  const [witnesses, setWitnesses] = useState<Record<string, Witness[]>>({})
  const [witnessContact, setWitnessContact] = useState('')
  async function refresh() {
    try { setItems((await get<{ items: Item[] }>('/police/queue', staff.token)).items); setDisabled(false) }
    catch { setDisabled(true) }
  }
  useEffect(() => { void refresh() }, [staff.token])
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
    setBusy(true); setError(''); setIdentity(null)
    try { setIdentity(await post<Record<string, string>>(`/police/cases/${id}/identity`, {}, staff.token)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function showWitnesses(id: string) {
    setBusy(true); setError(''); setWitnessContact('')
    try {
      const result = await get<{ items: Witness[] }>(`/police/cases/${id}/witnesses`, staff.token)
      setWitnesses(previous => ({ ...previous, [id]: result.items }))
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function showWitnessContact(caseId: string, witnessId: string) {
    setBusy(true); setError(''); setWitnessContact('')
    try { setWitnessContact((await post<{ contact: string }>(`/police/cases/${caseId}/witnesses/${witnessId}/contact`, {}, staff.token)).contact) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  return <div className="review-workspace"><h2>{t.title}</h2>{disabled && <p className="warning">{t.disabled}</p>}{error && <p className="error" role="alert">{error}</p>}{!disabled && !items.length && <p>{t.empty}</p>}
    {items.map(item => <section className="workspace-section" key={item.id}><h3>{item.complaint_id} · {item.severity}</h3><p>{item.status}</p>{item.status === 'Sent to unit' && <button className="secondary" disabled={busy} onClick={() => void claim(item.id)}>{t.claim}</button>}{next[item.status] && <form onSubmit={event => void update(event, item.id, next[item.status])} noValidate><label htmlFor={`reason-${item.id}`}>{t.reason}</label><input id={`reason-${item.id}`} name="reason" required minLength={5} /><button className="secondary" disabled={busy}>{t.save}: {next[item.status]}</button></form>}{item.status !== 'Sent to unit' && <><p className="privacy-note">{t.identityNote}</p><div className="button-row"><button className="secondary" disabled={busy} onClick={() => void showIdentity(item.id)}>{t.identity}</button><button className="secondary" disabled={busy} onClick={() => void showWitnesses(item.id)}>{t.witnesses}</button></div>{witnesses[item.id] && (witnesses[item.id].length ? <ul className="message-list">{witnesses[item.id].map(witness => <li key={witness.id}><strong>{witness.label || witness.relationship || witness.id}</strong><small>{witness.truth_attested ? 'truth attested' : 'not attested'}</small>{witness.statement && <p>{witness.statement}</p>}<button className="text-button" disabled={!witness.contact_consent || busy} onClick={() => void showWitnessContact(item.id, witness.id)}>{t.contact}</button></li>)}</ul> : <p>{t.noWitnesses}</p>)}</>}</section>)}
    {identity && <div className="credential" role="status"><span>{t.identity}</span>{Object.entries(identity).map(([field, value]) => <strong key={field}>{field}: {value}</strong>)}</div>}
    {witnessContact && <div className="credential" role="status"><span>{t.contact}</span><strong>{witnessContact}</strong></div>}
  </div>
}

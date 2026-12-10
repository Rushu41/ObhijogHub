import { useEffect, useRef, useState, type FormEvent } from 'react'
import { API, forensicsApi, get, post } from './api'
import { ForensicsPanel } from './EvidenceForensics'
import type { Lang } from './locales'

type Staff = { token: string; role: string }
type ReviewClock = { review_due_at?: string | null; review_overdue?: boolean; review_escalated_at?: string | null }
type QueueItem = ReviewClock & { id: string; complaint_id: string; title: string; severity: string; status: string; created_at: string }
type Detail = ReviewClock & { id: string; complaint_id: string; title: string; description: string; severity: string; status: string; targeted_person: boolean; safety_signals: string; privacy_level: number; citizen_linked: boolean; false_report_recorded: boolean }
type Category = { slug: string; name_en: string; name_bn: string }
type Note = { id: string; body: string; at: string }
type Message = { id: string; body: string; at: string; sender_role: string }
type Prediction = { id: string; label: string; confidence: number; provider: string; model_version: string; review_state: string }
type EvidenceMeta = { id: string; filename: string; sha256: string; uploader_role?: string; derivative_available: boolean; integrity_failed: boolean; forensics_available?: boolean }
type Witness = { id: string; status: string; label: string | null; relationship: string | null; statement: string | null; contact_consent: boolean; truth_attested: boolean; submitted_at: string | null }
type Appeal = { id: string; complaint_id: string | null; case_id: string | null; status: string; submitted_at: string; finding_status: string | null }
type AppealDetail = Appeal & { statement: string; finding_reason: string | null }

const words = {
  bn: { queue: 'পর্যালোচনার সারি', empty: 'এই মুহূর্তে কোনো প্রতিবেদন নেই।', open: 'দেখুন',
    back: 'সারিতে ফিরে যান', decision: 'মানব পর্যালোচনার সিদ্ধান্ত', category: 'সম্ভাব্য ধরন',
    none: 'ধরন বাছা হয়নি', severity: 'গুরুত্ব', reason: 'সিদ্ধান্তের কারণ', save: 'সিদ্ধান্ত সংরক্ষণ করুন',
    notes: 'শুধু কর্মীদের নোট', note: 'নোট লিখুন', addNote: 'নোট যোগ করুন',
    messages: 'নাগরিকের সঙ্গে বার্তা', reply: 'উত্তর পাঠান', message: 'বার্তা',
    noMessages: 'এখনো কোনো বার্তা নেই।', loading: 'অপেক্ষা করুন…',
    noAccess: 'এই ভূমিকার জন্য পর্যালোচনার কাজ সক্রিয় নয়।',
    prepareDraft: 'নাগরিকের জন্য খসড়া তৈরি করুন',
    analyze: 'নিয়মভিত্তিক পরামর্শ দেখুন', analysisNote: 'এগুলো পরীক্ষামূলক অনুমান। পরামর্শ নিশ্চিত বা বাতিল করলেও কেসের সিদ্ধান্ত বদলায় না।', noPredictions: 'এখনো কোনো পরামর্শ নেই।', confirmPrediction: 'পরামর্শ নিশ্চিত করুন', dismissPrediction: 'পরামর্শ বাতিল করুন', predictionSaved: 'পরামর্শের পর্যালোচনা সংরক্ষিত হয়েছে।', pendingPrediction: 'অপেক্ষমান', confirmedPrediction: 'নিশ্চিত', dismissedPrediction: 'বাতিল',
    evidence: 'প্রমাণ', reveal: 'সতর্কতা: ছবি দেখুন', hideEvidence: 'ছবি আড়াল করুন', revealNote: 'ছবিতে সংবেদনশীল বিষয় থাকতে পারে। দেখার ঘটনা অডিট তালিকায় যুক্ত হবে।', unavailable: 'এই ধরনের ফাইলের পরিচয়মুক্ত কপি নেই।',
    witnesses: 'সাক্ষীর বক্তব্য', noWitnesses: 'কোনো সাক্ষীর বক্তব্য নেই।', falseReport: 'মানব পর্যালোচনায় মিথ্যা প্রতিবেদন হিসেবে নথিভুক্ত করুন', falseReason: 'যে প্রমাণে সিদ্ধান্ত নিয়েছেন', falseConfirm: 'আমি নিশ্চিত করেছি যে এই প্রতিবেদনটি ইচ্ছাকৃতভাবে মিথ্যা এবং সিদ্ধান্তের প্রমাণ নথিভুক্ত করেছি।', falseAction: 'মিথ্যা প্রতিবেদন নথিভুক্ত করুন', falseWarning: 'এই সিদ্ধান্ত ৩০ দিনের গণনায় যুক্ত হবে। পঞ্চম সিদ্ধান্তে অ্যাকাউন্ট স্থগিত ও আইনগত পর্যালোচনার জন্য চিহ্নিত হবে; স্বয়ংক্রিয় পুলিশ অভিযোগ হবে না।',
    appeals: 'অপেক্ষমান আপিল', noAppeals: 'কোনো আপিল অপেক্ষমান নেই।', appeal: 'আপিল পর্যালোচনা', statement: 'নাগরিকের বক্তব্য', originalFinding: 'মূল সিদ্ধান্তের কারণ', outcome: 'আপিলের সিদ্ধান্ত', uphold: 'সিদ্ধান্ত বহাল রাখুন', overturn: 'সিদ্ধান্ত বাতিল করুন', appealReason: 'সিদ্ধান্তের বিস্তারিত কারণ', decideAppeal: 'আপিলের সিদ্ধান্ত সংরক্ষণ করুন', appealSaved: 'আপিলের সিদ্ধান্ত সংরক্ষিত হয়েছে।', reviewCase: 'সংশ্লিষ্ট কেস দেখুন', refresh: 'আবার লোড করুন', previous: 'আগের পাতা', next: 'পরের পাতা', page: 'পাতা', of: 'মোট', pageFilters: 'সারি বাছাই', filterNote: 'বাছাই সব খোলা প্রতিবেদনে প্রযোজ্য, শুধু এই পাতায় নয়।', search: 'শিরোনাম বা অভিযোগ ID খুঁজুন', status: 'অবস্থা', all: 'সব', clearFilters: 'বাছাই মুছুন', noMatches: 'এই বাছাই অনুযায়ী কোনো প্রতিবেদন নেই।', overdueFilter: 'পর্যালোচনার সময়', onlyOverdue: 'শুধু সময় পেরিয়েছে', notOverdue: 'সময় পেরোয়নি', due: 'পর্যালোচনার সময়সীমা', overdue: 'সময় পেরিয়েছে', escalated: 'প্রশাসকের নজরে আনা হয়েছে', noTarget: 'এই গুরুত্বের জন্য সময়সীমা নির্ধারিত হয়নি',
  },
  en: { queue: 'Review queue', empty: 'No reports are waiting now.', open: 'Open',
    back: 'Back to queue', decision: 'Human review decision', category: 'Suggested category',
    none: 'No category selected', severity: 'Severity', reason: 'Reason for decision', save: 'Save decision',
    notes: 'Internal staff notes', note: 'Write a note', addNote: 'Add note',
    messages: 'Case conversation', reply: 'Send reply', message: 'Message',
    noMessages: 'No messages yet.', loading: 'Working…',
    noAccess: 'Review work is not available for this role.',
    prepareDraft: 'Prepare draft for victim review',
    analyze: 'Request rule-based suggestions', analysisNote: 'Development heuristics only. Confirming or dismissing a suggestion does not change the case decision.', noPredictions: 'No suggestions have been recorded.', confirmPrediction: 'Confirm suggestion', dismissPrediction: 'Dismiss suggestion', predictionSaved: 'Suggestion review saved.', pendingPrediction: 'Pending', confirmedPrediction: 'Confirmed', dismissedPrediction: 'Dismissed',
    evidence: 'Evidence', reveal: 'Reveal image deliberately', hideEvidence: 'Hide image', revealNote: 'This image may be sensitive. Every reveal is audited.', unavailable: 'A sanitised copy is not available for this file type.',
    witnesses: 'Witness statements', noWitnesses: 'No witness statements have been submitted.', falseReport: 'Record a human-confirmed false report', falseReason: 'Evidence supporting this decision', falseConfirm: 'I confirmed this report was intentionally false and documented the evidence for the decision.', falseAction: 'Record false report', falseWarning: 'This decision counts toward the rolling 30-day threshold. The fifth finding suspends the account and flags legal review; it does not automatically contact police.',
    appeals: 'Pending appeals', noAppeals: 'No appeals are waiting.', appeal: 'Review appeal', statement: 'Citizen statement', originalFinding: 'Original finding reason', outcome: 'Appeal outcome', uphold: 'Uphold finding', overturn: 'Overturn finding', appealReason: 'Detailed reason for the decision', decideAppeal: 'Save appeal decision', appealSaved: 'Appeal decision saved.', reviewCase: 'View related case', refresh: 'Reload', previous: 'Previous page', next: 'Next page', page: 'Page', of: 'of', pageFilters: 'Filter the queue', filterNote: 'Filters search every open report, not just this page.', search: 'Search title or complaint ID', status: 'Status', all: 'All', clearFilters: 'Clear filters', noMatches: 'No reports match these filters.', overdueFilter: 'Review time', onlyOverdue: 'Overdue only', notOverdue: 'Not overdue', due: 'Review due', overdue: 'Overdue', escalated: 'Flagged for administrator', noTarget: 'No response target configured for this severity',
  },
}

export default function ReviewerWorkspace({ lang, staff }: { lang: Lang; staff: Staff }) {
  const t = words[lang]
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [queueOffset, setQueueOffset] = useState(0)
  const [queueTotal, setQueueTotal] = useState(0)
  const [queueLoading, setQueueLoading] = useState(true)
  const [queueError, setQueueError] = useState('')
  const [filterQuery, setFilterQuery] = useState('')
  const [filterSeverity, setFilterSeverity] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterOverdue, setFilterOverdue] = useState('all')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const [evidence, setEvidence] = useState<EvidenceMeta[]>([])
  const [witnesses, setWitnesses] = useState<Witness[]>([])
  const [appeals, setAppeals] = useState<Appeal[]>([])
  const [appealDetail, setAppealDetail] = useState<AppealDetail | null>(null)
  const [notice, setNotice] = useState('')
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const urls = useRef<Set<string>>(new Set())
  const pendingReveal = useRef<AbortController | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function clearEvidence() {
    pendingReveal.current?.abort()
    pendingReveal.current = null
    urls.current.forEach(url => URL.revokeObjectURL(url))
    urls.current.clear()
    setRevealed({})
  }

  function hideEvidence(id: string) {
    const url = revealed[id]
    if (url) { URL.revokeObjectURL(url); urls.current.delete(url) }
    setRevealed(previous => { const next = { ...previous }; delete next[id]; return next })
  }

  function queueParams(offset: number) {
    const params = new URLSearchParams({ limit: '20', offset: String(offset) })
    if (debouncedQuery) params.set('q', debouncedQuery)
    if (filterSeverity !== 'all') params.set('severity', filterSeverity)
    if (filterStatus !== 'all') params.set('status', filterStatus)
    if (filterOverdue !== 'all') params.set('overdue', filterOverdue)
    return params.toString()
  }

  async function refreshQueue(offset = queueOffset) {
    const result = await get<{ items: QueueItem[]; total: number }>(`/review/queue?${queueParams(offset)}`, staff.token)
    setQueue(result.items); setQueueTotal(result.total)
    if (offset > 0 && result.items.length === 0) setQueueOffset(Math.max(0, Math.floor((result.total - 1) / 20) * 20))
  }
  async function refreshAppeals() {
    const result = await get<{ items: Appeal[] }>('/review/appeals?status=pending', staff.token)
    setAppeals(result.items)
  }
  async function openAppeal(id: string) {
    setBusy(true); setError(''); setNotice('')
    try { setAppealDetail(await get<AppealDetail>(`/review/appeals/${encodeURIComponent(id)}`, staff.token)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function decideAppeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!appealDetail) return
    setBusy(true); setError(''); setNotice('')
    const form = event.currentTarget
    const data = new FormData(form)
    try {
      await post(`/review/appeals/${encodeURIComponent(appealDetail.id)}/decision`, {
        outcome: String(data.get('outcome')), reason: String(data.get('reason')).trim(),
      }, staff.token)
      setAppealDetail(null); setNotice(t.appealSaved); await refreshAppeals()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  async function open(id: string) {
    clearEvidence(); setError(''); setBusy(true)
    try {
      const [d, n, m, c, p, e, w] = await Promise.all([
        get<Detail>(`/review/cases/${id}`, staff.token),
        get<{ items: Note[] }>(`/review/cases/${id}/notes`, staff.token),
        get<{ items: Message[] }>(`/review/cases/${id}/messages`, staff.token),
        get<{ items: Category[] }>('/review/categories', staff.token),
        get<{ items: Prediction[] }>(`/review/cases/${id}/predictions`, staff.token),
        get<{ items: EvidenceMeta[] }>(`/review/cases/${id}/evidence`, staff.token),
        get<{ items: Witness[] }>(`/review/cases/${id}/witnesses`, staff.token),
      ])
      setDetail(d); setNotes(n.items); setMessages(m.items); setCategories(c.items); setPredictions(p.items); setEvidence(e.items); setWitnesses(w.items)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }
  useEffect(() => { if (staff.role === 'reviewer' || staff.role === 'administrator') { setQueueLoading(true); setQueueError(''); void refreshQueue(queueOffset).catch(cause => { setQueue([]); setQueueError(cause instanceof Error ? cause.message : String(cause)) }).finally(() => setQueueLoading(false)) } }, [staff.token, staff.role, queueOffset, debouncedQuery, filterSeverity, filterStatus, filterOverdue])
  useEffect(() => { const timer = window.setTimeout(() => { setDebouncedQuery(filterQuery.trim()); setQueueOffset(0) }, 300); return () => window.clearTimeout(timer) }, [filterQuery])
  useEffect(() => { if (staff.role === 'reviewer' || staff.role === 'administrator') void refreshAppeals().catch(cause => setError(cause instanceof Error ? cause.message : String(cause))) }, [staff.token, staff.role])
  useEffect(() => () => { pendingReveal.current?.abort(); urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current.clear() }, [])

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!detail) return
    setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await post(`/review/cases/${detail.id}/decision`, {
        category_slug: String(form.get('category_slug')) || null,
        severity: String(form.get('severity')),
        reason: String(form.get('reason')).trim(),
      }, staff.token)
      await open(detail.id); await refreshQueue()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function submitText(event: FormEvent<HTMLFormElement>, kind: 'notes' | 'messages') {
    event.preventDefault(); if (!detail) return
    setBusy(true); setError('')
    const form = event.currentTarget
    try {
      await post(`/review/cases/${detail.id}/${kind}`, { body: String(new FormData(form).get('body')).trim() }, staff.token)
      form.reset(); await open(detail.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function prepareDraft() {
    if (!detail) return
    setBusy(true); setError('')
    try { await post(`/review/cases/${detail.id}/draft`, {}, staff.token); await open(detail.id) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function analyze() {
    if (!detail) return
    setBusy(true); setError('')
    try { await post(`/review/cases/${detail.id}/analyze`, {}, staff.token); await open(detail.id) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function reviewPrediction(prediction: Prediction, state: 'confirmed' | 'dismissed') {
    if (!detail) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await post<{ review_state: string }>(`/review/cases/${encodeURIComponent(detail.id)}/predictions/${encodeURIComponent(prediction.id)}/review`, { state }, staff.token)
      setPredictions(previous => previous.map(item => item.id === prediction.id ? { ...item, review_state: result.review_state } : item))
      setNotice(t.predictionSaved)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function reveal(item: EvidenceMeta) {
    if (!detail) return
    setBusy(true); setError('')
    const controller = new AbortController()
    pendingReveal.current = controller
    try {
      const response = await fetch(`${API}/api/v1/review/cases/${encodeURIComponent(detail.id)}/evidence/${encodeURIComponent(item.id)}/reveal`, {
        method: 'POST', headers: { Authorization: `Bearer ${staff.token}` }, cache: 'no-store', signal: controller.signal,
      })
      if (!response.ok) throw new Error((await response.json()).detail || 'Reveal failed')
      const blob = await response.blob()
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      urls.current.add(url); setRevealed(previous => ({ ...previous, [item.id]: url }))
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { if (pendingReveal.current === controller) pendingReveal.current = null; setBusy(false) }
  }

  async function recordFalseReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!detail) return
    setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await post(`/review/cases/${detail.id}/false-report`, {
        reason: String(form.get('reason')).trim(), confirmed: form.get('confirmed') === 'on',
      }, staff.token)
      await open(detail.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  function clockLabel(item: ReviewClock & { status: string }) {
    if (item.status !== 'Submitted') return null
    if (!item.review_due_at) return <small>{t.noTarget}</small>
    const due = new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka',
    }).format(new Date(item.review_due_at))
    return <small>{t.due}: {due}{item.review_overdue && <strong> · {t.overdue}</strong>}{item.review_escalated_at && <strong> · {t.escalated}</strong>}</small>
  }

  const hasFilters = Boolean(debouncedQuery) || filterSeverity !== 'all' || filterStatus !== 'all' || filterOverdue !== 'all'
  if (staff.role !== 'reviewer' && staff.role !== 'administrator') return <p>{t.noAccess}</p>
  return <div className="review-workspace">
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="success-note" role="status">{notice}</p>}
    {appealDetail ? <section className="workspace-section">
      <button className="text-button" onClick={() => setAppealDetail(null)}>← {t.back}</button>
      <h2>{t.appeal} · {appealDetail.complaint_id}</h2>
      <h3>{t.originalFinding}</h3><p>{appealDetail.finding_reason}</p>
      <h3>{t.statement}</h3><p>{appealDetail.statement}</p>
      {appealDetail.case_id && <button className="secondary" disabled={busy} onClick={() => { const id = appealDetail.case_id; setAppealDetail(null); if (id) void open(id) }}>{t.reviewCase}</button>}
      <form onSubmit={decideAppeal}>
        <label htmlFor="appeal-outcome">{t.outcome}</label><select id="appeal-outcome" name="outcome" required><option value="upheld">{t.uphold}</option><option value="overturned">{t.overturn}</option></select>
        <label htmlFor="appeal-reason">{t.appealReason}</label><textarea id="appeal-reason" name="reason" minLength={20} maxLength={800} required rows={5} />
        <button className="secondary" disabled={busy}>{busy ? t.loading : t.decideAppeal}</button>
      </form>
    </section> : detail ? <>
      <button className="text-button" onClick={() => { clearEvidence(); setDetail(null) }}>← {t.back}</button>
      <div className="case-head"><div><small>{detail.complaint_id}</small><h2>{detail.title}</h2></div><span className="status-chip">{detail.severity}</span></div>
      <p className="case-description">{detail.description}</p>
      <p className="meta-line">{detail.status} · {detail.safety_signals}</p>
      {detail.status === 'Submitted' && <div className="review-clock">{clockLabel(detail)}</div>}
      <section className="workspace-section"><h3>{t.analyze}</h3><p>{t.analysisNote}</p><button className="secondary" onClick={() => void analyze()} disabled={busy}>{t.analyze}</button>{predictions.length ? <ul className="message-list">{predictions.map(p => <li key={p.id}><strong>{p.label}</strong><small>{p.confidence.toFixed(2)} · {p.provider} {p.model_version} · {p.review_state === 'confirmed' ? t.confirmedPrediction : p.review_state === 'dismissed' ? t.dismissedPrediction : t.pendingPrediction}</small><div className="button-row"><button className="secondary" type="button" disabled={busy || p.review_state === 'confirmed'} onClick={() => void reviewPrediction(p, 'confirmed')}>{t.confirmPrediction}</button><button className="secondary" type="button" disabled={busy || p.review_state === 'dismissed'} onClick={() => void reviewPrediction(p, 'dismissed')}>{t.dismissPrediction}</button></div></li>)}</ul> : <p>{t.noPredictions}</p>}</section>
      <section className="workspace-section"><h3>{t.evidence}</h3><p>{t.revealNote}</p><ul className="evidence-list">{evidence.map(item => <li key={item.id}><strong>{item.filename}</strong>{item.uploader_role && <span className="status-chip">{item.uploader_role}</span>}<small>SHA-256 {item.sha256}</small>{item.derivative_available ? <>{revealed[item.id] ? <><img className="revealed-evidence" src={revealed[item.id]} alt={item.filename} /><button className="text-button" onClick={() => hideEvidence(item.id)}>{t.hideEvidence}</button></> : <button className="secondary" disabled={busy || item.integrity_failed} onClick={() => void reveal(item)}>{t.reveal}</button>}</> : <small>{t.unavailable}</small>}{item.forensics_available && !item.integrity_failed && <ForensicsPanel lang={lang} load={() => forensicsApi.staff('review', detail.id, item.id, staff.token)} loadMap={() => forensicsApi.staffMap('review', detail.id, item.id, staff.token)} />}</li>)}</ul></section>
      <section className="workspace-section"><h3>{t.witnesses}</h3>{witnesses.length ? <ul className="message-list">{witnesses.map(item => <li key={item.id}><strong>{item.label || item.relationship || item.id}</strong><small>{item.status} · {item.truth_attested ? 'truth attested' : 'not attested'} · {item.contact_consent ? 'contact consent granted' : 'no contact consent'}</small>{item.statement && <p>{item.statement}</p>}</li>)}</ul> : <p>{t.noWitnesses}</p>}</section>
      <section className="workspace-section"><h3>{t.decision}</h3><form onSubmit={decide} noValidate>
        <label htmlFor="review-category">{t.category}</label><select id="review-category" name="category_slug"><option value="">{t.none}</option>{categories.map(c => <option value={c.slug} key={c.slug}>{lang === 'bn' ? c.name_bn : c.name_en}</option>)}</select>
        <label htmlFor="review-severity">{t.severity}</label><select id="review-severity" name="severity" defaultValue={detail.severity}>{['Low', 'Medium', 'High', 'Critical'].map(s => <option key={s}>{s}</option>)}</select>
        <label htmlFor="review-reason">{t.reason}</label><textarea className="resize-none" id="review-reason" name="reason" minLength={5} maxLength={500} required rows={3} />
        <button className="secondary" disabled={busy}>{busy ? t.loading : t.save}</button>
      </form></section>
      {(detail.status === 'Reviewed' || detail.status === 'Draft ready') && <section className="workspace-section"><button className="secondary" onClick={() => void prepareDraft()} disabled={busy}>{t.prepareDraft}</button></section>}
      <section className="workspace-section"><h3>{t.notes}</h3><ul className="message-list">{notes.map(n => <li key={n.id}><p>{n.body}</p></li>)}</ul><form onSubmit={event => void submitText(event, 'notes')} noValidate><label htmlFor="review-note">{t.note}</label><textarea className="resize-none" id="review-note" name="body" required maxLength={3000} rows={3} /><button className="secondary" disabled={busy}>{t.addNote}</button></form></section>
      <section className="workspace-section"><h3>{t.messages}</h3>{messages.length ? <ul className="message-list">{messages.map(m => <li key={m.id}><small>{m.sender_role}</small><p>{m.body}</p></li>)}</ul> : <p>{t.noMessages}</p>}<form onSubmit={event => void submitText(event, 'messages')} noValidate><label htmlFor="review-message">{t.message}</label><textarea className="resize-none" id="review-message" name="body" required maxLength={3000} rows={3} /><button className="secondary" disabled={busy}>{t.reply}</button></form></section>
      {detail.citizen_linked && <section className="workspace-section danger-zone"><h3>{t.falseReport}</h3><p>{t.falseWarning}</p>{detail.false_report_recorded ? <span className="status-chip">{t.falseAction}</span> : <form onSubmit={recordFalseReport} noValidate><label htmlFor="false-report-reason">{t.falseReason}</label><textarea className="resize-none" id="false-report-reason" name="reason" minLength={20} maxLength={800} rows={4} required /><label className="check"><input type="checkbox" name="confirmed" required /><span>{t.falseConfirm}</span></label><button className="danger" disabled={busy}>{t.falseAction}</button></form>}</section>}
    </> : <>
      <section className="workspace-section"><h2>{t.appeals}</h2><button className="text-button" disabled={busy} onClick={() => void refreshAppeals().catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))}>{t.refresh}</button>{appeals.length ? <ul className="queue-list">{appeals.map(item => <li key={item.id}><div><strong>{item.complaint_id}</strong><small>{new Date(item.submitted_at).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-BD')}</small></div><button className="secondary" disabled={busy} onClick={() => void openAppeal(item.id)}>{t.appeal}</button></li>)}</ul> : <p>{t.noAppeals}</p>}</section>
      <h2>{t.queue}</h2>
      <section className="workspace-section"><h3>{t.pageFilters}</h3><p>{t.filterNote}</p><label htmlFor="review-filter-query">{t.search}</label><input id="review-filter-query" type="search" value={filterQuery} onChange={event => setFilterQuery(event.target.value)} /><label htmlFor="review-filter-severity">{t.severity}</label><select id="review-filter-severity" value={filterSeverity} onChange={event => { setFilterSeverity(event.target.value); setQueueOffset(0) }}><option value="all">{t.all}</option>{['Critical', 'High', 'Medium', 'Low'].map(value => <option key={value} value={value}>{value}</option>)}</select><label htmlFor="review-filter-status">{t.status}</label><select id="review-filter-status" value={filterStatus} onChange={event => { setFilterStatus(event.target.value); setQueueOffset(0) }}><option value="all">{t.all}</option><option value="Submitted">Submitted</option><option value="Reviewed">Reviewed</option></select><label htmlFor="review-filter-overdue">{t.overdueFilter}</label><select id="review-filter-overdue" value={filterOverdue} onChange={event => { setFilterOverdue(event.target.value); setQueueOffset(0) }}><option value="all">{t.all}</option><option value="true">{t.onlyOverdue}</option><option value="false">{t.notOverdue}</option></select><button className="text-button" onClick={() => { setFilterQuery(''); setDebouncedQuery(''); setFilterSeverity('all'); setFilterStatus('all'); setFilterOverdue('all'); setQueueOffset(0) }}>{t.clearFilters}</button></section>
      {queueLoading ? <p role="status">{t.loading}</p> : queueError ? <p className="error" role="alert">{queueError} <button className="text-button" onClick={() => { setQueueLoading(true); void refreshQueue(queueOffset).then(() => setQueueError('')).catch(cause => setQueueError(cause instanceof Error ? cause.message : String(cause))).finally(() => setQueueLoading(false)) }}>{t.refresh}</button></p> : queue.length ? <ul className="queue-list">{queue.map(item => <li key={item.id}><div><small>{item.complaint_id} · {item.status}</small><strong>{item.title}</strong><span className="status-chip">{item.severity}</span>{clockLabel(item)}</div><button className="secondary" disabled={busy} onClick={() => void open(item.id)}>{t.open}</button></li>)}</ul> : <p>{hasFilters ? t.noMatches : t.empty}</p>}
      {!queueError && queueTotal > 20 && <nav aria-label={t.queue} className="button-row"><button className="secondary" disabled={queueLoading || queueOffset === 0} onClick={() => setQueueOffset(Math.max(0, queueOffset - 20))}>{t.previous}</button><span aria-live="polite">{t.page} {Math.floor(queueOffset / 20) + 1} {t.of} {Math.ceil(queueTotal / 20)}</span><button className="secondary" disabled={queueLoading || queueOffset + 20 >= queueTotal} onClick={() => setQueueOffset(queueOffset + 20)}>{t.next}</button></nav>}
    </>}
  </div>
}

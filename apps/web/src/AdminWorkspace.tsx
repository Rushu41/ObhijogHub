import { useEffect, useState, type FormEvent } from 'react'
import { get, post, API } from './api'
import type { Lang } from './locales'

type Staff = { token: string }
type Unit = { id: string; name: string; pilot_enabled: boolean }
type Audit = { id: number; action: string; at: string; entry_hash: string }
type Counts = { status: Record<string, number>; severity: Record<string, number> }
type StaffRow = { id: string; email: string; role: string; active: boolean; unit_id: string | null }
type SupportRow = { code: string; name_en: string; name_bn: string; phone: string | null; url: string | null; source_url: string; last_verified_at: string }
type ResponseTarget = { severity: string; minutes: number | null }
const PAGE_SIZE = 20
const words = {
  bn: { title: 'প্রশাসন', unit: 'পাইলট ইউনিট', unitName: 'ইউনিটের নাম', createUnit: 'ইউনিট তৈরি',
    pilot: 'কাল্পনিক ডেমোর জন্য পাইলট ইউনিট', staff: 'কর্মী তৈরি', staffList: 'কর্মী তালিকা', email: 'ইমেইল', password: 'অস্থায়ী পাসওয়ার্ড', role: 'ভূমিকা', createStaff: 'কর্মী যোগ করুন', secret: 'অথেনটিকেটর সেটআপ কোড, শুধু একবার দেখানো হবে', hideSecret: 'সেটআপ কোড আড়াল করুন', moreUnits: 'আরও ইউনিট দেখুন', moreStaff: 'আরও কর্মী দেখুন', moreAudit: 'আরও অডিট তথ্য দেখুন', analytics: 'সমষ্টিগত সংখ্যা', audit: 'অডিট তালিকা (শুধু পড়া)', auditNote: 'এগুলো সংরক্ষিত তথ্য। এই API থেকে অডিট হ্যাশ-চেইন যাচাই করা যায় না।', responseTargets: 'পর্যালোচনার সময়সীমা', responseNote: 'সময় মিনিটে নির্ধারণ করুন। পরিবর্তন অপেক্ষমান প্রতিবেদনে প্রযোজ্য হবে। সময় পার হলে প্রশাসককে জানানোর জন্য নিচের যাচাই চালাতে হবে; স্বয়ংক্রিয় কাজ এখনো কনফিগার করা হয়নি।', responseMinutes: 'মিনিট', responseReason: 'পরিবর্তনের কারণ', saveResponse: 'সময়সীমা সংরক্ষণ করুন', checkOverdue: 'সময় পার হওয়া প্রতিবেদন যাচাই করুন', responseSaved: 'সময়সীমা সংরক্ষিত হয়েছে।', escalationResult: (count: number) => `${count}টি নতুন প্রতিবেদন প্রশাসকের নজরে আনা হয়েছে। পর্যালোচনার সারি আবার লোড করুন।`, route: 'পাইলট ইউনিটে পাঠান', caseId: 'অভ্যন্তরীণ কেস ID', reason: 'কারণ', routeNotice: 'এটি শুধু অভ্যন্তরীণ পাইলট সারি। কোনো বাহ্যিক পুলিশ ব্যবস্থায় পাঠানো হয় না।', disabled: 'পুলিশ পাইলট বন্ধ থাকলে পাঠানো সম্ভব নয়।', loading: 'অপেক্ষা করুন…', support: 'সহায়তা যোগাযোগ', supportCode: 'পরিচিতি কোড', nameBn: 'বাংলা নাম', nameEn: 'ইংরেজি নাম', phone: 'ফোন', website: 'ওয়েবসাইট', source: 'যাচাইয়ের HTTPS উৎস', verified: 'সর্বশেষ যাচাইয়ের দিন', active: 'সক্রিয়', inactive: 'নিষ্ক্রিয়', saveSupport: 'যোগাযোগ সংরক্ষণ করুন', supportSaved: 'সহায়তা যোগাযোগ সংরক্ষিত হয়েছে।', newSupport: 'নতুন যোগাযোগ', noSupport: 'কোনো সক্রিয় যোগাযোগ নেই।', noStaff: 'কোনো কর্মী নেই।', retry: 'আবার চেষ্টা করুন' },
  en: { title: 'Administration', unit: 'Pilot unit', unitName: 'Unit name', createUnit: 'Create unit',
    pilot: 'Pilot unit for fictional demo', staff: 'Create staff', staffList: 'Staff accounts', email: 'Email', password: 'Temporary password', role: 'Role', createStaff: 'Add staff member', secret: 'Authenticator setup secret, shown only once', hideSecret: 'Hide setup secret', moreUnits: 'Load more units', moreStaff: 'Load more staff', moreAudit: 'Load more audit entries', analytics: 'Aggregate counts', audit: 'Read-only audit', auditNote: 'These are recorded entries. This API does not expose hash-chain verification.', responseTargets: 'Review response targets', responseNote: 'Set minutes by severity. Changes apply to pending reports. Run the check below to flag overdue reports for administrators; no automatic scheduler is configured.', responseMinutes: 'Minutes', responseReason: 'Reason for change', saveResponse: 'Save response target', checkOverdue: 'Check overdue reports', responseSaved: 'Response target saved.', escalationResult: (count: number) => `${count} newly escalated report(s). Reload the review queue to see updated flags.`, route: 'Send to pilot unit', caseId: 'Internal case ID', reason: 'Reason', routeNotice: 'This is an internal pilot queue only. Nothing is sent to an external police system.', disabled: 'Routing is unavailable while the police pilot is disabled.', loading: 'Working…', support: 'Support directory', supportCode: 'Entry code', nameBn: 'Bangla name', nameEn: 'English name', phone: 'Phone', website: 'Website', source: 'Verified HTTPS source', verified: 'Last verified date', active: 'Active', inactive: 'Inactive', saveSupport: 'Save support entry', supportSaved: 'Support entry saved.', newSupport: 'New entry', noSupport: 'No active entries.', noStaff: 'No staff accounts.', retry: 'Retry' },
}

export default function AdminWorkspace({ lang, staff }: { lang: Lang; staff: Staff }) {
  const t = words[lang]
  const [units, setUnits] = useState<Unit[]>([])
  const [audit, setAudit] = useState<Audit[]>([])
  const [counts, setCounts] = useState<Counts | null>(null)
  const [staffRows, setStaffRows] = useState<StaffRow[]>([])
  const [responseTargets, setResponseTargets] = useState<ResponseTarget[]>([])
  const [moreUnits, setMoreUnits] = useState(false)
  const [moreStaff, setMoreStaff] = useState(false)
  const [moreAudit, setMoreAudit] = useState(false)
  const [staffRole, setStaffRole] = useState('reviewer')
  const [supportRows, setSupportRows] = useState<SupportRow[]>([])
  const [selectedSupport, setSelectedSupport] = useState('')
  const [loading, setLoading] = useState(true)
  const [secret, setSecret] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const [u, a, c, people, directory, targets] = await Promise.all([
      get<{ items: Unit[] }>(`/admin/units?limit=${PAGE_SIZE + 1}&offset=0`, staff.token),
      get<{ items: Audit[] }>(`/admin/audit?limit=${PAGE_SIZE + 1}&offset=0`, staff.token),
      get<Counts>('/admin/analytics', staff.token),
      get<{ items: StaffRow[] }>(`/staff/users?limit=${PAGE_SIZE + 1}&offset=0`, staff.token),
      get<{ items: SupportRow[] }>('/support/directory'),
      get<{ items: ResponseTarget[] }>('/admin/review-response-targets', staff.token),
    ])
    setUnits(u.items.slice(0, PAGE_SIZE)); setMoreUnits(u.items.length > PAGE_SIZE)
    setAudit(a.items.slice(0, PAGE_SIZE)); setMoreAudit(a.items.length > PAGE_SIZE)
    setCounts(c); setStaffRows(people.items.slice(0, PAGE_SIZE)); setMoreStaff(people.items.length > PAGE_SIZE); setSupportRows(directory.items)
    setResponseTargets(targets.items)
  }
  useEffect(() => { setLoading(true); void refresh().catch(cause => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => setLoading(false)) }, [staff.token])

  async function loadMore(kind: 'units' | 'staff' | 'audit') {
    setBusy(true); setError('')
    try {
      if (kind === 'units') {
        const result = await get<{ items: Unit[] }>(`/admin/units?limit=${PAGE_SIZE + 1}&offset=${units.length}`, staff.token)
        setUnits(previous => [...previous, ...result.items.slice(0, PAGE_SIZE)])
        setMoreUnits(result.items.length > PAGE_SIZE)
      } else if (kind === 'staff') {
        const result = await get<{ items: StaffRow[] }>(`/staff/users?limit=${PAGE_SIZE + 1}&offset=${staffRows.length}`, staff.token)
        setStaffRows(previous => [...previous, ...result.items.slice(0, PAGE_SIZE)])
        setMoreStaff(result.items.length > PAGE_SIZE)
      } else {
        const result = await get<{ items: Audit[] }>(`/admin/audit?limit=${PAGE_SIZE + 1}&offset=${audit.length}`, staff.token)
        setAudit(previous => [...previous, ...result.items.slice(0, PAGE_SIZE)])
        setMoreAudit(result.items.length > PAGE_SIZE)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function saveResponseTarget(event: FormEvent<HTMLFormElement>, severity: string) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const data = new FormData(event.currentTarget)
    try {
      const response = await fetch(`${API}/api/v1/admin/review-response-targets/${encodeURIComponent(severity)}`, {
        method: 'PUT', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff.token}` },
        body: JSON.stringify({ minutes: Number(data.get('minutes')), reason: String(data.get('reason')).trim() }),
      })
      if (!response.ok) throw new Error(`Response target could not be saved (${response.status})`)
      setNotice(t.responseSaved)
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function checkOverdue() {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await post<{ newly_escalated: number }>('/admin/review-escalations/run', {}, staff.token)
      setNotice(t.escalationResult(result.newly_escalated))
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function saveSupport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const form = event.currentTarget
    const data = new FormData(form)
    const code = String(data.get('code')).trim()
    try {
      const response = await fetch(`${API}/api/v1/admin/support/${encodeURIComponent(code)}`, {
        method: 'PUT', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff.token}` },
        body: JSON.stringify({
          name_bn: String(data.get('name_bn')).trim(), name_en: String(data.get('name_en')).trim(),
          phone: String(data.get('phone')).trim() || null, url: String(data.get('url')).trim() || null,
          source_url: String(data.get('source_url')).trim(),
          last_verified_at: new Date(String(data.get('last_verified_at'))).toISOString(),
          active: data.get('active') === 'on',
        }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        const detail = Array.isArray(body.detail) ? body.detail.map((item: { msg?: string }) => item.msg).filter(Boolean).join(' ') : body.detail
        throw new Error(typeof detail === 'string' ? detail : `Save failed (${response.status})`)
      }
      setNotice(t.supportSaved); setSelectedSupport(''); form.reset(); await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function createUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = event.currentTarget; const data = new FormData(form)
    try { await post('/admin/units', { name: String(data.get('name')).trim(),
      pilot_enabled: data.get('pilot_enabled') === 'on' }, staff.token); form.reset(); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function createStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setSecret('')
    const form = event.currentTarget; const data = new FormData(form)
    try {
      const result = await post<{ totp_setup_secret_once: string }>('/staff/users', {
        email: String(data.get('email')).trim(), password: String(data.get('password')),
        role: String(data.get('role')), unit_id: String(data.get('unit_id')) || null,
      }, staff.token)
      setSecret(result.totp_setup_secret_once); form.reset(); setStaffRole('reviewer'); await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function route(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      const response = await fetch(`${API}/api/v1/admin/cases/${String(form.get('case_id')).trim()}/route`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff.token}` },
        body: JSON.stringify({ unit_id: form.get('unit_id'), reason: form.get('reason') }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.detail || `Routing failed (${response.status})`)
      setNotice(result.notice)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  const selected = supportRows.find(row => row.code === selectedSupport)
  return <div className="review-workspace"><h2>{t.title}</h2>{loading && <p role="status">{t.loading}</p>}{error && <p className="error" role="alert">{error} <button className="text-button" onClick={() => void refresh().then(() => setError('')).catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))}>{t.retry}</button></p>}{notice && <p role="status">{notice}</p>}
    <section className="workspace-section"><h3>{t.unit}</h3><ul>{units.map(u => <li key={u.id}>{u.name} · {u.pilot_enabled ? 'pilot' : 'inactive'}</li>)}</ul>{moreUnits && <button className="text-button" disabled={busy} onClick={() => void loadMore('units')}>{t.moreUnits}</button>}<form onSubmit={createUnit} noValidate><label htmlFor="admin-unit-name">{t.unitName}</label><input id="admin-unit-name" name="name" required minLength={3} /><label className="check"><input type="checkbox" name="pilot_enabled" /><span>{t.pilot}</span></label><button className="secondary" disabled={busy}>{t.createUnit}</button></form></section>
    <section className="workspace-section"><h3>{t.staff}</h3>{secret && <div className="credential" role="status"><span>{t.secret}</span><strong>{secret}</strong><button className="text-button" onClick={() => setSecret('')}>{t.hideSecret}</button></div>}<form onSubmit={createStaff}><label htmlFor="admin-email">{t.email}</label><input id="admin-email" name="email" type="email" required /><label htmlFor="admin-password">{t.password}</label><input id="admin-password" name="password" type="password" minLength={12} required /><label htmlFor="admin-role">{t.role}</label><select id="admin-role" name="role" value={staffRole} onChange={event => setStaffRole(event.target.value)}><option value="reviewer">Reviewer</option><option value="officer">Officer</option><option value="supervisor">Supervisor</option><option value="administrator">Administrator</option></select><label htmlFor="admin-unit">{t.unit}</label><select id="admin-unit" name="unit_id" required={staffRole === 'officer' || staffRole === 'supervisor'}><option value="">—</option>{units.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select><button className="secondary" disabled={busy}>{t.createStaff}</button></form></section>
    <section className="workspace-section"><h3>{t.staffList}</h3>{staffRows.length ? <ul className="message-list">{staffRows.map(person => <li key={person.id}>{person.email} · {person.role} · {person.active ? t.active : t.inactive}</li>)}</ul> : <p>{t.noStaff}</p>}{moreStaff && <button className="text-button" disabled={busy} onClick={() => void loadMore('staff')}>{t.moreStaff}</button>}</section>
    <section className="workspace-section"><h3>{t.support}</h3>{supportRows.length ? <ul className="message-list">{supportRows.map(row => <li key={row.code}><strong>{lang === 'bn' ? row.name_bn : row.name_en}</strong> · {row.phone || row.url || ''} <button className="text-button" onClick={() => setSelectedSupport(row.code)}>{t.saveSupport}</button></li>)}</ul> : <p>{t.noSupport}</p>}
      <label htmlFor="admin-support-select">{t.support}</label><select id="admin-support-select" value={selectedSupport} onChange={event => setSelectedSupport(event.target.value)}><option value="">{t.newSupport}</option>{supportRows.map(row => <option key={row.code} value={row.code}>{lang === 'bn' ? row.name_bn : row.name_en}</option>)}</select>
      <form key={selectedSupport} onSubmit={saveSupport}><label htmlFor="support-code">{t.supportCode}</label><input id="support-code" name="code" defaultValue={selected?.code || ''} readOnly={Boolean(selected)} required maxLength={80} /><label htmlFor="support-bn">{t.nameBn}</label><input id="support-bn" name="name_bn" defaultValue={selected?.name_bn || ''} required minLength={3} maxLength={150} /><label htmlFor="support-en">{t.nameEn}</label><input id="support-en" name="name_en" defaultValue={selected?.name_en || ''} required minLength={3} maxLength={150} /><label htmlFor="support-phone">{t.phone}</label><input id="support-phone" name="phone" defaultValue={selected?.phone || ''} maxLength={40} /><label htmlFor="support-url">{t.website}</label><input id="support-url" name="url" type="url" defaultValue={selected?.url || ''} /><label htmlFor="support-source">{t.source}</label><input id="support-source" name="source_url" type="url" pattern="https://.*" defaultValue={selected?.source_url || ''} required /><label htmlFor="support-date">{t.verified}</label><input id="support-date" name="last_verified_at" type="date" defaultValue={selected?.last_verified_at?.slice(0, 10) || ''} required /><label className="check"><input type="checkbox" name="active" defaultChecked /><span>{t.active}</span></label><button className="secondary" disabled={busy}>{busy ? t.loading : t.saveSupport}</button></form>
    </section>
    <section className="workspace-section"><h3>{t.route}</h3><p>{t.routeNotice}</p><form onSubmit={route} noValidate><label htmlFor="admin-case">{t.caseId}</label><input id="admin-case" name="case_id" required /><label htmlFor="admin-route-unit">{t.unit}</label><select id="admin-route-unit" name="unit_id" required>{units.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select><label htmlFor="admin-reason">{t.reason}</label><input id="admin-reason" name="reason" minLength={5} required /><button className="secondary" disabled={busy}>{t.route}</button></form><small>{t.disabled}</small></section>
    <section className="workspace-section"><h3>{t.responseTargets}</h3><p>{t.responseNote}</p>{responseTargets.map(target => <form key={`${target.severity}-${target.minutes}`} onSubmit={event => void saveResponseTarget(event, target.severity)}><strong>{target.severity}</strong><label htmlFor={`response-minutes-${target.severity}`}>{t.responseMinutes}</label><input id={`response-minutes-${target.severity}`} name="minutes" type="number" min={15} max={10080} required defaultValue={target.minutes ?? ''} /><label htmlFor={`response-reason-${target.severity}`}>{t.responseReason}</label><input id={`response-reason-${target.severity}`} name="reason" minLength={10} maxLength={500} required /><button className="secondary" disabled={busy}>{t.saveResponse}</button></form>)}<button type="button" className="secondary" disabled={busy} onClick={() => void checkOverdue()}>{t.checkOverdue}</button></section>
    <section className="workspace-section"><h3>{t.analytics}</h3>{counts && <div className="counts"><div>{Object.entries(counts.status).map(([key, value]) => <p key={key}>{key}: <strong>{value}</strong></p>)}</div><div>{Object.entries(counts.severity).map(([key, value]) => <p key={key}>{key}: <strong>{value}</strong></p>)}</div></div>}</section>
    <section className="workspace-section"><h3>{t.audit}</h3><p>{t.auditNote}</p><ul className="audit-list">{audit.map(a => <li key={a.id}>{a.action} · {a.at} · {a.entry_hash.slice(0, 12)}…</li>)}</ul>{moreAudit && <button className="text-button" disabled={busy} onClick={() => void loadMore('audit')}>{t.moreAudit}</button>}</section>
  </div>
}

import { useEffect, useState, type FormEvent } from 'react'
import { get, post, API } from './api'
import type { Lang } from './locales'

type Staff = { token: string }
type Unit = { id: string; name: string; pilot_enabled: boolean }
type Audit = { id: number; action: string; at: string; entry_hash: string }
type Counts = { status: Record<string, number>; severity: Record<string, number> }
const words = {
  bn: { title: 'প্রশাসন', unit: 'পাইলট ইউনিট', unitName: 'ইউনিটের নাম', createUnit: 'ইউনিট তৈরি',
    pilot: 'কাল্পনিক ডেমোর জন্য পাইলট ইউনিট', staff: 'কর্মী তৈরি', email: 'ইমেইল', password: 'অস্থায়ী পাসওয়ার্ড', role: 'ভূমিকা', createStaff: 'কর্মী যোগ করুন', secret: 'অথেনটিকেটর সেটআপ কোড, শুধু একবার দেখানো হবে', analytics: 'সমষ্টিগত সংখ্যা', audit: 'অডিট তালিকা (শুধু পড়া)', route: 'পাইলট ইউনিটে পাঠান', caseId: 'অভ্যন্তরীণ কেস ID', reason: 'কারণ', routeNotice: 'এটি শুধু অভ্যন্তরীণ পাইলট সারি। কোনো বাহ্যিক পুলিশ ব্যবস্থায় পাঠানো হয় না।', disabled: 'পুলিশ পাইলট বন্ধ থাকলে পাঠানো সম্ভব নয়।', loading: 'অপেক্ষা করুন…' },
  en: { title: 'Administration', unit: 'Pilot unit', unitName: 'Unit name', createUnit: 'Create unit',
    pilot: 'Pilot unit for fictional demo', staff: 'Create staff', email: 'Email', password: 'Temporary password', role: 'Role', createStaff: 'Add staff member', secret: 'Authenticator setup secret, shown only once', analytics: 'Aggregate counts', audit: 'Read-only audit', route: 'Send to pilot unit', caseId: 'Internal case ID', reason: 'Reason', routeNotice: 'This is an internal pilot queue only. Nothing is sent to an external police system.', disabled: 'Routing is unavailable while the police pilot is disabled.', loading: 'Working…' },
}

export default function AdminWorkspace({ lang, staff }: { lang: Lang; staff: Staff }) {
  const t = words[lang]
  const [units, setUnits] = useState<Unit[]>([])
  const [audit, setAudit] = useState<Audit[]>([])
  const [counts, setCounts] = useState<Counts | null>(null)
  const [secret, setSecret] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const [u, a, c] = await Promise.all([
      get<{ items: Unit[] }>('/admin/units', staff.token),
      get<{ items: Audit[] }>('/admin/audit', staff.token),
      get<Counts>('/admin/analytics', staff.token),
    ])
    setUnits(u.items); setAudit(a.items); setCounts(c)
  }
  useEffect(() => { void refresh().catch(() => setError('Could not load administration data.')) }, [staff.token])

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
      setSecret(result.totp_setup_secret_once); form.reset(); await refresh()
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

  return <div className="review-workspace"><h2>{t.title}</h2>{error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <section className="workspace-section"><h3>{t.unit}</h3><ul>{units.map(u => <li key={u.id}>{u.name} · {u.pilot_enabled ? 'pilot' : 'inactive'}</li>)}</ul><form onSubmit={createUnit} noValidate><label htmlFor="admin-unit-name">{t.unitName}</label><input id="admin-unit-name" name="name" required minLength={3} /><label className="check"><input type="checkbox" name="pilot_enabled" /><span>{t.pilot}</span></label><button className="secondary" disabled={busy}>{t.createUnit}</button></form></section>
    <section className="workspace-section"><h3>{t.staff}</h3>{secret && <div className="credential" role="status"><span>{t.secret}</span><strong>{secret}</strong></div>}<form onSubmit={createStaff} noValidate><label htmlFor="admin-email">{t.email}</label><input id="admin-email" name="email" type="email" required /><label htmlFor="admin-password">{t.password}</label><input id="admin-password" name="password" type="password" minLength={12} required /><label htmlFor="admin-role">{t.role}</label><select id="admin-role" name="role"><option value="reviewer">Reviewer</option><option value="officer">Officer</option><option value="supervisor">Supervisor</option><option value="administrator">Administrator</option></select><label htmlFor="admin-unit">{t.unit}</label><select id="admin-unit" name="unit_id"><option value="">—</option>{units.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select><button className="secondary" disabled={busy}>{t.createStaff}</button></form></section>
    <section className="workspace-section"><h3>{t.route}</h3><p>{t.routeNotice}</p><form onSubmit={route} noValidate><label htmlFor="admin-case">{t.caseId}</label><input id="admin-case" name="case_id" required /><label htmlFor="admin-route-unit">{t.unit}</label><select id="admin-route-unit" name="unit_id" required>{units.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select><label htmlFor="admin-reason">{t.reason}</label><input id="admin-reason" name="reason" minLength={5} required /><button className="secondary" disabled={busy}>{t.route}</button></form><small>{t.disabled}</small></section>
    <section className="workspace-section"><h3>{t.analytics}</h3>{counts && <div className="counts"><div>{Object.entries(counts.status).map(([key, value]) => <p key={key}>{key}: <strong>{value}</strong></p>)}</div><div>{Object.entries(counts.severity).map(([key, value]) => <p key={key}>{key}: <strong>{value}</strong></p>)}</div></div>}</section>
    <section className="workspace-section"><h3>{t.audit}</h3><ul className="audit-list">{audit.map(a => <li key={a.id}>{a.action} · {a.at} · {a.entry_hash.slice(0, 12)}…</li>)}</ul></section>
  </div>
}

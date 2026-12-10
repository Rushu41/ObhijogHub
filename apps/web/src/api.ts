export type Created = { complaint_id: string; passphrase: string; warning: string }
export type Case = {
  complaint_id: string; title: string; description: string; status: string
  severity: string; privacy_level: number; created_at: string
  assigned_officer_id: string | null
  events: { status: string; at: string; reason: string }[]
}
export type Staff = { token: string; role: string; expires_in_seconds: number }
export type Credentials = { complaint_id: string; passphrase: string }
export type CitizenSession = {
  token: string
  email: string
  expires_in_seconds: number
  onboarding_required: boolean
}
export type Extraction = {
  document_id: string
  extracted_nid: string | null
  extracted_name: string | null
  extracted_date_of_birth: string | null
  ocr_status: string
  warning: string
}
export type Entry = { code: string; name_en: string; name_bn: string; phone: string | null; url: string | null; source_url: string; last_verified_at: string }
export type LegalReference = { category_slug: string; title_en: string; title_bn: string; source_url: string }
export type WitnessEvidence = {
  evidence_id: string; filename: string; media_type: string; size: number; sha256: string
  uploader_role: string; local_sealed_at: string; timestamp_status: string; integrity_failed: boolean
}
export type Invite = {
  status: string; complaint_id: string; case_title: string
  case_status: string | null; case_updated_at: string | null
  expires_at: string; submitted_at: string | null
  can_upload_evidence: boolean; evidence: WitnessEvidence[]; guidance?: string
}
export type Message = { id: string; sender_role: string; body: string; at: string }
export type Evidence = { evidence_id: string; filename: string; sha256: string; size: number; timestamp_status: string; integrity_failed: boolean
  uploader_role?: string; forensics_available?: boolean; sanitised_copy_available?: boolean }
export type Draft = { version: number; text_bn: string; text_en: string; approved: boolean; disclaimer: string }
export type Consent = { id: string; recipient_staff_id: string; fields: string; purpose: string; revoked: boolean }
export type Witness = { id: string; status: string; label: string | null; relationship: string | null; expires_at: string; created_at: string; submitted_at: string | null }

export const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const expiredListeners = new Set<(token: string) => void>()
export function onSessionExpired(listener: (token: string) => void) {
  expiredListeners.add(listener)
  return () => { expiredListeners.delete(listener) }
}

async function request(path: string, body?: unknown, token?: string, signal?: AbortSignal, method?: string) {
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const multipart = body instanceof FormData
  if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${API}/api/v1${path}`, {
    method: method || (body === undefined ? 'GET' : 'POST'), headers, signal, cache: 'no-store',
    body: multipart ? body : JSON.stringify(body),
  })
  if (!response.ok) {
    if (response.status === 401 && token) expiredListeners.forEach(listener => listener(token))
    const data = await response.json().catch(() => ({}))
    // FastAPI validation entries can contain the submitted input. Surface only the message.
    const detail = Array.isArray(data.detail)
      ? data.detail.map((item: { msg?: string }) => item.msg).filter(Boolean).join(' ')
      : data.detail
    throw new ApiError(response.status, typeof detail === 'string' ? detail : '')
  }
  return response
}

export async function post<T>(path: string, body: unknown, token?: string, signal?: AbortSignal): Promise<T> {
  const response = await request(path, body, token, signal)
  return response.status === 204 ? undefined as T : response.json()
}

export async function get<T>(path: string, token?: string, signal?: AbortSignal): Promise<T> {
  return (await request(path, undefined, token, signal)).json()
}

export async function put<T>(path: string, body: unknown, token?: string, signal?: AbortSignal): Promise<T> {
  const response = await request(path, body, token, signal, 'PUT')
  return response.status === 204 ? undefined as T : response.json()
}

export async function downloadFile(path: string, credentials: Credentials, filename: string) {
  const blob = await (await request(path, credentials)).blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export async function postBlob(path: string, body: unknown, token?: string): Promise<Blob> {
  return (await request(path, body, token)).blob()
}

export type ForensicReason = { code: string; weight: number; en: string; bn: string }
export type ForensicModelCheck = { status: string; score?: number; note_en?: string; note_bn?: string }
export type ForensicReport = {
  evidence_id: string
  applicable: boolean
  risk: { score: number; level: 'few_signs' | 'some_signs' | 'notable_signs' | 'not_checked'; label_en: string; label_bn: string } | null
  reasons: ForensicReason[]
  checks?: {
    // Images only.
    error_level?: unknown
    reverse_search?: {
      services: { name: string; url: string }[]
      steps_en: string[]; steps_bn: string[]; note_en: string; note_bn: string
    }
    face_swap?: ForensicModelCheck
    ai_generated?: ForensicModelCheck
    // Audio only.
    voice_clone?: ForensicModelCheck
    voice_guidance?: { steps_en: string[]; steps_bn: string[] }
  }
  summary_en: string; summary_bn: string
  disclaimer_en: string; disclaimer_bn: string
}
const evidencePath = (id: string) => `/evidence/${encodeURIComponent(id)}`
export type StaffScope = 'review' | 'police'
const staffEvidencePath = (scope: StaffScope, caseId: string, id: string) =>
  `/${scope}/cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(id)}`
export const forensicsApi = {
  victim: (c: Credentials, id: string) => post<ForensicReport>(`${evidencePath(id)}/forensics`, c),
  victimMap: (c: Credentials, id: string) => postBlob(`${evidencePath(id)}/forensics/error-map`, c),
  victimCopy: (c: Credentials, item: Evidence) =>
    downloadFile(`${evidencePath(item.evidence_id)}/sanitised`, c, `${item.evidence_id}-no-location.png`),
  staff: (scope: StaffScope, caseId: string, id: string, token: string) =>
    get<ForensicReport>(`${staffEvidencePath(scope, caseId, id)}/forensics`, token),
  staffMap: (scope: StaffScope, caseId: string, id: string, token: string) =>
    postBlob(`${staffEvidencePath(scope, caseId, id)}/forensics/error-map`, {}, token),
}

export type Notice = { id: string; text: string; at: string; read: boolean }
export type Finding = {
  finding: { status: string; created_at: string } | null
  appeal: { status: string; submitted_at: string; decided_at: string | null } | null
}
export type Items<T> = { items: T[] }
export function witnessPath(complaintId: string) {
  return `/citizens/cases/${encodeURIComponent(complaintId)}/witnesses`
}
export const caseData = {
  messages: (c: Credentials, offset: number, s?: AbortSignal) =>
    post<Items<Message>>(`/cases/messages/list?offset=${offset}`, c, undefined, s),
  notifications: (c: Credentials, offset: number, s?: AbortSignal) =>
    post<Items<Notice>>(`/cases/notifications?offset=${offset}`, c, undefined, s),
  evidence: (c: Credentials, s?: AbortSignal) => post<Items<Evidence>>('/evidence/certificate', c, undefined, s),
  draft: async (c: Credentials, s?: AbortSignal) => {
    try { return await post<Draft>('/cases/draft', c, undefined, s) }
    catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error }
  },
  consents: (c: Credentials, s?: AbortSignal) => post<Items<Consent>>('/cases/consent/list', c, undefined, s),
  finding: (c: Credentials, s?: AbortSignal) => post<Finding>('/cases/false-report/status', c, undefined, s),
  witnesses: (id: string, token: string, s?: AbortSignal) => get<Items<Witness>>(witnessPath(id), token, s),
}

type ConfirmedProfile = {
  document_id: string; confirmed_nid: string; full_name: string; phone: string
  date_of_birth: string; district: string
}
type ReportInput = { title: string; description: string; targeted_person: boolean; safety_signals: string[] }
export type InvitationToken = { id: string; witness_token: string }
export const citizenApi = {
  authenticate: (mode: 'register' | 'login', body: { email: string; password: string }) =>
    post<CitizenSession>(`/citizens/${mode}`, body),
  signOut: (token: string) => post<void>('/citizens/logout', {}, token),
  extract: (document: FormData, token: string) => post<Extraction>('/citizens/onboarding/nid/extract', document, token),
  confirm: (profile: ConfirmedProfile, token: string) => post('/citizens/onboarding/complete', profile, token),
  report: (body: ReportInput, token: string) => post<Created>('/citizens/cases', body, token),
  invite: (id: string, body: { label: string; relationship: string }, token: string) =>
    post<InvitationToken>(witnessPath(id), body, token),
  cancelInvite: (id: string, witnessId: string, token: string) =>
    post<Witness>(`${witnessPath(id)}/${encodeURIComponent(witnessId)}/cancel`, {}, token),
}

export const publicApi = {
  directory: (signal: AbortSignal) => get<Items<Entry>>('/support/directory', undefined, signal),
  legalReferences: (signal: AbortSignal) => get<Items<LegalReference>>('/support/legal-references', undefined, signal),
  invitation: (token: string) => post<Invite>('/witness/invitation', { token }),
  statement: (body: { token: string; statement: string; contact: string; contact_consent: boolean; truth_attested: boolean }) =>
    post('/witness/statement', body),
  witnessEvidence: (data: FormData) => post<WitnessEvidence & { duplicate: boolean }>('/witness/evidence', data),
}

export type ExposureBreach = {
  name: string
  exposed_categories: string[]
  breach_date: string | null
  verified: boolean | null
  reference_url: string | null
}
export type ExposureResult = {
  breach_count: number
  breaches: ExposureBreach[]
  exposed_fields: string[]
  attribution: string
  attribution_url: string
}
export type MonitoredEmailItem = {
  id: string
  email: string
  status: 'active' | 'paused' | 'disabled'
  last_checked_at: string | null
  next_check_at: string | null
  check_frequency_minutes: number
}
export type ExposureAlertItem = { id: string; text: string; created_at: string; read: boolean }
export type MonitoredDomainItem = {
  id: string
  domain: string
  status: 'pending' | 'verified' | 'failed'
  monitoring_enabled: boolean
  verified_at: string | null
  last_checked_at: string | null
  next_check_at: string | null
}
export type DomainRegistered = MonitoredDomainItem & {
  verification_token: string
  verification_host: string
  verification_record_type: string
  verification_record_value: string
  warning: string
}
export type DomainDashboard = MonitoredDomainItem & { provider_authorized: boolean; note: string }

export const exposureApi = {
  checkEmail: (email: string, confirmed: boolean, save: boolean, token: string) =>
    post<ExposureResult>('/exposure/email/check', { email, confirmed_authorized: confirmed, save_result: save }, token),
  listMonitoring: (token: string) => get<{ items: MonitoredEmailItem[]; monitoring_authorized: boolean }>('/exposure/email/monitoring', token),
  enableMonitoring: (email: string, token: string) =>
    post<{ id: string; status: string; monitoring_authorized: boolean; warning: string | null }>(
      '/exposure/email/monitoring', { email, confirmed_authorized: true }, token,
    ),
  setMonitoringStatus: (id: string, status: string, token: string) =>
    put<{ id: string; status: string }>(`/exposure/email/monitoring/${encodeURIComponent(id)}`, { status }, token),
  deleteMonitoring: (id: string, token: string) =>
    post<void>(`/exposure/email/monitoring/${encodeURIComponent(id)}/delete`, {}, token),
  listAlerts: (token: string) => get<Items<ExposureAlertItem>>('/exposure/alerts', token),
  listDomains: (token: string) => get<Items<MonitoredDomainItem>>('/exposure/domains', token),
  createDomain: (domain: string, token: string) => post<DomainRegistered>('/exposure/domains', { domain }, token),
  regenerateDomainToken: (id: string, token: string) =>
    post<{ verification_token: string; verification_record_value: string; warning: string }>(
      `/exposure/domains/${encodeURIComponent(id)}/regenerate-token`, {}, token,
    ),
  verifyDomain: (id: string, token: string) =>
    post<MonitoredDomainItem & { verified: boolean }>(`/exposure/domains/${encodeURIComponent(id)}/verify`, {}, token),
  domainDashboard: (id: string, token: string) => get<DomainDashboard>(`/exposure/domains/${encodeURIComponent(id)}`, token),
}

export const caseActions = {
  track: (c: Credentials) => post<Case>('/cases/track', c),
  message: (c: Credentials, body: string) => post('/cases/messages', { ...c, body }),
  markRead: (c: Credentials, id: string) => post('/cases/notifications/read', { ...c, notification_ids: [id] }),
  appeal: (c: Credentials, statement: string) => post('/cases/false-report/appeal', { ...c, statement }),
  upload: (data: FormData) => post<Evidence & { duplicate: boolean }>('/evidence/upload', data),
  download: (c: Credentials, item: Evidence) => downloadFile(`/evidence/${encodeURIComponent(item.evidence_id)}/download`, c, item.filename),
  pack: (c: Credentials) => downloadFile('/cases/report-pack', c, c.complaint_id + '.pdf'),
  approve: (c: Credentials, bn: string, en: string) => post('/cases/draft/approve', { ...c, text_bn: bn, text_en: en }),
  revoke: (c: Credentials, id: string) => post('/cases/consent/revoke', { ...c, consent_id: id }),
  grant: (c: Credentials, recipient: string, purpose: string, fields: string) =>
    post('/cases/consent/grant', { ...c, recipient_staff_id: recipient, purpose, fields }),
  reopen: (c: Credentials, reason: string) => post('/cases/reopen', { ...c, reason }),
  raise: (c: Credentials, reason: string, severity: string) => post('/cases/severity/raise', { ...c, reason, severity }),
  startOtp: (c: Credentials, phone: string) => post<{ challenge_id: string; development_code: string | null }>('/cases/identity/otp/start', { ...c, phone }),
  verifyOtp: (c: Credentials, challenge_id: string, code: string) => post('/cases/identity/otp/verify', { ...c, challenge_id, code }),
  upgrade: (c: Credentials, body: { challenge_id: string; level: number; name: string | null; representative: string | null }) =>
    post('/cases/identity/upgrade', { ...c, ...body }),
}

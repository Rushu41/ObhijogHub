import { useState } from 'react'
import { caseActions, type Credentials } from './api'
import { statusLabel, ui, workspaceText, type Lang } from './locales'
import { CaseRefresh, Form, useAction, useFeedbackError } from './Feedback'
import { Appeal, Messages, Notifications, WitnessInvitations } from './CaseActivity'
import { CaseConsent, CaseDraft, CaseEvidence } from './CaseDocuments'
import type { FormEvent } from 'react'

type Props = {
  lang: Lang
  credentials: Credentials
  privacyLevel: number
  assignedOfficerId: string | null
  severity: string
  status: string
  onCaseChanged: () => Promise<void>
  citizenToken: string | null
  onOpenCaptureStudio?: () => void
}

function IdentityUpgrade({ lang, credentials, privacyLevel, onCaseChanged }: Props) {
  const t = workspaceText[lang]
  const [error, setError] = useFeedbackError(lang)
  const [busy, setBusy] = useState(false)
  const [challenge, setChallenge] = useState('')
  const [developmentCode, setDevelopmentCode] = useState('')
  const [verified, setVerified] = useState(false)
  const [level, setLevel] = useState(privacyLevel)
  const [done, setDone] = useState(false)
  async function startOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const phone = String(new FormData(event.currentTarget).get('phone')).trim()
      const result = await caseActions.startOtp(credentials, phone)
      setChallenge(result.challenge_id); setDevelopmentCode(result.development_code ?? '')
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await caseActions.verifyOtp(credentials, challenge, String(new FormData(event.currentTarget).get('code')))
      setVerified(true)
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function upgrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    const nextLevel = Number(form.get('level'))
    try {
      await caseActions.upgrade(credentials, { challenge_id: challenge,
        level: nextLevel, name: String(form.get('name') || '').trim() || null,
        representative: String(form.get('representative') || '').trim() || null })
      setLevel(nextLevel); setDone(true); await onCaseChanged()
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  return <>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="workspace-section"><h3>{t.upgrade}</h3><p className="warning">{t.demo}</p>
      {!challenge && <Form lang={lang} onSubmit={startOtp}><label htmlFor="phone">{t.phone}</label><input id="phone" name="phone" inputMode="tel" required /><button className="secondary" disabled={busy}>{t.startOtp}</button></Form>}
      {challenge && !verified && <Form lang={lang} onSubmit={verifyOtp}><p>{t.demo} <strong>{developmentCode}</strong></p><label htmlFor="otp-code">{t.otp}</label><input id="otp-code" name="code" inputMode="numeric" pattern="[0-9]{6}" required /><button className="secondary" disabled={busy}>{t.verify}</button></Form>}
      {verified && !done && <Form lang={lang} onSubmit={upgrade}><label htmlFor="level">{t.level}</label><select id="level" name="level" defaultValue={level < 2 ? '2' : '3'}><option value="2" disabled={level >= 2}>2 · Confidential</option><option value="3">3 · Verified</option></select><label htmlFor="name">{t.name}</label><input id="name" name="name" /><label htmlFor="representative">{t.representative}</label><textarea className="resize-none" id="representative" name="representative" rows={2} /><button className="secondary" disabled={busy}>{t.saveIdentity}</button></Form>}
      {done && <p role="status">{t.done}</p>}
    </section>
  </>
}

export default function CaseWorkspace(props: Props) {
  const { lang, credentials, privacyLevel, assignedOfficerId, severity, status, citizenToken } = props
  const t = workspaceText[lang]
  const action = useAction(lang)
  const [refreshVersion, setRefreshVersion] = useState(0)
  async function refreshCase() {
    await props.onCaseChanged()
    setRefreshVersion(value => value + 1)
  }
  const closed = status === 'Closed'
  const levels = ['Low', 'Medium', 'High', 'Critical']
  return <CaseRefresh.Provider value={refreshVersion}><div className="workspace">
    <nav className="case-links" aria-label={ui[lang].caseActions}>
      {[
        ['notifications', ui[lang].notices], ['messages', t.messages], ['evidence', t.evidence],
        ['witnesses', t.witnesses], ['draft', t.draft], ['consent', t.consent], ['appeal', ui[lang].finding],
      ].map(([id, label]) => <a key={id} href={'#case-' + id} onClick={event => {
        event.preventDefault()
        const target = document.getElementById('case-' + id)
        target?.focus()
        target?.scrollIntoView({ block: 'start' })
      }}>{label}</a>)}
    </nav>
    <Notifications {...{ lang, credentials }} />
    <Messages {...{ lang, credentials }} />
    <CaseEvidence {...{ lang, credentials }} onOpenCaptureStudio={props.onOpenCaptureStudio} />
    <WitnessInvitations key={citizenToken ?? 'guest'} {...{ lang, credentials, closed }} token={citizenToken} />
    {(closed || severity !== 'Critical') && <section className="workspace-section">
      <h3>{closed ? t.reopen : t.raiseSeverity}</h3>
      <Form lang={lang} onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const reason = String(data.get('reason')).trim()
        void action.run(async () => {
          if (closed) await caseActions.reopen(credentials, reason)
          else await caseActions.raise(credentials, reason, String(data.get('severity')))
          form.reset()
          await refreshCase()
        })
      }}>
        {!closed && <><label htmlFor="victim-severity">{t.raiseSeverity}</label>
          <select id="victim-severity" name="severity" defaultValue="" required>
            <option value="" disabled>{statusLabel(severity, lang)}</option>
            {levels.slice(levels.indexOf(severity) + 1).map(value => <option key={value} value={value}>{statusLabel(value, lang)}</option>)}
          </select></>}
        <label htmlFor="case-reason">{closed ? t.reopenReason : t.severityReason}</label>
        <textarea id="case-reason" name="reason" minLength={5} maxLength={500} required rows={3} />
        <button className="secondary" disabled={action.busy}>{closed ? t.requestReopen : t.requestRaise}</button>
      </Form>{action.feedback}
    </section>}
    <CaseDraft {...{ lang, credentials }} />
    <CaseConsent {...{ lang, credentials }} officer={assignedOfficerId} level={privacyLevel} />
    {privacyLevel < 3 && <IdentityUpgrade {...props} />}
    <Appeal {...{ lang, credentials }} />
    <button className="secondary" disabled={action.busy} onClick={() => void action.run(refreshCase, false)}>{ui[lang].refresh}</button>
  </div></CaseRefresh.Provider>
}

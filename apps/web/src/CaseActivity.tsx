import { useState } from 'react'
import { ApiError, caseActions, caseData, citizenApi, type InvitationToken, type Credentials } from './api'
import { dateTime, eventText, statusLabel, ui, workspaceText, type Lang } from './locales'
import { Form, Resource, useAction } from './Feedback'

type Props = { lang: Lang; credentials: Credentials }

function PageButtons({ offset, count, lang, move }: {
  offset: number; count: number; lang: Lang; move: (offset: number) => void
}) {
  return offset || count === 20 ? <div className="page-buttons">
    <button className="secondary" disabled={!offset} onClick={() => move(offset - 20)}>{ui[lang].previous}</button>
    <button className="secondary" disabled={count < 20} onClick={() => move(offset + 20)}>{ui[lang].next}</button>
  </div> : null
}

export function Messages({ lang, credentials }: Props) {
  const t = workspaceText[lang]
  const action = useAction(lang)
  const [offset, move] = useState(0)
  return <section className="workspace-section"><h3 id="case-messages" tabIndex={-1}>{t.messages}</h3>
    <Resource key={offset} lang={lang} version={action.version} load={s => caseData.messages(credentials, offset, s)}>
      {({ items }) => <>{items.length ? <ul className="message-list">{items.map(m => <li key={m.id}>
        <small>{statusLabel(m.sender_role, lang)} · {dateTime(m.at, lang)}</small><p>{m.body}</p>
      </li>)}</ul> : <p>{t.noMessages}</p>}
      <PageButtons {...{ offset, lang, move }} count={items.length} /></>}
    </Resource>
    <Form lang={lang} onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      void action.run(async () => {
        await caseActions.message(credentials, String(new FormData(form).get('body')).trim())
        form.reset(); move(0)
        return 'savedMessage'
      })
    }}><label htmlFor="case-message">{t.message}</label>
      <textarea id="case-message" name="body" required maxLength={3000} rows={3} />
      <button className="secondary" disabled={action.busy}>{t.send}</button>
    </Form>{action.feedback}
  </section>
}

export function Notifications({ lang, credentials }: Props) {
  const t = ui[lang]
  const action = useAction(lang)
  const [offset, move] = useState(0)
  return <section className="workspace-section"><h3 id="case-notifications" tabIndex={-1}>{t.notices}</h3>
    <Resource key={offset} lang={lang} version={action.version} load={s => caseData.notifications(credentials, offset, s)}>
      {({ items }) => <>{items.length ? <ul className="message-list">{items.map(n => <li key={n.id}>
        <small>{dateTime(n.at, lang)} · {n.read ? t.read : t.unread}</small><p>{eventText(n.text, lang)}</p>
        {!n.read && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await caseActions.markRead(credentials, n.id)
        })}>{t.mark}</button>}
      </li>)}</ul> : <p>{t.noNotices}</p>}<PageButtons {...{ offset, lang, move }} count={items.length} /></>}
    </Resource>{action.feedback}
  </section>
}

export function Appeal({ lang, credentials }: Props) {
  const t = ui[lang]
  const action = useAction(lang)
  return <section className="workspace-section"><h3 id="case-appeal" tabIndex={-1}>{t.finding}</h3>
    <Resource lang={lang} version={action.version} load={s => caseData.finding(credentials, s)}>
      {({ finding, appeal }) => !finding ? <p>{t.noFinding}</p> : <>
        <p>{statusLabel(finding.status, lang)} · {dateTime(finding.created_at, lang)}</p>
        {appeal ? <p>{t.appealStatus} · {statusLabel(appeal.status, lang)} · {dateTime(appeal.decided_at || appeal.submitted_at, lang)}</p>
          : finding.status === 'active' && <Form lang={lang} onSubmit={event => {
            event.preventDefault()
            const statement = String(new FormData(event.currentTarget).get('statement')).trim()
            void action.run(async () => { await caseActions.appeal(credentials, statement) })
          }}><label htmlFor="appeal-statement">{t.appealReason}</label>
            <textarea id="appeal-statement" name="statement" minLength={50} maxLength={3000} required rows={4} />
            <button className="secondary" disabled={action.busy}>{t.appeal}</button></Form>}
      </>}
    </Resource>{action.feedback}
  </section>
}

export function WitnessInvitations({ lang, credentials, token, closed }: Props & { token: string | null; closed: boolean }) {
  const t = workspaceText[lang]
  const action = useAction(lang)
  const [invitation, setInvitation] = useState<InvitationToken | null>(null)
  return <section className="workspace-section"><h3 id="case-witnesses" tabIndex={-1}>{t.witnesses}</h3>
    {!token ? <p>{ui[lang].ownerOnly}</p> : <Resource lang={lang} version={action.version}
      load={s => caseData.witnesses(credentials.complaint_id, token, s)}
      onError={error => error instanceof ApiError && error.status === 404 ? <p>{ui[lang].ownerOnly}</p> : undefined}>
      {({ items }) => <>{invitation && items.some(w => w.id === invitation.id && w.status === 'invited') &&
        <div className="credential witness-token"><span>{t.witnessToken}</span><strong>{invitation.witness_token}</strong></div>}
        {items.length ? <ul className="message-list">{items.map(w => <li key={w.id}>
          <strong>{w.label || w.relationship || t.witnesses}</strong><small>{statusLabel(w.status, lang)} · {w.submitted_at
            ? dateTime(w.submitted_at, lang) : ui[lang].expires + ' ' + dateTime(w.expires_at, lang)}</small>
          {w.status === 'invited' && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            await citizenApi.cancelInvite(credentials.complaint_id, w.id, token)
            if (invitation?.id === w.id) setInvitation(null)
          })}>{ui[lang].cancelInvite}</button>}
        </li>)}</ul> : <p>{t.noWitnesses}</p>}
        {!closed && <Form lang={lang} onSubmit={event => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          void action.run(async () => {
            setInvitation(await citizenApi.invite(credentials.complaint_id, { label: String(data.get('label')), relationship: String(data.get('relationship')) }, token))
          })
        }}><label htmlFor="witness-label">{t.witnessLabel}</label><input id="witness-label" name="label" maxLength={200} />
          <label htmlFor="witness-relationship">{t.relationship}</label><input id="witness-relationship" name="relationship" maxLength={200} />
          <button className="secondary" disabled={action.busy}>{t.inviteWitness}</button>
        </Form>}</>}
    </Resource>}{action.feedback}
  </section>
}

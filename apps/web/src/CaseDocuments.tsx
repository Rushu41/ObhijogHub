import { caseActions, caseData, forensicsApi, type Credentials } from './api'
import { studioText } from './captureStudioLocales'
import { ForensicsPanel } from './EvidenceForensics'
import { statusLabel, ui, workspaceText, type Lang } from './locales'
import { Form, Resource, useAction } from './Feedback'

type Props = { lang: Lang; credentials: Credentials }

export function CaseEvidence({ lang, credentials, onOpenCaptureStudio }: Props & { onOpenCaptureStudio?: () => void }) {
  const t = workspaceText[lang]
  const action = useAction(lang)
  return <section className="workspace-section"><h3 id="case-evidence" tabIndex={-1}>{t.evidence}</h3>
    <Resource lang={lang} version={action.version} load={s => caseData.evidence(credentials, s)}>
      {({ items }) => items.length ? <ul className="evidence-list">{items.map(item => <li key={item.evidence_id}>
        <strong>{item.filename}</strong>{item.uploader_role && <span className="status-chip">{statusLabel(item.uploader_role, lang)}</span>}<small>SHA-256 {item.sha256}</small><small>{t.localTime} · {ui[lang].scan}</small>
        {item.integrity_failed ? <p className="error">{ui[lang].integrity}</p> :
          <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            await caseActions.download(credentials, item)
            return 'downloaded'
          }, false)}>{t.download}</button>}
        {item.forensics_available && !item.integrity_failed && <ForensicsPanel lang={lang}
          load={() => forensicsApi.victim(credentials, item.evidence_id)}
          loadMap={() => forensicsApi.victimMap(credentials, item.evidence_id)}
          downloadCopy={item.sanitised_copy_available ? () => forensicsApi.victimCopy(credentials, item) : undefined} />}
      </li>)}</ul> : <p>{t.noEvidence}</p>}
    </Resource>
    <Form lang={lang} onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      const data = new FormData(form)
      if (data.get('approved') !== 'true') return
      data.set('complaint_id', credentials.complaint_id)
      data.set('passphrase', credentials.passphrase)
      void action.run(async () => {
        const result = await caseActions.upload(data)
        form.reset()
        return result.duplicate ? 'duplicateFile' : 'updated'
      })
    }}><label htmlFor="case-file">{t.select}<small>{ui[lang].limits}</small></label>
      <input id="case-file" name="file" type="file" accept="image/png,image/jpeg,application/pdf,video/mp4,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.m4a" required />
      <label htmlFor="source-url">{ui[lang].sourceUrl}</label>
      <input id="source-url" name="source_url" type="url" />
      <label className="check"><input name="approved" type="checkbox" value="true" required /><span>{t.approve}</span></label>
      <button className="secondary" disabled={action.busy}>{t.upload}</button>
    </Form>
    {onOpenCaptureStudio && <p className="studio-cta"><button type="button" className="text-button" onClick={onOpenCaptureStudio}>{studioText[lang].openStudioCta} ↗</button></p>}
    {action.feedback}
  </section>
}

export function CaseDraft({ lang, credentials }: Props) {
  const t = workspaceText[lang]
  const action = useAction(lang)
  return <section className="workspace-section"><h3 id="case-draft" tabIndex={-1}>{t.draft}</h3>
    <Resource lang={lang} version={action.version} load={s => caseData.draft(credentials, s)}>
      {draft => !draft ? <p>{ui[lang].noDraft}</p> : draft.approved ?
        <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await caseActions.pack(credentials)
          return 'downloaded'
        }, false)}>{t.downloadPack}</button> :
        <Form lang={lang} onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          if (!form.has('reviewed')) return
          void action.run(async () => { await caseActions.approve(credentials, String(form.get('text_bn')), String(form.get('text_en'))) })
        }}><p className="warning">{t.draftWarning}</p>
          <label htmlFor="draft-bn">বাংলা</label><textarea lang="bn" id="draft-bn" name="text_bn" defaultValue={draft.text_bn} minLength={20} maxLength={10000} required rows={6} />
          <label htmlFor="draft-en">English</label><textarea lang="en" id="draft-en" name="text_en" defaultValue={draft.text_en} minLength={20} maxLength={10000} required rows={6} />
          <label className="check"><input type="checkbox" name="reviewed" required /><span>{ui[lang].draftAck}</span></label>
          <button className="secondary" disabled={action.busy}>{t.approveDraft}</button>
        </Form>}
    </Resource>{action.feedback}
  </section>
}

export function CaseConsent({ lang, credentials, officer, level }: Props & { officer: string | null; level: number }) {
  const t = workspaceText[lang]
  const action = useAction(lang)
  return <section className="workspace-section"><h3 id="case-consent" tabIndex={-1}>{t.consent}</h3>
    <Resource lang={lang} version={action.version} load={s => caseData.consents(credentials, s)}>
      {({ items }) => items.some(c => !c.revoked) ? items.filter(c => !c.revoked).map(c =>
        <div className="credential" key={c.id}><span>{c.purpose} · {c.fields.split(',').map(f => f === 'phone' ? t.phone : t.name).join(', ')}</span>
          <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            await caseActions.revoke(credentials, c.id)
          })}>{t.revoke}</button>
        </div>) : <p>{ui[lang].noConsents}</p>}
    </Resource>
    {officer && level >= 2 && <Form lang={lang} onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      const data = new FormData(form)
      void action.run(async () => {
        await caseActions.grant(credentials, officer, String(data.get('purpose')), String(data.get('fields')))
        form.reset()
      })
    }}><p>{t.consentNote}</p><label htmlFor="consent-purpose">{t.purpose}</label>
      <input id="consent-purpose" name="purpose" minLength={10} maxLength={500} required />
      <label htmlFor="consent-fields">{t.fields}</label><select id="consent-fields" name="fields">
        <option value="phone">{t.phone}</option>{level >= 3 && <><option value="name">{t.name}</option><option value="phone,name">{t.phone} + {t.name}</option></>}
      </select><button className="secondary" disabled={action.busy}>{t.grant}</button>
    </Form>}{action.feedback}
  </section>
}

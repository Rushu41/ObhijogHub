import { useEffect, useMemo, useState } from 'react'
import { caseActions, publicApi, type LegalReference } from './api'
import { abuseTypes, captureText } from './captureLocales'
import { claimCapture, takeTransferId, type CaptureMessage, type Claimed } from './captureHandoff'
import { Form } from './Feedback'
import PasswordInput from './PasswordInput'
import { problem, ui, type Lang } from './locales'

const dhaka = (iso: string, lang: Lang) => new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(iso))
const webLink = (value?: string | null) => { try { const url = new URL(value || ''); return /^https?:$/.test(url.protocol) ? url.href : null } catch { return null } }

export default function CaptureImport({ lang }: { lang: Lang }) {
  const t = captureText[lang]
  const [claimed, setClaimed] = useState<Claimed | null>(null)
  const [failure, setFailure] = useState<string>('')
  const [discarded, setDiscarded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState<unknown>(null)
  const [sealed, setSealed] = useState<{ sha256: string; duplicate: boolean } | null>(null)
  const [references, setReferences] = useState<LegalReference[] | 'unavailable' | null>(null)

  useEffect(() => {
    const id = takeTransferId()
    if (!id) { setFailure('not_found'); return }
    let live = true
    claimCapture(id).then(result => { if (live) setClaimed(result) }, error => { if (live) setFailure(error instanceof Error ? error.message : 'failed') })
    return () => { live = false }
  }, [])

  const preview = useMemo(() => claimed ? URL.createObjectURL(new Blob([claimed.bytes as BlobPart], { type: 'image/png' })) : null, [claimed])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const details = claimed?.details
  const categories = [...new Set(details?.messages.flatMap(m => m.labels?.map(label => label.label) ?? []) ?? [])]
    .filter(id => Object.hasOwn(abuseTypes, id))
  const hasCategories = categories.length > 0
  useEffect(() => {
    if (!hasCategories) return
    const controller = new AbortController()
    publicApi.legalReferences(controller.signal)
      .then(({ items }) => { if (!controller.signal.aborted) setReferences(items) })
      .catch(() => { if (!controller.signal.aborted) setReferences('unavailable') })
    return () => controller.abort()
  }, [hasCategories])

  const typeName = (id: string) => abuseTypes[id]?.[lang === 'bn' ? 0 : 1] ?? id
  const message = (m: CaptureMessage, withLabels: boolean) => <li key={`${m.position}-${m.text.slice(0, 20)}`}>
    <p className="capture-text">{m.text || '—'}</p>
    <small>{t.sender}: {m.sender_hidden ? `${t.hiddenPerson} #${m.sender_hidden}` : m.sender || t.unknown}</small>
    {withLabels && !!m.labels?.length && <ul className="capture-labels">{m.labels.map(l => <li key={l.label}>
      {typeName(l.label)}{l.by === 'device' && l.confidence != null ? ` ${Math.round(l.confidence * 100)}%` : ''}{l.level === 'possible' ? ` (${t.possible})` : ''}{l.by === 'victim' ? ` (${t.byYou})` : ''}
    </li>)}</ul>}
  </li>

  if (discarded) return <section className="work-panel"><h1>{t.title}</h1><p role="status">{t.discarded}</p></section>
  if (failure) return <section className="work-panel"><h1>{t.title}</h1><p role="alert" className="error">{t[failure] || t.failed}</p></section>
  if (!claimed) return <section className="work-panel"><h1>{t.title}</h1><p role="status">{t.claiming}</p></section>
  const pageUrl = webLink(details?.page_url)
  const previewTitle = details?.capture_mode === 'area' ? t.areaPreview : t.preview

  return <section className="work-panel capture-import">
    <div className="panel-heading"><h1>{t.title}</h1><p>{t.lead}</p></div>
    <p role="status" className="success-note">{t.verified}</p>
    <dl className="capture-facts">
      <div><dt>{t.hash}</dt><dd><code data-testid="capture-hash">{claimed.sha256}</code></dd></div>
      {details && <>
        <div><dt>{t.page}</dt><dd>{details.page_title || '—'}{pageUrl && <><br /><small>{pageUrl}</small></>}</dd></div>
        <div><dt>{t.time}</dt><dd>{dhaka(details.captured_at, lang)}</dd></div>
        <div><dt>{t.blurred}</dt><dd>{details.blurred_areas + (details.bystander_areas_blurred ?? 0)}</dd></div>
      </>}
    </dl>
    {details && <>
      <h2>{t.messages}</h2>
      {details.messages.length ? <ul className="capture-messages">{details.messages.map(m => message(m, true))}</ul> : <p>{t.noMessages}</p>}
      <p className="warning">{t.suggestion}</p>
      {details.context.length > 0 && <><h2>{t.context}</h2><ul className="capture-messages context">{details.context.map(m => message(m, false))}</ul></>}
    </>}
    {hasCategories && <section aria-labelledby="capture-legal-title">
      <h2 id="capture-legal-title">{t.legalTitle}</h2>
      <p className="muted">{t.legalGuidance}</p>
      {references === 'unavailable' ? <p role="status">{t.legalUnavailable}</p>
        : references === null ? <p role="status">{t.legalLoading}</p>
        : <ul className="capture-references">{categories.map(id => {
          const matching = references.filter(ref => ref.category_slug === id)
          return <li key={id}>
            <h3>{typeName(id)}</h3>
            {matching.length ? <ul>{matching.map(ref => <li key={ref.source_url}>
              <a href={ref.source_url} rel="noopener noreferrer" target="_blank">
                {lang === 'bn' ? ref.title_bn : ref.title_en}
              </a>
            </li>)}</ul> : <p>{t.legalNone}</p>}
          </li>
        })}</ul>}
    </section>}

    <h2>{previewTitle}</h2>
    {preview && <img className="capture-preview" src={preview} alt={previewTitle} />}

    {sealed ? <div role="status" className={sealed.sha256 === claimed.sha256 ? 'success-note' : 'error'}>
      <p>{sealed.duplicate ? t.duplicate : sealed.sha256 === claimed.sha256 ? t.sealed : t.sealedMismatch}</p>
      <p>{t.serverHash}: <code data-testid="sealed-hash">{sealed.sha256}</code></p>
    </div> : <>
      <h2>{t.addTitle}</h2>
      <p>{t.addHelp} <a href="#report" target="_blank" rel="noopener">{t.startReport}</a></p>
      <Form lang={lang} autoComplete="off" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        if (form.get('approved') !== 'true') return
        const data = new FormData()
        data.set('complaint_id', String(form.get('complaint_id')).trim())
        data.set('passphrase', String(form.get('passphrase')).trim())
        data.set('approved', 'true')
        if (pageUrl) data.set('source_url', pageUrl)
        const filename = details?.capture_mode === 'area' ? 'obhijoghub-area.png' : 'obhijoghub-capture.png'
        data.set('file', new File([claimed.bytes as BlobPart], filename, { type: 'image/png' }))
        setBusy(true); setUploadError(null)
        caseActions.upload(data)
          .then(result => setSealed({ sha256: result.sha256, duplicate: result.duplicate }))
          .catch(setUploadError)
          .finally(() => setBusy(false))
      }}>
        <label htmlFor="capture-complaint">{t.complaintId}</label>
        <input id="capture-complaint" name="complaint_id" required minLength={5} maxLength={32} autoCapitalize="characters" spellCheck={false} />
        <label htmlFor="capture-passphrase">{t.passphrase}</label>
        <PasswordInput id="capture-passphrase" name="passphrase" required minLength={11} maxLength={200} showLabel={ui[lang].showPhrase} hideLabel={ui[lang].hidePhrase} />
        <label className="check"><input type="checkbox" name="approved" value="true" required /><span>{t.approve}</span></label>
        {uploadError != null && <p role="alert" className="error">{problem(uploadError, lang)}</p>}
        <div className="capture-actions">
          <button className="primary" disabled={busy}>{busy ? t.saving : t.submit}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => { setClaimed(null); setDiscarded(true) }}>{t.discard}</button>
        </div>
      </Form>
    </>}
  </section>
}

import { Form, useFeedbackError } from './Feedback'
import type { Extraction } from './api'
import { useState, type FormEvent } from 'react'
import { citizenApi } from './api'
import { onboardingText, ui, type Lang } from './locales'
import type { CitizenSession } from './api'

export default function CitizenOnboarding({ lang, session, onComplete }: { lang: Lang; session: CitizenSession; onComplete: () => void }) {
  const t = onboardingText[lang]
  const [extraction, setExtraction] = useState<Extraction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useFeedbackError(lang)

  async function extract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const data = new FormData(event.currentTarget)
    const file = data.get('file') as File
    if (!file || !file.size) { setError(ui[lang].chooseFile); setBusy(false); return }
    if (file.size > 10 * 1024 * 1024) { setError(ui[lang].documentSize); setBusy(false); return }
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      setError(ui[lang].badFile); setBusy(false); return
    }
    try {
      setExtraction(await citizenApi.extract(data, session.token))
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!extraction) return
    setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    if (!form.has('reviewed')) { setBusy(false); return }
    try {
      await citizenApi.confirm({
        document_id: extraction.document_id, confirmed_nid: String(form.get('nid')).trim(),
        full_name: String(form.get('name')).trim(), phone: String(form.get('phone')).trim(),
        date_of_birth: String(form.get('dob')), district: String(form.get('district')).trim(),
      }, session.token)
      onComplete()
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  return <section className="work-panel onboarding-panel">
    <div className="panel-heading"><span className="eyebrow">{extraction ? t.step2 : t.step1}</span><h1>{t.title}</h1><p>{t.intro}</p></div>
    {!extraction ? <Form lang={lang} onSubmit={extract}>
      <div className="privacy-callout"><strong>{t.local}</strong><span>{t.warning}</span></div>
      <label htmlFor="nid-file">{t.upload}<small>{t.uploadHint}</small></label><input id="nid-file" name="file" type="file" accept="image/png,image/jpeg,application/pdf" required />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.extract}</button>
    </Form> : <Form lang={lang} onSubmit={complete} autoComplete="off">
      <p className="warning">{extraction.ocr_status === 'candidate_found' ? t.warning : t.ocrMiss}</p>
      <fieldset className="onboarding-group">
        <legend>{t.suggestions}</legend>
        <label htmlFor="confirmed-nid">{t.confirm}<small>{t.candidate}: {extraction.extracted_nid || '—'}</small></label><input id="confirmed-nid" autoComplete="off" name="nid" inputMode="numeric" minLength={10} maxLength={25} defaultValue={extraction.extracted_nid || ''} required />
        <label htmlFor="profile-name">{t.name}</label><input minLength={2} maxLength={200} id="profile-name" name="name" autoComplete="name" defaultValue={extraction.extracted_name || ''} required />
        <label htmlFor="profile-dob">{t.dob}</label><input id="profile-dob" name="dob" type="date" autoComplete="bday" defaultValue={extraction.extracted_date_of_birth || ''} required />
      </fieldset>
      <label className="check"><input name="reviewed" type="checkbox" required /><span>{ui[lang].confirmIdentity}</span></label>
      <button type="button" className="secondary" disabled={busy} onClick={() => { setExtraction(null); setError('') }}>{ui[lang].replace}</button>
      <fieldset className="onboarding-group manual-group">
        <legend>{t.manual}</legend>
        <label htmlFor="profile-phone">{t.phone}</label><input minLength={11} maxLength={20} id="profile-phone" name="phone" inputMode="tel" autoComplete="tel" required />
        <label htmlFor="profile-district">{t.district}</label><input minLength={2} maxLength={120} id="profile-district" name="district" required />
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.finish}</button>
    </Form>}
  </section>
}

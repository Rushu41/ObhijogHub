import { useState, type FormEvent } from 'react'
import { API, post } from './api'
import type { Lang } from './locales'
import type { CitizenSession } from './CitizenAuth'

type Extraction = {
  document_id: string
  extracted_nid: string | null
  extracted_name: string | null
  extracted_date_of_birth: string | null
  ocr_status: string
  warning: string
}

const words = {
  bn: {
    title: 'পরিচয় যাচাই সম্পন্ন করুন', intro: 'প্রথমবার প্রতিবেদন দেওয়ার আগে ন্যূনতম পরিচয় তথ্য ও জাতীয় পরিচয়পত্র যাচাই প্রয়োজন।',
    step1: '১ · পরিচয়পত্র পড়ুন', step2: '২ · তথ্য নিশ্চিত করুন', upload: 'NID ছবি বা PDF',
    uploadHint: 'PNG, JPEG বা সর্বোচ্চ ৩ পাতার PDF · সর্বোচ্চ ১০ MB', extract: 'পরিচয় তথ্য পড়ুন',
    local: 'OCR অভিযোগহাবের ব্যক্তিগত ব্যাকএন্ডে চলে। আপনার NID কোনো তৃতীয় পক্ষের OCR সেবায় পাঠানো হয় না।',
    candidate: 'সম্ভাব্য NID নম্বর', confirm: 'NID দেখে নম্বরটি নিশ্চিত করুন', name: 'পূর্ণ নাম', phone: 'মোবাইল নম্বর',
    dob: 'জন্মতারিখ', district: 'জেলা', finish: 'পরিচয় যাচাই সম্পন্ন করুন', busy: 'অপেক্ষা করুন…',
    ocrMiss: 'OCR কিছু তথ্য খুঁজে পায়নি। NID দেখে অনুপস্থিত তথ্য লিখুন।', warning: 'OCR ভুল হতে পারে। জমা দেওয়ার আগে প্রতিটি তথ্য NID-এর সঙ্গে মিলিয়ে দেখুন।',
    suggestions: 'OCR-এর প্রস্তাব · NID দেখে নিশ্চিত করুন', manual: 'যোগাযোগের তথ্য নিজে লিখুন',
  },
  en: {
    title: 'Complete identity verification', intro: 'Minimum identity details and National ID verification are required before your first report.',
    step1: '1 · Read identity document', step2: '2 · Confirm details', upload: 'NID image or PDF',
    uploadHint: 'PNG, JPEG, or a PDF up to 3 pages · maximum 10 MB', extract: 'Read identity details',
    local: 'OCR runs in ObhijugHub’s private backend. Your NID is not sent to a third-party OCR service.',
    candidate: 'Possible NID number', confirm: 'Confirm the number against your NID', name: 'Full name', phone: 'Mobile number',
    dob: 'Date of birth', district: 'District', finish: 'Complete identity verification', busy: 'Working…',
    ocrMiss: 'OCR could not find every field. Enter missing details while looking at your NID.', warning: 'OCR can be wrong. Check every suggested field against your NID before continuing.',
    suggestions: 'OCR suggestions · confirm against your NID', manual: 'Enter contact details manually',
  },
}

export default function CitizenOnboarding({ lang, session, onComplete }: { lang: Lang; session: CitizenSession; onComplete: () => void }) {
  const t = words[lang]
  const [extraction, setExtraction] = useState<Extraction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function extract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const data = new FormData(event.currentTarget)
    const file = data.get('file') as File
    if (!file || !file.size) { setError(lang === 'bn' ? 'একটি ফাইল বাছুন।' : 'Choose a file.'); setBusy(false); return }
    if (file.size > 10 * 1024 * 1024) { setError(lang === 'bn' ? 'ফাইল ১০ MB-এর বেশি।' : 'The file exceeds 10 MB.'); setBusy(false); return }
    try {
      const response = await fetch(`${API}/api/v1/citizens/onboarding/nid/extract`, { method: 'POST', headers: { Authorization: `Bearer ${session.token}` }, body: data, cache: 'no-store' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.detail || `Upload failed (${response.status})`)
      setExtraction(body as Extraction)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!extraction) return
    setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      await post('/citizens/onboarding/complete', {
        document_id: extraction.document_id, confirmed_nid: String(form.get('nid')).trim(),
        full_name: String(form.get('name')).trim(), phone: String(form.get('phone')).trim(),
        date_of_birth: String(form.get('dob')), district: String(form.get('district')).trim(),
      }, session.token)
      onComplete()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  return <section className="work-panel onboarding-panel">
    <div className="panel-heading"><span className="eyebrow">{extraction ? t.step2 : t.step1}</span><h1>{t.title}</h1><p>{t.intro}</p></div>
    {!extraction ? <form onSubmit={extract} noValidate>
      <div className="privacy-callout"><strong>{t.local}</strong><span>{t.warning}</span></div>
      <label htmlFor="nid-file">{t.upload}<small>{t.uploadHint}</small></label><input id="nid-file" name="file" type="file" accept="image/png,image/jpeg,application/pdf" required />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.extract}</button>
    </form> : <form onSubmit={complete} noValidate>
      <p className="warning">{extraction.ocr_status === 'candidate_found' ? t.warning : t.ocrMiss}</p>
      <fieldset className="onboarding-group">
        <legend>{t.suggestions}</legend>
        <label htmlFor="confirmed-nid">{t.confirm}<small>{t.candidate}: {extraction.extracted_nid || '—'}</small></label><input id="confirmed-nid" name="nid" inputMode="numeric" pattern="[0-9০-৯ -]{10,25}" defaultValue={extraction.extracted_nid || ''} required />
        <label htmlFor="profile-name">{t.name}</label><input id="profile-name" name="name" autoComplete="name" defaultValue={extraction.extracted_name || ''} required />
        <label htmlFor="profile-dob">{t.dob}</label><input id="profile-dob" name="dob" type="date" autoComplete="bday" defaultValue={extraction.extracted_date_of_birth || ''} required />
      </fieldset>
      <fieldset className="onboarding-group manual-group">
        <legend>{t.manual}</legend>
        <label htmlFor="profile-phone">{t.phone}</label><input id="profile-phone" name="phone" inputMode="tel" autoComplete="tel" required />
        <label htmlFor="profile-district">{t.district}</label><input id="profile-district" name="district" required />
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary form-submit" disabled={busy}>{busy ? t.busy : t.finish}</button>
    </form>}
  </section>
}

import { useEffect, useRef, useState } from 'react'
import { ApiError, type ForensicModelCheck, type ForensicReport } from './api'
import type { Lang } from './locales'

const text = {
  bn: {
    check: 'সম্পাদনার লক্ষণ পরীক্ষা করুন', checking: 'পরীক্ষা চলছে…', score: 'স্কোর', reasons: 'কারণ',
    summary: 'সহজ বাংলায় সারাংশ', otherSummary: 'ইংরেজি সারাংশ', copy: 'সারাংশ কপি করুন', copied: 'কপি হয়েছে',
    map: 'ত্রুটি-স্তরের মানচিত্র দেখুন', hideMap: 'মানচিত্র আড়াল করুন',
    mapNote: 'উজ্জ্বল অংশগুলো পুনরায় সংরক্ষণে বেশি বদলেছে। লেখা ও তীক্ষ্ণ কিনারাও উজ্জ্বল দেখায়, তাই এটি একা প্রমাণ নয়। দেখার ঘটনা অডিটে যুক্ত হয়।',
    voiceGuide: 'নিজে কণ্ঠ যাচাই করার উপায়', reverse: 'উল্টো ছবি খোঁজ (রিভার্স ইমেজ সার্চ)', copyForSearch: 'অবস্থান-তথ্য ছাড়া কপি নামান',
    models: 'মডেলভিত্তিক পরীক্ষা', faceSwap: 'মুখ বদল (ফেস-সোয়াপ ডিপফেক)', aiGenerated: 'পুরো ছবি এআই দিয়ে তৈরি', voiceClone: 'নকল বা কৃত্রিম কণ্ঠ (ভয়েস ক্লোন)',
    notApplicable: 'এই ফাইলের জন্য ছবির ফরেনসিক পরীক্ষা প্রযোজ্য নয়।', failed: 'পরীক্ষা করা যায়নি। আবার চেষ্টা করুন।',
  },
  en: {
    check: 'Check for signs of editing', checking: 'Checking…', score: 'Score', reasons: 'Reasons',
    summary: 'Plain-language summary', otherSummary: 'Bangla summary', copy: 'Copy summary', copied: 'Copied',
    map: 'Show error level map', hideMap: 'Hide map',
    mapNote: 'Bright areas changed most when the image was saved again. Text and sharp edges also look bright, so this is not proof on its own. Viewing it is audited.',
    voiceGuide: 'How to check the voice yourself', reverse: 'Reverse image search', copyForSearch: 'Download copy without location data',
    models: 'Model-based checks', faceSwap: 'Face swap (deepfake)', aiGenerated: 'Fully AI-generated image', voiceClone: 'Cloned or synthetic voice',
    notApplicable: 'Image forensics does not apply to this file.', failed: 'The check could not run. Please try again.',
  },
}

type Props = {
  lang: Lang
  load: () => Promise<ForensicReport>
  loadMap: () => Promise<Blob>
  downloadCopy?: () => Promise<void>
}

function modelNote(check: ForensicModelCheck, lang: Lang) {
  return (lang === 'bn' ? check.note_bn : check.note_en) || check.status
}

/** Signs of manipulation with reasons. Never shows a real-or-fake verdict. */
export function ForensicsPanel({ lang, load, loadMap, downloadCopy }: Props) {
  const t = text[lang]
  const [report, setReport] = useState<ForensicReport | null>(null)
  const [mapUrl, setMapUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const url = useRef('')
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current) }, [])

  async function act(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (cause) {
      setError(cause instanceof ApiError && cause.message ? cause.message : t.failed)
    } finally { setBusy(false) }
  }
  function hideMap() {
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = ''; setMapUrl('')
  }
  const showMap = () => act(async () => {
    const next = URL.createObjectURL(await loadMap())
    hideMap(); url.current = next; setMapUrl(next)
  })

  if (!report) return <div className="forensics-panel">
    <button className="secondary" disabled={busy} onClick={() => void act(async () => setReport(await load()))}>
      {busy ? t.checking : t.check}
    </button>
    {error && <p role="alert" className="error">{error}</p>}
  </div>

  if (!report.applicable || !report.risk) return <div className="forensics-panel">
    <p>{t.notApplicable}</p>
  </div>

  const bn = lang === 'bn'
  const summary = bn ? report.summary_bn : report.summary_en
  const other = bn ? report.summary_en : report.summary_bn
  const checks = report.checks || {}
  const search = checks.reverse_search
  const voiceSteps = checks.voice_guidance
  const models: [string, ForensicModelCheck | undefined][] = [
    [t.faceSwap, checks.face_swap], [t.aiGenerated, checks.ai_generated], [t.voiceClone, checks.voice_clone],
  ]
  return <div className="forensics-panel" aria-live="polite">
    <p className={`forensics-level ${report.risk.level}`}>
      <strong>{bn ? report.risk.label_bn : report.risk.label_en}</strong>
      {report.risk.level !== 'not_checked' && <span>{t.score} {report.risk.score}/100</span>}
    </p>
    <h4>{t.reasons}</h4>
    <ul>{report.reasons.map(reason => <li key={reason.code}>{bn ? reason.bn : reason.en}</li>)}</ul>
    <h4>{t.summary}</h4>
    <p className="forensics-summary" lang={lang}>{summary}</p>
    <button className="text-button" onClick={() => void navigator.clipboard?.writeText(summary).then(() => setCopied(true))}>
      {copied ? t.copied : t.copy}
    </button>
    <details><summary>{t.otherSummary}</summary><p className="forensics-summary" lang={bn ? 'en' : 'bn'}>{other}</p></details>
    <h4>{t.models}</h4>
    <ul>{models.filter(([, check]) => check).map(([name, check]) =>
      <li key={name}>{name}: {modelNote(check!, lang)}</li>)}</ul>
    {voiceSteps && <>
      <h4>{t.voiceGuide}</h4>
      <ol>{(bn ? voiceSteps.steps_bn : voiceSteps.steps_en).map(step => <li key={step}>{step}</li>)}</ol>
    </>}
    {search && <>
      <h4>{t.reverse}</h4>
      <ol>{(bn ? search.steps_bn : search.steps_en).map(step => <li key={step}>{step}</li>)}</ol>
      <p className="forensics-links">{search.services.map(service =>
        <a key={service.url} href={service.url} target="_blank" rel="noopener noreferrer">{service.name}</a>)}</p>
      <small>{bn ? search.note_bn : search.note_en}</small>
      {downloadCopy && <button className="secondary" disabled={busy} onClick={() => void act(downloadCopy)}>{t.copyForSearch}</button>}
    </>}
    {!checks.error_level ? null : mapUrl ? <>
      <img className="revealed-evidence" src={mapUrl} alt={t.map} />
      <small>{t.mapNote}</small>
      <button className="text-button" onClick={hideMap}>{t.hideMap}</button>
    </> : <button className="secondary" disabled={busy} onClick={() => void showMap()}>{t.map}</button>}
    {error && <p role="alert" className="error">{error}</p>}
  </div>
}

import { useEffect, useState } from 'react'
import { API } from './api'
import type { Lang } from './locales'

type Entry = { code: string; name_en: string; name_bn: string; phone: string | null; url: string | null; source_url: string; last_verified_at: string }
const offline: Entry[] = [
  { code: '999', name_en: 'National Emergency Service', name_bn: 'জাতীয় জরুরি সেবা', phone: '999', url: null,
    source_url: 'https://telecom-police.portal.gov.bd/pages/static-pages/695e3b0cc4774958d7b72321', last_verified_at: '2026-11-05T00:00:00Z' },
  { code: '109', name_en: 'Women and Children Helpline', name_bn: 'নারী ও শিশু সহায়তা', phone: '109', url: null,
    source_url: 'https://dwa.gov.bd/pages/static-pages/6922df3b933eb65569e20bc3', last_verified_at: '2026-11-05T00:00:00Z' },
]
const guides = [
  { name: 'Facebook', url: 'https://www.meta.com/safety/topics/safety-basics/tools/stay-safe/' },
  { name: 'Messenger', url: 'https://about.fb.com/news/2018/05/reporting-made-easier-in-messenger/' },
  { name: 'Instagram', url: 'https://www.meta.com/safety/topics/bullying-harassment/' },
  { name: 'TikTok', url: 'https://support.tiktok.com/en/safety-hc/report-a-problem/report-a-video/' },
  { name: 'YouTube', url: 'https://support.google.com/youtube/answer/2802027?hl=en-gb' },
  { name: 'WhatsApp', url: 'https://faq.whatsapp.com/1142481766359885/' },
]
const text = {
  bn: { heading: 'সহায়তার পথ', intro: 'কোনো সেবা বা প্ল্যাটফর্মে আপনার হয়ে স্বয়ংক্রিয় প্রতিবেদন পাঠানো হয় না।', source: 'উৎস', verified: 'সর্বশেষ যাচাই', offline: 'অফলাইনে জরুরি নম্বর দেখানো হচ্ছে।', platform: 'প্ল্যাটফর্মে নিজে প্রতিবেদন করুন', steps: 'সংশ্লিষ্ট পোস্ট বা চ্যাট খুলুন → Report/অভিযোগ বিকল্প বাছুন → উপযুক্ত কারণ নির্বাচন করে পাঠান। আগে প্রয়োজনীয় তথ্য নিজের কাছে সংরক্ষণ করুন।' },
  en: { heading: 'Support options', intro: 'No report is submitted to a service or platform on your behalf.', source: 'Source', verified: 'Last checked', offline: 'Showing offline emergency numbers.', platform: 'Report to a platform yourself', steps: 'Open the relevant post or chat → choose Report → select the reason and submit. Preserve any needed context first.' },
}

export default function SupportDirectory({ lang }: { lang: Lang }) {
  const t = text[lang]
  const [entries, setEntries] = useState<Entry[]>(offline)
  const [usingOffline, setUsingOffline] = useState(true)
  useEffect(() => {
    fetch(`${API}/api/v1/support/directory`, { cache: 'no-store' })
      .then(response => { if (!response.ok) throw new Error('unavailable'); return response.json() })
      .then((data: { items: Entry[] }) => { if (data.items.length) { setEntries(data.items); setUsingOffline(false) } })
      .catch(() => undefined)
  }, [])
  return <section className="support-section"><div className="support-heading" data-reveal><span className="eyebrow">{t.heading}</span><h2>{t.heading}</h2><p>{t.intro}</p>{usingOffline && <small>{t.offline}</small>}</div>
    <div className="support-grid">{entries.map(entry => <article key={entry.code} data-reveal><h3>{lang === 'bn' ? entry.name_bn : entry.name_en}</h3>{entry.phone && <a className="support-number" href={`tel:${entry.phone}`}>{entry.phone}</a>}{entry.url && <a className="support-link" href={entry.url} target="_blank" rel="noreferrer">{entry.url.replace(/^https?:\/\//, '')} ↗</a>}<div className="support-meta"><a href={entry.source_url} target="_blank" rel="noreferrer">{t.source} ↗</a><span>{t.verified}: {entry.last_verified_at.slice(0, 10)}</span></div></article>)}</div>
    <div className="platform-guides" data-reveal><h3>{t.platform}</h3><p>{t.steps}</p><div>{guides.map(guide => <a key={guide.name} href={guide.url} target="_blank" rel="noreferrer">{guide.name} ↗</a>)}</div></div>
  </section>
}

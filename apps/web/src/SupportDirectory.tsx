import type { Entry } from './api'
import { Resource } from './Feedback'
import { publicApi } from './api'
import { directoryText, ui, type Lang } from './locales'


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


export default function SupportDirectory({ lang }: { lang: Lang }) {
  const t = directoryText[lang]
  const cards = (entries: Entry[]) => <div className="support-grid">{entries.map(entry => <article key={entry.code}><h3>{lang === 'bn' ? entry.name_bn : entry.name_en}</h3>{entry.phone && <a className="support-number" href={`tel:${entry.phone}`}>{entry.phone}</a>}{entry.url && <a className="support-link" href={entry.url} target="_blank" rel="noreferrer">{entry.url.replace(/^https?:\/\//, '')} ↗</a>}<div className="support-meta"><a href={entry.source_url} target="_blank" rel="noreferrer">{t.source} ↗</a><span>{t.verified}: {entry.last_verified_at.slice(0, 10)}</span></div></article>)}</div>
  return <section className="support-section" id="support"><div className="support-heading">
    <h2>{t.heading}</h2><p>{t.intro}</p></div>
    <Resource lang={lang} load={publicApi.directory}
      onError={(_, retry) => <><p role="status">{t.offline}</p>{cards(offline)}
        <button className="secondary" onClick={retry}>{ui[lang].retry}</button></>}>
      {({ items }) => items.length ? cards(items) : <p>{ui[lang].noDirectory}</p>}
    </Resource>
    <div className="platform-guides" data-reveal><h3>{t.platform}</h3><p>{t.steps}</p><div>{guides.map(guide => <a key={guide.name} href={guide.url} target="_blank" rel="noreferrer">{guide.name} ↗</a>)}</div></div>
  </section>
}

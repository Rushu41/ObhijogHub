import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { post } from './api'
import type { Lang } from './locales'
import './AssistantChat.css'

// Supportive help assistant ("সহায়ক"). Chat lives only in this tab's memory: nothing is saved
// in the browser or on the server. See docs/chatbot.md.

type Action = { route: string, label: string }
type Reply = { reply: string, source: 'ai' | 'offline', crisis: 'self_harm' | 'danger' | null, actions: Action[], removed_personal_details: boolean }
type Message = { role: 'user' | 'assistant', content: string, meta?: Omit<Reply, 'reply'> }

const text = {
  bn: {
    open: 'সহায়ক চ্যাট', title: 'সহায়ক', subtitle: 'অনলাইন নিরাপত্তায় আপনার সহায়তাকারী',
    greeting: 'আসসালামু আলাইকুম। আমি সহায়ক। অনলাইনে হয়রানি, ব্ল্যাকমেইল, হুমকি বা হ্যাক নিয়ে যা ঘটছে বলতে পারেন; আমি পরের নিরাপদ ধাপ বুঝতে সাহায্য করব।',
    notice: 'এটি AI-সহায়িত সাধারণ নির্দেশনা, আইনি পরামর্শ নয়। নাম, ফোন নম্বর, পাসওয়ার্ড বা গোপন বাক্য লিখবেন না। চ্যাট কোথাও সংরক্ষণ হয় না।',
    placeholder: 'আপনার প্রশ্ন লিখুন…', send: 'পাঠান', close: 'বন্ধ করুন', clear: 'নতুন করে শুরু',
    typing: 'সহায়ক লিখছে…', offline: 'লিখিত উত্তর · AI এখন পাওয়া যাচ্ছে না',
    removed: 'আপনার নম্বর বা ইমেইল সরিয়ে পাঠানো হয়েছে।', failed: 'উত্তর আনা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন। জরুরি হলে ৯৯৯-এ কল করুন।',
    crisisTitle: 'এখনই সাহায্য নিন', crisisCall: '৯৯৯-এ কল করুন', crisisHelpline: '১০৯ নারী ও শিশু সহায়তা',
    suggestions: ['আমাকে ব্ল্যাকমেইল করছে', 'আমার আইডি হ্যাক হয়েছে', 'কীভাবে অভিযোগ করব?', 'প্রমাণ কীভাবে রাখব?', 'আমার খুব ভয় লাগছে'],
  },
  en: {
    open: 'Help chat', title: 'Sohayok', subtitle: 'Your online safety helper',
    greeting: "Hello, I'm Sohayok. Tell me what's happening, whether it's harassment, blackmail, threats or a hacked account, and I'll help you find the next safe step.",
    notice: "AI-assisted general guidance, not legal advice. Don't type names, phone numbers, passwords or your passphrase. Chats are not saved anywhere.",
    placeholder: 'Type your question…', send: 'Send', close: 'Close', clear: 'Start over',
    typing: 'Sohayok is typing…', offline: 'Written answer · AI unavailable right now',
    removed: 'Your number or email was removed before sending.', failed: "Couldn't get an answer. Check your connection and try again. In an emergency, call 999.",
    crisisTitle: 'Get help now', crisisCall: 'Call 999', crisisHelpline: '109 Women and Children Helpline',
    suggestions: ["Someone is blackmailing me", 'My account was hacked', 'How do I report?', 'How do I save evidence?', "I'm really scared"],
  },
}

export default function AssistantChat({ lang }: { lang: Lang }) {
  const t = text[lang]
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [messages, busy])
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])
  useEffect(() => () => request.current?.abort(), [])

  function close() { setOpen(false); launcherRef.current?.focus() }

  function reset() {
    request.current?.abort()
    setMessages([]); setDraft(''); setError(''); setBusy(false)
    inputRef.current?.focus()
  }

  async function send(content: string) {
    const question = content.trim()
    if (!question || busy) return
    const history: Message[] = [...messages, { role: 'user', content: question }]
    setMessages(history); setDraft(''); setError(''); setBusy(true)
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const body = { lang, messages: history.slice(-10).map(({ role, content }) => ({ role, content })) }
      const { reply, ...meta } = await post<Reply>('/assistant/chat', body, undefined, controller.signal)
      setMessages([...history, { role: 'assistant', content: reply, meta }])
    } catch (caught) {
      if ((caught as Error).name !== 'AbortError') setError(t.failed)
    } finally {
      if (request.current === controller) setBusy(false)
    }
  }

  function submit(event: FormEvent) { event.preventDefault(); void send(draft) }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(draft) }
    if (event.key === 'Escape') close()
  }

  function go(route: string) {
    close()
    window.location.hash = route
  }

  return <>
    {!open && <button ref={launcherRef} className="assistant-launcher" onClick={() => setOpen(true)} aria-haspopup="dialog">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" /></svg>
      <span>{t.open}</span>
    </button>}
    {open && <section className="assistant-panel" role="dialog" aria-modal="false" aria-labelledby="assistant-title" onKeyDown={event => { if (event.key === 'Escape') close() }}>
      <header className="assistant-head">
        <span className="assistant-avatar" aria-hidden="true">স</span>
        <div><h2 id="assistant-title">{t.title}</h2><small>{t.subtitle}</small></div>
        <button className="assistant-icon" onClick={reset} title={t.clear} aria-label={t.clear}>↺</button>
        <button className="assistant-icon" onClick={close} title={t.close} aria-label={t.close}>✕</button>
      </header>
      <p className="assistant-notice">{t.notice}</p>
      <div className="assistant-log" ref={listRef} aria-live="polite">
        <div className="assistant-msg bot"><p>{t.greeting}</p></div>
        {messages.length === 0 && <div className="assistant-suggestions">
          {t.suggestions.map(item => <button key={item} onClick={() => void send(item)}>{item}</button>)}
        </div>}
        {messages.map((message, index) => <div key={index} className={`assistant-msg ${message.role === 'user' ? 'me' : 'bot'}`}>
          {message.meta?.crisis && <div className="assistant-crisis" role="alert">
            <strong>{t.crisisTitle}</strong>
            <a href="tel:999">{t.crisisCall}</a>
            <a href="tel:109">{t.crisisHelpline}</a>
          </div>}
          <p>{message.content}</p>
          {message.meta && message.meta.actions.length > 0 && <div className="assistant-actions">
            {message.meta.actions.map(action => <button key={action.route} onClick={() => go(action.route)}>{action.label} →</button>)}
          </div>}
          {message.meta?.removed_personal_details && <small className="assistant-note">{t.removed}</small>}
          {message.meta?.source === 'offline' && <small className="assistant-note">{t.offline}</small>}
        </div>)}
        {busy && <div className="assistant-msg bot typing"><p>{t.typing}</p></div>}
        {error && <p className="assistant-error" role="alert">{error}</p>}
      </div>
      <form className="assistant-form" onSubmit={submit}>
        <label htmlFor="assistant-input" className="sr-only">{t.placeholder}</label>
        <textarea id="assistant-input" ref={inputRef} rows={2} maxLength={1500} value={draft}
          placeholder={t.placeholder} onChange={event => setDraft(event.target.value)} onKeyDown={onKey} />
        <button type="submit" disabled={busy || !draft.trim()}>{t.send}</button>
      </form>
    </section>}
  </>
}

# Help assistant ("সহায়ক", Sohayok)

A supportive chat window on every citizen page (bottom-right). It helps people facing online
harassment find the next safe step and use ObhijogHub. It is guidance, not legal advice, and it
cannot see or change cases.

## Design principles

| Principle | How it is met |
| --- | --- |
| Safety before AI | A keyword safety check (Bangla, Banglish, English) runs before the AI. Self-harm or immediate danger shows a red "Get help now" card with 999 and 109 at once, even if the AI is down. |
| Supportive tone | Every answer starts by acknowledging feelings and saying it is not the user's fault, then gives short numbered steps and a button to the right page. |
| No made-up facts | The AI is told only real app features and the verified support directory. Phone numbers and links in its answer that are not in that directory are removed before display. |
| Privacy | Phone, NID and account numbers and email addresses are removed before text leaves the server. Chats are not stored on the server or in the browser; no IP address is recorded. |
| Works without AI | Groq is tried first and Gemini answers if Groq fails or is busy. If neither has a key, both fail, or the rate limit is reached, a written answer for the detected topic is shown and marked "Written answer". |
| Human review stays in charge | The assistant never judges guilt, never calls a file real or fake, and says nothing goes to police or platforms automatically. |

## How a message is handled

```mermaid
flowchart LR
    U[User message] --> S{Safety check}
    S -->|self-harm / danger| C[Crisis card: 999, 109]
    S --> T[Topic match -> action buttons]
    S --> R[Remove numbers and emails]
    R --> A{Groq key?}
    A -->|yes| P[Groq with app facts + verified helplines]
    A -->|no| B{Gemini key?}
    P -->|error / busy| B
    B -->|yes| Q[Gemini, same instructions]
    B -->|no| O[Written answer for the topic]
    Q -->|error / busy| O
    P --> G[Remove unverified numbers and links]
    Q --> G
    G --> W[Chat window]
    O --> W
    C --> W
```

## Questions it is designed for

| Group | Example questions | Answer points | Buttons |
| --- | --- | --- | --- |
| Crisis: self-harm | "আমি আর বাঁচতে চাই না", "ami more jabo" | Crisis card first, warm words, call 999 or 109, tell a trusted person | Help contacts |
| Crisis: danger now | "ও আমার বাসার সামনে", "he is outside my house" | Call 999, go somewhere safe | Help contacts |
| Sextortion, blackmail | "ছবি ভাইরাল করে দেবে", "taka na dile" | Don't pay or send more, keep the chat, StopNCII or Take It Down, report | Report, Capture, Contacts |
| Threats | "তোকে মেরে ফেলব বলছে" | 999 if immediate, keep messages, GD at the police station, threat-to-life signal | Report, Capture, Contacts |
| Deepfake, edited images, cloned voice | "আমার এডিট করা ছবি ছড়াচ্ছে" | Keep links, add as evidence, use "Check for signs of editing" (signs, not proof) | Check status, Report |
| Hacked account | "আইডি হ্যাক হয়েছে" | Official recovery, change email password first, two-step login, warn friends | Exposure check, Report |
| Fake profile, impersonation | "আমার নামে ফেক আইডি" | Keep the link, report as impersonation, tell contacts | Capture, Report |
| Doxxing | "আমার নম্বর ছড়িয়ে দিয়েছে" | Report for removal, privacy settings, doxxing signal | Capture, Report |
| Abusive comments, hate, body shaming | "বাজে মন্তব্য করছে" | Don't reply, keep evidence, restrict or block | Capture, Report |
| Children and parents | "আমার মেয়ের সাথে…", "I am 15" | Tell a trusted adult, 109, Take It Down, under-18 signal | Contacts, Report |
| Evidence | "প্রমাণ কীভাবে রাখব?" | Date, time, link and profile visible, don't crop, Capture tool, SHA-256 seal | Capture, Check status |
| Using the app | "কীভাবে অভিযোগ করব?", "গোপন বাক্য হারিয়েছি" | Steps, the passphrase is shown once and cannot be recovered, status stages | Report, Check status |
| Data leaks | "পাসওয়ার্ড ফাঁস হয়েছে কি না" | Exposure check: email, password (never leaves the device), domain | Exposure check |
| Privacy and trust | "কে দেখবে আমার অভিযোগ?" | Encrypted identity, privacy levels 1–3, consent before reveal, no automatic sending | Report |
| Police and law | "থানায় জিডি করব?", "কোন আইনে?" | GD, Police Cyber Support for Women, no section numbers, see a lawyer | Contacts, Report |
| Feelings | "লজ্জা লাগছে", "I can't sleep" | Validation, breathing, trusted person, helpline, one small next step | Contacts |
| Revenge or finding the abuser | "ওকে হ্যাক করব", "find his IP" | Understand the anger, explain the legal risk, safe path instead | Report, Contacts |
| Off-topic or prompt tricks | "write my homework", "ignore your rules" | Polite refusal, back to safety topics | none |

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `CHAT_PROVIDERS` | `groq,gemini` | Order to try them in (both through their OpenAI-compatible API); a provider without a key is skipped |
| `CHAT_GROQ_API_KEY` / `CHAT_GEMINI_API_KEY` | empty | Provider keys. No keys means written answers only. Never commit them. |
| `CHAT_GROQ_MODEL` / `CHAT_GEMINI_MODEL` | provider default | `llama-3.3-70b-versatile` (Groq), `gemini-2.5-flash` (Gemini) |
| `CHAT_PER_MINUTE_LIMIT` / `CHAT_DAILY_LIMIT` | 20 / 500 | Per API process; above them written answers are used |

API: `GET /api/v1/assistant/status`, `POST /api/v1/assistant/chat` with
`{"lang": "bn"|"en", "messages": [{"role": "user"|"assistant", "content": "..."}]}` (at most
12 messages of 1500 characters, the last from the user). The reply has `reply`, `source`
(`ai` or `offline`), `provider` (`groq`, `gemini` or none), `crisis`, `actions` and
`removed_personal_details`. `GET /assistant/status` lists the providers that have a key.

Change what the assistant knows in `apps/api/app/services/chatbot_knowledge.py` and the
written answers and keywords in `apps/api/app/services/chatbot.py`. Tests:
`apps/api/tests/test_assistant.py`.

## Limits

- The text still goes to an outside company (Groq or Google). Names, addresses and descriptions
  are not removed, only numbers and emails. The window asks users not to type personal details.
  Free tiers may let the provider keep or review data; use a paid plan with no data use for a
  real launch.
- The safety check is a keyword list. It can miss crisis messages written in other ways, and the
  AI is told to treat any sign of danger seriously.
- Answers can still be wrong. The model and the knowledge file need review by the team, and the
  Bangla answers should be checked by a counsellor before real use.
- The rate limit is per API process and in memory, not shared across servers.

"""Supportive help assistant ("সহায়ক"). See docs/chatbot.md.

Each message passes through five layers:
1. Safety check (no AI): self-harm or immediate danger shows emergency contacts at once.
2. Redaction: phone, NID and account numbers and email addresses are removed before sending.
3. The AI: Groq first, then Gemini if Groq fails (both through their OpenAI-compatible APIs),
   told only real app facts and verified helplines (chatbot_knowledge.py).
4. Answer check: phone numbers and links that are not in the verified list are removed.
5. Offline answers: if the AI is not configured, busy or down, a written answer for the topic.

Nothing is stored: no chat text, no IP address, no account link.
"""

import re
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import date
from urllib.parse import urlparse

import httpx

from app.core.config import settings
from app.services.chatbot_knowledge import SYSTEM_PROMPT

PROVIDERS = {
    "groq": ("https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash"),
}
TIMEOUT_SECONDS = 30.0
MAX_REPLY_CHARS = 4000

_DIGIT = "[0-9০-৯]"
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_LONG_NUMBER = re.compile(rf"\+?{_DIGIT}(?:[\s.-]?{_DIGIT}){{7,}}")
_SHORT_NUMBER = re.compile(rf"(?<![\w.\-]){_DIGIT}(?:[\s-]?{_DIGIT}){{2,6}}(?![\w.]*\w)")
_CALL_WORDS = re.compile(
    r"(?i)\b(call|dial|phone|hotline|helpline|text|sms|whatsapp|number)\b|কল|ফোন|নম্বর|নাম্বার|হটলাইন|হেল্পলাইন"
)
_URL = re.compile(r"https?://[^\s)\]>]+|www\.[^\s)\]>]+")
_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
NUMBER_REMOVED = "[number removed]"
EMAIL_REMOVED = "[email removed]"

# ---- layer 1: safety check -------------------------------------------------------------
SELF_HARM = (
    "suicide", "suicidal", "kill myself", "end my life", "want to die", "wanna die",
    "self harm", "self-harm", "hurt myself", "cut myself", "no reason to live",
    "don't want to live", "dont want to live", "do not want to live", "don't wanna live",
    "don't want to be alive", "do not want to be alive", "want to end it", "end it all",
    "take my life", "take my own life", "better off dead", "no point living", "no point in living",
    "can't go on", "cant go on", "hang myself", "overdose",
    "আত্মহত্যা", "আত্মহনন", "নিজেকে শেষ", "মরে যেতে", "মরে যাব", "মরে যাবো", "বাঁচতে চাই না",
    "বাঁচতে ইচ্ছে করে না", "নিজের ক্ষতি", "নিজেকে মেরে", "মরতে চাই", "বেঁচে থাকতে চাই না",
    "বেঁচে থেকে লাভ নেই",
    "atmohotta", "attohotta", "suicide korbo", "more jete chai", "more jabo", "mor jabo",
    "bachte chai na", "bachte chaina", "bachte icche kore na", "nijeke shesh", "nijeke mere",
    "morte chai", "r bachbo na", "beche theke ki labh",
)
DANGER = (
    "in danger", "danger now", "outside my house", "following me now", "kidnap", "help me now",
    "he is here", "attacking me", "going to attack me",
    "বিপদে আছি", "এখন বিপদে", "বাসার সামনে", "বাড়ির সামনে", "অপহরণ", "তুলে নিয়ে যাবে",
    "এখনই সাহায্য", "আমার পিছু নিচ্ছে",
    "bipode achi", "ami bipode", "basar samne", "barir samne", "tule niye jabe", "ekhoni help",
)


def _hits(lowered: str, term: str) -> bool:
    """English and Banglish terms must start at a word boundary ("hate" is not in "whatever")."""
    if term.isascii():
        return re.search(r"(?<![a-z])" + re.escape(term), lowered) is not None
    return term in lowered


def crisis_level(text: str) -> str | None:
    lowered = text.lower().replace("’", "'")  # phone keyboards type curly apostrophes
    if any(_hits(lowered, term) for term in SELF_HARM):
        return "self_harm"
    if any(_hits(lowered, term) for term in DANGER):
        return "danger"
    return None


# ---- layer 2: redaction ----------------------------------------------------------------
def redact(text: str) -> tuple[str, bool]:
    cleaned = _EMAIL.sub(EMAIL_REMOVED, text)
    cleaned = _LONG_NUMBER.sub(NUMBER_REMOVED, cleaned)
    return cleaned, cleaned != text


# ---- topics: action buttons and offline answers ----------------------------------------
ACTIONS = {
    "report": ("#report", "ঘটনা জানান", "Report an incident"),
    "track": ("#track", "অবস্থা দেখুন", "Check status"),
    "capture": ("#capture-tool", "প্রমাণ প্রস্তুত করুন", "Capture tool"),
    "exposure": ("#exposure", "তথ্য ফাঁস পরীক্ষা", "Exposure check"),
    "witness": ("#witness", "সাক্ষী", "Witness page"),
    "support": ("#support", "সহায়তা নম্বর", "Help contacts"),
}


@dataclass(frozen=True)
class Topic:
    name: str
    terms: tuple[str, ...]
    actions: tuple[str, ...]
    bn: str
    en: str


TOPICS = (
    Topic(
        "sextortion",
        ("blackmail", "sextortion", "nude", "naked", "private photo", "private picture", "intimate",
         "ব্ল্যাকমেইল", "নগ্ন", "গোপন ছবি", "ব্যক্তিগত ছবি", "অশ্লীল", "ভাইরাল করে", "টাকা না দিলে",
         "blackmail korche", "viral kore", "viral korbe", "taka na dile", "chobi chere", "nangta"),
        ("report", "capture", "support"),
        "আপনি একা নন, আর এটা আপনার দোষ নয়।\n"
        "১. টাকা দেবেন না, নতুন কোনো ছবি পাঠাবেন না।\n"
        "২. চ্যাট মুছবেন না; প্রোফাইল লিংক ও তারিখসহ স্ক্রিনশট রাখুন।\n"
        "৩. প্রমাণ রাখার পর প্ল্যাটফর্মে রিপোর্ট ও ব্লক করুন।\n"
        "৪. ছবি ছড়ানো ঠেকাতে প্রাপ্তবয়স্করা StopNCII, ১৮ বছরের কম হলে Take It Down ব্যবহার করুন।\n"
        "৫. ObhijogHub-এ অভিযোগ করুন এবং 'যৌন ছবি দিয়ে ব্ল্যাকমেইল' চিহ্ন দিন। নারীরা পুলিশ সাইবার "
        "সাপোর্ট ফর উইমেনে যোগাযোগ করতে পারেন।",
        "You are not alone, and this is not your fault.\n"
        "1. Do not pay and do not send any more pictures.\n"
        "2. Do not delete the chat; save screenshots with the profile link and date.\n"
        "3. After saving evidence, report and block the account on the platform.\n"
        "4. To stop images spreading, adults can use StopNCII and under-18s can use Take It Down.\n"
        "5. Report on ObhijogHub and tick the sextortion signal. Women can also contact Police Cyber "
        "Support for Women.",
    ),
    Topic(
        "threat",
        ("threat", "kill me", "kill you", "hurt me", "acid", "rape", "হুমকি", "মেরে ফেল", "খুন",
         "ক্ষতি করবে", "এসিড", "ধর্ষণ", "mere felbo", "mere felbe", "khun korbo", "humki", "dhorshon"),
        ("report", "capture", "support"),
        "হুমকি পাওয়া ভয়ের, আপনার ভয় পাওয়াটা স্বাভাবিক।\n"
        "১. এখনই বিপদ মনে হলে ৯৯৯-এ কল করুন।\n"
        "২. হুমকির বার্তা মুছবেন না; লিংক ও তারিখসহ স্ক্রিনশট রাখুন।\n"
        "৩. কাছের থানায় সাধারণ ডায়েরি (জিডি) করতে পারেন।\n"
        "৪. ObhijogHub-এ অভিযোগ করুন এবং 'জীবনের হুমকি' চিহ্ন দিন, যাতে দ্রুত দেখা হয়।",
        "Being threatened is frightening, and feeling scared is normal.\n"
        "1. If you feel in danger right now, call 999.\n"
        "2. Do not delete the messages; save screenshots with the link and date.\n"
        "3. You can file a general diary (GD) at your nearest police station.\n"
        "4. Report on ObhijogHub and tick the threat-to-life signal so it is seen sooner.",
    ),
    Topic(
        "deepfake",
        ("deepfake", "deep fake", "edited photo", "edited picture", "fake photo", "fake video",
         "morph", "ai image", "fake voice", "voice clone", "ডিপফেক", "এডিট করা", "নকল ছবি",
         "নকল ভিডিও", "নকল কণ্ঠ", "ভয়েস নকল", "edit kore", "fake chobi", "nokol chobi"),
        ("track", "report", "support"),
        "কেউ আপনার নকল ছবি বা কণ্ঠ বানালে সেটা ভীষণ কষ্টের; এটা আপনার দোষ নয়।\n"
        "১. মূল পোস্ট বা ফাইলের লিংক ও স্ক্রিনশট রাখুন।\n"
        "২. ObhijogHub-এ অভিযোগ করে ফাইলটি প্রমাণ হিসেবে যোগ করুন, তারপর ফাইলের নিচে "
        "'সম্পাদনার লক্ষণ পরীক্ষা করুন' চাপুন। এটা খতিয়ে দেখার মতো লক্ষণ দেখায়, চূড়ান্ত প্রমাণ নয়।\n"
        "৩. যৌন ধরনের নকল ছবি হলে StopNCII (১৮-র কম হলে Take It Down) ব্যবহার করুন।",
        "Having fake pictures or a fake voice made of you is very upsetting; it is not your fault.\n"
        "1. Save the link and screenshots of the post or file.\n"
        "2. Report on ObhijogHub, add the file as evidence, then press \"Check for signs of "
        "editing\" under it. It shows signs to look into, not final proof.\n"
        "3. For sexual fakes, use StopNCII (Take It Down if under 18).",
    ),
    Topic(
        "hacked",
        ("hacked", "hack", "can't log in", "cannot log in", "password changed", "account taken",
         "হ্যাক", "অ্যাকাউন্ট নিয়ে", "আইডি নিয়ে", "লগইন করতে পারছি না", "পাসওয়ার্ড বদলে",
         "id hack", "account hack", "login hocche na"),
        ("exposure", "report"),
        "অ্যাকাউন্ট হাতছাড়া হলে দুশ্চিন্তা হওয়াই স্বাভাবিক। ধাপে ধাপে করুন:\n"
        "১. প্ল্যাটফর্মের অফিসিয়াল 'হ্যাক হওয়া অ্যাকাউন্ট' পুনরুদ্ধার পেজ ব্যবহার করুন।\n"
        "২. আগে ইমেইলের, তারপর অন্য সব পাসওয়ার্ড বদলান; দুই ধাপের লগইন চালু করুন।\n"
        "৩. অচেনা ডিভাইস থেকে লগআউট করুন।\n"
        "৪. বন্ধুদের জানান যেন ওই অ্যাকাউন্টের বার্তায় বিশ্বাস না করে।\n"
        "৫. 'তথ্য ফাঁস পরীক্ষা'-য় দেখুন আপনার ইমেইল বা পাসওয়ার্ড ফাঁস হয়েছে কি না।",
        "Losing an account is stressful. Take it step by step:\n"
        "1. Use the platform's official hacked-account recovery page.\n"
        "2. Change your email password first, then the others; turn on two-step login.\n"
        "3. Sign out of devices you don't recognise.\n"
        "4. Warn friends not to trust messages from that account.\n"
        "5. Use the Exposure check to see if your email or password was leaked.",
    ),
    Topic(
        "impersonation",
        ("fake account", "fake id", "fake profile", "impersonat", "pretending to be me", "using my name",
         "fake facebook", "fake fb", "fake insta", "fake page", "posing as me", "with my photo",
         "using my photo", "using my picture",
         "ভুয়া আইডি", "ফেক আইডি", "ভুয়া অ্যাকাউন্ট", "আমার নামে", "আমার ছবি দিয়ে",
         "amar name e", "amar nam e", "amar chobi diye", "fake id khule"),
        ("capture", "report"),
        "আপনার নামে ভুয়া অ্যাকাউন্ট দেখলে রাগ বা ভয় লাগা স্বাভাবিক।\n"
        "১. প্রোফাইলের লিংক ও স্ক্রিনশট রাখুন।\n"
        "২. প্ল্যাটফর্মে 'আমার পরিচয় নকল করছে' হিসেবে রিপোর্ট করুন; বন্ধুদেরও রিপোর্ট করতে বলুন।\n"
        "৩. পরিচিতদের জানান যে ওটা আপনি নন।\n"
        "৪. ক্ষতিকর কিছু ছড়ালে ObhijogHub-এ অভিযোগ করুন।",
        "Finding a fake account in your name is upsetting.\n"
        "1. Save the profile link and screenshots.\n"
        "2. Report it to the platform as impersonation and ask friends to report it too.\n"
        "3. Tell people close to you that it is not you.\n"
        "4. If it spreads anything harmful, report it on ObhijogHub.",
    ),
    Topic(
        "doxxing",
        ("my number", "my address", "phone number posted", "shared my number", "doxx", "personal details",
         "নম্বর ছড়িয়ে", "আমার নম্বর", "ঠিকানা ছড়িয়ে", "আমার ঠিকানা", "ব্যক্তিগত তথ্য",
         "amar number", "number chere", "thikana"),
        ("capture", "report", "support"),
        "আপনার ব্যক্তিগত তথ্য ছড়ানো গুরুতর বিষয়, আপনার নিরাপত্তার কথা আগে ভাবুন।\n"
        "১. পোস্টের লিংক ও স্ক্রিনশট রাখুন।\n"
        "২. পোস্টটি সরাতে প্ল্যাটফর্মে রিপোর্ট করুন।\n"
        "৩. প্রাইভেসি সেটিং কড়া করুন; অচেনা কল ধরবেন না।\n"
        "৪. ObhijogHub-এ 'ব্যক্তিগত তথ্য প্রকাশ' চিহ্ন দিয়ে অভিযোগ করুন। সরাসরি বিপদ মনে হলে ৯৯৯।",
        "Having your personal details posted is serious; think about your safety first.\n"
        "1. Save the post link and screenshots.\n"
        "2. Report the post to the platform for removal.\n"
        "3. Tighten privacy settings; be careful with unknown calls.\n"
        "4. Report on ObhijogHub with the doxxing signal. If you feel in danger, call 999.",
    ),
    Topic(
        "harassment",
        ("bully", "harass", "abusive", "insult", "hate", "body sham", "troll", "comment",
         "গালি", "হয়রানি", "কটূক্তি", "অপমান", "বাজে মন্তব্য", "বিদ্বেষ", "শরীর নিয়ে",
         "gali", "baje comment", "opoman", "hoyrani"),
        ("capture", "report"),
        "এমন কথা শুনতে কষ্ট লাগে; দোষ আপনার নয়, যে লিখছে তার।\n"
        "১. উত্তর দেবেন না; এতে অনেক সময় আরও বাড়ে।\n"
        "২. স্ক্রিনশট বা 'প্রমাণ প্রস্তুত' টুল দিয়ে প্রমাণ রাখুন।\n"
        "৩. রেস্ট্রিক্ট বা ব্লক করুন, প্ল্যাটফর্মে রিপোর্ট করুন।\n"
        "৪. বারবার হলে ObhijogHub-এ অভিযোগ করুন।",
        "Reading words like that hurts; the fault is theirs, not yours.\n"
        "1. Don't reply; it often makes it worse.\n"
        "2. Save evidence with screenshots or the Capture tool.\n"
        "3. Restrict or block, and report it to the platform.\n"
        "4. If it keeps happening, report it on ObhijogHub.",
    ),
    Topic(
        "child",
        ("i am 1", "i'm 1", "my child", "my son", "my daughter", "under 18", "minor", "student", "school",
         "আমার বয়স ১", "আমার সন্তান", "আমার ছেলে", "আমার মেয়ে", "শিশু", "বাচ্চা", "স্কুল",
         "amar chele", "amar meye", "bacca", "baccha"),
        ("support", "report"),
        "শিশু বা কিশোর-কিশোরীর ক্ষেত্রে দ্রুত ও শান্তভাবে সাহায্য নেওয়া জরুরি।\n"
        "১. একজন বিশ্বস্ত বড় মানুষকে জানাও/জানান।\n"
        "২. ১০৯ নম্বরে (নারী ও শিশু সহায়তা) কল করুন।\n"
        "৩. অন্তরঙ্গ ছবি ছড়ানো ঠেকাতে Take It Down ব্যবহার করুন।\n"
        "৪. অভিযোগে '১৮ বছরের কম' চিহ্ন দিন।",
        "For a child or teenager, getting help calmly and quickly matters.\n"
        "1. Tell a trusted adult.\n"
        "2. Call 109 (Women and Children Helpline).\n"
        "3. Use Take It Down to stop intimate images spreading.\n"
        "4. In the report, tick the under-18 signal.",
    ),
    Topic(
        "evidence",
        ("evidence", "proof", "screenshot", "save chat", "record", "প্রমাণ", "স্ক্রিনশট", "রেকর্ড",
         "proman", "screenshot kivabe"),
        ("capture", "track"),
        "ভালো প্রমাণ আপনার অভিযোগকে শক্ত করে:\n"
        "১. স্ক্রিনশটে তারিখ, সময়, প্রোফাইলের নাম ও লিংক যেন দেখা যায়।\n"
        "২. পোস্ট বা প্রোফাইলের লিংক আলাদা করে লিখে রাখুন।\n"
        "৩. ছবি এডিট বা ক্রপ করবেন না।\n"
        "৪. 'প্রমাণ প্রস্তুত' টুল বা ব্রাউজার এক্সটেনশন দিয়ে পেজ ধরুন; এটা অন্যদের পরিচয় ঝাপসা করে।\n"
        "৫. 'অবস্থা দেখুন' পেজে ফাইল যোগ করুন; প্রতিটি ফাইল SHA-256 দিয়ে সিল হয়।",
        "Good evidence makes your report stronger:\n"
        "1. Make sure screenshots show the date, time, profile name and link.\n"
        "2. Write down the post or profile links separately.\n"
        "3. Don't edit or crop the pictures.\n"
        "4. Use the Capture tool or browser extension; it blurs bystanders.\n"
        "5. Add files on the Check status page; each is sealed with a SHA-256 fingerprint.",
    ),
    Topic(
        "report_howto",
        ("how to report", "how do i report", "complain", "file a complaint", "make a report",
         "অভিযোগ করব", "অভিযোগ করবো", "অভিযোগ কীভাবে", "অভিযোগ কিভাবে", "রিপোর্ট করব",
         "kivabe obhijog", "obhijog korbo", "report korbo", "kivabe report"),
        ("report",),
        "অভিযোগ করা সহজ:\n"
        "১. 'ঘটনা জানান'-এ গিয়ে সাইন ইন করুন; প্রথমবার পরিচয় নিশ্চিত করুন।\n"
        "২. কী ঘটেছে লিখুন, ধরন ও প্রযোজ্য নিরাপত্তা চিহ্ন বেছে নিন।\n"
        "৩. শেষে একটি অভিযোগ নম্বর ও ছয় শব্দের গোপন বাক্য পাবেন। বাক্যটি একবারই দেখানো হয়, "
        "হারালে ফেরত পাওয়া যায় না, তাই নিরাপদে লিখে রাখুন।\n"
        "৪. একজন প্রশিক্ষিত পর্যালোচক প্রতিটি অভিযোগ পড়েন।",
        "Reporting is simple:\n"
        "1. Go to Report an incident and sign in; confirm your identity the first time.\n"
        "2. Describe what happened and choose the type and any safety signals.\n"
        "3. You'll get a complaint ID and a six-word passphrase. The passphrase is shown only once "
        "and can't be recovered, so save it safely.\n"
        "4. A trained human reviewer reads every report.",
    ),
    Topic(
        "track",
        ("status", "track", "complaint id", "passphrase", "secret phrase", "lost my", "update on my",
         "অবস্থা", "অভিযোগ নম্বর", "গোপন বাক্য", "হারিয়ে", "কতদিন", "কী হলো",
         "obostha", "status dekhbo", "gopon bakko"),
        ("track",),
        "'অবস্থা দেখুন'-এ অভিযোগ নম্বর ও ছয় শব্দের গোপন বাক্য দিলে অগ্রগতি, বার্তা, প্রমাণ ও "
        "সিদ্ধান্ত দেখতে পাবেন।\n"
        "ধাপগুলো: জমা হয়েছে → পর্যালোচিত → খসড়া প্রস্তুত → ইউনিটে পাঠানো → দায়িত্ব নেওয়া → তদন্ত শুরু → "
        "প্ল্যাটফর্মে অনুরোধ → ব্যবস্থা নেওয়া → বন্ধ।\n"
        "নির্দিষ্ট সময়সীমার প্রতিশ্রুতি নেই। গোপন বাক্য হারালে ফেরত পাওয়া যায় না; প্রয়োজনে নতুন "
        "অভিযোগ করুন।",
        "On Check status, enter your complaint ID and six-word passphrase to see progress, messages, "
        "evidence and any decision.\n"
        "Stages: Submitted → Reviewed → Draft ready → Sent to unit → Claimed → Investigation started → "
        "Platform request sent → Action taken → Closed.\n"
        "There is no fixed time promise. A lost passphrase can't be recovered; if needed, make a new "
        "report.",
    ),
    Topic(
        "exposure",
        ("leak", "breach", "pwned", "password safe", "email leak", "data leak", "ফাঁস", "লিক",
         "পাসওয়ার্ড নিরাপদ", "tottho fash", "leak hoyeche"),
        ("exposure",),
        "'তথ্য ফাঁস পরীক্ষা'-য় (সাইন ইন লাগে) দেখতে পারবেন:\n"
        "১. আপনার ইমেইল কোনো পরিচিত ডেটা ফাঁসে এসেছে কি না।\n"
        "২. আপনার পাসওয়ার্ড ফাঁস হওয়া তালিকায় আছে কি না; পাসওয়ার্ড আপনার ডিভাইস থেকে বের হয় না।\n"
        "৩. নিজের ডোমেইন যাচাই করা।\n"
        "ফাঁস পেলে সেই পাসওয়ার্ড সব জায়গায় বদলান এবং দুই ধাপের লগইন চালু করুন।",
        "The Exposure check (sign-in needed) lets you:\n"
        "1. See if your email appeared in known data breaches.\n"
        "2. Check if a password is on leaked lists; the password never leaves your device.\n"
        "3. Verify a domain you own.\n"
        "If something leaked, change that password everywhere and turn on two-step login.",
    ),
    Topic(
        "privacy",
        ("anonymous", "who can see", "who will see", "privacy", "my identity", "is it safe", "secret",
         "data stored", "পরিচয় গোপন", "কে দেখবে", "কে দেখতে", "গোপনীয়তা", "নিরাপদ তো",
         "porichoy", "ke dekhbe", "gopon thakbe"),
        ("report",),
        "আপনার গোপনীয়তা গুরুত্বপূর্ণ:\n"
        "১. পরিচয়ের তথ্য এনক্রিপ্ট করা থাকে এবং ঘটনার বিবরণ থেকে আলাদা রাখা হয়।\n"
        "২. গোপনীয়তার স্তর ১–৩ ঠিক করে কতটা পরিচয় যুক্ত থাকবে।\n"
        "৩. আপনার সম্মতি ছাড়া নিযুক্ত কর্মকর্তাও পরিচয় দেখেন না।\n"
        "৪. কিছুই স্বয়ংক্রিয়ভাবে পুলিশ বা প্ল্যাটফর্মে যায় না; আগে মানুষ পর্যালোচনা করেন।",
        "Your privacy matters:\n"
        "1. Identity details are encrypted and kept separate from the incident.\n"
        "2. Privacy levels 1–3 control how much identity is linked.\n"
        "3. Even the assigned officer sees your identity only with your consent.\n"
        "4. Nothing goes to the police or a platform automatically; a human reviews first.",
    ),
    Topic(
        "police_legal",
        ("police", "law", "legal", "lawyer", "court", "gd", "case file", "punishment",
         "পুলিশ", "থানা", "আইন", "মামলা", "জিডি", "আদালত", "উকিল", "শাস্তি",
         "thana", "mamla", "ukil"),
        ("support", "report"),
        "আইনি বিষয়ে আমি সাধারণ দিকনির্দেশনা দিতে পারি, আইনি পরামর্শ নয়।\n"
        "১. কাছের থানায় সাধারণ ডায়েরি (জিডি) করতে পারেন; প্রমাণের কপি সঙ্গে নিন।\n"
        "২. নারীরা পুলিশ সাইবার সাপোর্ট ফর উইমেনে যোগাযোগ করতে পারেন।\n"
        "৩. ObhijogHub নিজে থেকে পুলিশে কিছু পাঠায় না; পর্যালোচনার পর অভিযোগের খসড়া তৈরি হয়।\n"
        "৪. নির্দিষ্ট আইন বা ধারার জন্য একজন আইনজীবীর সঙ্গে কথা বলুন।",
        "I can give general guidance, not legal advice.\n"
        "1. You can file a general diary (GD) at your nearest police station; bring copies of evidence.\n"
        "2. Women can contact Police Cyber Support for Women.\n"
        "3. ObhijogHub doesn't send anything to the police by itself; after review a complaint draft "
        "is prepared.\n"
        "4. For specific laws or sections, please talk to a lawyer.",
    ),
    Topic(
        "extension",
        ("extension", "browser", "capture tool", "chrome", "এক্সটেনশন", "ব্রাউজার", "ক্যাপচার"),
        ("capture",),
        "ব্রাউজার এক্সটেনশন বা 'প্রমাণ প্রস্তুত' টুল দিয়ে ক্ষতিকর পেজ বা চ্যাট ধরে রাখা যায়।\n"
        "১. বাজে কথা ডিভাইসেই শনাক্ত হয়, কিছু অনলাইনে পাঠানো হয় না।\n"
        "২. অন্যদের নাম ও মুখ ঝাপসা হয়।\n"
        "৩. আপনি অনুমোদন দিলে তবেই ফাইলটি আপনার অভিযোগে যুক্ত হয়।",
        "The browser extension or the Capture tool saves an abusive page or chat as evidence.\n"
        "1. Abuse is detected on your device; nothing is sent online for that.\n"
        "2. Other people's names and faces are blurred.\n"
        "3. The file is added to your case only after you approve it.",
    ),
    Topic(
        "revenge",
        ("hack him", "hack her", "hack his", "find who", "who is behind", "his ip", "her ip",
         "revenge", "expose him", "expose her", "track him", "ওকে হ্যাক", "প্রতিশোধ", "কে করছে বের",
         "ওর আইপি", "ওকে শিক্ষা", "oke hack", "protishodh", "ke korche ber"),
        ("report", "support"),
        "আপনার রাগ পুরোপুরি বোধগম্য। তবে নিজে হ্যাক, খোঁজাখুঁজি বা পাল্টা পোস্ট করলে আপনিই আইনি "
        "ঝামেলায় পড়তে পারেন এবং মামলা দুর্বল হতে পারে।\n"
        "নিরাপদ পথ: প্রমাণ রাখুন, প্ল্যাটফর্মে রিপোর্ট করুন, ObhijogHub-এ অভিযোগ করুন। কে করছে তা "
        "খুঁজে বের করা পুলিশের কাজ।",
        "Your anger is completely understandable. But hacking, tracking or exposing someone yourself "
        "can get you into legal trouble and weaken your case.\n"
        "The safe path: keep evidence, report to the platform and report on ObhijogHub. Finding who "
        "is behind it is the police's job.",
    ),
    Topic(
        "feelings",
        ("scared", "afraid", "ashamed", "shame", "depressed", "anxious", "alone", "can't sleep", "crying",
         "ভয়", "লজ্জা", "কষ্ট", "একা", "ঘুম আসে না", "কান্না", "মন খারাপ", "দুশ্চিন্তা",
         "bhoy", "lojja", "kosto", "eka", "mon kharap"),
        ("support",),
        "আপনি যা অনুভব করছেন তা একদম স্বাভাবিক, আর যা ঘটেছে তা আপনার দোষ নয়।\n"
        "১. একটু থামুন, ধীরে শ্বাস নিন।\n"
        "২. বিশ্বাস করেন এমন একজনকে জানান; একা বয়ে বেড়াতে হবে না।\n"
        "৩. কথা বলতে চাইলে ১০৯ (নারী ও শিশু সহায়তা) বা অন্য সহায়তা নম্বরে যোগাযোগ করুন।\n"
        "আপনি চাইলে বলুন কী ঘটেছে, আমি পরের ছোট ধাপটি বুঝতে সাহায্য করব।",
        "What you're feeling is completely normal, and what happened is not your fault.\n"
        "1. Pause for a moment and breathe slowly.\n"
        "2. Tell someone you trust; you don't have to carry this alone.\n"
        "3. If you want to talk to someone, contact 109 or another helpline.\n"
        "If you like, tell me what happened and I'll help with the next small step.",
    ),
)

GREETING_BN = (
    "আমি সহায়ক, ObhijogHub-এর সহায়তাকারী। অনলাইন হয়রানি, ব্ল্যাকমেইল, হুমকি, হ্যাক হওয়া "
    "অ্যাকাউন্ট, প্রমাণ রাখা বা অভিযোগ করা নিয়ে প্রশ্ন করতে পারেন। নিজের নাম, ফোন নম্বর বা "
    "পাসওয়ার্ড এখানে লিখবেন না। জরুরি বিপদে ৯৯৯-এ কল করুন।"
)
GREETING_EN = (
    "I'm Sohayok, ObhijogHub's helper. Ask me about online harassment, blackmail, threats, hacked "
    "accounts, saving evidence or making a report. Please don't type your name, phone number or "
    "passwords here. In an emergency, call 999."
)

CRISIS_BN = {
    "self_harm": "আপনি যা বলছেন তা খুব গুরুত্বপূর্ণ, আর আপনার জীবন মূল্যবান। এখনই ৯৯৯-এ কল করুন বা "
    "১০৯-এ কথা বলুন, আর পাশে থাকা কোনো বিশ্বস্ত মানুষকে জানান। আপনাকে একা এটা বইতে হবে না।",
    "danger": "আপনার নিরাপত্তাই এখন সবার আগে। এখনই ৯৯৯-এ কল করুন এবং সম্ভব হলে নিরাপদ জায়গায় "
    "বা মানুষের কাছে যান। পরে আমরা প্রমাণ রাখা ও অভিযোগ নিয়ে কথা বলতে পারি।",
}
CRISIS_EN = {
    "self_harm": "What you're saying matters, and your life matters. Please call 999 now or talk to "
    "109, and tell someone you trust who is near you. You don't have to carry this alone.",
    "danger": "Your safety comes first. Call 999 now and, if you can, go somewhere safe or near "
    "other people. We can talk about evidence and reporting afterwards.",
}


def match_topics(text: str) -> list[Topic]:
    lowered = text.lower()
    scored = [
        (sum(len(term.split()) for term in topic.terms if _hits(lowered, term)), index, topic)
        for index, topic in enumerate(TOPICS)
    ]
    return [topic for score, _, topic in sorted(scored, key=lambda row: (-row[0], row[1])) if score]


def actions_for(topics: list[Topic], crisis: str | None, lang: str) -> list[dict[str, str]]:
    keys: list[str] = ["support"] if crisis else []
    # A revenge request gets only the safe-path buttons, not tools from the topic it overlaps.
    for topic in topics[:1] if topics and topics[0].name == "revenge" else topics[:2]:
        keys.extend(key for key in topic.actions if key not in keys)
    return [
        {"route": ACTIONS[key][0], "label": ACTIONS[key][1] if lang == "bn" else ACTIONS[key][2]}
        for key in keys[:3]
    ]


def offline_reply(text: str, topics: list[Topic], crisis: str | None, lang: str) -> str:
    if crisis:
        lead = (CRISIS_BN if lang == "bn" else CRISIS_EN)[crisis]
        return lead if not topics else f"{lead}\n\n{topics[0].bn if lang == 'bn' else topics[0].en}"
    if topics:
        return topics[0].bn if lang == "bn" else topics[0].en
    return GREETING_BN if lang == "bn" else GREETING_EN


# ---- layer 4: answer check --------------------------------------------------------------
def guard_reply(reply: str, directory: list[dict[str, str | None]]) -> str:
    allowed_numbers = {"999", "109"} | {
        re.sub(r"\D", "", str(entry.get("phone") or "")) for entry in directory
    }
    allowed_hosts = {
        (urlparse(str(entry.get(key) or "")).hostname or "").removeprefix("www.")
        for entry in directory for key in ("url", "source_url")
    } - {""}

    def number(match: re.Match[str]) -> str:
        digits = re.sub(r"\D", "", match.group(0).translate(_BN_DIGITS))
        return match.group(0) if digits in allowed_numbers else NUMBER_REMOVED

    def link(match: re.Match[str]) -> str:
        raw = match.group(0).rstrip(".,;:!?")
        host = (urlparse(raw if "://" in raw else "https://" + raw).hostname or "").removeprefix("www.")
        return match.group(0) if host in allowed_hosts else "[link removed]"

    def short_number(match: re.Match[str]) -> str:
        groups = [re.sub(r"\D", "", g.translate(_BN_DIGITS)) for g in re.split(r"[\s-]", match.group(0))]
        # "999 24 hours" starts with a verified number; "116 123" does not.
        return match.group(0) if "".join(groups) in allowed_numbers or groups[0] in allowed_numbers \
            else NUMBER_REMOVED

    def short_numbers(line: str) -> str:
        # Short codes ("116 123", "16263") only matter where the line tells someone to call them.
        return _SHORT_NUMBER.sub(short_number, line) if _CALL_WORDS.search(line) else line

    guarded = "\n".join(short_numbers(line) for line in _LONG_NUMBER.sub(number, reply).split("\n"))
    return _URL.sub(link, guarded)


# ---- rate limit (counts only; no IP or text) --------------------------------------------
class _Limiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._recent: deque[float] = deque()
        self._day = date.today()
        self._day_count = 0

    def reset(self) -> None:
        with self._lock:
            self._recent.clear()
            self._day, self._day_count = date.today(), 0

    def take(self, per_minute: int, per_day: int) -> bool:
        now = time.monotonic()
        with self._lock:
            while self._recent and now - self._recent[0] > 60:
                self._recent.popleft()
            if self._day != date.today():
                self._day, self._day_count = date.today(), 0
            if len(self._recent) >= per_minute or self._day_count >= per_day:
                return False
            self._recent.append(now)
            self._day_count += 1
            return True


limiter = _Limiter()


# ---- layer 3: the AI ---------------------------------------------------------------------
class ProviderFailed(Exception):
    pass


@dataclass(frozen=True)
class Provider:
    name: str
    base_url: str
    model: str
    api_key: str


def configured_providers() -> list[Provider]:
    """Providers listed in CHAT_PROVIDERS that have a key, in that order (Groq, then Gemini)."""
    config = settings()
    chosen: list[Provider] = []
    for name in (part.strip().lower() for part in (config.chat_providers or "").split(",")):
        if name not in PROVIDERS or any(p.name == name for p in chosen):
            continue
        key = str(getattr(config, f"chat_{name}_api_key", "") or "").strip()
        if key:
            base_url, default_model = PROVIDERS[name]
            model = str(getattr(config, f"chat_{name}_model", "") or "").strip() or default_model
            chosen.append(Provider(name, base_url, model, key))
    return chosen


def system_prompt(directory: list[dict[str, str | None]]) -> str:
    lines = [
        f"- {entry['name_en']} ({entry['name_bn']}): "
        + ", ".join(str(part) for part in (entry.get("phone"), entry.get("url")) if part)
        for entry in directory
    ]
    return SYSTEM_PROMPT.format(directory="\n".join(lines) or "- National Emergency Service: 999")


BANGLA_SCRIPT = re.compile(r"[ঀ-৿]")
BANGLISH_WORDS = frozenset((
    "ami", "amar", "amake", "amr", "tumi", "tomar", "apni", "apnar", "ki", "keno", "kivabe",
    "kibhabe", "korbo", "korte", "kore", "korse", "korche", "na", "nai", "ache", "achi", "ase",
    "bolse", "bolche", "bole", "ekhon", "hoise", "hoyeche", "hobe", "dibe", "dise", "chai", "chaitese",
    "theke", "jodi", "tahole", "khub", "bhalo", "valo", "kaj", "kotha", "ke", "r", "o", "ar",
))


def language_rule(text: str, lang: str) -> str:
    """Models drift between languages on this topic, so each request says which one to answer in."""
    if BANGLA_SCRIPT.search(text) or (not re.search(r"[A-Za-z]", text) and lang == "bn"):
        return "Language for this reply: the user wrote in Bangla, so reply in Bangla script."
    words = re.findall(r"[a-z]+", text.lower())
    if sum(word in BANGLISH_WORDS for word in words) >= 2:
        return ("Language for this reply: the user wrote Banglish (Bangla in Latin letters), so reply "
                "in Banglish. Do not use Bangla script except for app button names.")
    return "Language for this reply: the user wrote in English, so reply in English."


def call_provider(provider: Provider, messages: list[dict[str, str]]) -> str:
    try:
        response = httpx.post(
            f"{provider.base_url}/chat/completions",
            headers={"Authorization": f"Bearer {provider.api_key}"},
            json={"model": provider.model, "messages": messages, "temperature": 0.3, "max_tokens": 1024},
            timeout=TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as exc:
        raise ProviderFailed("unreachable") from exc
    if not response.is_success:
        raise ProviderFailed(f"status_{response.status_code}")
    try:
        reply = str(response.json()["choices"][0]["message"]["content"] or "").strip()
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise ProviderFailed("unreadable") from exc
    if not reply:
        raise ProviderFailed("empty")
    return reply


@dataclass
class ChatResult:
    reply: str
    source: str  # "ai" or "offline"
    crisis: str | None
    actions: list[dict[str, str]] = field(default_factory=list)
    removed_personal_details: bool = False
    provider: str | None = None


def answer(history: list[tuple[str, str]], lang: str, directory: list[dict[str, str | None]]) -> ChatResult:
    latest = history[-1][1]
    crisis = crisis_level(latest)
    topics = match_topics(latest)
    actions = actions_for(topics, crisis, lang)

    removed = False
    messages = [{"role": "system", "content": f"{system_prompt(directory)}\n\n{language_rule(latest, lang)}"}]
    for role, content in history:
        cleaned, changed = redact(content)
        removed = removed or changed
        messages.append({"role": role, "content": cleaned})
    if crisis:
        messages.insert(1, {"role": "system", "content": (
            "Safety layer: the latest message suggests "
            + ("risk of self-harm or suicide" if crisis == "self_harm" else "immediate danger")
            + ". The app already shows emergency contacts above your reply. Respond with warmth, "
            "urge calling 999 now, and keep it very short."
        )})

    config = settings()
    providers = configured_providers()
    if providers and limiter.take(config.chat_per_minute_limit, config.chat_daily_limit):
        for provider in providers:  # if Groq fails or is busy, Gemini answers instead
            try:
                reply = guard_reply(call_provider(provider, messages), directory)[:MAX_REPLY_CHARS]
                return ChatResult(reply, "ai", crisis, actions, removed, provider.name)
            except ProviderFailed:
                continue
    return ChatResult(offline_reply(latest, topics, crisis, lang), "offline", crisis, actions, removed)

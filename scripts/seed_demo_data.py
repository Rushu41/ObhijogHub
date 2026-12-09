"""Seed source-supported categories and configurable severity rules; no personal data."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps" / "api"))
from datetime import datetime, timezone

from app.db.session import SessionLocal
from app.models import AbuseCategory, SeverityRule, SupportEntry
from sqlalchemy import select

CATEGORIES = [
    ("abusive_comments", "Abusive comments", "অপমানজনক মন্তব্য"),
    ("sexual_harassment", "Sexual harassment", "যৌন হয়রানি"),
    ("doxxing", "Doxxing", "ব্যক্তিগত তথ্য প্রকাশ"),
    ("threats", "Threats", "হুমকি"),
    ("hate_speech", "Hate speech", "বিদ্বেষমূলক বক্তব্য"),
    ("sextortion", "Sextortion", "যৌন ছবি দিয়ে ব্ল্যাকমেইল"),
    ("intimate_image_abuse", "Intimate-image abuse", "ব্যক্তিগত ছবি অপব্যবহার"),
    ("deepfake_abuse", "Deepfake abuse", "ডিপফেক অপব্যবহার"),
    ("impersonation", "Impersonation", "পরিচয় নকল"),
    ("hacking", "Hacking", "অ্যাকাউন্টে অনধিকার প্রবেশ"),
    ("cyberstalking", "Cyberstalking", "অনলাইন অনুসরণ"),
    # The requirements ask for 16 types but name only the 11 above. These 5 complete the set; they
    # match the browser extension's on-device suggestions (apps/extension/data/labels.json).
    ("extortion", "Extortion", "টাকা আদায়ের হুমকি"),
    ("defamation", "Defamation and rumours", "মানহানি ও গুজব"),
    ("body_shaming", "Body shaming", "শরীর নিয়ে কটূক্তি"),
    ("self_harm_incitement", "Urging self-harm", "আত্মহত্যায় প্ররোচনা"),
    ("child_grooming", "Child grooming", "শিশুকে প্রলুব্ধ করা"),
]
RULES = [
    ("threat_to_life", "Critical"),
    ("sextortion", "Critical"),
    ("intimate_image", "Critical"),
    ("sexual_deepfake", "Critical"),
    ("under_18", "Critical"),
    ("self_harm", "Critical"),
    ("doxxing", "High"),
    ("repeated_harassment", "Medium"),
    ("account_hacking", "Medium"),
]
SUPPORT = [
    (
        "999",
        "National Emergency Service",
        "জাতীয় জরুরি সেবা",
        "999",
        None,
        "https://telecom-police.portal.gov.bd/pages/static-pages/695e3b0cc4774958d7b72321",
    ),
    (
        "109",
        "Women and Children Helpline",
        "নারী ও শিশু সহায়তা",
        "109",
        None,
        "https://dwa.gov.bd/pages/static-pages/6922df3b933eb65569e20bc3",
    ),
    (
        "pcsw",
        "Police Cyber Support for Women",
        "পুলিশ সাইবার সাপোর্ট ফর উইমেন",
        "01320000888",
        "https://www.police.gov.bd/en/police_cyber_support_for_women",
        "https://www.police.gov.bd/en/police_cyber_support_for_women",
    ),
    (
        "stopncii",
        "StopNCII (adults)",
        "স্টপএনসিআইআই (প্রাপ্তবয়স্ক)",
        None,
        "https://stopncii.org/how-it-works/?lang=en",
        "https://stopncii.org/how-it-works/?lang=en",
    ),
    (
        "takeitdown",
        "Take It Down (images of minors)",
        "টেক ইট ডাউন (অপ্রাপ্তবয়স্কদের ছবি)",
        None,
        "https://takeitdown.ncmec.org/",
        "https://takeitdown.ncmec.org/",
    ),
]

with SessionLocal() as db:
    for slug, en, bn in CATEGORIES:
        if not db.scalar(select(AbuseCategory).where(AbuseCategory.slug == slug)):
            db.add(AbuseCategory(slug=slug, name_en=en, name_bn=bn))
    for signal, severity in RULES:
        if not db.scalar(select(SeverityRule).where(SeverityRule.signal == signal)):
            db.add(SeverityRule(signal=signal, severity=severity))
    for code, en, bn, phone, url, source in SUPPORT:
        if not db.scalar(select(SupportEntry).where(SupportEntry.code == code)):
            db.add(
                SupportEntry(
                    code=code,
                    name_en=en,
                    name_bn=bn,
                    phone=phone,
                    url=url,
                    source_url=source,
                    last_verified_at=datetime(2026, 11, 5, tzinfo=timezone.utc),
                )
            )
    db.commit()
print(
    f"Seeded {len(CATEGORIES)} categories, {len(RULES)} severity rules, "
    f"{len(SUPPORT)} source-attributed support entries; no personal data."
)

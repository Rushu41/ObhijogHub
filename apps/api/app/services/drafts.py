import json

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import Case, ComplaintDraft, LegalRule, ReviewDecision, StaffUser
from app.services.audit import append_audit
from app.services.workflow import add_event


def latest_draft(db: Session, case_id: str) -> ComplaintDraft | None:
    return db.scalar(
        select(ComplaintDraft)
        .where(ComplaintDraft.case_id == case_id)
        .order_by(ComplaintDraft.version.desc())
        .limit(1)
    )


def generate_draft(db: Session, case: Case, reviewer: StaffUser) -> ComplaintDraft:
    if case.status not in ("Reviewed", "Draft ready"):
        raise ValueError("Case must be reviewed first")
    decision = db.scalar(
        select(ReviewDecision)
        .where(ReviewDecision.case_id == case.id)
        .order_by(ReviewDecision.created_at.desc())
        .limit(1)
    )
    rules = []
    if decision and decision.category_id:
        rules = db.scalars(
            select(LegalRule).where(
                LegalRule.category_id == decision.category_id,
                LegalRule.active.is_(True),
                LegalRule.effective_from <= utcnow(),
            )
        ).all()
    references_en = (
        ", ".join(rule.title_en for rule in rules) or "None selected; legal review required"
    )
    references_bn = (
        ", ".join(rule.title_bn for rule in rules)
        or "কোনো আইনি ধারা নির্বাচিত হয়নি; আইনগত পর্যালোচনা প্রয়োজন"
    )
    en = (
        f"Complaint ID: {case.complaint_id}\nIncident: {case.title}\n\n"
        f"Account provided by the complainant:\n{case.description}\n\n"
        f"Possible offences (subject to legal review): {references_en}.\n\n"
        "This is a draft, not legal advice. A false complaint may have legal consequences. "
        "Review every statement before approving."
    )
    bn = (
        f"অভিযোগ নম্বর: {case.complaint_id}\nঘটনা: {case.title}\n\n"
        f"অভিযোগকারীর দেওয়া বিবরণ:\n{case.description}\n\n"
        f"সম্ভাব্য অপরাধ (আইনগত পর্যালোচনাসাপেক্ষ): {references_bn}।\n\n"
        "এটি একটি খসড়া, আইনগত পরামর্শ নয়। মিথ্যা অভিযোগের আইনগত পরিণতি হতে পারে। "
        "অনুমোদনের আগে প্রতিটি তথ্য যাচাই করুন।"
    )
    version = (
        db.scalar(select(func.max(ComplaintDraft.version)).where(ComplaintDraft.case_id == case.id))
        or 0
    ) + 1
    draft = ComplaintDraft(
        case_id=case.id,
        version=version,
        text_bn=bn,
        text_en=en,
        legal_rule_refs=json.dumps([rule.id for rule in rules]),
    )
    db.add(draft)
    if case.status != "Draft ready":
        add_event(
            db, case, "Draft ready", reviewer.role, reviewer.id, "Draft prepared for victim review"
        )
    append_audit(db, "draft.generated", case.id, reviewer.id)
    db.commit()
    return draft


def approve_draft(db: Session, case: Case, text_bn: str, text_en: str) -> ComplaintDraft:
    if not case.targeted_person:
        raise ValueError("Representative authorisation is not verified in this prototype")
    draft = latest_draft(db, case.id)
    if draft is None or draft.approved_at:
        raise ValueError("No unapproved draft is available")
    if len(text_bn.strip()) < 20 or len(text_en.strip()) < 20:
        raise ValueError("Both language drafts require review")
    draft.text_bn = text_bn.strip()
    draft.text_en = text_en.strip()
    draft.approved_at = utcnow()
    append_audit(db, "draft.approved", case.id)
    db.commit()
    return draft

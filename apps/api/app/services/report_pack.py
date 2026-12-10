"""Generate a victim-authorised English PDF summary from verified case records."""

from html import escape
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Case, CaseEvent, Evidence, ReviewDecision
from app.services.drafts import latest_draft
from app.services.evidence import analyse_content, read_verified
from app.services.forensics import DISCLAIMER_EN, FORENSIC_TYPES, ForensicsUnavailable


def build_report_pack(db: Session, case: Case) -> bytes:
    draft = latest_draft(db, case.id)
    if not draft or not draft.approved_at:
        raise ValueError("Victim-approved draft is required")
    events = db.scalars(
        select(CaseEvent).where(CaseEvent.case_id == case.id).order_by(CaseEvent.created_at)
    ).all()
    evidence = db.scalars(
        select(Evidence).where(Evidence.case_id == case.id).order_by(Evidence.local_sealed_at)
    ).all()
    decisions = db.scalars(
        select(ReviewDecision)
        .where(ReviewDecision.case_id == case.id)
        .order_by(ReviewDecision.created_at)
    ).all()
    findings = {}
    for item in evidence:
        content = read_verified(
            db, item
        )  # Abort the pack if any sealed original fails verification.
        if item.media_type in FORENSIC_TYPES:
            try:
                findings[item.id] = analyse_content(item, content)
            except ForensicsUnavailable:
                findings[item.id] = None
    output = BytesIO()
    document = SimpleDocTemplate(
        output, pagesize=A4, rightMargin=42, leftMargin=42, topMargin=48, bottomMargin=48
    )
    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            name="PackTitle",
            parent=styles["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=20,
            leading=25,
            textColor=colors.HexColor("#083d43"),
        )
    )
    styles.add(
        ParagraphStyle(
            name="PackBody",
            parent=styles["BodyText"],
            fontSize=9,
            leading=14,
            spaceAfter=8,
            wordWrap="CJK",
            alignment=TA_LEFT,
        )
    )
    styles.add(
        ParagraphStyle(
            name="PackSmall",
            parent=styles["BodyText"],
            fontSize=7,
            leading=10,
            textColor=colors.HexColor("#52686a"),
            wordWrap="CJK",
        )
    )
    body = []

    def line(text: str, style: str = "PackBody"):
        body.append(Paragraph(escape(text).replace("\n", "<br/>"), styles[style]))

    body.append(Paragraph("Obhijughub evidence report pack", styles["PackTitle"]))
    line("Student prototype. This is not a police filing or legal advice.", "PackSmall")
    body.append(HRFlowable(width="100%", color=colors.HexColor("#9ab9b6")))
    body.append(Spacer(1, 12))
    line(f"Complaint ID: {case.complaint_id}")
    line(f"Status: {case.status} | Severity: {case.severity} | Privacy level: {case.privacy_level}")
    line(f"Incident title: {case.title}")
    line("Timeline:")
    for event in events:
        line(
            f"{event.created_at.isoformat()} | {event.new_status} | {event.actor_role} | {event.reason}",
            "PackSmall",
        )
    line("Evidence certificate (hashes verified while generating this pack):")
    if not evidence:
        line("No sealed evidence files.", "PackSmall")
    for item in evidence:
        line(
            f"{item.id} | {item.original_filename} | {item.media_type} | {item.size} bytes | uploader: {item.uploader_role}",
            "PackSmall",
        )
        line(f"SHA-256: {item.sha256}", "PackSmall")
        line(
            f"Sealed: {item.local_sealed_at.isoformat()} | Local server timestamp only; RFC 3161 unavailable",
            "PackSmall",
        )
    line("Forensic findings (signs of manipulation, not a verdict):")
    if not findings:
        line("No images or audio files were checked.", "PackSmall")
    for item in evidence:
        if item.id not in findings:
            continue
        report = findings[item.id]
        if report is None:
            line(
                f"{item.original_filename}: the file could not be decoded for analysis.",
                "PackSmall",
            )
            continue
        risk = report["risk"]
        line(
            f"{item.original_filename}: {risk['label_en']} (score {risk['score']} of 100)",
            "PackSmall",
        )
        for reason in report["reasons"]:
            line(f"- {reason['en']}", "PackSmall")
    if findings:
        line(DISCLAIMER_EN, "PackSmall")
    line("Human review decisions:")
    if not decisions:
        line("No human review decision recorded.", "PackSmall")
    for decision in decisions:
        line(
            f"{decision.created_at.isoformat()} | Severity: {decision.severity} | Reason: {decision.reason}",
            "PackSmall",
        )
    line("Victim-approved complaint draft (English):")
    line(draft.text_en)
    line(
        "Possible offences are subject to legal review. No finding of guilt or crime is made.",
        "PackSmall",
    )
    document.build(body)
    return output.getvalue()

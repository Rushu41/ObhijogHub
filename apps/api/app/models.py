"""Phase 1 entities. UUID strings keep the schema portable for SQLite tests and PostgreSQL."""

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def uid() -> str:
    return str(uuid4())


def now() -> datetime:
    return datetime.now(UTC)


class StaffUser(Base):
    __tablename__ = "staff_users"
    __table_args__ = (
        CheckConstraint("role IN ('reviewer','officer','supervisor','administrator')"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    totp_secret_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    unit_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("staff_units.id"))
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class StaffUnit(Base):
    __tablename__ = "staff_units"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    pilot_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class StaffSession(Base):
    __tablename__ = "staff_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    staff_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    staff: Mapped[StaffUser] = relationship()


class CitizenUser(Base):
    __tablename__ = "citizen_users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    banned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ban_reason: Mapped[str | None] = mapped_column(String(500))
    legal_review_flag: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class CitizenSession(Base):
    __tablename__ = "citizen_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    citizen: Mapped[CitizenUser] = relationship()


class CitizenIdentityDocument(Base):
    __tablename__ = "citizen_identity_documents"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), unique=True, nullable=False
    )
    storage_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    original_filename: Mapped[str] = mapped_column(String(200), nullable=False)
    media_type: Mapped[str] = mapped_column(String(80), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    content_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    extracted_nid_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CitizenProfile(Base):
    __tablename__ = "citizen_profiles"
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), primary_key=True
    )
    full_name_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    phone_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    phone_hmac: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    date_of_birth_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    district_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    nid_number_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    nid_hmac: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    identity_document_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_identity_documents.id"), unique=True, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class Case(Base):
    __tablename__ = "cases"
    __table_args__ = (
        CheckConstraint("privacy_level IN (1,2,3)"),
        CheckConstraint(
            "status IN ('Submitted','Reviewed','Draft ready','Sent to unit','Claimed','Investigation started','Platform request sent','Action taken','Closed')"
        ),
        CheckConstraint("severity IN ('Low','Medium','High','Critical')"),
        Index("ix_cases_queue", "severity", "created_at"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), index=True
    )
    complaint_id: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    privacy_level: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="Submitted", nullable=False)
    severity: Mapped[str] = mapped_column(String(10), default="Low", nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    safety_signals: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    targeted_person: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    routed_unit_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("staff_units.id"))
    assigned_staff_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("staff_users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    review_clock_started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    access: Mapped["CaseAccess"] = relationship(back_populates="case", uselist=False)


class CaseAccess(Base):
    __tablename__ = "case_access"
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), primary_key=True)
    passphrase_hash: Mapped[str] = mapped_column(Text, nullable=False)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    case: Mapped[Case] = relationship(back_populates="access")


class Identity(Base):
    __tablename__ = "identities"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), unique=True, nullable=False
    )
    phone_hmac: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    phone_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    name_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    representative_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class OTPChallenge(Base):
    __tablename__ = "otp_challenges"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), nullable=False, index=True
    )
    phone_hmac: Mapped[str] = mapped_column(String(64), nullable=False)
    phone_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    code_hash: Mapped[str] = mapped_column(Text, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ConsentRecord(Base):
    __tablename__ = "consent_records"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), nullable=False, index=True
    )
    recipient_staff_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False
    )
    purpose: Mapped[str] = mapped_column(String(200), nullable=False)
    fields: Mapped[str] = mapped_column(String(100), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    granted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CaseEvent(Base):
    __tablename__ = "case_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    actor_id: Mapped[str | None] = mapped_column(String(36))
    actor_role: Mapped[str] = mapped_column(String(20), nullable=False)
    old_status: Mapped[str | None] = mapped_column(String(30))
    new_status: Mapped[str] = mapped_column(String(30), nullable=False)
    reason: Mapped[str] = mapped_column(String(400), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    actor_id: Mapped[str | None] = mapped_column(String(36))
    entity_id: Mapped[str] = mapped_column(String(36), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    previous_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    entry_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class Evidence(Base):
    __tablename__ = "evidence"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    original_filename: Mapped[str] = mapped_column(String(200), nullable=False)
    media_type: Mapped[str] = mapped_column(String(80), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    derivative_storage_key: Mapped[str | None] = mapped_column(String(80), unique=True)
    derivative_sha256: Mapped[str | None] = mapped_column(String(64))
    uploader_role: Mapped[str] = mapped_column(String(20), nullable=False)
    witness_invite_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("witness_invites.id"), index=True
    )
    source_url: Mapped[str | None] = mapped_column(String(2000))
    capture_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    local_sealed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    trusted_timestamp_reference: Mapped[str | None] = mapped_column(String(500))
    integrity_failed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class SeverityRule(Base):
    __tablename__ = "severity_rules"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    signal: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    severity: Mapped[str] = mapped_column(String(10), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class ReviewResponseTarget(Base):
    __tablename__ = "review_response_targets"
    __table_args__ = (CheckConstraint("minutes BETWEEN 15 AND 10080"),)
    severity: Mapped[str] = mapped_column(String(10), primary_key=True)
    minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_by_staff_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, nullable=False)


class ReviewResponseTargetChange(Base):
    __tablename__ = "review_response_target_changes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    severity: Mapped[str] = mapped_column(String(10), nullable=False)
    previous_minutes: Mapped[int | None] = mapped_column(Integer)
    new_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    changed_by_staff_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False
    )
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, nullable=False)


class ReviewEscalation(Base):
    __tablename__ = "review_escalations"
    __table_args__ = (
        UniqueConstraint("case_id", "review_clock_started_at"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), nullable=False)
    review_clock_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    escalated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, nullable=False)
    triggered_by_staff_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False
    )


class AbuseCategory(Base):
    __tablename__ = "abuse_categories"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(120), nullable=False)
    name_bn: Mapped[str] = mapped_column(String(120), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ReviewDecision(Base):
    __tablename__ = "review_decisions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    reviewer_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False
    )
    category_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("abuse_categories.id"))
    severity: Mapped[str] = mapped_column(String(10), nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class CaseNote(Base):
    __tablename__ = "case_notes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    staff_id: Mapped[str] = mapped_column(String(36), ForeignKey("staff_users.id"), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class CaseMessage(Base):
    __tablename__ = "case_messages"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    sender_role: Mapped[str] = mapped_column(String(20), nullable=False)
    sender_id: Mapped[str | None] = mapped_column(String(36))
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    recipient_role: Mapped[str] = mapped_column(String(20), nullable=False)
    text: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LegalRule(Base):
    __tablename__ = "legal_rules"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    category_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("abuse_categories.id"), index=True, nullable=False
    )
    title_en: Mapped[str] = mapped_column(String(200), nullable=False)
    title_bn: Mapped[str] = mapped_column(String(200), nullable=False)
    source_url: Mapped[str] = mapped_column(String(2000), nullable=False)
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    review_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    legal_reviewer_signoff: Mapped[str] = mapped_column(String(200), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ComplaintDraft(Base):
    __tablename__ = "complaint_drafts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    text_bn: Mapped[str] = mapped_column(Text, nullable=False)
    text_en: Mapped[str] = mapped_column(Text, nullable=False)
    legal_rule_refs: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class IdentityDisclosure(Base):
    __tablename__ = "identity_disclosures"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    staff_id: Mapped[str] = mapped_column(String(36), ForeignKey("staff_users.id"), nullable=False)
    consent_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("consent_records.id"), nullable=False
    )
    consent_version: Mapped[int] = mapped_column(Integer, nullable=False)
    purpose: Mapped[str] = mapped_column(String(200), nullable=False)
    fields: Mapped[str] = mapped_column(String(100), nullable=False)
    disclosed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class SupportEntry(Base):
    __tablename__ = "support_entries"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(150), nullable=False)
    name_bn: Mapped[str] = mapped_column(String(150), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(40))
    url: Mapped[str | None] = mapped_column(String(2000))
    source_url: Mapped[str] = mapped_column(String(2000), nullable=False)
    last_verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class AbusePrediction(Base):
    __tablename__ = "abuse_predictions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    confidence: Mapped[float] = mapped_column(nullable=False)
    provider: Mapped[str] = mapped_column(String(100), nullable=False)
    model_version: Mapped[str] = mapped_column(String(60), nullable=False)
    analyzed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    evidence_reference: Mapped[str] = mapped_column(String(100), nullable=False)
    review_state: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    reviewer_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("staff_users.id"))


class FalseReportFinding(Base):
    __tablename__ = "false_report_findings"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active','overturned')", name="ck_false_report_findings_status"
        ),
        Index("ix_false_report_findings_citizen_status", "citizen_id", "status"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), unique=True, nullable=False
    )
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), index=True, nullable=False
    )
    reviewer_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("staff_users.id"), nullable=False
    )
    reason: Mapped[str] = mapped_column(String(800), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False, index=True
    )
    # Overturned findings are kept for the audit trail but no longer count toward suspension.
    status: Mapped[str] = mapped_column(
        String(20), default="active", server_default="active", nullable=False
    )
    overturned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    overturned_by_staff_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("staff_users.id")
    )
    overturn_reason: Mapped[str | None] = mapped_column(String(800))


class FalseReportAppeal(Base):
    __tablename__ = "false_report_appeals"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','upheld','overturned')", name="ck_false_report_appeals_status"
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    finding_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("false_report_findings.id"), unique=True, nullable=False
    )
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), index=True, nullable=False
    )
    statement_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default="pending", server_default="pending", nullable=False
    )
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by_staff_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("staff_users.id")
    )
    decision_reason: Mapped[str | None] = mapped_column(String(800))


class MonitoredEmail(Base):
    """A citizen's own account email opted into breach monitoring.

    Ownership is proven by the authenticated session (the account email),
    not by a separate email-confirmation link, because this repository does
    not have an outbound email/SMS sending integration yet.
    """

    __tablename__ = "monitored_emails"
    __table_args__ = (
        UniqueConstraint("citizen_id", "email_hmac", name="uq_monitored_email_per_citizen"),
        CheckConstraint("status IN ('active','paused','disabled')"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), nullable=False, index=True
    )
    email_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    email_hmac: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(10), default="active", nullable=False)
    consented_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    check_frequency_minutes: Mapped[int] = mapped_column(Integer, default=1440, nullable=False)


class MonitoredDomain(Base):
    __tablename__ = "monitored_domains"
    __table_args__ = (
        CheckConstraint("status IN ('pending','verified','failed')"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), nullable=False, index=True
    )
    domain: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(10), default="pending", nullable=False)
    monitoring_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Set only by an administrator once an authorized XposedOrNot domain plan exists.
    # Never populated from citizen input.
    api_key_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)


class DomainVerification(Base):
    __tablename__ = "domain_verifications"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    domain_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("monitored_domains.id"), nullable=False, index=True
    )
    # The token is published in public DNS by design; it is not a secret.
    token: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class ExposureCheck(Base):
    """A one-time email check, persisted only when the citizen opts to save it."""

    __tablename__ = "exposure_checks"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), nullable=False, index=True
    )
    email_hmac: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    email_encrypted: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    provider: Mapped[str] = mapped_column(String(40), default="xposedornot", nullable=False)
    breach_count: Mapped[int | None] = mapped_column(Integer)
    result_summary_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    checked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class ExposureEvent(Base):
    """A newly detected exposure for a monitored email or domain, used for dedup."""

    __tablename__ = "exposure_events"
    __table_args__ = (
        UniqueConstraint("monitored_email_id", "dedup_key", name="uq_exposure_event_email"),
        UniqueConstraint("monitored_domain_id", "dedup_key", name="uq_exposure_event_domain"),
        CheckConstraint(
            "(monitored_email_id IS NOT NULL) <> (monitored_domain_id IS NOT NULL)",
            name="ck_exposure_event_one_owner",
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    monitored_email_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("monitored_emails.id"), index=True
    )
    monitored_domain_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("monitored_domains.id"), index=True
    )
    dedup_key: Mapped[str] = mapped_column(String(64), nullable=False)
    source_identifier: Mapped[str] = mapped_column(String(200), nullable=False)
    breach_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    exposed_categories: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )


class ExposureMonitoringRun(Base):
    __tablename__ = "exposure_monitoring_runs"
    __table_args__ = (CheckConstraint("kind IN ('email','domain')"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checked_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    new_events_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(String(300))
    triggered_by_staff_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("staff_users.id")
    )


class ExposureAlert(Base):
    __tablename__ = "exposure_alerts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), nullable=False, index=True
    )
    exposure_event_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("exposure_events.id"), nullable=False
    )
    text: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ProviderRequestLog(Base):
    """Shared, database-backed ledger for global outbound provider rate limiting.

    This repository has no Redis or job queue; PostgreSQL advisory locks are
    already used elsewhere (audit chain, escalation sweep) as the shared
    coordination point, so the same approach is used here.
    """

    __tablename__ = "provider_request_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    endpoint: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False, index=True
    )


class WitnessInvite(Base):
    __tablename__ = "witness_invites"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("cases.id"), index=True, nullable=False
    )
    invited_by_citizen_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("citizen_users.id"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    label_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    relationship_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    statement_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    contact_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    contact_consent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    truth_attested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="invited", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    officer_contacted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

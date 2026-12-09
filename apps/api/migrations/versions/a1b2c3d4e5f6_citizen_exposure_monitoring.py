"""citizen data exposure monitoring

Revision ID: a1b2c3d4e5f6
Revises: c3f1a7d9e2b4
Create Date: 2026-12-09 12:00:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, None] = "c3f1a7d9e2b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "monitored_emails",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("email_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("email_hmac", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=10), nullable=False, server_default="active"),
        sa.Column("consented_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_check_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("check_frequency_minutes", sa.Integer(), nullable=False, server_default="1440"),
        sa.CheckConstraint("status IN ('active','paused','disabled')"),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("citizen_id", "email_hmac", name="uq_monitored_email_per_citizen"),
    )
    op.create_index("ix_monitored_emails_citizen_id", "monitored_emails", ["citizen_id"])
    op.create_index("ix_monitored_emails_email_hmac", "monitored_emails", ["email_hmac"])
    op.create_index("ix_monitored_emails_next_check_at", "monitored_emails", ["next_check_at"])

    op.create_table(
        "monitored_domains",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("domain", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=10), nullable=False, server_default="pending"),
        sa.Column("monitoring_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("api_key_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_check_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending','verified','failed')"),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_monitored_domains_citizen_id", "monitored_domains", ["citizen_id"])
    op.create_index("ix_monitored_domains_domain", "monitored_domains", ["domain"])
    op.create_index("ix_monitored_domains_next_check_at", "monitored_domains", ["next_check_at"])

    op.create_table(
        "domain_verifications",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("domain_id", sa.String(length=36), nullable=False),
        sa.Column("token", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["domain_id"], ["monitored_domains.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_domain_verifications_domain_id", "domain_verifications", ["domain_id"])

    op.create_table(
        "exposure_checks",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("email_hmac", sa.String(length=64), nullable=False),
        sa.Column("email_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("provider", sa.String(length=40), nullable=False, server_default="xposedornot"),
        sa.Column("breach_count", sa.Integer(), nullable=True),
        sa.Column("result_summary_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_exposure_checks_citizen_id", "exposure_checks", ["citizen_id"])
    op.create_index("ix_exposure_checks_email_hmac", "exposure_checks", ["email_hmac"])

    op.create_table(
        "exposure_events",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("monitored_email_id", sa.String(length=36), nullable=True),
        sa.Column("monitored_domain_id", sa.String(length=36), nullable=True),
        sa.Column("dedup_key", sa.String(length=64), nullable=False),
        sa.Column("source_identifier", sa.String(length=200), nullable=False),
        sa.Column("breach_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("exposed_categories", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(monitored_email_id IS NOT NULL) <> (monitored_domain_id IS NOT NULL)",
            name="ck_exposure_event_one_owner",
        ),
        sa.ForeignKeyConstraint(["monitored_email_id"], ["monitored_emails.id"]),
        sa.ForeignKeyConstraint(["monitored_domain_id"], ["monitored_domains.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("monitored_email_id", "dedup_key", name="uq_exposure_event_email"),
        sa.UniqueConstraint("monitored_domain_id", "dedup_key", name="uq_exposure_event_domain"),
    )
    op.create_index("ix_exposure_events_monitored_email_id", "exposure_events", ["monitored_email_id"])
    op.create_index("ix_exposure_events_monitored_domain_id", "exposure_events", ["monitored_domain_id"])

    op.create_table(
        "exposure_monitoring_runs",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("checked_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("new_events_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.String(length=300), nullable=True),
        sa.Column("triggered_by_staff_id", sa.String(length=36), nullable=True),
        sa.CheckConstraint("kind IN ('email','domain')"),
        sa.ForeignKeyConstraint(["triggered_by_staff_id"], ["staff_users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "exposure_alerts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("exposure_event_id", sa.String(length=36), nullable=False),
        sa.Column("text", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.ForeignKeyConstraint(["exposure_event_id"], ["exposure_events.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_exposure_alerts_citizen_id", "exposure_alerts", ["citizen_id"])

    op.create_table(
        "provider_request_log",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("endpoint", sa.String(length=40), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_provider_request_log_endpoint", "provider_request_log", ["endpoint"])
    op.create_index("ix_provider_request_log_requested_at", "provider_request_log", ["requested_at"])


def downgrade() -> None:
    op.drop_index("ix_provider_request_log_requested_at", table_name="provider_request_log")
    op.drop_index("ix_provider_request_log_endpoint", table_name="provider_request_log")
    op.drop_table("provider_request_log")
    op.drop_index("ix_exposure_alerts_citizen_id", table_name="exposure_alerts")
    op.drop_table("exposure_alerts")
    op.drop_table("exposure_monitoring_runs")
    op.drop_index("ix_exposure_events_monitored_domain_id", table_name="exposure_events")
    op.drop_index("ix_exposure_events_monitored_email_id", table_name="exposure_events")
    op.drop_table("exposure_events")
    op.drop_index("ix_exposure_checks_email_hmac", table_name="exposure_checks")
    op.drop_index("ix_exposure_checks_citizen_id", table_name="exposure_checks")
    op.drop_table("exposure_checks")
    op.drop_index("ix_domain_verifications_domain_id", table_name="domain_verifications")
    op.drop_table("domain_verifications")
    op.drop_index("ix_monitored_domains_next_check_at", table_name="monitored_domains")
    op.drop_index("ix_monitored_domains_domain", table_name="monitored_domains")
    op.drop_index("ix_monitored_domains_citizen_id", table_name="monitored_domains")
    op.drop_table("monitored_domains")
    op.drop_index("ix_monitored_emails_next_check_at", table_name="monitored_emails")
    op.drop_index("ix_monitored_emails_email_hmac", table_name="monitored_emails")
    op.drop_index("ix_monitored_emails_citizen_id", table_name="monitored_emails")
    op.drop_table("monitored_emails")

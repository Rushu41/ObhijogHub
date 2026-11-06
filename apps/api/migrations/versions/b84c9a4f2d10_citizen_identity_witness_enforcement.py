"""citizen identity witness enforcement

Revision ID: b84c9a4f2d10
Revises: 1936c446c09d
Create Date: 2026-11-06 02:15:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b84c9a4f2d10"
down_revision: Union[str, None] = "1936c446c09d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "citizen_users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("onboarding_completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("banned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ban_reason", sa.String(length=500), nullable=True),
        sa.Column("legal_review_flag", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
    )
    op.create_table(
        "citizen_sessions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_citizen_sessions_citizen_id", "citizen_sessions", ["citizen_id"])
    op.create_table(
        "citizen_identity_documents",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("storage_key", sa.String(length=80), nullable=False),
        sa.Column("original_filename", sa.String(length=200), nullable=False),
        sa.Column("media_type", sa.String(length=80), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("content_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("extracted_nid_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("citizen_id"),
        sa.UniqueConstraint("storage_key"),
    )
    op.create_table(
        "citizen_profiles",
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("full_name_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("phone_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("phone_hmac", sa.String(length=64), nullable=False),
        sa.Column("date_of_birth_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("district_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("nid_number_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("nid_hmac", sa.String(length=64), nullable=False),
        sa.Column("identity_document_id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.ForeignKeyConstraint(["identity_document_id"], ["citizen_identity_documents.id"]),
        sa.PrimaryKeyConstraint("citizen_id"),
        sa.UniqueConstraint("identity_document_id"),
        sa.UniqueConstraint("nid_hmac"),
    )
    op.create_index("ix_citizen_profiles_phone_hmac", "citizen_profiles", ["phone_hmac"])
    with op.batch_alter_table("cases") as batch:
        batch.add_column(sa.Column("citizen_id", sa.String(length=36), nullable=True))
        batch.create_foreign_key(
            "fk_cases_citizen_id_citizen_users", "citizen_users", ["citizen_id"], ["id"]
        )
        batch.create_index("ix_cases_citizen_id", ["citizen_id"])
    op.create_table(
        "false_report_findings",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("case_id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("reviewer_id", sa.String(length=36), nullable=False),
        sa.Column("reason", sa.String(length=800), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"]),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.ForeignKeyConstraint(["reviewer_id"], ["staff_users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("case_id"),
    )
    op.create_index("ix_false_report_findings_citizen_id", "false_report_findings", ["citizen_id"])
    op.create_index("ix_false_report_findings_created_at", "false_report_findings", ["created_at"])
    op.create_table(
        "witness_invites",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("case_id", sa.String(length=36), nullable=False),
        sa.Column("invited_by_citizen_id", sa.String(length=36), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("label_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("relationship_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("statement_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("contact_encrypted", sa.LargeBinary(), nullable=True),
        sa.Column("contact_consent", sa.Boolean(), nullable=False),
        sa.Column("truth_attested", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("officer_contacted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"]),
        sa.ForeignKeyConstraint(["invited_by_citizen_id"], ["citizen_users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_witness_invites_case_id", "witness_invites", ["case_id"])


def downgrade() -> None:
    op.drop_index("ix_witness_invites_case_id", table_name="witness_invites")
    op.drop_table("witness_invites")
    op.drop_index("ix_false_report_findings_created_at", table_name="false_report_findings")
    op.drop_index("ix_false_report_findings_citizen_id", table_name="false_report_findings")
    op.drop_table("false_report_findings")
    with op.batch_alter_table("cases") as batch:
        batch.drop_index("ix_cases_citizen_id")
        batch.drop_constraint("fk_cases_citizen_id_citizen_users", type_="foreignkey")
        batch.drop_column("citizen_id")
    op.drop_index("ix_citizen_profiles_phone_hmac", table_name="citizen_profiles")
    op.drop_table("citizen_profiles")
    op.drop_table("citizen_identity_documents")
    op.drop_index("ix_citizen_sessions_citizen_id", table_name="citizen_sessions")
    op.drop_table("citizen_sessions")
    op.drop_table("citizen_users")

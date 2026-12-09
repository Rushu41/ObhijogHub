"""Internal reviewer response targets and audited escalation records.

Revision ID: f72ab56e018c
Revises: c3f1a7d9e2b4
"""

import sqlalchemy as sa
from alembic import op

revision = "f72ab56e018c"
down_revision = "c3f1a7d9e2b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("cases") as batch:
        batch.add_column(sa.Column("review_clock_started_at", sa.DateTime(timezone=True)))
    op.execute("UPDATE cases SET review_clock_started_at = created_at")
    with op.batch_alter_table("cases") as batch:
        batch.alter_column("review_clock_started_at", nullable=False)

    op.create_table(
        "review_response_targets",
        sa.Column("severity", sa.String(10), primary_key=True),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("updated_by_staff_id", sa.String(36), sa.ForeignKey("staff_users.id"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("minutes BETWEEN 15 AND 10080"),
    )
    op.create_table(
        "review_response_target_changes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("severity", sa.String(10), nullable=False),
        sa.Column("previous_minutes", sa.Integer()),
        sa.Column("new_minutes", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("changed_by_staff_id", sa.String(36), sa.ForeignKey("staff_users.id"), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "review_escalations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("case_id", sa.String(36), sa.ForeignKey("cases.id"), nullable=False),
        sa.Column("review_clock_started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("escalated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("triggered_by_staff_id", sa.String(36), sa.ForeignKey("staff_users.id"), nullable=False),
        sa.UniqueConstraint("case_id", "review_clock_started_at"),
    )
    op.create_index("ix_review_escalations_case_id", "review_escalations", ["case_id"])


def downgrade() -> None:
    op.drop_index("ix_review_escalations_case_id", table_name="review_escalations")
    op.drop_table("review_escalations")
    op.drop_table("review_response_target_changes")
    op.drop_table("review_response_targets")
    with op.batch_alter_table("cases") as batch:
        batch.drop_column("review_clock_started_at")

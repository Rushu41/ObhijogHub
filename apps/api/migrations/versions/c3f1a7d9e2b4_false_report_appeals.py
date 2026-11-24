"""false report appeals and overturn

Revision ID: c3f1a7d9e2b4
Revises: b84c9a4f2d10
Create Date: 2026-11-24 12:00:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c3f1a7d9e2b4"
down_revision: Union[str, None] = "b84c9a4f2d10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Existing findings become 'active' through the server default, so nothing is lost.
    with op.batch_alter_table("false_report_findings") as batch:
        batch.add_column(
            sa.Column("status", sa.String(length=20), nullable=False, server_default="active")
        )
        batch.add_column(sa.Column("overturned_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("overturned_by_staff_id", sa.String(length=36), nullable=True))
        batch.add_column(sa.Column("overturn_reason", sa.String(length=800), nullable=True))
        batch.create_foreign_key(
            "fk_false_report_findings_overturned_by_staff_id",
            "staff_users",
            ["overturned_by_staff_id"],
            ["id"],
        )
        batch.create_check_constraint(
            "ck_false_report_findings_status", "status IN ('active','overturned')"
        )
        batch.create_index("ix_false_report_findings_citizen_status", ["citizen_id", "status"])
    op.create_table(
        "false_report_appeals",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("finding_id", sa.String(length=36), nullable=False),
        sa.Column("citizen_id", sa.String(length=36), nullable=False),
        sa.Column("statement_encrypted", sa.LargeBinary(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by_staff_id", sa.String(length=36), nullable=True),
        sa.Column("decision_reason", sa.String(length=800), nullable=True),
        sa.CheckConstraint(
            "status IN ('pending','upheld','overturned')",
            name="ck_false_report_appeals_status",
        ),
        sa.ForeignKeyConstraint(["finding_id"], ["false_report_findings.id"]),
        sa.ForeignKeyConstraint(["citizen_id"], ["citizen_users.id"]),
        sa.ForeignKeyConstraint(["decided_by_staff_id"], ["staff_users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("finding_id"),
    )
    op.create_index("ix_false_report_appeals_citizen_id", "false_report_appeals", ["citizen_id"])


def downgrade() -> None:
    op.drop_index("ix_false_report_appeals_citizen_id", table_name="false_report_appeals")
    op.drop_table("false_report_appeals")
    with op.batch_alter_table("false_report_findings") as batch:
        batch.drop_index("ix_false_report_findings_citizen_status")
        batch.drop_constraint("ck_false_report_findings_status", type_="check")
        batch.drop_constraint("fk_false_report_findings_overturned_by_staff_id", type_="foreignkey")
        batch.drop_column("overturn_reason")
        batch.drop_column("overturned_by_staff_id")
        batch.drop_column("overturned_at")
        batch.drop_column("status")

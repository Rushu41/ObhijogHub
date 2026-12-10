"""Link witness-uploaded evidence to its witness invitation.

Revision ID: d4e8a2f19c3b
Revises: 6091d8d66e38
Create Date: 2026-12-10 13:20:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d4e8a2f19c3b"
down_revision: Union[str, None] = "6091d8d66e38"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("evidence") as batch_op:
        batch_op.add_column(sa.Column("witness_invite_id", sa.String(length=36), nullable=True))
        batch_op.create_index("ix_evidence_witness_invite_id", ["witness_invite_id"], unique=False)
        batch_op.create_foreign_key(
            "fk_evidence_witness_invite_id",
            "witness_invites",
            ["witness_invite_id"],
            ["id"],
        )


def downgrade() -> None:
    with op.batch_alter_table("evidence") as batch_op:
        batch_op.drop_constraint("fk_evidence_witness_invite_id", type_="foreignkey")
        batch_op.drop_index("ix_evidence_witness_invite_id")
        batch_op.drop_column("witness_invite_id")

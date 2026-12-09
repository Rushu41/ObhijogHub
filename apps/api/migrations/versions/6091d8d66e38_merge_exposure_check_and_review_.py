"""merge exposure check and review response heads

Revision ID: 6091d8d66e38
Revises: a1b2c3d4e5f6, f72ab56e018c
Create Date: 2026-12-09 19:03:18.799995
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = '6091d8d66e38'
down_revision: Union[str, None] = ('a1b2c3d4e5f6', 'f72ab56e018c')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass

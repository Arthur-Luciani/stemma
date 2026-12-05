"""setlists e setlist_items: repertórios com a ordem do show (ADR 0029)

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-05 21:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "setlists",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_setlists")),
    )
    op.create_table(
        "setlist_items",
        sa.Column("setlist_id", sa.Uuid(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name=op.f("fk_setlist_items_session_id_sessions"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["setlist_id"],
            ["setlists.id"],
            name=op.f("fk_setlist_items_setlist_id_setlists"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("setlist_id", "session_id", name=op.f("pk_setlist_items")),
    )
    op.create_index(
        op.f("ix_setlist_items_session_id"), "setlist_items", ["session_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_setlist_items_session_id"), table_name="setlist_items")
    op.drop_table("setlist_items")
    op.drop_table("setlists")

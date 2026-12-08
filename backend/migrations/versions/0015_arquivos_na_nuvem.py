"""arquivos das músicas na nuvem (ADR 0030, issue #174)

- `cloud_files`: um arquivo sincronizável por linha (original, stems, peaks e capas), com o
  estado local e remoto, o id e o MD5 do Drive e a sessão *resumable* em andamento.
  `session_id` com `ON DELETE SET NULL`: os órfãos esperam o `cloud_trash`;
- `cloud_accounts.uploads_paused_at` (Drive cheio) e o uso/limite do Drive.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-08 18:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0015"
down_revision: str | Sequence[str] | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _enum(name: str, *values: str) -> sa.Enum:
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=False, length=16)


def upgrade() -> None:
    op.create_table(
        "cloud_files",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=True),
        sa.Column(
            "kind",
            _enum("cloudfilekind", "source", "stem", "peaks", "cover", "db_backup"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=32), server_default="", nullable=False),
        sa.Column("rel_path", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=True),
        sa.Column("md5", sa.String(length=32), nullable=True),
        sa.Column(
            "local_state",
            _enum("localstate", "present", "absent"),
            server_default="present",
            nullable=False,
        ),
        sa.Column(
            "remote_state",
            _enum("remotestate", "none", "uploading", "verified", "stale", "trashed", "missing"),
            server_default="none",
            nullable=False,
        ),
        sa.Column("remote_id", sa.String(length=128), nullable=True),
        sa.Column("remote_md5", sa.String(length=32), nullable=True),
        sa.Column("upload_uri", sa.Text(), nullable=True),
        sa.Column("upload_offset", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("uploaded_at", sa.DateTime(), nullable=True),
        sa.Column("verified_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("last_error_code", sa.String(length=64), nullable=True),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name=op.f("fk_cloud_files_session_id_sessions"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cloud_files")),
        sa.UniqueConstraint("remote_id", name=op.f("uq_cloud_files_remote_id")),
        sa.UniqueConstraint(
            "session_id", "kind", "name", name=op.f("uq_cloud_files_session_id_kind_name")
        ),
    )
    with op.batch_alter_table("cloud_files") as batch_op:
        batch_op.create_index(batch_op.f("ix_cloud_files_session_id"), ["session_id"])

    with op.batch_alter_table("cloud_accounts") as batch_op:
        batch_op.add_column(sa.Column("uploads_paused_at", sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column("drive_usage_bytes", sa.BigInteger(), nullable=True))
        batch_op.add_column(sa.Column("drive_limit_bytes", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("cloud_accounts") as batch_op:
        batch_op.drop_column("drive_limit_bytes")
        batch_op.drop_column("drive_usage_bytes")
        batch_op.drop_column("uploads_paused_at")
    with op.batch_alter_table("cloud_files") as batch_op:
        batch_op.drop_index(batch_op.f("ix_cloud_files_session_id"))
    op.drop_table("cloud_files")
    # Os jobs de música na nuvem não existem no esquema antigo.
    op.execute("DELETE FROM jobs WHERE kind IN ('cloud_upload', 'cloud_trash', 'cloud_fetch')")

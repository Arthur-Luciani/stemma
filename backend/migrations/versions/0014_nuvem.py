"""nuvem: conta, ajustes e fila com prioridade e backoff (ADR 0030, issue #173)

- `jobs.session_id` passa a aceitar nulo (jobs de nuvem não têm música);
- `jobs.priority` (ordem dentro da lane), `jobs.next_attempt_at` (backoff dos erros
  transitórios) e `jobs.retries` (base do backoff, sem gastar tentativa);
- `cloud_accounts`, com a linha única `id = 1` já criada (desconectada, `install_id` novo);
- `app_settings` (chave → valor JSON).

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-08 12:00:00.000000

"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0014"
down_revision: str | Sequence[str] | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("jobs") as batch_op:
        batch_op.alter_column("session_id", existing_type=sa.Uuid(), nullable=True)
        batch_op.add_column(sa.Column("priority", sa.Integer(), server_default="0", nullable=False))
        batch_op.add_column(sa.Column("next_attempt_at", sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column("retries", sa.Integer(), server_default="0", nullable=False))

    accounts = op.create_table(
        "cloud_accounts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column(
            "provider",
            sa.Enum(
                "google_drive",
                name="cloudprovider",
                native_enum=False,
                create_constraint=False,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column(
            "state",
            sa.Enum(
                "disconnected",
                "connecting",
                "connected",
                "needs_reauth",
                "paused",
                name="cloudstate",
                native_enum=False,
                create_constraint=False,
                length=16,
            ),
            nullable=False,
        ),
        sa.Column("account_email", sa.String(length=320), nullable=True),
        sa.Column("account_name", sa.String(length=200), nullable=True),
        sa.Column("root_folder_id", sa.String(length=128), nullable=True),
        sa.Column("install_id", sa.Uuid(), nullable=False),
        sa.Column("device_code", sa.Text(), nullable=True),
        sa.Column("user_code", sa.String(length=32), nullable=True),
        sa.Column("verification_url", sa.Text(), nullable=True),
        sa.Column("code_expires_at", sa.DateTime(), nullable=True),
        sa.Column("code_interval_s", sa.Integer(), nullable=True),
        sa.Column("last_error_code", sa.String(length=64), nullable=True),
        sa.Column("last_error_message", sa.Text(), nullable=True),
        sa.Column("connected_at", sa.DateTime(), nullable=True),
        sa.Column("last_backup_at", sa.DateTime(), nullable=True),
        sa.Column("last_backup_fingerprint", sa.String(length=64), nullable=True),
        sa.Column("last_backup_name", sa.String(length=64), nullable=True),
        sa.Column("last_backup_size", sa.Integer(), nullable=True),
        sa.Column("last_reconcile_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cloud_accounts")),
    )
    op.bulk_insert(
        accounts,
        [
            {
                "id": 1,
                "provider": "google_drive",
                "state": "disconnected",
                "install_id": uuid.uuid4(),
                "updated_at": datetime.now(UTC).replace(tzinfo=None),
            }
        ],
    )

    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("key", name=op.f("pk_app_settings")),
    )


def downgrade() -> None:
    op.drop_table("app_settings")
    op.drop_table("cloud_accounts")
    # Jobs sem música não cabem no esquema antigo.
    op.execute("DELETE FROM jobs WHERE session_id IS NULL")
    with op.batch_alter_table("jobs") as batch_op:
        batch_op.drop_column("retries")
        batch_op.drop_column("next_attempt_at")
        batch_op.drop_column("priority")
        batch_op.alter_column("session_id", existing_type=sa.Uuid(), nullable=False)

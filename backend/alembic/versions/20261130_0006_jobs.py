"""Durable import jobs, execution attempts and repository lifecycle states."""

from alembic import op
import sqlalchemy as sa

revision = "20261130_0006"
down_revision = "20261129_0005"
branch_labels = None
depends_on = None

ACTIVE = sa.text("status IN ('QUEUED','RUNNING')")


def upgrade():
    op.drop_constraint("ck_repository_status", "repository_sources", type_="check")
    op.create_check_constraint("ck_repository_status", "repository_sources",
                               "status IN ('REGISTERED','PENDING','FETCHING','READY','FAILED')")
    op.create_table(
        "jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("repository_id", sa.Uuid(), sa.ForeignKey("repository_sources.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("requested_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("retry_of_id", sa.Uuid(), sa.ForeignKey("jobs.id", ondelete="SET NULL")),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="QUEUED"),
        sa.Column("stage", sa.String(16), nullable=False, server_default="QUEUED"),
        sa.Column("requested_ref", sa.String(255)),
        sa.Column("upload_id", sa.Uuid()),
        sa.Column("idempotency_key", sa.String(128)),
        sa.Column("request_hash", sa.String(64)),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False),
        sa.Column("fence", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("lease_owner", sa.String(128)),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True)),
        sa.Column("heartbeat_at", sa.DateTime(timezone=True)),
        sa.Column("cancel_requested_at", sa.DateTime(timezone=True)),
        sa.Column("error_code", sa.String(64)),
        sa.Column("error_retryable", sa.Boolean()),
        sa.Column("snapshot_id", sa.Uuid(), sa.ForeignKey("repository_snapshots.id", ondelete="SET NULL")),
        sa.Column("resolved_revision", sa.String(40)),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("kind IN ('GITHUB_IMPORT','ZIP_IMPORT')", name="ck_job_kind"),
        sa.CheckConstraint("status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')", name="ck_job_status"),
        sa.CheckConstraint("stage IN ('QUEUED','ACQUIRING','EXTRACTING','PUBLISHING','COMPLETE')",
                           name="ck_job_stage"),
        sa.CheckConstraint("(kind = 'ZIP_IMPORT' AND upload_id IS NOT NULL AND requested_ref IS NULL)"
                           " OR (kind = 'GITHUB_IMPORT' AND upload_id IS NULL)", name="ck_job_source"),
        sa.CheckConstraint("max_attempts BETWEEN 1 AND 10 AND attempt_count BETWEEN 0 AND max_attempts"
                           " AND fence >= 0", name="ck_job_attempts"),
        sa.CheckConstraint("(status = 'RUNNING' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)"
                           " OR (status <> 'RUNNING' AND lease_owner IS NULL AND lease_expires_at IS NULL)",
                           name="ck_job_lease"),
        sa.CheckConstraint("(status IN ('SUCCEEDED','FAILED','CANCELLED')) = (finished_at IS NOT NULL)",
                           name="ck_job_finished"),
        sa.CheckConstraint("idempotency_key IS NULL OR (idempotency_key ~ '^[A-Za-z0-9._:-]{1,128}$'"
                           " AND request_hash IS NOT NULL AND request_hash ~ '^[0-9a-f]{64}$')", name="ck_job_idempotency"),
        sa.CheckConstraint("error_code IS NULL OR error_code ~ '^[a-z_]{1,64}$'", name="ck_job_error"),
        sa.CheckConstraint("resolved_revision IS NULL OR resolved_revision ~ '^[0-9a-f]{40}$'",
                           name="ck_job_revision"),
    )
    op.create_index("uq_jobs_active_repository", "jobs", ["repository_id"], unique=True, postgresql_where=ACTIVE)
    op.create_index("uq_jobs_idempotency", "jobs", ["requested_by", "idempotency_key"], unique=True,
                    postgresql_where=sa.text("idempotency_key IS NOT NULL"))
    op.create_index("ix_jobs_claimable", "jobs", ["available_at", "created_at"],
                    postgresql_where=sa.text("status = 'QUEUED'"))
    op.create_index("ix_jobs_lease", "jobs", ["lease_expires_at"], postgresql_where=sa.text("status = 'RUNNING'"))
    op.create_index("ix_jobs_project_created", "jobs", ["project_id", "created_at", "id"])
    op.create_index("ix_jobs_repository_created", "jobs", ["repository_id", "created_at", "id"])
    op.create_table(
        "job_attempts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("job_id", sa.Uuid(), sa.ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("fence", sa.BigInteger(), nullable=False),
        sa.Column("worker_id", sa.String(128), nullable=False),
        sa.Column("outcome", sa.String(16), nullable=False, server_default="RUNNING"),
        sa.Column("error_code", sa.String(64)),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("outcome IN ('RUNNING','SUCCEEDED','FAILED','RETRY','CANCELLED','EXPIRED')",
                           name="ck_attempt_outcome"),
        sa.CheckConstraint("(outcome = 'RUNNING') = (finished_at IS NULL)", name="ck_attempt_finished"),
        sa.CheckConstraint("number >= 1 AND fence >= 1", name="ck_attempt_number"),
        sa.CheckConstraint("error_code IS NULL OR error_code ~ '^[a-z_]{1,64}$'", name="ck_attempt_error"),
        sa.UniqueConstraint("job_id", "number", name="uq_attempt_job_number"),
    )


def downgrade():
    op.drop_table("job_attempts")
    op.drop_table("jobs")
    # Revision 0005 only permits REGISTERED. Lifecycle states are derived from the dropped
    # jobs, so they are reset. Repositories and snapshots are preserved.
    op.execute("UPDATE repository_sources SET status = 'REGISTERED' WHERE status <> 'REGISTERED'")
    op.drop_constraint("ck_repository_status", "repository_sources", type_="check")
    op.create_check_constraint("ck_repository_status", "repository_sources", "status = 'REGISTERED'")

"""Register repository sources and immutable snapshot metadata."""

from alembic import op
import sqlalchemy as sa

revision = "20261129_0005"
down_revision = "20261128_0004"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "repository_sources",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.String(2000)),
        sa.Column("source_type", sa.String(10), nullable=False),
        sa.Column("source_url", sa.String(200)),
        sa.Column("requested_ref", sa.String(255)),
        sa.Column("status", sa.String(16), nullable=False, server_default="REGISTERED"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("name ~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,119}$' AND name = btrim(name)", name="ck_repository_name"),
        sa.CheckConstraint("(source_type = 'GITHUB' AND source_url IS NOT NULL AND source_url ~ '^https://github[.]com/[a-z0-9-]+/[a-z0-9._-]+$') OR (source_type = 'ZIP_UPLOAD' AND source_url IS NULL AND requested_ref IS NULL)", name="ck_repository_source"),
        sa.CheckConstraint("status = 'REGISTERED'", name="ck_repository_status"),
    )
    op.create_index("uq_repository_project_name", "repository_sources",
                    ["project_id", sa.text("lower(name)")], unique=True)
    op.create_index("ix_repository_project_id", "repository_sources", ["project_id", "id"])
    op.create_table(
        "repository_snapshots",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("repository_id", sa.Uuid(), sa.ForeignKey("repository_sources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_revision", sa.String(255)),
        sa.Column("content_digest", sa.String(64), nullable=False),
        sa.Column("storage_ref", sa.String(1024), nullable=False),
        sa.Column("file_count", sa.BigInteger(), nullable=False),
        sa.Column("total_size", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("content_digest ~ '^[0-9a-f]{64}$'", name="ck_snapshot_digest"),
        sa.CheckConstraint("file_count >= 0 AND total_size >= 0", name="ck_snapshot_counts"),
        sa.CheckConstraint("length(btrim(storage_ref)) > 0", name="ck_snapshot_storage"),
        sa.CheckConstraint("source_revision IS NULL OR length(btrim(source_revision)) > 0", name="ck_snapshot_revision"),
        sa.UniqueConstraint("repository_id", "content_digest", name="uq_snapshot_repository_digest"),
    )
    op.execute("""
        CREATE FUNCTION reject_snapshot_update() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'Completed snapshot metadata is immutable' USING ERRCODE = '23514';
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER immutable_snapshot BEFORE UPDATE ON repository_snapshots
        FOR EACH ROW EXECUTE FUNCTION reject_snapshot_update()
    """)


def downgrade():
    op.drop_table("repository_snapshots")
    op.execute("DROP FUNCTION reject_snapshot_update()")
    op.drop_table("repository_sources")

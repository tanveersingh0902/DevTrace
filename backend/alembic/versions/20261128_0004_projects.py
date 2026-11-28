"""Project management and memberships."""

from alembic import op
import sqlalchemy as sa

revision = "20261128_0004"
down_revision = "20261128_0003"
branch_labels = None
depends_on = None


def timestamps():
    return [sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)
            for name in ("created_at", "updated_at")]


def upgrade():
    op.create_table("projects",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.String(2000)),
        *timestamps(),
        sa.CheckConstraint("length(trim(name)) > 0", name="ck_projects_name"))
    op.create_table("project_memberships",
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT"), primary_key=True),
        sa.Column("role", sa.String(6), nullable=False),
        *timestamps(),
        sa.CheckConstraint("role IN ('OWNER','ADMIN','MEMBER','VIEWER')", name="ck_membership_role"))
    op.create_index("uq_project_owner", "project_memberships", ["project_id"], unique=True,
                    postgresql_where=sa.text("role = 'OWNER'"))
    op.create_index("ix_memberships_user_project", "project_memberships", ["user_id", "project_id"])
    # A partial unique index caps owners at one. Deferred checks allow creation,
    # transfer and cascading deletion to complete before testing the lower bound.
    op.execute("""
        CREATE FUNCTION require_project_owner() RETURNS trigger
        LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
        DECLARE project_key uuid;
        BEGIN
            IF TG_TABLE_NAME = 'projects' THEN
                project_key := NEW.id;
            ELSE
                project_key := OLD.project_id;
            END IF;
            IF EXISTS (SELECT FROM projects WHERE id = project_key)
               AND NOT EXISTS (SELECT FROM project_memberships
                               WHERE project_id = project_key AND role = 'OWNER') THEN
                RAISE EXCEPTION 'Project requires an owner' USING ERRCODE = '23514';
            END IF;
            RETURN NULL;
        END $$""")
    op.execute("""CREATE CONSTRAINT TRIGGER project_requires_owner AFTER INSERT OR UPDATE OF id ON projects
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_project_owner()""")
    op.execute("""CREATE CONSTRAINT TRIGGER retain_project_owner AFTER DELETE OR UPDATE ON project_memberships
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.role = 'OWNER')
        EXECUTE FUNCTION require_project_owner()""")
    op.add_column("audit_events", sa.Column("project_id", sa.Uuid()))
    op.create_index("ix_audit_events_project_created", "audit_events", ["project_id", "created_at"])


def downgrade():
    op.drop_index("ix_audit_events_project_created", table_name="audit_events")
    op.drop_column("audit_events", "project_id")
    op.drop_table("project_memberships")
    op.drop_table("projects")
    op.execute("DROP FUNCTION require_project_owner()")

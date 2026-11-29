"""Snapshot-scoped structural analysis and durable job inputs."""
from alembic import op
import sqlalchemy as sa

revision = "20261201_0007"
down_revision = "20261130_0006"
branch_labels = None
depends_on = None

IMPORT_SOURCE = ("(kind = 'ZIP_IMPORT' AND upload_id IS NOT NULL AND requested_ref IS NULL) "
                 "OR (kind = 'GITHUB_IMPORT' AND upload_id IS NULL)")
ACTIVE = "status IN ('QUEUED','RUNNING')"


def job_constraints(structural):
    kinds = "'GITHUB_IMPORT','ZIP_IMPORT'" + (",'STRUCTURAL'" if structural else "")
    source = IMPORT_SOURCE
    predicate = ACTIVE
    if structural:
        source += " OR (kind = 'STRUCTURAL' AND upload_id IS NULL AND requested_ref IS NULL)"
        predicate += " AND kind <> 'STRUCTURAL'"
    op.drop_constraint("ck_job_kind", "jobs")
    op.drop_constraint("ck_job_source", "jobs")
    op.drop_index("uq_jobs_active_repository", table_name="jobs")
    op.create_check_constraint("ck_job_kind", "jobs", f"kind IN ({kinds})")
    op.create_check_constraint("ck_job_source", "jobs", source)
    op.create_index("uq_jobs_active_repository", "jobs", ["repository_id"], unique=True,
                    postgresql_where=sa.text(predicate))


def upgrade():
    op.add_column("jobs", sa.Column("input_snapshot_id", sa.Uuid(),
                  sa.ForeignKey("repository_snapshots.id", ondelete="CASCADE")))
    job_constraints(True)
    op.create_check_constraint("ck_job_input", "jobs", "(kind = 'STRUCTURAL') = (input_snapshot_id IS NOT NULL)")
    op.execute("""CREATE TABLE analysis_runs (
        id uuid PRIMARY KEY REFERENCES jobs ON DELETE CASCADE, version varchar(64) NOT NULL,
        configuration jsonb NOT NULL, counts jsonb, diagnostics jsonb)""")
    op.execute("""CREATE TABLE analysis_files (
        run_id uuid REFERENCES analysis_runs ON DELETE CASCADE, path varchar(240), sha256 varchar(64) NOT NULL,
        size integer NOT NULL, language varchar(16), status varchar(16) NOT NULL, PRIMARY KEY(run_id,path),
        CONSTRAINT ck_analysis_file_size CHECK(size >= 0),
        CONSTRAINT ck_analysis_file_status CHECK(status IN ('parsed','partial','malformed','oversized','ignored','unsupported')))""")
    op.create_index("ix_analysis_files_language", "analysis_files", ["run_id", "language"])
    op.execute("""CREATE TABLE structural_entries (
        run_id uuid, path varchar(240), ordinal integer, PRIMARY KEY(run_id,path,ordinal),
        FOREIGN KEY(run_id,path) REFERENCES analysis_files ON DELETE CASCADE,
        category varchar(16) NOT NULL, kind varchar(32) NOT NULL, name varchar,
        start_byte integer NOT NULL, end_byte integer NOT NULL, start_line integer NOT NULL,
        start_column integer NOT NULL, end_line integer NOT NULL, end_column integer NOT NULL,
        stable_id varchar(64), parent_id varchar(64), qualified_name varchar, original varchar, specifier varchar,
        CONSTRAINT ck_structural_identity CHECK((category = 'symbol') = (stable_id IS NOT NULL)),
        CONSTRAINT ck_structural_span CHECK(start_byte >= 0 AND end_byte >= start_byte),
        CONSTRAINT ck_structural_category CHECK(category IN ('module','symbol','import','export','diagnostic')))""")
    op.create_index("ix_structural_category", "structural_entries", ["run_id", "category"])
    op.create_index("uq_structural_identity", "structural_entries", ["run_id", "stable_id"], unique=True)
    op.create_foreign_key("fk_structural_parent", "structural_entries", "structural_entries",
                          ["run_id", "parent_id"], ["run_id", "stable_id"], deferrable=True, initially="DEFERRED")
    op.execute("""CREATE FUNCTION protect_structural_output() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF TG_TABLE_NAME = 'analysis_runs' THEN
            IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT FROM jobs WHERE id = OLD.id) THEN RETURN OLD; END IF;
            IF OLD.counts IS NOT NULL OR (TG_OP = 'UPDATE' AND
                (NEW.id, NEW.configuration, NEW.version) IS DISTINCT FROM (OLD.id, OLD.configuration, OLD.version))
            THEN RAISE EXCEPTION 'immutable analysis run'; END IF;
        ELSE
            IF TG_OP <> 'INSERT' AND EXISTS
                (SELECT FROM analysis_runs WHERE id = OLD.run_id AND counts IS NOT NULL)
            THEN RAISE EXCEPTION 'immutable analysis output'; END IF;
            IF TG_OP <> 'DELETE' THEN
                PERFORM id FROM analysis_runs WHERE id = NEW.run_id FOR SHARE;
                IF EXISTS (SELECT FROM analysis_runs WHERE id = NEW.run_id AND counts IS NOT NULL)
                THEN RAISE EXCEPTION 'immutable analysis output'; END IF;
            END IF;
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END $$""")
    op.execute("""CREATE FUNCTION protect_analysis_input() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF TG_OP = 'UPDATE' AND OLD.kind = 'STRUCTURAL' AND
            ((OLD.status = 'SUCCEEDED' AND NEW IS DISTINCT FROM OLD) OR
            (NEW.kind, NEW.input_snapshot_id, NEW.project_id, NEW.repository_id, NEW.requested_by)
            IS DISTINCT FROM (OLD.kind, OLD.input_snapshot_id, OLD.project_id, OLD.repository_id, OLD.requested_by))
        THEN RAISE EXCEPTION 'immutable analysis job'; END IF;
        IF TG_OP = 'INSERT' AND NEW.kind = 'STRUCTURAL' AND NOT EXISTS (
            SELECT FROM repository_snapshots s JOIN repository_sources r ON r.id = s.repository_id
            WHERE s.id = NEW.input_snapshot_id AND r.id = NEW.repository_id AND r.project_id = NEW.project_id)
        THEN RAISE EXCEPTION 'invalid analysis scope'; END IF;
        RETURN NEW;
    END $$""")
    op.execute("CREATE TRIGGER protect_analysis_job BEFORE INSERT OR UPDATE ON jobs "
               "FOR EACH ROW EXECUTE FUNCTION protect_analysis_input()")
    for table in ("analysis_runs", "analysis_files", "structural_entries"):
        events = "UPDATE OR DELETE" if table == "analysis_runs" else "INSERT OR UPDATE OR DELETE"
        op.execute(f"CREATE TRIGGER protect_output BEFORE {events} ON {table} FOR EACH ROW "
                   "EXECUTE FUNCTION protect_structural_output()")


def downgrade():
    # An installation with structural jobs cannot represent them at revision 0006.
    # Refuse transactionally rather than silently deleting work.
    job_constraints(False)
    op.execute("DROP TRIGGER protect_analysis_job ON jobs")
    op.execute("DROP FUNCTION protect_analysis_input()")
    for table in ("structural_entries", "analysis_files", "analysis_runs"):
        op.drop_table(table)
    op.execute("DROP FUNCTION protect_structural_output()")
    op.drop_constraint("ck_job_input", "jobs")
    op.drop_column("jobs", "input_snapshot_id")

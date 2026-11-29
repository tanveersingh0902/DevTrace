"""Immutable static execution flow results."""
from alembic import op

revision = "20261203_0009"
down_revision = "20261202_0008"
branch_labels = None
depends_on = None


def job_constraints(flow):
    derived = "'DEPENDENCY_GRAPH','EXECUTION_FLOW'" if flow else "'DEPENDENCY_GRAPH'"
    for name in ("ck_job_kind", "ck_job_input", "ck_job_source"):
        op.drop_constraint(name, "jobs")
    op.create_check_constraint("ck_job_kind", "jobs", f"kind IN ('ZIP_IMPORT','GITHUB_IMPORT','STRUCTURAL',{derived})")
    op.create_check_constraint("ck_job_input", "jobs", f"""
        (kind IN ({derived}) AND input_snapshot_id IS NOT NULL AND source_run_id IS NOT NULL)
        OR (kind='STRUCTURAL' AND input_snapshot_id IS NOT NULL AND source_run_id IS NULL)
        OR (kind IN ('ZIP_IMPORT','GITHUB_IMPORT') AND input_snapshot_id IS NULL AND source_run_id IS NULL)""")
    op.create_check_constraint("ck_job_source", "jobs", f"""
        (kind IN ('STRUCTURAL',{derived}) AND upload_id IS NULL AND requested_ref IS NULL)
        OR (kind='ZIP_IMPORT' AND upload_id IS NOT NULL AND requested_ref IS NULL)
        OR (kind='GITHUB_IMPORT' AND upload_id IS NULL)""")
    op.drop_index("uq_jobs_active_repository", table_name="jobs")
    op.execute("CREATE UNIQUE INDEX uq_jobs_active_repository ON jobs(repository_id) WHERE status IN "
               "('QUEUED','RUNNING') AND kind IN ('GITHUB_IMPORT','ZIP_IMPORT')")


def upgrade():
    job_constraints(True)
    for name, predicate in (("active", "IN ('QUEUED','RUNNING')"), ("succeeded", "= 'SUCCEEDED'")):
        op.execute(f"CREATE UNIQUE INDEX uq_jobs_{name}_flow_run ON jobs(source_run_id) "
                   f"WHERE kind = 'EXECUTION_FLOW' AND status {predicate}")
    op.execute("""CREATE TABLE execution_flows (
        id uuid PRIMARY KEY REFERENCES jobs ON DELETE CASCADE,
        analysis_run_id uuid NOT NULL REFERENCES analysis_runs ON DELETE CASCADE,
        version varchar(64) NOT NULL, configuration jsonb NOT NULL, summary jsonb)""")
    op.execute("CREATE INDEX ix_execution_flows_analysis_run_id ON execution_flows(analysis_run_id)")
    op.execute("""CREATE TABLE flow_nodes (
        flow_id uuid REFERENCES execution_flows ON DELETE CASCADE, id varchar(64),
        kind varchar(16) NOT NULL, entry boolean NOT NULL, detail jsonb NOT NULL, PRIMARY KEY(flow_id,id))""")
    op.execute("""CREATE TABLE flow_edges (
        flow_id uuid, id varchar(64), source varchar(64) NOT NULL, target varchar(64),
        kind varchar(16) NOT NULL, detail jsonb NOT NULL, PRIMARY KEY(flow_id,id),
        FOREIGN KEY(flow_id,source) REFERENCES flow_nodes ON DELETE CASCADE,
        FOREIGN KEY(flow_id,target) REFERENCES flow_nodes ON DELETE CASCADE)""")
    for name, column in (("in", "target"), ("out", "source")):
        op.execute(f"CREATE INDEX ix_flow_edges_{name} ON flow_edges(flow_id,{column},id)")
    op.execute("""CREATE FUNCTION protect_flow_input() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='UPDATE' AND OLD.kind='EXECUTION_FLOW' AND
        ((OLD.status='SUCCEEDED' AND OLD IS DISTINCT FROM NEW) OR
        (OLD.kind,OLD.input_snapshot_id,OLD.source_run_id,OLD.project_id,OLD.repository_id,OLD.requested_by)
        IS DISTINCT FROM
        (NEW.kind,NEW.input_snapshot_id,NEW.source_run_id,NEW.project_id,NEW.repository_id,NEW.requested_by))
        THEN RAISE EXCEPTION 'immutable flow job'; END IF;
      IF NEW.kind='EXECUTION_FLOW' AND NOT EXISTS (SELECT FROM jobs j JOIN analysis_runs a ON j.id=a.id
        WHERE j.id=NEW.source_run_id AND j.status='SUCCEEDED' AND a.counts IS NOT NULL
        AND j.project_id=NEW.project_id AND j.repository_id=NEW.repository_id
        AND j.input_snapshot_id=NEW.input_snapshot_id)
        THEN RAISE EXCEPTION 'invalid flow input'; END IF;
      RETURN NEW;
    END $$""")
    op.execute("CREATE TRIGGER protect_flow_job BEFORE INSERT OR UPDATE ON jobs "
               "FOR EACH ROW EXECUTE FUNCTION protect_flow_input()")
    op.execute("""CREATE FUNCTION protect_flow_rows() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_TABLE_NAME='execution_flows' THEN
        IF TG_OP='DELETE' AND (NOT EXISTS (SELECT FROM jobs WHERE id=OLD.id)
          OR NOT EXISTS (SELECT FROM analysis_runs WHERE id=OLD.analysis_run_id)) THEN RETURN OLD; END IF;
        IF TG_OP<>'DELETE' AND NEW.summary IS NOT NULL AND NOT EXISTS (
          SELECT FROM jobs WHERE id=NEW.id AND status='SUCCEEDED') THEN RAISE EXCEPTION 'incomplete flow job'; END IF;
        IF TG_OP='INSERT' AND NOT EXISTS (SELECT FROM jobs WHERE id=NEW.id AND
          kind='EXECUTION_FLOW' AND source_run_id=NEW.analysis_run_id) THEN RAISE EXCEPTION 'invalid flow scope'; END IF;
        IF TG_OP<>'INSERT' AND (OLD.summary IS NOT NULL OR (TG_OP='UPDATE' AND
          (NEW.id,NEW.analysis_run_id,NEW.version,NEW.configuration) IS DISTINCT FROM
          (OLD.id,OLD.analysis_run_id,OLD.version,OLD.configuration))) THEN RAISE EXCEPTION 'immutable flow'; END IF;
      ELSE
        IF TG_OP<>'INSERT' AND EXISTS(SELECT FROM execution_flows WHERE id=OLD.flow_id AND summary IS NOT NULL)
          THEN RAISE EXCEPTION 'immutable flow row'; END IF;
        IF TG_OP<>'DELETE' THEN
          PERFORM id FROM execution_flows WHERE id=NEW.flow_id FOR SHARE;
          IF EXISTS(SELECT FROM execution_flows WHERE id=NEW.flow_id AND summary IS NOT NULL)
            THEN RAISE EXCEPTION 'immutable flow row'; END IF;
        END IF;
      END IF;
      IF TG_OP='DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END $$""")
    for table in ("execution_flows", "flow_nodes", "flow_edges"):
        op.execute(f"CREATE TRIGGER protect_flow BEFORE INSERT OR UPDATE OR DELETE ON {table} "
                   "FOR EACH ROW EXECUTE FUNCTION protect_flow_rows()")


def downgrade():
    # Refuse to discard previously submitted flow jobs.
    op.execute("""DO $$ BEGIN IF EXISTS (SELECT FROM jobs WHERE kind='EXECUTION_FLOW')
               THEN RAISE EXCEPTION 'flow jobs exist'; END IF; END $$""")
    for table in ("flow_edges", "flow_nodes", "execution_flows"):
        op.drop_table(table)
    op.execute("DROP FUNCTION protect_flow_rows()")
    op.execute("DROP TRIGGER protect_flow_job ON jobs")
    op.execute("DROP FUNCTION protect_flow_input()")
    for name in ("active", "succeeded"):
        op.drop_index(f"uq_jobs_{name}_flow_run", table_name="jobs")
    job_constraints(False)
    op.drop_index("uq_jobs_active_repository", table_name="jobs")
    op.execute("CREATE UNIQUE INDEX uq_jobs_active_repository ON jobs(repository_id) WHERE status IN "
               "('QUEUED','RUNNING') AND kind NOT IN ('STRUCTURAL','DEPENDENCY_GRAPH')")

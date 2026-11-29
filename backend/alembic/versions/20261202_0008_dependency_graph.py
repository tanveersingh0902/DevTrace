"""Dependency graph Alembic migration — revision 20261202_0008.

Extends jobs with DEPENDENCY_GRAPH kind and source_run_id, and creates
dependency_graphs, graph_nodes and graph_edges tables with immutability triggers.
Preserves all existing Phase 1-4 tables and records.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261202_0008"
down_revision = "20261201_0007"
branch_labels = None
depends_on = None


def _update_job_constraints(include_graph: bool) -> None:
    kinds = "'GITHUB_IMPORT','ZIP_IMPORT','STRUCTURAL'" + (",'DEPENDENCY_GRAPH'" if include_graph else "")
    source = (
        "(kind = 'ZIP_IMPORT' AND upload_id IS NOT NULL AND requested_ref IS NULL)"
        " OR (kind = 'GITHUB_IMPORT' AND upload_id IS NULL)"
        " OR (kind = 'STRUCTURAL' AND upload_id IS NULL AND requested_ref IS NULL)"
    )
    if include_graph:
        source += " OR (kind = 'DEPENDENCY_GRAPH' AND upload_id IS NULL AND requested_ref IS NULL)"
        job_input = (
            "(kind = 'STRUCTURAL' AND input_snapshot_id IS NOT NULL AND source_run_id IS NULL)"
            " OR (kind = 'DEPENDENCY_GRAPH' AND input_snapshot_id IS NOT NULL AND source_run_id IS NOT NULL)"
            " OR (kind IN ('GITHUB_IMPORT','ZIP_IMPORT') AND input_snapshot_id IS NULL AND source_run_id IS NULL)"
        )
        active_pred = "status IN ('QUEUED','RUNNING') AND kind NOT IN ('STRUCTURAL','DEPENDENCY_GRAPH')"
    else:
        job_input = "(kind = 'STRUCTURAL') = (input_snapshot_id IS NOT NULL)"
        active_pred = "status IN ('QUEUED','RUNNING') AND kind <> 'STRUCTURAL'"

    op.drop_constraint("ck_job_kind", "jobs")
    op.drop_constraint("ck_job_source", "jobs")
    op.drop_constraint("ck_job_input", "jobs")
    op.drop_index("uq_jobs_active_repository", table_name="jobs")

    op.create_check_constraint("ck_job_kind", "jobs", f"kind IN ({kinds})")
    op.create_check_constraint("ck_job_source", "jobs", source)
    op.create_check_constraint("ck_job_input", "jobs", job_input)
    op.create_index(
        "uq_jobs_active_repository",
        "jobs",
        ["repository_id"],
        unique=True,
        postgresql_where=sa.text(active_pred),
    )


def upgrade():
    # Widen jobs.kind length cleanly from varchar(16) to varchar(24) for DEPENDENCY_GRAPH
    op.alter_column(
        "jobs",
        "kind",
        existing_type=sa.String(length=16),
        type_=sa.String(length=24),
        existing_nullable=False,
    )
    op.add_column(
        "jobs",
        sa.Column("source_run_id", sa.Uuid(), sa.ForeignKey("jobs.id", ondelete="CASCADE")),
    )
    _update_job_constraints(True)

    op.create_index(
        "uq_jobs_active_graph_run",
        "jobs",
        ["source_run_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('QUEUED','RUNNING') AND kind = 'DEPENDENCY_GRAPH'"),
    )
    op.create_index(
        "uq_jobs_succeeded_graph_run",
        "jobs",
        ["source_run_id"],
        unique=True,
        postgresql_where=sa.text("status = 'SUCCEEDED' AND kind = 'DEPENDENCY_GRAPH'"),
    )

    op.execute("""CREATE TABLE dependency_graphs (
        id uuid PRIMARY KEY REFERENCES jobs ON DELETE CASCADE,
        analysis_run_id uuid NOT NULL REFERENCES analysis_runs ON DELETE CASCADE,
        version varchar(64) NOT NULL,
        configuration jsonb NOT NULL,
        node_count integer NOT NULL DEFAULT 0,
        edge_count integer NOT NULL DEFAULT 0,
        file_count integer NOT NULL DEFAULT 0,
        module_count integer NOT NULL DEFAULT 0,
        symbol_count integer NOT NULL DEFAULT 0,
        external_count integer NOT NULL DEFAULT 0,
        unresolved_count integer NOT NULL DEFAULT 0,
        truncated boolean NOT NULL DEFAULT false,
        metrics jsonb,
        diagnostics jsonb,
        CONSTRAINT ck_graph_node_count CHECK(node_count >= 0),
        CONSTRAINT ck_graph_edge_count CHECK(edge_count >= 0),
        CONSTRAINT ck_graph_file_count CHECK(file_count >= 0),
        CONSTRAINT ck_graph_module_count CHECK(module_count >= 0),
        CONSTRAINT ck_graph_symbol_count CHECK(symbol_count >= 0),
        CONSTRAINT ck_graph_external_count CHECK(external_count >= 0),
        CONSTRAINT ck_graph_unresolved_count CHECK(unresolved_count >= 0),
        CONSTRAINT ck_graph_version CHECK(version ~ '^[a-z0-9._-]{1,64}$'))""")
    op.create_index("ix_dependency_graphs_run", "dependency_graphs", ["analysis_run_id"])
    op.create_index(
        "uq_dependency_graph_published",
        "dependency_graphs",
        ["analysis_run_id"],
        unique=True,
        postgresql_where=sa.text("metrics IS NOT NULL"),
    )

    op.execute("""CREATE TABLE graph_nodes (
        graph_id uuid NOT NULL REFERENCES dependency_graphs ON DELETE CASCADE,
        stable_id varchar(64) NOT NULL,
        kind varchar(16) NOT NULL,
        path varchar(240) NOT NULL,
        label text NOT NULL,
        name text,
        qualified_name text,
        symbol_kind varchar(32),
        language varchar(16),
        fan_in integer NOT NULL DEFAULT 0,
        fan_out integer NOT NULL DEFAULT 0,
        metadata jsonb,
        PRIMARY KEY (graph_id, stable_id),
        CONSTRAINT ck_gnode_kind CHECK(kind IN ('file','module','symbol','external','unresolved')),
        CONSTRAINT ck_gnode_degrees CHECK(fan_in >= 0 AND fan_out >= 0))""")
    op.create_index("ix_graph_nodes_kind", "graph_nodes", ["graph_id", "kind"])
    op.create_index("ix_graph_nodes_path", "graph_nodes", ["graph_id", "path"])

    op.execute("""CREATE TABLE graph_edges (
        graph_id uuid NOT NULL REFERENCES dependency_graphs ON DELETE CASCADE,
        stable_id varchar(64) NOT NULL,
        source_id varchar(64) NOT NULL,
        target_id varchar(64) NOT NULL,
        kind varchar(16) NOT NULL,
        import_kind varchar(16),
        imported_name text,
        local_name text,
        original_name text,
        specifier text,
        resolution varchar(16),
        confidence varchar(8) NOT NULL,
        is_type_only boolean NOT NULL DEFAULT false,
        evidence text,
        source_line integer,
        source_column integer,
        end_line integer,
        end_column integer,
        metadata jsonb,
        PRIMARY KEY (graph_id, stable_id),
        CONSTRAINT fk_gedge_source FOREIGN KEY (graph_id, source_id)
            REFERENCES graph_nodes (graph_id, stable_id) ON DELETE CASCADE,
        CONSTRAINT fk_gedge_target FOREIGN KEY (graph_id, target_id)
            REFERENCES graph_nodes (graph_id, stable_id) ON DELETE CASCADE,
        CONSTRAINT ck_gedge_kind CHECK(kind IN ('import','export','re_export','containment','dependency')),
        CONSTRAINT ck_gedge_confidence CHECK(confidence IN ('high','medium','low','none')),
        CONSTRAINT ck_gedge_resolution CHECK(resolution IS NULL OR resolution IN ('resolved','external','unresolved','ambiguous')))""")
    op.create_index("ix_graph_edges_source", "graph_edges", ["graph_id", "source_id"])
    op.create_index("ix_graph_edges_target", "graph_edges", ["graph_id", "target_id"])
    op.create_index("ix_graph_edges_kind", "graph_edges", ["graph_id", "kind"])

    # Protect DEPENDENCY_GRAPH job inputs and completed job immutability
    op.execute("""CREATE FUNCTION protect_graph_input() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF TG_OP = 'UPDATE' AND OLD.kind = 'DEPENDENCY_GRAPH' AND
            ((OLD.status = 'SUCCEEDED' AND NEW IS DISTINCT FROM OLD) OR
            (NEW.kind, NEW.input_snapshot_id, NEW.source_run_id, NEW.project_id, NEW.repository_id, NEW.requested_by)
            IS DISTINCT FROM (OLD.kind, OLD.input_snapshot_id, OLD.source_run_id, OLD.project_id, OLD.repository_id, OLD.requested_by))
        THEN RAISE EXCEPTION 'immutable graph job'; END IF;
        IF TG_OP = 'INSERT' AND NEW.kind = 'DEPENDENCY_GRAPH' AND NOT EXISTS (
            SELECT FROM jobs j JOIN analysis_runs a ON a.id = j.id
            WHERE j.id = NEW.source_run_id
              AND j.kind = 'STRUCTURAL'
              AND j.status = 'SUCCEEDED'
              AND j.project_id = NEW.project_id
              AND j.repository_id = NEW.repository_id
              AND j.input_snapshot_id = NEW.input_snapshot_id
              AND a.counts IS NOT NULL)
        THEN RAISE EXCEPTION 'invalid graph job scope'; END IF;
        RETURN NEW;
    END $$""")
    op.execute("CREATE TRIGGER protect_graph_job BEFORE INSERT OR UPDATE ON jobs "
               "FOR EACH ROW EXECUTE FUNCTION protect_graph_input()")

    # Immutability protection: once metrics is set on dependency_graphs, header, nodes and edges are sealed
    op.execute("""CREATE FUNCTION protect_graph_output() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF TG_TABLE_NAME = 'dependency_graphs' THEN
            IF TG_OP = 'DELETE' AND (
                NOT EXISTS (SELECT FROM jobs WHERE id = OLD.id)
                OR NOT EXISTS (SELECT FROM analysis_runs WHERE id = OLD.analysis_run_id)
            ) THEN RETURN OLD; END IF;
            IF OLD.metrics IS NOT NULL OR (TG_OP = 'UPDATE' AND
                (NEW.id, NEW.analysis_run_id, NEW.version, NEW.configuration)
                IS DISTINCT FROM (OLD.id, OLD.analysis_run_id, OLD.version, OLD.configuration))
            THEN RAISE EXCEPTION 'immutable dependency graph'; END IF;
        ELSE
            IF TG_OP <> 'INSERT' AND EXISTS
                (SELECT FROM dependency_graphs WHERE id = OLD.graph_id AND metrics IS NOT NULL)
            THEN RAISE EXCEPTION 'immutable graph output'; END IF;
            IF TG_OP <> 'DELETE' THEN
                PERFORM id FROM dependency_graphs WHERE id = NEW.graph_id FOR SHARE;
                IF EXISTS (SELECT FROM dependency_graphs WHERE id = NEW.graph_id AND metrics IS NOT NULL)
                THEN RAISE EXCEPTION 'immutable graph output'; END IF;
            END IF;
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END $$""")

    for table in ("dependency_graphs", "graph_nodes", "graph_edges"):
        events = "UPDATE OR DELETE" if table == "dependency_graphs" else "INSERT OR UPDATE OR DELETE"
        op.execute(f"CREATE TRIGGER protect_graph BEFORE {events} ON {table} FOR EACH ROW "
                   "EXECUTE FUNCTION protect_graph_output()")


def downgrade():
    for table in ("graph_edges", "graph_nodes", "dependency_graphs"):
        op.execute(f"DROP TRIGGER IF EXISTS protect_graph ON {table}")
        op.drop_table(table)
    op.execute("DROP FUNCTION IF EXISTS protect_graph_output()")
    op.execute("DROP TRIGGER IF EXISTS protect_graph_job ON jobs")
    op.execute("DROP FUNCTION IF EXISTS protect_graph_input()")
    op.drop_index("uq_jobs_succeeded_graph_run", table_name="jobs")
    op.drop_index("uq_jobs_active_graph_run", table_name="jobs")
    _update_job_constraints(False)
    op.drop_column("jobs", "source_run_id")
    op.alter_column(
        "jobs",
        "kind",
        existing_type=sa.String(length=24),
        type_=sa.String(length=16),
        existing_nullable=False,
    )

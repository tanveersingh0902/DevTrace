"""Statement-level seal guards for bulk analysis output (Phase 9.3).

The Phase 4/5/7 row triggers took a FOR SHARE lock on the parent result and re-queried it
for every inserted row (~0.6 ms/row; 25 s for a 2,000-file graph). INSERT checks now run once
per statement over the transition table: lock each distinct parent FOR SHARE, then reject the
statement if any parent is sealed. A seal that commits while the insert runs is still observed,
because the lock waits for it and the following check reads the committed state. UPDATE and
DELETE keep the original row-level triggers unchanged.
"""
from alembic import op

revision = "20261205_0011"
down_revision = "20261204_0010"
branch_labels = None
depends_on = None

# (child table, row trigger, row function, parent table, parent key, child key, sealed column, message)
GUARDS = (
    ("analysis_files", "protect_output", "protect_structural_output", "analysis_runs", "run_id", "counts",
     "immutable analysis output"),
    ("structural_entries", "protect_output", "protect_structural_output", "analysis_runs", "run_id", "counts",
     "immutable analysis output"),
    ("graph_nodes", "protect_graph", "protect_graph_output", "dependency_graphs", "graph_id", "metrics",
     "immutable graph output"),
    ("graph_edges", "protect_graph", "protect_graph_output", "dependency_graphs", "graph_id", "metrics",
     "immutable graph output"),
    ("flow_nodes", "protect_flow", "protect_flow_rows", "execution_flows", "flow_id", "summary",
     "immutable flow output"),
    ("flow_edges", "protect_flow", "protect_flow_rows", "execution_flows", "flow_id", "summary",
     "immutable flow output"),
)


def upgrade():
    for table, trigger, function, parent, key, sealed, message in GUARDS:
        guard = f"guard_{table}_insert"
        op.execute(f"""CREATE FUNCTION {guard}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM 1 FROM {parent} WHERE id IN (SELECT DISTINCT {key} FROM inserted) ORDER BY id FOR SHARE;
            IF EXISTS (SELECT FROM {parent} WHERE id IN (SELECT DISTINCT {key} FROM inserted) AND {sealed} IS NOT NULL)
            THEN RAISE EXCEPTION '{message}'; END IF;
            RETURN NULL;
        END $$""")
        op.execute(f"DROP TRIGGER {trigger} ON {table}")
        op.execute(f"CREATE TRIGGER {trigger} BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW "
                   f"EXECUTE FUNCTION {function}()")
        op.execute(f"CREATE TRIGGER {trigger}_insert AFTER INSERT ON {table} REFERENCING NEW TABLE AS inserted "
                   f"FOR EACH STATEMENT EXECUTE FUNCTION {guard}()")


def downgrade():
    for table, trigger, function, *_ in GUARDS:
        op.execute(f"DROP TRIGGER {trigger}_insert ON {table}")
        op.execute(f"DROP FUNCTION guard_{table}_insert()")
        op.execute(f"DROP TRIGGER {trigger} ON {table}")
        op.execute(f"CREATE TRIGGER {trigger} BEFORE INSERT OR UPDATE OR DELETE ON {table} FOR EACH ROW "
                   f"EXECUTE FUNCTION {function}()")

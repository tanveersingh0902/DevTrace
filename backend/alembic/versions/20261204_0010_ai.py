"""Private, snapshot-scoped conversations and durable bounded generation."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "20261204_0010"
down_revision = "20261203_0009"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("ai_conversations",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("project_id", UUID, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("run_id", UUID, sa.ForeignKey("analysis_runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("creator_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index("ix_ai_conversation_scope", "ai_conversations", ["project_id", "creator_id", "run_id", "created_at"])
    op.create_table("ai_messages",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("conversation_id", UUID, sa.ForeignKey("ai_conversations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("session_id", UUID, sa.ForeignKey("refresh_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("request_key", UUID, nullable=False),
        sa.Column("question", sa.String(4000), nullable=False),
        sa.Column("selection", JSONB, nullable=False), sa.Column("mode", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="queued"),
        sa.Column("answer", JSONB), sa.Column("error_code", sa.String(64)),
        sa.Column("provider", sa.String(16), nullable=False), sa.Column("model", sa.String(120), nullable=False),
        sa.Column("reserved_tokens", sa.Integer, nullable=False),
        sa.Column("input_tokens", sa.Integer), sa.Column("output_tokens", sa.Integer),
        sa.Column("fence", UUID), sa.Column("deadline", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("conversation_id", "request_key", name="uq_ai_request"),
        sa.CheckConstraint("status IN ('queued','running','completed','failed','cancelled')", name="ck_ai_status"),
        sa.CheckConstraint("mode IN ('explain','architecture','flow','impact')", name="ck_ai_mode"),
        sa.CheckConstraint("reserved_tokens > 0 AND (input_tokens IS NULL OR input_tokens >= 0) AND (output_tokens IS NULL OR output_tokens >= 0)", name="ck_ai_usage"),
        sa.CheckConstraint("(status='completed') = (answer IS NOT NULL)", name="ck_ai_answer"),
        sa.CheckConstraint("(status IN ('completed','failed','cancelled')) = (finished_at IS NOT NULL)", name="ck_ai_finished"))
    op.create_index("ix_ai_message_history", "ai_messages", ["conversation_id", "created_at", "id"])
    op.create_index("ix_ai_message_queue", "ai_messages", ["status", "created_at"])
    op.create_index("uq_ai_active_conversation", "ai_messages", ["conversation_id"], unique=True,
                    postgresql_where=sa.text("status IN ('queued','running')"))
    op.execute("""CREATE FUNCTION protect_ai_scope() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='UPDATE' AND (OLD.project_id,OLD.run_id,OLD.creator_id) IS DISTINCT FROM
        (NEW.project_id,NEW.run_id,NEW.creator_id) THEN RAISE EXCEPTION 'immutable AI scope'; END IF;
      IF NOT EXISTS (SELECT FROM jobs j WHERE j.id=NEW.run_id AND j.project_id=NEW.project_id
        AND j.status='SUCCEEDED' AND j.kind='STRUCTURAL') THEN RAISE EXCEPTION 'invalid AI scope'; END IF;
      RETURN NEW;
    END $$""")
    op.execute("CREATE TRIGGER ai_scope BEFORE INSERT OR UPDATE ON ai_conversations FOR EACH ROW EXECUTE FUNCTION protect_ai_scope()")
    op.execute("""CREATE FUNCTION protect_ai_message() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='UPDATE' AND ((OLD.conversation_id,OLD.session_id,OLD.question,OLD.selection,OLD.mode,
        OLD.request_key,OLD.reserved_tokens,OLD.provider,OLD.model) IS DISTINCT FROM
        (NEW.conversation_id,NEW.session_id,NEW.question,NEW.selection,NEW.mode,
        NEW.request_key,NEW.reserved_tokens,NEW.provider,NEW.model)
        OR (OLD.status IN ('completed','failed','cancelled') AND OLD IS DISTINCT FROM NEW))
        THEN RAISE EXCEPTION 'immutable AI message'; END IF;
      IF NOT EXISTS (SELECT FROM ai_conversations c JOIN refresh_sessions s ON s.user_id=c.creator_id
        WHERE c.id=NEW.conversation_id AND s.id=NEW.session_id) THEN RAISE EXCEPTION 'invalid AI author'; END IF;
      RETURN NEW;
    END $$""")
    op.execute("CREATE TRIGGER ai_message_guard BEFORE INSERT OR UPDATE ON ai_messages FOR EACH ROW EXECUTE FUNCTION protect_ai_message()")


def downgrade():
    op.drop_table("ai_messages")
    op.drop_table("ai_conversations")
    op.execute("DROP FUNCTION protect_ai_message()")
    op.execute("DROP FUNCTION protect_ai_scope()")

"""Import domain models so Alembic sees their metadata."""

from app.models.analysis import AnalysisRun, AnalysisFile, StructuralEntry
from app.models.ai import AIConversation, AIMessage
from app.models.audit_event import AuditEvent
from app.models.auth_rate_limit import AuthRateLimit
from app.models.base import Base
from app.models.flow import ExecutionFlow, FlowEdge, FlowNode
from app.models.graph import DependencyGraph, GraphNode, GraphEdge
from app.models.job import Job, JobAttempt
from app.models.project import Project, Membership
from app.models.refresh_session import RefreshSession, RefreshToken
from app.models.repository import Repository, RepositorySnapshot
from app.models.user import User

__all__ = ["ExecutionFlow", "FlowNode", "FlowEdge", "AuditEvent", "AuthRateLimit", "Base", "DependencyGraph", "GraphNode", "GraphEdge",
           "Job", "JobAttempt", "Membership", "Project", "RefreshSession",
           "RefreshToken", "Repository", "RepositorySnapshot", "User"]

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from app.api.v1.jobs import Key, Service
from app.core.errors import ApplicationError
from app.models import FlowEdge, FlowNode, Job
from app.models.project import Role
from app.services import flows
from app.services.graph import submit_graph_job

router = APIRouter(prefix="/projects/{project_id}/analysis-runs/{run_id}/flow", tags=["execution flow"])


@router.post("")
def generate(project_id: UUID, run_id: UUID, service: Service, key: Key, response: Response):
    job, created = submit_graph_job(service, project_id, run_id, key, flow=True)
    response.status_code = 202 if created else 200
    return flows.status(service.db, job)


@router.get("/status")
def status(project_id: UUID, run_id: UUID, service: Service, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return flows.status(service.db, flows.latest(service, project_id, run_id))


@router.post("/cancel")
def cancel(project_id: UUID, run_id: UUID, service: Service, response: Response):
    job = flows.latest(service, project_id, run_id, Role.MEMBER)
    if job is None:
        raise ApplicationError(404, "flow_not_found", "Flow job not found.")
    _, finished = service.cancel(project_id, job.id, flow_only=True)
    response.status_code = 200 if finished else 202
    return flows.status(service.db, job)


@router.post("/retry")
def retry(project_id: UUID, run_id: UUID, service: Service, key: Key, response: Response):
    previous = flows.latest(service, project_id, run_id, Role.MEMBER)
    if key and previous is not None:
        replay = service.db.scalar(select(Job).where(Job.source_run_id == run_id, Job.kind == "EXECUTION_FLOW",
            Job.requested_by == service.projects.actor_id, Job.idempotency_key == key, Job.retry_of_id.isnot(None)))
        if replay is not None:
            response.status_code = 200
            return flows.status(service.db, replay)
    if previous is None or previous.status not in {"FAILED", "CANCELLED"}:
        raise ApplicationError(409, "job_not_retryable", "Only failed or cancelled flow jobs can be retried.")
    job, created = submit_graph_job(service, project_id, run_id, key, previous=previous, flow=True)
    response.status_code = 202 if created else 200
    return flows.status(service.db, job)


@router.get("/summary")
def summary(project_id: UUID, run_id: UUID, service: Service):
    flow = flows.published(service, project_id, run_id)
    return dict(run_id=run_id, flow_id=flow.id, version=flow.version, **flow.summary)


@router.get("")
@router.get("/traversal")
def projection(project_id: UUID, run_id: UUID, service: Service, center_node_id: str | None = None,
               direction: Literal["out", "in", "both"] = "out", depth: int = Query(1, ge=1, le=10),
               max_nodes: int = Query(200, ge=1, le=500), max_edges: int = Query(500, ge=1, le=2000),
               kind: Literal["route", "call"] | None = None,
               resolution: Literal["resolved", "unresolved", "dynamic", "ambiguous"] | None = None):
    flow = flows.published(service, project_id, run_id)
    return flows.project(service.db, flow, center_node_id, direction, depth, max_nodes, max_edges, kind, resolution)


@router.get("/nodes/{node_id}/{side}")
def calls(project_id: UUID, run_id: UUID, node_id: str, side: Literal["callers", "callees"], service: Service,
          max_nodes: int = Query(100, ge=1, le=500), max_edges: int = Query(200, ge=1, le=2000)):
    flow = flows.published(service, project_id, run_id)
    return flows.project(service.db, flow, node_id, "in" if side == "callers" else "out", 1, max_nodes, max_edges, "call")


@router.get("/relationships/{edge_id}")
def relationship(project_id: UUID, run_id: UUID, edge_id: str, service: Service):
    flow = flows.published(service, project_id, run_id)
    row = service.db.get(FlowEdge, (flow.id, edge_id))
    if row is None:
        raise ApplicationError(404, "flow_edge_not_found", "Flow relationship not found.")
    return row.detail


@router.get("/{collection}")
def entries(project_id: UUID, run_id: UUID, collection: Literal["entry-points", "routes"], service: Service,
            limit: int = Query(50, ge=1, le=100), cursor: str = ""):
    flow = flows.published(service, project_id, run_id)
    stmt = select(FlowNode).where(FlowNode.flow_id == flow.id, FlowNode.id > cursor,
                                 FlowNode.kind == "route" if collection == "routes" else FlowNode.entry.is_(True))
    rows = service.db.scalars(stmt.order_by(FlowNode.id).limit(limit + 1)).all()
    return dict(items=[r.detail for r in rows[:limit]], truncated=len(rows) > limit,
                next_cursor=rows[limit-1].id if len(rows) > limit else None)

from sqlalchemy import or_, select

from app.core.errors import ApplicationError
from app.models import ExecutionFlow, FlowEdge, FlowNode, Job
from app.models.job import JobKind
from app.models.project import Role
from app.services.graph import require_completed_run


def latest(service, project_id, run_id, role=Role.VIEWER):
    require_completed_run(service, project_id, run_id, minimum=role, write=role == Role.MEMBER)
    return service.db.scalar(select(Job).where(Job.kind == JobKind.EXECUTION_FLOW,
        Job.source_run_id == run_id, Job.project_id == project_id).order_by(Job.created_at.desc(), Job.id.desc()).limit(1))


def status(db, job):
    if job is None:
        return {"status": "not_started"}
    flow = db.get(ExecutionFlow, job.id)
    return dict(job_id=job.id, run_id=job.source_run_id, version=flow.version, configuration=flow.configuration, stage=job.stage,
                status="completed" if job.status == "SUCCEEDED" else job.status.lower(), error_code=job.error_code)


def published(service, project_id, run_id):
    job = latest(service, project_id, run_id)
    if job is None:
        raise ApplicationError(404, "flow_not_found", "Execution flow has not been generated.")
    if job.status != "SUCCEEDED":
        raise ApplicationError(409, "flow_not_complete", "Execution flow generation is incomplete.")
    return service.db.get(ExecutionFlow, job.id)


def project(db, flow, center, direction, depth, max_nodes, max_edges, kind=None, resolution=None):
    limits = flow.configuration
    if depth > limits["max_traversal_depth"]:
        raise ApplicationError(422, "traversal_depth_exceeded", "Depth exceeds the flow traversal limit.")
    ncap = min(max_nodes, limits["max_neighborhood_size"], limits["max_nodes"])
    ecap = min(max_edges, limits["max_edges"])
    base = select(FlowEdge).where(FlowEdge.flow_id == flow.id)
    if kind:
        base = base.where(FlowEdge.kind == kind)
    if resolution:
        base = base.where(FlowEdge.detail["resolution"].astext == resolution)
    ids, edges, paths = set(), {}, {}
    frontier = {center} if center else set()
    truncated = False
    if center:
        if db.get(FlowNode, (flow.id, center)) is None:
            raise ApplicationError(404, "flow_node_not_found", "Flow node not found.")
        ids.add(center)
        paths[center] = []
    for _ in range(depth if center else 1):
        stmt = base
        if center:
            incoming = FlowEdge.target.in_(frontier)
            outgoing = FlowEdge.source.in_(frontier)
            stmt = stmt.where(incoming if direction == "in" else outgoing if direction == "out" else or_(incoming, outgoing))
        new = set()
        if edges:
            stmt = stmt.where(FlowEdge.id.not_in(edges))
        remaining = ecap - len(edges)
        for row in db.scalars(stmt.order_by(FlowEdge.id).limit(remaining + 1)):
            ends = {row.source, row.target} - {None}
            if len(edges) >= ecap or len(ids | ends) > ncap:
                truncated = True
                break
            if center:
                parent = min(ends & frontier)
                for child in ends - ids:
                    paths[child] = [*paths[parent], row.id]
            new.update(ends - ids)
            ids.update(ends)
            edges[row.id] = row.detail
        frontier = new
        if truncated or not frontier:
            break
    if center and frontier and not truncated:
        # Report a depth boundary only if another relationship would be reachable.
        incoming = FlowEdge.target.in_(frontier)
        outgoing = FlowEdge.source.in_(frontier)
        more = base.where(incoming if direction == "in" else outgoing if direction == "out" else or_(incoming, outgoing))
        truncated = db.scalar(more.where(FlowEdge.id.not_in(edges)).limit(1)) is not None
    if not center and not kind and not resolution:
        spare = ncap - len(ids)
        other = db.scalars(select(FlowNode.id).where(FlowNode.flow_id == flow.id, FlowNode.id.not_in(ids))
                           .order_by(FlowNode.id).limit(spare + 1)).all()
        ids.update(other[:spare])
        truncated |= len(other) > spare
    nodes = db.scalars(select(FlowNode.detail).where(FlowNode.flow_id == flow.id, FlowNode.id.in_(ids))
                       .order_by(FlowNode.id)).all()
    return dict(nodes=nodes, edges=list(edges.values()), paths=paths, truncated=truncated,
                limits=dict(max_nodes=ncap, max_edges=ecap, depth=depth), summary=flow.summary)

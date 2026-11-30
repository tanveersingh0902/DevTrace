from fastapi import APIRouter

from app.api.v1.analysis import router as analysis_router
from app.api.v1.ai import router as ai_router
from app.api.v1.auth import router as auth_router
from app.api.v1.flows import router as flows_router
from app.api.v1.graph import router as graph_router
from app.api.v1.jobs import router as jobs_router
from app.api.v1.projects import router as projects_router
from app.api.v1.repositories import router as repositories_router
from app.api.v1.snapshots import router as snapshots_router


router = APIRouter()
router.include_router(auth_router)
router.include_router(ai_router)
router.include_router(projects_router)
router.include_router(repositories_router)
router.include_router(snapshots_router)
router.include_router(jobs_router)
router.include_router(analysis_router)
router.include_router(graph_router)
router.include_router(flows_router)


@router.get("", tags=["system"])
def api_metadata() -> dict[str, str]:
    """Expose only stable API metadata for the foundation release."""

    return {"name": "DevTrace API", "version": "v1"}

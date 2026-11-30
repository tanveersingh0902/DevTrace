from fastapi import APIRouter
from . import services

router = APIRouter()


@router.get("/items/{item_id}")
def get_item(item_id: int):
    return services.load(item_id)


@router.api_route("/health", methods=["GET", "HEAD"])
async def health():
    return {"ok": True}

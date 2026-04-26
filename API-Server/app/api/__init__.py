from fastapi import APIRouter



userAPI: APIRouter = APIRouter(
    prefix="/api",
    tags=["User-App API"]
)

designAPI: APIRouter = APIRouter(
    prefix="/api",
    tags=["Design Platform API"]
)
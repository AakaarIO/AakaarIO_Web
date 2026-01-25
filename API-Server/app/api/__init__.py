from fastapi import APIRouter



userAPI: APIRouter = APIRouter(
    prefix="/api/v1/app",
    tags=["Frontend-App API"]
)
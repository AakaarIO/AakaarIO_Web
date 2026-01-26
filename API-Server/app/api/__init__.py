from fastapi import APIRouter



userAPI: APIRouter = APIRouter(
    prefix="/api/v1/app/user",
    tags=["User-App API"]
)
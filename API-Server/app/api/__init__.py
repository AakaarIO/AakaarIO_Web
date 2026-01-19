from fastapi import APIRouter



frontAPI: APIRouter = APIRouter(
    prefix="/api/v1/app",
    tags=["Frontend-App API"]
)

aiAPI: APIRouter = APIRouter(
    prefix="/api/v1/ai-link",
    tags=["AI-Servre Link API"]
)
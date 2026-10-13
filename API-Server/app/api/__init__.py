from fastapi import APIRouter

userAPI: APIRouter = APIRouter(
    prefix="/api/v1/app/user",
    tags=["User-App API"]
)

designAPI: APIRouter = APIRouter(
    prefix="/api/v1/app/design",
    tags=["Design Platform API"]
)

generateFullAPI: APIRouter = APIRouter(
    prefix="/api/v1/app",
    tags=["Full Generator API"]
)

agentsAPI: APIRouter = APIRouter(
    prefix="/api/v1/app/agents",
    tags=["Agent Pipeline API"]
)

canvasAPI: APIRouter = APIRouter(
    prefix="/api/v1/app/canvas",
    tags=["Canvas.io Collaboration API"]
)

sitehostAPI: APIRouter = APIRouter(
    prefix="/api/v1/app/sitehost",
    tags=["Site Host Engine API"]
)

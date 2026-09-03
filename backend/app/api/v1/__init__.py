from fastapi import APIRouter

from app.api.v1 import auth, portfolio

router = APIRouter()
router.include_router(auth.router, prefix="/auth", tags=["auth"])
router.include_router(portfolio.router)

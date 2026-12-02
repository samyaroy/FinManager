from fastapi import APIRouter

from app.api.v1 import auth, history, portfolio

router = APIRouter()
router.include_router(auth.router, prefix="/auth", tags=["auth"])
router.include_router(portfolio.router)
router.include_router(history.router)

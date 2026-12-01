"""全局模型配置与写作提示词设置路由。"""

from fastapi import APIRouter

from .model_profiles import router as model_profiles_router
from .prompts import router as prompts_router

router = APIRouter(prefix="/settings")
router.include_router(model_profiles_router)
router.include_router(prompts_router)

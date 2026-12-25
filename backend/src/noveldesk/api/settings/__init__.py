"""应用设置、全局模型、写作提示词、Skills 与工具目录设置路由。"""

from fastapi import APIRouter

from .app_settings import router as app_settings_router
from .model_profiles import router as model_profiles_router
from .prompts import router as prompts_router
from .skills import router as skills_router
from .tools import router as tools_router

router = APIRouter(prefix="/settings")
router.include_router(app_settings_router)
router.include_router(model_profiles_router)
router.include_router(prompts_router)
router.include_router(skills_router)
router.include_router(tools_router)

"""启动 NovelDesk，并管理后端共享资源的生命周期。"""

import asyncio
import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver

from .api.novels.chapters import router as chapters_router
from .api.novels.conversations import router as conversations_router
from .api.novels.projects import router as projects_router
from .api.novels.rewrites import router as rewrites_router
from .api.novels.setting_cards import router as setting_cards_router
from .api.novels.volumes import router as volumes_router
from .api.settings import router as settings_router
from .application.novel import NovelApplication
from .application.registry import NovelApplicationRegistry
from .application.settings.app_settings import AppSettingsService
from .application.settings.model_profiles import ModelProfiles
from .application.settings.prompts import PromptSettings
from .storage.database import create_db_engine, create_session_factory, init_db
from .storage.novel.repository import NovelRepository
from .storage.settings.app_settings import AppSettingsRepository
from .storage.settings.model_profiles import ModelProfileRepository
from .storage.settings.prompts import PromptVersionRepository
from .storage.settings.seed import seed_default_prompts
from .storage.settings.skills import SkillRepository

# 源码位于 backend/src/noveldesk，启动目录变化时仍使用仓库原有的数据库。
DEFAULT_DATA_DIR = Path(__file__).resolve().parents[3] / "data"


def create_app(data_dir: str | Path = DEFAULT_DATA_DIR) -> FastAPI:
    """创建应用，启动时使用指定目录下的 SQLite 文件。"""
    directory = Path(data_dir)

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncGenerator[None, None]:
        directory.mkdir(parents=True, exist_ok=True)
        engine = create_db_engine(directory / "noveldesk.sqlite")
        try:
            await init_db(engine)
            session_factory = create_session_factory(engine)
            await seed_default_prompts(session_factory)

            # 会话目录在业务库，图状态由这个独立保存器按会话 ID 管理。
            async with AsyncSqliteSaver.from_conn_string(
                str(directory / "checkpoints.sqlite")
            ) as checkpointer:
                await checkpointer.setup()
                novel_repository = NovelRepository(session_factory)
                application.state.novel_repository = novel_repository
                app_settings = AppSettingsService(
                    AppSettingsRepository(session_factory)
                )
                application.state.app_settings = app_settings
                model_profiles = ModelProfiles(
                    ModelProfileRepository(session_factory), novel_repository
                )
                prompt_settings = PromptSettings(
                    PromptVersionRepository(session_factory)
                )
                skill_repository = SkillRepository(session_factory)
                application.state.skill_repository = skill_repository
                application.state.model_profiles = model_profiles
                application.state.prompt_settings = prompt_settings
                application.state.checkpointer = checkpointer

                def create_novel_application(novel_id: int) -> NovelApplication:
                    return NovelApplication(
                        novel_id,
                        novel_repository,
                        prompt_settings,
                        checkpointer,
                        model_profiles,
                        skill_repository,
                        app_settings,
                    )

                # 实例与运行标记是进程内共享的。使用一个 worker 才能协调生成与删除。
                registry = NovelApplicationRegistry(create_novel_application)
                application.state.novel_applications = registry
                cleanup = asyncio.create_task(registry.run_cleanup())
                try:
                    yield
                finally:
                    cleanup.cancel()
                    with suppress(asyncio.CancelledError):
                        await cleanup
        finally:
            await engine.dispose()

    application = FastAPI(title="NovelDesk", lifespan=lifespan)
    application.include_router(projects_router)
    application.include_router(conversations_router)
    application.include_router(rewrites_router)
    application.include_router(settings_router)
    application.include_router(setting_cards_router)
    application.include_router(volumes_router)
    application.include_router(chapters_router)
    return application


app = create_app(os.getenv("NOVELDESK_DATA_DIR") or DEFAULT_DATA_DIR)

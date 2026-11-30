"""启动 NovelDesk，并管理后端共享资源的生命周期。"""

import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver

from .api.conversations import router as conversations_router
from .storage.database import create_db_engine, create_session_factory, init_db
from .storage.novel.repository import NovelRepository
from .storage.settings.repository import SettingsRepository
from .storage.settings.seed import seed_default_prompts


def create_app(data_dir: str | Path = "data") -> FastAPI:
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

            async with AsyncSqliteSaver.from_conn_string(
                str(directory / "checkpoints.sqlite")
            ) as checkpointer:
                await checkpointer.setup()
                application.state.novel_repository = NovelRepository(session_factory)
                application.state.settings_repository = SettingsRepository(
                    session_factory
                )
                application.state.checkpointer = checkpointer
                yield
        finally:
            await engine.dispose()

    application = FastAPI(title="NovelDesk", lifespan=lifespan)
    application.include_router(conversations_router)
    return application


app = create_app(os.getenv("NOVELDESK_DATA_DIR", "data"))

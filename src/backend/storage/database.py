"""NovelDesk 应用数据库的连接、会话工厂和表初始化。"""

from pathlib import Path

from sqlalchemy import URL, event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from .base import Base


def create_db_engine(db_path: str | Path) -> AsyncEngine:
    """为指定的 SQLite 文件创建异步引擎。"""
    url = URL.create("sqlite+aiosqlite", database=str(db_path))
    engine = create_async_engine(url)

    @event.listens_for(engine.sync_engine, "connect")
    def configure_connection(dbapi_connection, _connection_record) -> None:
        # 由 SQLAlchemy 的 begin 事件统一发送 BEGIN。
        dbapi_connection.isolation_level = None
        # SQLite 按连接保存外键开关，因此连接池每次建立新连接都要设置。
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys = ON")
        finally:
            cursor.close()

    @event.listens_for(engine.sync_engine, "begin")
    def begin_transaction(connection) -> None:
        # 让查询或建表作为首条 SQL 时也进入事务。
        connection.exec_driver_sql("BEGIN")

    return engine


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """返回会话工厂，每次调用工厂都会得到一个新的异步会话。"""
    # 提交后保留已加载的属性，调用方可以直接读取刚保存的数据。
    return async_sessionmaker(engine, expire_on_commit=False)


async def init_db(engine: AsyncEngine) -> None:
    """根据已定义的模型，创建数据库中缺少的应用表。"""
    # 导入模型时，SQLAlchemy 会把对应的表登记到 Base.metadata。
    from .novel import models as novel_models  # noqa: F401
    from .settings import models as settings_models  # noqa: F401

    async with engine.begin() as connection:
        # create_all 是同步方法，通过异步连接的 run_sync 执行。
        await connection.run_sync(Base.metadata.create_all)
        # create_all 只负责建表，已有会话表需要单独补上模型配置列。
        columns = await connection.exec_driver_sql("PRAGMA table_info(conversations)")
        if not any(column.name == "model_config" for column in columns):
            await connection.exec_driver_sql(
                "ALTER TABLE conversations ADD COLUMN model_config JSON"
            )

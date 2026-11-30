"""全局设置的数据库读写。"""

from typing import Any

from sqlalchemy import delete
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .models import Setting


class SettingsRepository:
    """按键读取和保存全局设置。"""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        """接收应用共享的异步数据库会话工厂。"""
        self._session_factory = session_factory

    async def get_setting(self, key: str) -> Setting | None:
        """按键读取设置，查不到时返回 None。"""
        async with self._session_factory() as session:
            return await session.get(Setting, key)

    async def set_setting(self, key: str, value: Any) -> Setting:
        """新增设置或替换同键的 JSON 值，返回保存后的记录。"""
        new_setting = insert(Setting).values(key=key, value=value)
        # 由 SQLite 在一条语句里处理新增和同键替换。
        statement = new_setting.on_conflict_do_update(
            index_elements=[Setting.key],
            set_={"value": new_setting.excluded.value},
        ).returning(Setting)
        async with self._session_factory.begin() as session:
            return (await session.scalars(statement)).one()

    async def delete_setting(self, key: str) -> bool:
        """按键删除设置，返回是否删到了记录。"""
        statement = delete(Setting).where(Setting.key == key).returning(Setting.key)
        async with self._session_factory.begin() as session:
            return (await session.scalar(statement)) is not None

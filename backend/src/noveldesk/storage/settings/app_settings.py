from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .models import AppSettingsRow


class AppSettingsRepository:
    """读写唯一一行全局应用设置。"""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def get(self) -> AppSettingsRow | None:
        async with self._session_factory() as session:
            return await session.get(AppSettingsRow, 1)

    async def save(
        self, *, compression_trigger_tokens: int, compression_keep_recent_turns: int
    ) -> None:
        # 用一条语句完成首次保存和后续覆盖。
        values = {
            "compression_trigger_tokens": compression_trigger_tokens,
            "compression_keep_recent_turns": compression_keep_recent_turns,
        }
        statement = insert(AppSettingsRow).values(id=1, **values)
        statement = statement.on_conflict_do_update(
            index_elements=[AppSettingsRow.id], set_=values
        )
        async with self._session_factory.begin() as session:
            await session.execute(statement)

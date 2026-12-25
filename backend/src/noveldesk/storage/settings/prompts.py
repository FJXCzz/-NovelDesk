from sqlalchemy import delete, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .models import PromptVersionRow


class PromptVersionRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def list_versions(self, preset_id: str) -> list[PromptVersionRow]:
        statement = (
            select(PromptVersionRow)
            .where(PromptVersionRow.preset_id == preset_id)
            .order_by(PromptVersionRow.version_id)
        )
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def get(self, preset_id: str, version_id: str) -> PromptVersionRow | None:
        async with self._session_factory() as session:
            return await session.get(PromptVersionRow, (preset_id, version_id))

    async def get_default(self, preset_id: str) -> PromptVersionRow | None:
        statement = select(PromptVersionRow).where(
            PromptVersionRow.preset_id == preset_id,
            PromptVersionRow.is_default.is_(True),
        )
        async with self._session_factory() as session:
            return await session.scalar(statement)

    async def save(
        self, preset_id: str, version_id: str, *, name: str, content: str
    ) -> None:
        statement = insert(PromptVersionRow).values(
            preset_id=preset_id, version_id=version_id, name=name, content=content
        )
        statement = statement.on_conflict_do_update(
            index_elements=[PromptVersionRow.preset_id, PromptVersionRow.version_id],
            set_={
                "name": statement.excluded.name,
                "content": statement.excluded.content,
            },
        )
        async with self._session_factory.begin() as session:
            await session.execute(statement)

    async def set_default(self, preset_id: str, version_id: str) -> bool:
        async with self._session_factory.begin() as session:
            await session.execute(
                update(PromptVersionRow)
                .where(
                    PromptVersionRow.preset_id == preset_id,
                    PromptVersionRow.is_default.is_(True),
                )
                .values(is_default=False)
            )
            updated = await session.scalar(
                update(PromptVersionRow)
                .where(
                    PromptVersionRow.preset_id == preset_id,
                    PromptVersionRow.version_id == version_id,
                )
                .values(is_default=True)
                .returning(PromptVersionRow.version_id)
            )
            if updated is None:
                await session.rollback()
                return False
            return True

    async def delete_non_default(self, preset_id: str, version_id: str) -> bool | None:
        """返回 True 表示已删除，False 表示仍为默认，None 表示不存在。"""
        statement = (
            delete(PromptVersionRow)
            .where(
                PromptVersionRow.preset_id == preset_id,
                PromptVersionRow.version_id == version_id,
                PromptVersionRow.is_default.is_(False),
            )
            .returning(PromptVersionRow.version_id)
        )
        async with self._session_factory.begin() as session:
            if await session.scalar(statement) is not None:
                return True
            row = await session.get(PromptVersionRow, (preset_id, version_id))
            return None if row is None else False

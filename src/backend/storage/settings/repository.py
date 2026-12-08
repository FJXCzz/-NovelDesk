"""管理全局应用设置、模型配置、提示词版本和 Skills。"""

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import load_only

from .models import AppSettingsRow, ModelProfileRow, PromptVersionRow, SkillRow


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


class SkillRepository:
    """管理 Skill 正文与目录，所有查询均按 ID 定位。"""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def list_skills(self, skill_ids: list[int] | None = None) -> list[SkillRow]:
        """查询 Skill 摘要；None 表示全部，空列表直接返回空结果。"""
        if skill_ids == []:
            return []
        statement = (
            select(SkillRow)
            .options(
                load_only(
                    SkillRow.id,
                    SkillRow.name,
                    SkillRow.description,
                    SkillRow.created_at,
                    SkillRow.updated_at,
                )
            )
            .order_by(SkillRow.id)
        )
        if skill_ids is not None:
            statement = statement.where(SkillRow.id.in_(skill_ids))
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def get(self, skill_id: int) -> SkillRow | None:
        async with self._session_factory() as session:
            return await session.get(SkillRow, skill_id)

    async def create(self, *, name: str, description: str, content: str) -> SkillRow:
        async with self._session_factory.begin() as session:
            row = SkillRow(name=name, description=description, content=content)
            session.add(row)
            await session.flush()
            return row

    async def update(
        self, skill_id: int, *, name: str, description: str, content: str
    ) -> SkillRow | None:
        async with self._session_factory.begin() as session:
            return await session.scalar(
                update(SkillRow)
                .where(SkillRow.id == skill_id)
                .values(name=name, description=description, content=content)
                .returning(SkillRow)
            )

    async def delete(self, skill_id: int) -> bool:
        async with self._session_factory.begin() as session:
            return (
                await session.scalar(
                    delete(SkillRow)
                    .where(SkillRow.id == skill_id)
                    .returning(SkillRow.id)
                )
                is not None
            )


class ModelProfileRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def list_profiles(self) -> list[ModelProfileRow]:
        async with self._session_factory() as session:
            return list(
                await session.scalars(
                    select(ModelProfileRow).order_by(ModelProfileRow.id)
                )
            )

    async def get(self, profile_id: int) -> ModelProfileRow | None:
        async with self._session_factory() as session:
            return await session.get(ModelProfileRow, profile_id)

    async def get_default(self) -> ModelProfileRow | None:
        async with self._session_factory() as session:
            return await session.scalar(
                select(ModelProfileRow).where(ModelProfileRow.is_default.is_(True))
            )

    async def create(self, values: dict[str, object]) -> int:
        async with self._session_factory.begin() as session:
            row = ModelProfileRow(**values)
            session.add(row)
            await session.flush()
            return row.id

    async def update(self, profile_id: int, values: dict[str, object]) -> bool:
        statement = (
            update(ModelProfileRow)
            .where(ModelProfileRow.id == profile_id)
            .values(**values)
        )
        async with self._session_factory.begin() as session:
            return (
                await session.scalar(statement.returning(ModelProfileRow.id))
            ) is not None

    async def set_default(self, profile_id: int) -> bool:
        async with self._session_factory.begin() as session:
            # 先清旧默认，再设新默认，避免触发只能有一个默认值的唯一索引。
            # 目标不存在时回滚整个事务，恢复旧默认。
            await session.execute(
                update(ModelProfileRow)
                .where(ModelProfileRow.is_default.is_(True))
                .values(is_default=False)
            )
            updated = await session.scalar(
                update(ModelProfileRow)
                .where(ModelProfileRow.id == profile_id)
                .values(is_default=True)
                .returning(ModelProfileRow.id)
            )
            if updated is None:
                await session.rollback()
                return False
            return True

    async def delete(self, profile_id: int) -> bool:
        statement = delete(ModelProfileRow).where(ModelProfileRow.id == profile_id)
        async with self._session_factory.begin() as session:
            return (
                await session.scalar(statement.returning(ModelProfileRow.id))
            ) is not None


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

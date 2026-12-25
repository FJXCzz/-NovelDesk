from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import load_only

from ..exceptions import translate_conflicts
from .models import SkillRow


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

    @translate_conflicts()
    async def create(self, *, name: str, description: str, content: str) -> SkillRow:
        async with self._session_factory.begin() as session:
            row = SkillRow(name=name, description=description, content=content)
            session.add(row)
            await session.flush()
            return row

    @translate_conflicts()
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

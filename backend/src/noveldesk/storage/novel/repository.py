"""小说、设定卡、卷和章的异步数据库操作。"""

from collections.abc import Sequence
from dataclasses import dataclass
from enum import Enum

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.sql.elements import ColumnElement

from ..base import Base
from ..exceptions import translate_conflicts
from .models import Chapter, Conversation, Novel, SettingCard, Volume


@dataclass(frozen=True)
class ChapterSummary:
    """章节目录条目。"""

    id: int
    volume_id: int | None
    position: int
    title: str


@dataclass(frozen=True)
class ChapterOutline:
    """用于组装上下文的章节资料，包含正文字数。"""

    id: int
    volume_id: int | None
    position: int
    title: str
    outline: str
    content_chars: int


class _Missing(Enum):
    VALUE = "missing"


class NovelRepository:
    """保存共享的会话工厂，每次操作使用自己的数据库会话。"""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        """接收已配置的异步会话工厂。"""
        self._session_factory = session_factory

    async def create_novel(self, *, title: str = "", overview: str = "") -> Novel:
        """创建小说，返回包含主键和时间的对象。"""
        return await self._insert(Novel(title=title, overview=overview))

    async def get_novel(self, novel_id: int) -> Novel | None:
        """按主键读取小说，查不到时返回 None。"""
        async with self._session_factory() as session:
            return await session.get(Novel, novel_id)

    async def list_novels(self) -> list[Novel]:
        """列出小说，最近更新的排在前面。"""
        statement = select(Novel).order_by(Novel.updated_at.desc(), Novel.id.desc())
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def update_novel(
        self, novel_id: int, *, title: str | None = None, overview: str | None = None
    ) -> Novel | None:
        """修改提供的书名和概况，查不到小说时返回 None。"""
        changes = {"title": title, "overview": overview}
        return await self._update(
            Novel,
            Novel.id == novel_id,
            **{key: value for key, value in changes.items() if value is not None},
        )

    async def create_setting_card(
        self,
        novel_id: int,
        *,
        kind: str,
        name: str,
        description: str = "",
        default_load: bool = False,
        current_state: dict[str, str] | None = None,
    ) -> SettingCard:
        """在指定小说下创建设定卡。"""
        return await self._insert(
            SettingCard(
                novel_id=novel_id,
                kind=kind,
                name=name,
                description=description,
                default_load=default_load,
                current_state=dict(current_state) if current_state is not None else {},
            )
        )

    async def get_setting_card(self, novel_id: int, card_id: int) -> SettingCard | None:
        """在指定小说下查找设定卡。"""
        statement = select(SettingCard).where(
            SettingCard.novel_id == novel_id, SettingCard.id == card_id
        )
        async with self._session_factory() as session:
            return await session.scalar(statement)

    async def list_setting_cards(
        self, novel_id: int, *, card_ids: Sequence[int] | None = None
    ) -> list[SettingCard]:
        """按 ID 顺序列出设定卡，可按一组 ID 筛选。"""
        if card_ids is not None and not card_ids:
            return []

        statement = select(SettingCard).where(SettingCard.novel_id == novel_id)
        if card_ids is not None:
            statement = statement.where(SettingCard.id.in_(card_ids))
        statement = statement.order_by(SettingCard.id)
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def find_setting_cards_by_name(
        self, novel_id: int, names: Sequence[str]
    ) -> dict[str, list[SettingCard]]:
        """按名称精确查找，保留同名结果供应用判断歧义。"""
        if not names:
            return {}
        statement = select(SettingCard).where(
            SettingCard.novel_id == novel_id, SettingCard.name.in_(names)
        )
        async with self._session_factory() as session:
            matches: dict[str, list[SettingCard]] = {}
            for card in await session.scalars(statement):
                matches.setdefault(card.name, []).append(card)
            return matches

    async def update_setting_card(
        self,
        novel_id: int,
        card_id: int,
        *,
        kind: str | None = None,
        name: str | None = None,
        description: str | None = None,
        default_load: bool | None = None,
        current_state: dict[str, str] | None = None,
    ) -> SettingCard | None:
        """修改指定设定卡，传入的当前状态会替换原有字典。"""
        changes = {
            "kind": kind,
            "name": name,
            "description": description,
            "default_load": default_load,
            "current_state": dict(current_state) if current_state is not None else None,
        }
        return await self._update(
            SettingCard,
            SettingCard.novel_id == novel_id,
            SettingCard.id == card_id,
            **{key: value for key, value in changes.items() if value is not None},
        )

    async def create_volume(
        self, novel_id: int, *, position: int, title: str = "", outline: str = ""
    ) -> Volume:
        """为指定小说创建一卷。"""
        return await self._insert(
            Volume(novel_id=novel_id, position=position, title=title, outline=outline)
        )

    async def get_volume(self, novel_id: int, volume_id: int) -> Volume | None:
        """在指定小说下查找一卷。"""
        statement = select(Volume).where(
            Volume.novel_id == novel_id, Volume.id == volume_id
        )
        async with self._session_factory() as session:
            return await session.scalar(statement)

    async def list_volumes(self, novel_id: int) -> list[Volume]:
        """按卷序列出指定小说的卷。"""
        statement = (
            select(Volume).where(Volume.novel_id == novel_id).order_by(Volume.position)
        )
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def get_volume_ids_by_position(
        self, novel_id: int, positions: Sequence[int]
    ) -> dict[int, int]:
        """批量匹配当前小说中已建的卷序，只读取序号和主键。"""
        if not positions:
            return {}
        statement = select(Volume.position, Volume.id).where(
            Volume.novel_id == novel_id, Volume.position.in_(positions)
        )
        async with self._session_factory() as session:
            return {
                position: volume_id
                for position, volume_id in await session.execute(statement)
            }

    async def update_volume(
        self,
        novel_id: int,
        volume_id: int,
        *,
        position: int | None = None,
        title: str | None = None,
        outline: str | None = None,
    ) -> Volume | None:
        """修改一卷的卷序、标题或大纲。"""
        changes = {"position": position, "title": title, "outline": outline}
        return await self._update(
            Volume,
            Volume.novel_id == novel_id,
            Volume.id == volume_id,
            **{key: value for key, value in changes.items() if value is not None},
        )

    async def create_chapter(
        self,
        novel_id: int,
        *,
        position: int,
        volume_id: int | None = None,
        title: str = "",
        outline: str = "",
        content: str = "",
    ) -> Chapter:
        """为指定小说创建一章，所属卷可以省略。"""
        return await self._insert(
            Chapter(
                novel_id=novel_id,
                position=position,
                volume_id=volume_id,
                title=title,
                outline=outline,
                content=content,
            )
        )

    async def get_chapter(self, novel_id: int, chapter_id: int) -> Chapter | None:
        """在指定小说下查找一章。"""
        statement = select(Chapter).where(
            Chapter.novel_id == novel_id, Chapter.id == chapter_id
        )
        async with self._session_factory() as session:
            return await session.scalar(statement)

    async def list_chapters(self, novel_id: int) -> list[Chapter]:
        """按全书章序列出指定小说的章节。"""
        statement = (
            select(Chapter)
            .where(Chapter.novel_id == novel_id)
            .order_by(Chapter.position)
        )
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def list_chapter_summaries(self, novel_id: int) -> list[ChapterSummary]:
        """只查询章节目录所需的字段。"""
        statement = (
            select(Chapter.id, Chapter.volume_id, Chapter.position, Chapter.title)
            .where(Chapter.novel_id == novel_id)
            .order_by(Chapter.position)
        )
        async with self._session_factory() as session:
            rows = await session.execute(statement)
            return [
                ChapterSummary(row.id, row.volume_id, row.position, row.title)
                for row in rows
            ]

    async def get_chapter_outline(self, novel_id: int, chapter_id: int) -> str | None:
        """只读取指定章节的大纲。"""
        statement = select(Chapter.outline).where(
            Chapter.novel_id == novel_id, Chapter.id == chapter_id
        )
        async with self._session_factory() as session:
            return await session.scalar(statement)

    async def list_chapter_outlines(self, novel_id: int) -> list[ChapterOutline]:
        """按章序读取大纲及正文字数。"""
        statement = (
            select(
                Chapter.id,
                Chapter.volume_id,
                Chapter.position,
                Chapter.title,
                Chapter.outline,
                func.length(Chapter.content).label("content_chars"),
            )
            .where(Chapter.novel_id == novel_id)
            .order_by(Chapter.position)
        )
        async with self._session_factory() as session:
            rows = await session.execute(statement)
            return [
                ChapterOutline(
                    id=row.id,
                    volume_id=row.volume_id,
                    position=row.position,
                    title=row.title,
                    outline=row.outline,
                    content_chars=row.content_chars,
                )
                for row in rows
            ]

    async def get_chapter_contents(
        self, novel_id: int, chapter_ids: Sequence[int]
    ) -> dict[int, str]:
        """批量读取指定章节的正文，以章节 ID 为键返回。"""
        if not chapter_ids:
            return {}

        statement = select(Chapter.id, Chapter.content).where(
            Chapter.novel_id == novel_id, Chapter.id.in_(chapter_ids)
        )
        async with self._session_factory() as session:
            rows = await session.execute(statement)
            return {row.id: row.content for row in rows}

    async def get_chapter_ids_by_position(
        self, novel_id: int, positions: Sequence[int]
    ) -> dict[int, int]:
        """批量匹配当前小说中已建的章序，只读取序号和主键。"""
        if not positions:
            return {}
        statement = select(Chapter.position, Chapter.id).where(
            Chapter.novel_id == novel_id, Chapter.position.in_(positions)
        )
        async with self._session_factory() as session:
            return {
                position: chapter_id
                for position, chapter_id in await session.execute(statement)
            }

    async def update_chapter(
        self,
        novel_id: int,
        chapter_id: int,
        *,
        position: int | None = None,
        volume_id: int | None | _Missing = _Missing.VALUE,
        title: str | None = None,
        outline: str | None = None,
        content: str | None = None,
    ) -> Chapter | None:
        """局部修改一章，显式传入 volume_id=None 时取消归卷。"""
        changes: dict[str, object] = {
            key: value
            for key, value in {
                "position": position,
                "title": title,
                "outline": outline,
                "content": content,
            }.items()
            if value is not None
        }
        # 未传所属卷时保留原值，None 则是要写入的空值。
        if volume_id is not _Missing.VALUE:
            changes["volume_id"] = volume_id
        return await self._update(
            Chapter, Chapter.novel_id == novel_id, Chapter.id == chapter_id, **changes
        )

    async def create_conversation(
        self,
        novel_id: int,
        *,
        preset: str,
        agent_config: dict[str, object],
        title: str = "",
        model_config: dict[str, object] | None = None,
    ) -> Conversation:
        """登记会话及其模型和能力配置，返回创建的记录。"""
        return await self._insert(
            Conversation(
                novel_id=novel_id,
                preset=preset,
                title=title,
                model_config=model_config,
                agent_config=agent_config,
            )
        )

    async def get_conversation(
        self, novel_id: int, conversation_id: str
    ) -> Conversation | None:
        """在指定小说下查找一条会话目录记录。"""
        statement = select(Conversation).where(
            Conversation.novel_id == novel_id, Conversation.id == conversation_id
        )
        async with self._session_factory() as session:
            return await session.scalar(statement)

    async def list_conversations(self, novel_id: int) -> list[Conversation]:
        """按目录更新时间倒序列出小说的会话。"""
        statement = (
            select(Conversation)
            .where(Conversation.novel_id == novel_id)
            .order_by(Conversation.updated_at.desc(), Conversation.id)
        )
        async with self._session_factory() as session:
            return list(await session.scalars(statement))

    async def update_conversation(
        self,
        novel_id: int,
        conversation_id: str,
        *,
        title: str | None = None,
        model_config: dict[str, object] | None = None,
    ) -> Conversation | None:
        """更新提供的字段，传入模型配置时替换整份 JSON。"""
        changes = {"title": title, "model_config": model_config}
        return await self._update(
            Conversation,
            Conversation.novel_id == novel_id,
            Conversation.id == conversation_id,
            **{key: value for key, value in changes.items() if value is not None},
        )

    async def has_model_profile_reference(self, profile_id: int) -> bool:
        """检查任意小说的会话是否仍引用这套模型配置。"""
        statement = (
            select(Conversation.id)
            .where(
                Conversation.model_config["model_profile_id"].as_integer() == profile_id
            )
            .limit(1)
        )
        async with self._session_factory() as session:
            return await session.scalar(statement) is not None

    async def delete_setting_card(self, novel_id: int, card_id: int) -> bool:
        """删除指定小说下的设定卡，返回是否找到并删除了记录。"""
        statement = (
            delete(SettingCard)
            .where(SettingCard.novel_id == novel_id, SettingCard.id == card_id)
            .returning(SettingCard.id)
        )
        async with self._session_factory.begin() as session:
            return (await session.scalar(statement)) is not None

    async def delete_chapter(self, novel_id: int, chapter_id: int) -> bool:
        """删除指定小说下的一章，返回是否删到了记录。"""
        statement = (
            delete(Chapter)
            .where(Chapter.novel_id == novel_id, Chapter.id == chapter_id)
            .returning(Chapter.id)
        )
        async with self._session_factory.begin() as session:
            return (await session.scalar(statement)) is not None

    async def delete_volume(self, novel_id: int, volume_id: int) -> bool:
        """清空卷内章节的所属卷，再在同一事务内删除卷。"""
        async with self._session_factory.begin() as session:
            await session.execute(
                update(Chapter)
                .where(Chapter.novel_id == novel_id, Chapter.volume_id == volume_id)
                .values(volume_id=None)
            )
            deleted_id = await session.scalar(
                delete(Volume)
                .where(Volume.novel_id == novel_id, Volume.id == volume_id)
                .returning(Volume.id)
            )
            return deleted_id is not None

    async def delete_conversation(self, novel_id: int, conversation_id: str) -> bool:
        """删除指定小说下的一条会话目录记录。"""
        statement = (
            delete(Conversation)
            .where(
                Conversation.novel_id == novel_id, Conversation.id == conversation_id
            )
            .returning(Conversation.id)
        )
        async with self._session_factory.begin() as session:
            return (await session.scalar(statement)) is not None

    async def delete_novel(self, novel_id: int) -> bool:
        """在同一事务内删除小说资料和会话目录。"""
        async with self._session_factory.begin() as session:
            # 先删引用小说或卷的记录，再删卷和小说，满足现有外键约束。
            await session.execute(delete(Chapter).where(Chapter.novel_id == novel_id))
            await session.execute(delete(Volume).where(Volume.novel_id == novel_id))
            await session.execute(
                delete(SettingCard).where(SettingCard.novel_id == novel_id)
            )
            await session.execute(
                delete(Conversation).where(Conversation.novel_id == novel_id)
            )
            deleted_id = await session.scalar(
                delete(Novel).where(Novel.id == novel_id).returning(Novel.id)
            )
            return deleted_id is not None

    @translate_conflicts()
    async def _insert[T: Base](self, row: T) -> T:
        """提交新记录，返回数据库补齐主键和默认值后的对象。"""
        async with self._session_factory.begin() as session:
            session.add(row)
        return row

    @translate_conflicts()
    async def _update[T: Base](
        self, model: type[T], *criteria: ColumnElement[bool], **changes: object
    ) -> T | None:
        """按条件更新指定字段并返回保存后的记录。"""
        if not changes:
            async with self._session_factory() as session:
                return await session.scalar(select(model).where(*criteria))

        # 将归属条件放在同一条 UPDATE 里，并读取更新后的记录。
        statement = update(model).where(*criteria).values(**changes).returning(model)
        async with self._session_factory.begin() as session:
            return await session.scalar(statement)

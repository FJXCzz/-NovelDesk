"""组装新会话第一次发送给模型的小说资料。"""

from collections import defaultdict, deque
from collections.abc import Sequence

from ..storage.novel.models import Volume
from ..storage.novel.repository import ChapterOutline, NovelRepository

DEFAULT_INITIAL_CONTEXT_MAX_CHARS = 100_000
DEFAULT_RECENT_PROSE_CHARS = 10_000


class ContextTooLongError(ValueError):
    """按卷缩减后，初始资料仍超出字符预算。"""

    def __init__(self, *, actual_chars: int, max_chars: int) -> None:
        self.actual_chars = actual_chars
        self.max_chars = max_chars
        super().__init__(
            f"初始上下文有 {actual_chars} 个字符，超过 {max_chars} 个字符的上限。"
        )


class InitialContextBuilder:
    """按大纲或正文模式组装一段初始资料。"""

    def __init__(self, repository: NovelRepository) -> None:
        self._repository = repository

    async def build_outline_context(
        self, novel_id: int, setting_card_ids: Sequence[int], *, max_chars: int
    ) -> str:
        """读取全书大纲和指定设定卡，超限时优先缩减最早的卷。"""
        if max_chars <= 0:
            raise ValueError("max_chars 必须大于 0。")

        front = await self._load_overview_and_cards(novel_id, setting_card_ids)
        volumes = await self._repository.list_volumes(novel_id)
        chapters = await self._repository.list_chapter_outlines(novel_id)
        return _render_with_budget(front, volumes, chapters, max_chars=max_chars)

    async def build_prose_context(
        self,
        novel_id: int,
        setting_card_ids: Sequence[int],
        *,
        target_chapter_id: int,
        max_chars: int,
        recent_prose_chars: int,
    ) -> str:
        """保留本章大纲，使用近期正文和此前的大纲补齐前文。"""
        if max_chars <= 0:
            raise ValueError("max_chars 必须大于 0。")
        if recent_prose_chars < 0:
            raise ValueError("recent_prose_chars 不能小于 0。")

        front = await self._load_overview_and_cards(novel_id, setting_card_ids)
        volumes = await self._repository.list_volumes(novel_id)
        chapters = await self._repository.list_chapter_outlines(novel_id)
        target = next(
            (chapter for chapter in chapters if chapter.id == target_chapter_id), None
        )
        if target is None:
            raise ValueError(f"小说 {novel_id} 下找不到目标章节 {target_chapter_id}。")

        previous = [
            chapter for chapter in chapters if chapter.position < target.position
        ]
        # 带有目标章或后续章节的卷纲可能透露未来剧情。
        later_volume_ids = {
            chapter.volume_id
            for chapter in chapters
            if chapter.position >= target.position
        }
        if target.volume_id is not None:
            target_volume = next(
                (volume for volume in volumes if volume.id == target.volume_id), None
            )
            volumes = [
                volume
                for volume in volumes
                if target_volume is not None
                and volume.position < target_volume.position
                and volume.id not in later_volume_ids
            ]
        else:
            previous_volume_ids = {chapter.volume_id for chapter in previous}
            volumes = [
                volume
                for volume in volumes
                if volume.id in previous_volume_ids - later_volume_ids
            ]

        prose = await self._load_recent_prose(novel_id, previous, recent_prose_chars)
        return _render_with_budget(
            front, volumes, previous, max_chars=max_chars, prose=prose, target=target
        )

    async def _load_overview_and_cards(
        self, novel_id: int, setting_card_ids: Sequence[int]
    ) -> list[str]:
        """读取概况和用户指定的卡片，并按选择顺序排列。"""
        novel = await self._repository.get_novel(novel_id)
        if novel is None:
            raise ValueError(f"找不到小说 {novel_id}。")

        front = [f"## 故事概况\n{novel.overview}"] if novel.overview.strip() else []
        card_ids = list(dict.fromkeys(setting_card_ids))
        if card_ids:
            cards = await self._repository.list_setting_cards(
                novel_id, card_ids=card_ids
            )
            by_id = {card.id: card for card in cards}
            missing = [str(card_id) for card_id in card_ids if card_id not in by_id]
            if missing:
                raise ValueError(
                    f"小说 {novel_id} 下找不到设定卡 {'、'.join(missing)}。"
                )

            for card_id in card_ids:
                card = by_id[card_id]
                block = [f"## 设定卡 · {card.name}（{card.kind}）"]
                if card.description.strip():
                    block.append(card.description)
                if card.current_state:
                    block.append("当前状态")
                    block.extend(
                        f"- {key}：{value}" for key, value in card.current_state.items()
                    )
                front.append("\n".join(block))
        return front

    async def _load_recent_prose(
        self, novel_id: int, previous: Sequence[ChapterOutline], recent_prose_chars: int
    ) -> dict[int, str]:
        """按字数选择能完整放下的近期章节，再批量读取正文。"""
        chapter_ids: list[int] = []
        remaining = recent_prose_chars
        # 先用目录里的长度向前选整章，再读取入选正文，避免加载其余章节。
        for chapter in reversed(previous):
            if not chapter.content_chars:
                continue
            if chapter.content_chars > remaining:
                break
            chapter_ids.append(chapter.id)
            remaining -= chapter.content_chars
            if remaining == 0:
                break

        if not chapter_ids:
            return {}

        contents = await self._repository.get_chapter_contents(novel_id, chapter_ids)
        recent: dict[int, str] = {}
        remaining = recent_prose_chars
        for chapter_id in chapter_ids:
            content = contents.get(chapter_id, "")
            # 字数查询后正文可能被编辑，组装时按实际文本再检查一次。
            if len(content) > remaining:
                break
            if content:
                recent[chapter_id] = content
                remaining -= len(content)
        return recent


def _render_with_budget(
    front: Sequence[str],
    volumes: Sequence[Volume],
    chapters: Sequence[ChapterOutline],
    *,
    max_chars: int,
    prose: dict[int, str] | None = None,
    target: ChapterOutline | None = None,
) -> str:
    """按卷排版，只在超限时用较早的卷纲替代其章节大纲。"""
    prose = prose or {}
    by_volume: dict[int | None, list[ChapterOutline]] = defaultdict(list)
    volume_ids = {volume.id for volume in volumes}
    for chapter in chapters:
        volume_id = chapter.volume_id if chapter.volume_id in volume_ids else None
        by_volume[volume_id].append(chapter)

    # 每个区块记录可替代它的卷 ID。卷纲、正文和目标章大纲保留。
    blocks: list[tuple[int | None, str]] = [(None, text) for text in front]
    chapter_outline_cost: dict[int, int] = defaultdict(int)
    loose_chapters = deque(by_volume[None])

    def append_chapter(
        chapter: ChapterOutline, covering_volume_id: int | None = None
    ) -> None:
        if chapter.id in prose:
            blocks.append((None, _chapter_block(chapter, "正文", prose[chapter.id])))
        elif chapter.outline.strip():
            text = _chapter_block(chapter, "大纲", chapter.outline)
            blocks.append((covering_volume_id, text))
            if covering_volume_id is not None:
                chapter_outline_cost[covering_volume_id] += len(text) + 2

    for volume in volumes:
        volume_chapters = by_volume[volume.id]
        if volume_chapters:
            first_position = volume_chapters[0].position
            while loose_chapters and loose_chapters[0].position < first_position:
                append_chapter(loose_chapters.popleft())

        if volume.outline.strip():
            title = f" · {volume.title}" if volume.title.strip() else ""
            blocks.append(
                (None, f"## 第 {volume.position} 卷卷纲{title}\n{volume.outline}")
            )
            covering_volume_id = volume.id
        else:
            covering_volume_id = None

        for chapter in volume_chapters:
            while loose_chapters and loose_chapters[0].position < chapter.position:
                append_chapter(loose_chapters.popleft())
            append_chapter(chapter, covering_volume_id)

    for chapter in loose_chapters:
        append_chapter(chapter)
    if target is not None and target.outline.strip():
        blocks.append((None, _chapter_block(target, "写作目标", target.outline)))

    # 每个非首区块前有两个换行。可缩减的大纲总有保留的卷纲在前。
    actual_chars = sum(len(text) for _, text in blocks) + 2 * max(0, len(blocks) - 1)
    collapsed: set[int] = set()
    for volume in volumes:
        if actual_chars <= max_chars:
            break
        if volume.id in chapter_outline_cost:
            collapsed.add(volume.id)
            actual_chars -= chapter_outline_cost[volume.id]

    if actual_chars > max_chars:
        raise ContextTooLongError(actual_chars=actual_chars, max_chars=max_chars)
    return "\n\n".join(text for volume_id, text in blocks if volume_id not in collapsed)


def _chapter_block(chapter: ChapterOutline, label: str, text: str) -> str:
    """用全书章序标注大纲或正文片段。"""
    title = f" · {chapter.title}" if chapter.title.strip() else ""
    return f"## 第 {chapter.position} 章{title} · {label}\n{text}"

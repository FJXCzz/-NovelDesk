"""读取续聊附件，保存发送时的引用快照。"""

import json
from typing import Annotated, Literal, NotRequired, TypedDict

from langchain_core.messages import AnyMessage, HumanMessage
from pydantic import BaseModel, ConfigDict, Field, PositiveInt, model_validator

from ..storage.novel.repository import NovelRepository

# 这是检查点中的引用标签字段，由历史接口读取并从模型请求副本移除。
ATTACHMENT_METADATA_KEY = "noveldesk_attachments"
MAX_ATTACHMENTS = 12
MAX_ATTACHMENT_CHARS = 12_000

type AttachmentKind = Literal[
    "overview",
    "setting_card",
    "volume_outline",
    "chapter_outline",
    "prose",
    "chat_quote",
]
_LABELS: dict[AttachmentKind, str] = {
    "overview": "故事概况",
    "setting_card": "设定卡",
    "volume_outline": "卷纲",
    "chapter_outline": "章纲",
    "prose": "正文",
    "chat_quote": "聊天引用",
}


class DraftReference(BaseModel):
    """前端候选在生成批次中的位置。"""

    model_config = ConfigDict(extra="forbid")

    proposal_id: Annotated[str, Field(min_length=1, max_length=128, pattern=r"\S")]
    item_index: Annotated[int, Field(ge=0)]


class ChatAttachment(BaseModel):
    """引用正式资料、画布文字或聊天选区。"""

    model_config = ConfigDict(extra="forbid")

    kind: AttachmentKind
    resource_id: PositiveInt | None = None
    draft: DraftReference | None = None
    label: Annotated[str, Field(min_length=1, max_length=200, pattern=r"\S")] | None = (
        None
    )
    content: Annotated[str, Field(max_length=MAX_ATTACHMENT_CHARS)] | None = None

    @model_validator(mode="after")
    def check_source(self) -> "ChatAttachment":
        """校验正式资料、前端候选和用户附带全文的组合。"""
        if self.kind == "chat_quote":
            if self.resource_id is not None or self.draft is not None:
                raise ValueError("聊天引用不使用小说资料 ID 或候选引用。")
            if self.content is None or not self.content.strip():
                raise ValueError("请提供聊天引用的原文。")
            return self
        if self.draft is not None and (
            self.resource_id is not None or self.content is None
        ):
            raise ValueError("候选附件需要当前内容，且不能同时指定正式资料 ID。")
        if self.kind == "overview" and self.resource_id is not None:
            raise ValueError("故事概况直接引用当前小说，无需资料 ID。")
        if self.kind != "overview" and self.draft is None and self.resource_id is None:
            raise ValueError("请提供资料 ID 或候选引用。")
        return self


class AttachmentReference(TypedDict):
    """历史中的引用信息，旧消息可能只有标签。"""

    kind: AttachmentKind
    label: str
    content: NotRequired[str]
    resource_id: int | None
    draft: dict[str, str | int] | None


def _block(number: int, label: str, content: str) -> str:
    return f"## 引用 {number} · {label}\n{content}"


def render_attachments(message: AnyMessage) -> AnyMessage:
    """只在请求副本上展开快照。旧标签没有原文，不能用现在的资料冒充历史。"""
    if (
        not isinstance(message, HumanMessage)
        or ATTACHMENT_METADATA_KEY not in message.additional_kwargs
    ):
        return message
    extra = dict(message.additional_kwargs)
    refs = extra.pop(ATTACHMENT_METADATA_KEY)
    blocks = [
        _block(i, ref["label"], ref["content"])
        for i, ref in enumerate(refs, 1)
        if "content" in ref
    ]
    content = message.content
    if blocks:
        content = (
            message.text
            + "\n\n以下是用户为本次消息引用的内容。\n\n"
            + "\n\n".join(blocks)
        )
    return message.model_copy(update={"content": content, "additional_kwargs": extra})


class AttachmentBuilder:
    """限定小说范围读取附件，对当前请求应用字符预算。"""

    def __init__(self, repository: NovelRepository) -> None:
        self._repository = repository

    async def build(
        self, novel_id: int, attachments: list[ChatAttachment]
    ) -> list[AttachmentReference]:
        """按输入顺序保存原文。续聊时不重新读取可能已改变的资料。"""
        if len(attachments) > MAX_ATTACHMENTS:
            raise ValueError(f"每条消息最多引用 {MAX_ATTACHMENTS} 份资料。")
        references: list[AttachmentReference] = []
        chars = 0
        for number, attachment in enumerate(attachments, start=1):
            label, content = await self._resolve(novel_id, attachment)
            block = _block(number, label, content)
            # 标题和段落间的两个换行也占用字符预算。
            chars += len(block) + (2 if references else 0)
            if chars > MAX_ATTACHMENT_CHARS:
                raise ValueError(
                    f"本次引用超过 {MAX_ATTACHMENT_CHARS} 字符，请减少引用或缩短选区。"
                )
            references.append(
                {
                    "kind": attachment.kind,
                    "label": label,
                    "content": content,
                    "resource_id": attachment.resource_id,
                    "draft": (
                        {
                            "proposal_id": attachment.draft.proposal_id,
                            "item_index": attachment.draft.item_index,
                        }
                        if attachment.draft is not None
                        else None
                    ),
                }
            )
        return references

    async def _resolve(
        self, novel_id: int, attachment: ChatAttachment
    ) -> tuple[str, str]:
        kind = attachment.kind
        resource_id = attachment.resource_id
        if kind == "chat_quote":
            return attachment.label or _LABELS[kind], attachment.content or ""
        if attachment.draft is not None:
            # 候选只在前端存在，直接采用随请求提交的当前内容。
            label = attachment.label or _LABELS[kind]
            return f"{label}（草稿）", attachment.content or ""

        # 即使有前端覆盖文本，正式资料也先按当前小说查询并校验归属。
        if kind == "overview":
            novel = await self._repository.get_novel(novel_id)
            if novel is not None:
                return _LABELS[kind], _attachment_content(attachment, novel.overview)

        elif kind == "setting_card" and resource_id is not None:
            card = await self._repository.get_setting_card(novel_id, resource_id)
            if card is not None:
                content = attachment.content
                if content is None:
                    content = json.dumps(
                        {
                            "kind": card.kind,
                            "name": card.name,
                            "description": card.description,
                            "current_state": card.current_state,
                        },
                        ensure_ascii=False,
                    )
                return f"设定卡 · {card.name}", content

        elif kind == "volume_outline" and resource_id is not None:
            volume = await self._repository.get_volume(novel_id, resource_id)
            if volume is not None:
                return (
                    _label(f"第 {volume.position} 卷 · 卷纲", volume.title),
                    _attachment_content(attachment, volume.outline),
                )

        elif resource_id is not None:
            chapter = await self._repository.get_chapter(novel_id, resource_id)
            if chapter is not None:
                saved = (
                    chapter.outline if kind == "chapter_outline" else chapter.content
                )
                return (
                    _label(
                        f"第 {chapter.position} 章 · {_LABELS[kind]}", chapter.title
                    ),
                    _attachment_content(attachment, saved),
                )
        raise ValueError(f"引用的{_LABELS[kind]}已不存在或不属于当前小说。")


def _attachment_content(attachment: ChatAttachment, saved: str) -> str:
    """保留显式提交的当前稿，包括空文本。"""
    return saved if attachment.content is None else attachment.content


def _label(label: str, title: str) -> str:
    return f"{label} · {title}" if title else label

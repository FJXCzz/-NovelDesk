"""聊天历史和流式事件的数据结构。"""

from typing import Any, Literal, NotRequired, TypedDict

from ..context.attachments import AttachmentReference
from ..core.tools.proposals import ProposalKind


class ConversationEvent(TypedDict):
    type: Literal["conversation"]
    conversation_id: str


class TextEvent(TypedDict):
    type: Literal["text"]
    text: str


class DoneEvent(TypedDict):
    type: Literal["done"]


class ChatMessage(TypedDict):
    role: Literal["user", "assistant"]
    text: str
    attachments: NotRequired[list[AttachmentReference]]


class ErrorEvent(TypedDict):
    type: Literal["error"]
    message: str


class ProposalEvent(TypedDict):
    type: Literal["canvas_proposal"]
    phase: Literal["start", "delta", "ready", "failed"]
    kind: ProposalKind
    proposal_id: str
    item_index: NotRequired[int]
    update: NotRequired[dict[str, Any]]
    items: NotRequired[list[dict[str, Any]]]
    message: NotRequired[str]


type ChatEvent = ConversationEvent | TextEvent | DoneEvent | ErrorEvent | ProposalEvent

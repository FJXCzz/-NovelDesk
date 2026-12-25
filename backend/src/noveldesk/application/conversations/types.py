"""聊天历史和流式事件的数据结构。"""

from typing import Any, Literal, NotRequired, TypedDict

from pydantic import BaseModel, ConfigDict, Field, PositiveInt, field_validator

from ...context.attachments import AttachmentReference
from ...core.tools.proposals import ProposalKind


class AgentConfig(BaseModel):
    """会话创建时确定的业务工具和 Skill 选择。"""

    model_config = ConfigDict(extra="forbid")

    tool_names: list[str] = Field(default_factory=list)
    skill_ids: list[PositiveInt] = Field(default_factory=list)

    @field_validator("tool_names", "skill_ids")
    @classmethod
    def unique_entries(cls, values: list) -> list:
        return list(dict.fromkeys(values))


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


class ToolFields(TypedDict):
    call_id: str
    name: str
    args: NotRequired[dict[str, Any]]
    result: NotRequired[str]
    skill_name: NotRequired[str]


class ToolEvent(ToolFields):
    type: Literal["tool_call"]
    phase: Literal["generating", "start", "completed", "failed"]


class ToolRecord(ToolFields):
    role: Literal["tool"]
    status: Literal["completed", "failed", "interrupted"]


type HistoryEntry = ChatMessage | ToolRecord


class ContextUsage(TypedDict):
    """已保存会话的输入用量估算和压缩阈值。"""

    estimated_input_tokens: int
    compression_trigger_tokens: int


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


type ChatEvent = (
    ConversationEvent | TextEvent | DoneEvent | ErrorEvent | ProposalEvent | ToolEvent
)

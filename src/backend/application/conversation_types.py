"""聊天历史和流式事件的数据结构。"""

from typing import Literal, TypedDict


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


type ChatEvent = ConversationEvent | TextEvent | DoneEvent

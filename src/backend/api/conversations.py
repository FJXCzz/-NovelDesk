"""小说会话的 HTTP 接口和 SSE 编码。"""

import json
import logging
from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..application.conversation_types import ChatEvent, ChatMessage
from ..application.novel import ConversationNotFoundError, NovelApplication

router = APIRouter(prefix="/novels/{novel_id}/conversations")
logger = logging.getLogger(__name__)


class StartConversationRequest(BaseModel):
    text: str
    preset_id: str
    model_options: dict[str, object] = Field(alias="model_config")
    target_chapter_id: int | None = None
    setting_card_ids: list[int] = Field(default_factory=list)


class SendMessageRequest(BaseModel):
    text: str
    model_options: dict[str, object] | None = Field(default=None, alias="model_config")


async def _application(
    request: Request, novel_id: int
) -> AsyncGenerator[NovelApplication, None]:
    """借用应用实例，直到 FastAPI 完成整个响应。"""
    registry = request.app.state.novel_applications
    with registry.borrow(novel_id) as application:
        yield application


ApplicationDependency = Annotated[
    NovelApplication, Depends(_application, scope="request")
]


@router.post("")
async def start_conversation(
    body: StartConversationRequest, application: ApplicationDependency
) -> StreamingResponse:
    """新建会话并流式返回首轮回复。"""
    events = application.start_conversation(
        body.text,
        preset_id=body.preset_id,
        model_config=body.model_options,
        target_chapter_id=body.target_chapter_id,
        setting_card_ids=body.setting_card_ids,
    )
    return await _stream_response(events)


@router.post("/{conversation_id}/messages")
async def send_message(
    conversation_id: str, body: SendMessageRequest, application: ApplicationDependency
) -> StreamingResponse:
    """流式回复已有会话的新消息。"""
    events = application.send_message(
        conversation_id, body.text, model_config=body.model_options
    )
    return await _stream_response(events)


@router.get("/{conversation_id}/messages")
async def get_history(
    conversation_id: str, application: ApplicationDependency
) -> list[ChatMessage]:
    """返回聊天区可以展示的历史消息。"""
    try:
        return await application.get_history(conversation_id)
    except ConversationNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


async def _stream_response(
    events: AsyncGenerator[ChatEvent, None],
) -> StreamingResponse:
    """先处理会话准备错误，再开启事件流。"""
    try:
        first = await anext(events)
    except ConversationNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    async def encode_events() -> AsyncGenerator[str, None]:
        async with aclosing(events):
            yield _sse(first)
            try:
                async for event in events:
                    yield _sse(event)
            except Exception:
                logger.exception("生成会话回复失败")
                yield _sse({"type": "error", "message": "生成失败，请重试。"})

    return StreamingResponse(
        encode_events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache"},
    )


def _sse(event: ChatEvent | dict[str, str]) -> str:
    """将一个聊天事件编码成一条 SSE 消息。"""
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

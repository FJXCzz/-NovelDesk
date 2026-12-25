"""小说会话的 HTTP 接口和 SSE 编码。"""

import json
import logging
from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Annotated

from anyio import CancelScope
from fastapi import APIRouter, HTTPException, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from starlette.types import Receive, Scope, Send

from ...application.conversations.types import (
    AgentConfig,
    ChatEvent,
    ContextUsage,
    HistoryEntry,
)
from ...application.novel import (
    ConversationBusyError,
    ConversationNotFoundError,
    NovelNotFoundError,
)
from ...application.settings.model_profiles import Effort, ProfileId
from ...context.attachments import MAX_ATTACHMENTS, ChatAttachment
from ...context.initial import (
    DEFAULT_INITIAL_CONTEXT_MAX_CHARS,
    DEFAULT_RECENT_PROSE_CHARS,
)
from .dependencies import ApplicationDependency

router = APIRouter(prefix="/novels/{novel_id}/conversations")
logger = logging.getLogger(__name__)

_SSE_CONTENT = {
    "text/event-stream": {
        "schema": {
            "type": "string",
            "description": (
                "先发送 conversation 事件提供 conversation_id，随后用 text 事件发送文字片段。"
                "canvas_proposal 按 start、delta、ready、failed 更新右侧候选。"
                "成功时以 done 收尾，流开始后生成失败时发送带 message 的 error 事件。"
            ),
        },
    },
}


class StartConversationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    preset_id: str
    agent_config: AgentConfig = Field(
        default_factory=AgentConfig,
        description="首轮选择的业务工具名称与 Skill ID，保存后供续聊使用。",
    )
    model_profile_id: ProfileId | None = None
    reasoning_effort: Effort | None = None
    target_chapter_id: int | None = None
    setting_card_ids: list[int] = Field(default_factory=list)
    max_chars: int = Field(
        default=DEFAULT_INITIAL_CONTEXT_MAX_CHARS,
        gt=0,
        description="首轮小说资料的字符上限。",
    )
    recent_prose_chars: int = Field(
        default=DEFAULT_RECENT_PROSE_CHARS,
        ge=0,
        description="正文模式的近期正文字符上限。设为 0 时，前文只使用大纲。",
    )


class SendMessageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    model_profile_id: ProfileId | None = None
    reasoning_effort: Effort | None = Field(
        default=None,
        description="省略时保留同一配置的覆盖，传 null 恢复所选配置默认值。",
    )
    attachments: list[ChatAttachment] = Field(
        default_factory=list,
        max_length=MAX_ATTACHMENTS,
        description="小说资料、草稿或聊天选区。随消息保存原文，压缩前可持续引用。",
    )


class ConversationSummary(BaseModel):
    """会话选择列表所需的信息。"""

    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    preset: str
    created_at: str
    updated_at: str
    model_profile_id: int | None = None
    reasoning_effort: str | None = None
    agent_config: AgentConfig


@router.get(
    "",
    summary="列出会话",
    description="按更新时间倒序返回指定小说的会话目录。小说存在但没有会话时返回空列表。",
    response_description="会话目录。",
    responses={
        404: {"description": "找不到小说。"},
    },
)
async def list_conversations(
    application: ApplicationDependency,
) -> list[ConversationSummary]:
    """列出当前小说的会话目录。"""
    try:
        conversations = await application.list_conversations()
    except NovelNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    summaries = []
    for row in conversations:
        summary = ConversationSummary.model_validate(row)
        if row.model_config is not None:
            summary.model_profile_id = row.model_config.get("model_profile_id")
            summary.reasoning_effort = row.model_config.get("reasoning_effort")
        summaries.append(summary)
    return summaries


@router.post(
    "",
    response_class=StreamingResponse,
    summary="创建会话并发送首条消息",
    description="按所选预设准备小说资料、提示词与工具和 Skills，登记会话后用 SSE 返回首轮回复。",
    response_description="首轮回复的 SSE 事件流。",
    responses={
        200: {"content": _SSE_CONTENT},
        400: {"description": "消息、预设、模型配置、工具、Skills 或首轮资料无法使用。"},
        404: {"description": "找不到小说。"},
        409: {"description": "小说或会话正在处理。"},
    },
)
async def start_conversation(
    body: StartConversationRequest, application: ApplicationDependency
) -> StreamingResponse:
    """新建会话并流式返回首轮回复。"""
    events = application.start_conversation(
        body.text,
        preset_id=body.preset_id,
        agent_config=body.agent_config,
        model_profile_id=body.model_profile_id,
        reasoning_effort=body.reasoning_effort,
        target_chapter_id=body.target_chapter_id,
        setting_card_ids=body.setting_card_ids,
        max_chars=body.max_chars,
        recent_prose_chars=body.recent_prose_chars,
    )
    return await _stream_response(events)


@router.post(
    "/{conversation_id}/messages",
    response_class=StreamingResponse,
    summary="发送会话消息",
    description="向已有会话发送新消息，可引用资料、切换模型配置或覆盖思考程度。",
    response_description="续聊回复的 SSE 事件流。",
    responses={
        200: {"content": _SSE_CONTENT},
        400: {"description": "消息、模型配置、会话历史或引用资料无法使用。"},
        404: {"description": "找不到当前小说下的会话。"},
        409: {"description": "小说或会话正在处理。"},
    },
)
async def send_message(
    conversation_id: str, body: SendMessageRequest, application: ApplicationDependency
) -> StreamingResponse:
    """流式回复已有会话的新消息。"""
    events = application.send_message(
        conversation_id,
        body.text,
        model_profile_id=body.model_profile_id,
        reasoning_effort=body.reasoning_effort,
        effort_given="reasoning_effort" in body.model_fields_set,
        attachments=body.attachments,
    )
    return await _stream_response(events)


@router.get(
    "/{conversation_id}/messages",
    summary="读取聊天历史",
    description="读取会话已保存的用户消息、引用快照、工具调用记录和助手文本。尚无检查点时返回空列表。",
    response_description="按会话顺序排列的聊天消息。",
    responses={
        404: {"description": "找不到当前小说下的会话。"},
    },
)
async def get_history(
    conversation_id: str, application: ApplicationDependency
) -> list[HistoryEntry]:
    """返回聊天区可以展示的历史消息。"""
    try:
        return await application.get_history(conversation_id)
    except ConversationNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.get(
    "/{conversation_id}/context-usage",
    summary="读取会话上下文用量",
    description="估算已保存的模型上下文用量，并返回当前全局压缩阈值。",
    response_description="估算输入 token 和压缩触发阈值。",
    responses={404: {"description": "找不到当前小说下的会话。"}},
)
async def get_context_usage(
    conversation_id: str, application: ApplicationDependency
) -> ContextUsage:
    try:
        return await application.get_context_usage(conversation_id)
    except ConversationNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


class RenameConversationRequest(BaseModel):
    """会话名称输入。"""

    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]


@router.patch(
    "/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="重命名会话",
    description="修改当前小说下指定会话的标题。",
    responses={
        404: {"description": "找不到当前小说下的会话。"},
        409: {"description": "小说或会话正在删除。"},
    },
)
async def rename_conversation(
    conversation_id: str,
    payload: RenameConversationRequest,
    application: ApplicationDependency,
) -> Response:
    try:
        await application.rename_conversation(conversation_id, payload.title)
    except ConversationNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ConversationBusyError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除会话",
    description="删除会话检查点和会话目录记录。该会话正在生成或删除时返回冲突。",
    response_description="会话已删除，响应体为空。",
    responses={
        404: {"description": "找不到当前小说下的会话。"},
        409: {"description": "小说正在删除，或会话正在生成或删除。"},
    },
)
async def delete_conversation(
    conversation_id: str, application: ApplicationDependency
) -> Response:
    try:
        await application.delete_conversation(conversation_id)
    except ConversationNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ConversationBusyError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class ConversationStreamingResponse(StreamingResponse):
    """在响应结束或断开后关闭 Agent 的事件流。"""

    def __init__(
        self,
        content: AsyncGenerator[str, None],
        events: AsyncGenerator[ChatEvent, None],
    ) -> None:
        super().__init__(
            content,
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache"},
        )
        self._events = events
        self._content = content

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            # 连接取消时也要执行生成器的 finally，释放会话运行标记。
            with CancelScope(shield=True):
                await self._content.aclose()
                # 编码器可能尚未启动，仍需主动关闭已经取过首个事件的业务生成器。
                await self._events.aclose()


async def _stream_response(
    events: AsyncGenerator[ChatEvent, None],
) -> StreamingResponse:
    """先处理会话准备错误，再开启事件流。"""
    # 先推进业务生成器，准备阶段的错误还能用 HTTP 状态码返回。
    try:
        first = await anext(events)
    except (ConversationNotFoundError, NovelNotFoundError) as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ConversationBusyError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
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

    return ConversationStreamingResponse(encode_events(), events)


def _sse(event: ChatEvent) -> str:
    """将一个聊天事件编码成一条 SSE 消息。"""
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

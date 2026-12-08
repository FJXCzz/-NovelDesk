"""在调用写作模型前压缩旧历史并组装本次请求。"""

import logging
from collections.abc import Awaitable, Callable
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain_core.tools import BaseTool
from langgraph.runtime import Runtime

from ....context.compression import (
    CompressionRecord,
    plan_compression,
    summarize_compression,
)
from ...llm.config import LLMConfig
from ...llm.factory import create_model
from ...runtime_context import AgentRuntimeContext
from .messages import EMPTY_COMPRESSION, WRITING_PREFIX_MESSAGES, prepare_model_messages
from .state import WritingAgentState

logger = logging.getLogger(__name__)


class CompressionMiddleware(AgentMiddleware):
    """超限时生成滚动摘要，把成功结果交给检查点。"""

    def __init__(
        self,
        *,
        trigger_tokens: int,
        keep_recent_turns: int,
        load_summary_config: Callable[[], Awaitable[LLMConfig]],
        tools: list[BaseTool | dict[str, Any]],
    ) -> None:
        self._trigger_tokens = trigger_tokens
        self._keep_recent_turns = keep_recent_turns
        self._load_summary_config = load_summary_config
        self._tools = tools

    def before_model(
        self, state: WritingAgentState, runtime: Runtime
    ) -> dict[str, CompressionRecord] | None:
        """为新会话初始化压缩记录，异步聊天在下面的钩子中执行压缩。"""
        if "compression" not in state:
            return {"compression": EMPTY_COMPRESSION.copy()}
        return None

    async def abefore_model(
        self, state: WritingAgentState, runtime: Runtime
    ) -> dict[str, CompressionRecord] | None:
        initial = self.before_model(state, runtime)
        record = state.get("compression", EMPTY_COMPRESSION)
        messages = state.get("messages", [])
        model_messages = prepare_model_messages(
            messages, record, _attachment_context(runtime)
        )
        plan = plan_compression(
            messages,
            model_messages,
            record,
            trigger_tokens=self._trigger_tokens,
            keep_recent_turns=self._keep_recent_turns,
            preserve_prefix=WRITING_PREFIX_MESSAGES,
            tools=self._tools,
        )
        if plan is None:
            return initial

        try:
            model = create_model(await self._load_summary_config())
            return {"compression": await summarize_compression(model, plan)}
        except Exception as error:  # noqa: BLE001
            # 摘要失败时，保留旧状态并交由会话模型按原请求继续。
            logger.warning("自动压缩失败，沿用已有上下文：%s", type(error).__name__)
            return initial


def _attachment_context(runtime: Runtime) -> str:
    context = runtime.context
    return context.model_context if isinstance(context, AgentRuntimeContext) else ""


class ModelMessagesMiddleware(AgentMiddleware):
    """将派生后的消息用于当次模型调用。"""

    def _prepare_request(self, request):
        messages = prepare_model_messages(
            request.messages,
            request.state.get("compression", EMPTY_COMPRESSION),
            _attachment_context(request.runtime),
        )
        if messages is request.messages:
            return request
        return request.override(messages=messages)

    def wrap_model_call(self, request, handler):
        """使用组装后的消息同步调用模型。"""
        return handler(self._prepare_request(request))

    async def awrap_model_call(self, request, handler):
        """使用组装后的消息异步调用模型。"""
        return await handler(self._prepare_request(request))

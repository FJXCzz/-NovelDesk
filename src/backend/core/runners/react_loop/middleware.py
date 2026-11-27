"""补齐会话状态，并为本次模型请求组装消息。"""

from langchain.agents.middleware import AgentMiddleware
from langgraph.runtime import Runtime

from .messages import build_model_messages
from .state import CompressionRecord, WritingAgentState


class CompressionMiddleware(AgentMiddleware):
    """初始化空压缩记录，摘要生成会在此钩子实现。"""

    def before_model(
        self, state: WritingAgentState, runtime: Runtime
    ) -> dict[str, CompressionRecord] | None:
        """给首次运行和没有该字段的旧检查点补齐空记录。"""
        if "compression" not in state:
            return {"compression": {"summary": None, "through_message_id": None}}
        return None

    async def abefore_model(
        self, state: WritingAgentState, runtime: Runtime
    ) -> dict[str, CompressionRecord] | None:
        """在异步运行中沿用相同的初始化逻辑。"""
        return self.before_model(state, runtime)


class ModelMessagesMiddleware(AgentMiddleware):
    """将派生后的消息用于当次模型调用。"""

    def _prepare_request(self, request):
        """读取压缩记录，只在有效摘要改变输入时覆盖请求。"""
        compression = request.state.get("compression")
        if compression is None:
            return request
        messages = build_model_messages(request.messages, compression)
        if messages is request.messages:
            return request
        return request.override(messages=messages)

    def wrap_model_call(self, request, handler):
        """使用组装后的消息同步调用模型。"""
        return handler(self._prepare_request(request))

    async def awrap_model_call(self, request, handler):
        """使用组装后的消息异步调用模型。"""
        return await handler(self._prepare_request(request))

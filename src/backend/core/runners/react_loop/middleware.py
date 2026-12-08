"""补齐会话状态，并为本次模型请求组装消息。"""

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import HumanMessage
from langgraph.runtime import Runtime

from ....context.attachments import ATTACHMENT_METADATA_KEY
from ...runtime_context import AgentRuntimeContext
from .messages import build_model_messages
from .state import CompressionRecord, WritingAgentState


class CompressionMiddleware(AgentMiddleware):
    """初始化空压缩记录，摘要生成会在此钩子实现。"""

    def before_model(
        self, state: WritingAgentState, runtime: Runtime
    ) -> dict[str, CompressionRecord] | None:
        """首次运行时初始化压缩记录。"""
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
        """依次应用历史摘要、清理引用元数据，并附上本轮模型资料。"""
        # 先派生摘要视图，再处理请求副本上的附件。检查点继续保存原始消息。
        compression = request.state.get("compression")
        messages = (
            build_model_messages(request.messages, compression)
            if compression is not None
            else request.messages
        )
        # 历史引用标签用于界面展示，发给供应商的消息副本移除该内部字段。
        for index, message in enumerate(messages):
            if (
                isinstance(message, HumanMessage)
                and ATTACHMENT_METADATA_KEY in message.additional_kwargs
            ):
                if messages is request.messages:
                    messages = list(messages)
                extra = dict(message.additional_kwargs)
                del extra[ATTACHMENT_METADATA_KEY]
                messages[index] = message.model_copy(
                    update={"additional_kwargs": extra}
                )

        context = request.runtime.context
        if isinstance(context, AgentRuntimeContext) and context.model_context:
            # 附件原文只进入本轮模型请求，检查点保留用户文字和轻量引用。
            for index in range(len(messages) - 1, -1, -1):
                message = messages[index]
                if isinstance(message, HumanMessage):
                    enriched = message.model_copy(
                        update={"content": f"{message.text}\n\n{context.model_context}"}
                    )
                    messages = [*messages[:index], enriched, *messages[index + 1 :]]
                    break
        if messages is request.messages:
            return request
        return request.override(messages=messages)

    def wrap_model_call(self, request, handler):
        """使用组装后的消息同步调用模型。"""
        return handler(self._prepare_request(request))

    async def awrap_model_call(self, request, handler):
        """使用组装后的消息异步调用模型。"""
        return await handler(self._prepare_request(request))

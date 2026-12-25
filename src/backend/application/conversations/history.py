"""将检查点中的完整历史转换为聊天区展示记录。"""

from langchain_core.messages import AIMessage, AnyMessage, HumanMessage, ToolMessage

from ...context.attachments import ATTACHMENT_METADATA_KEY
from ...context.messages import WRITING_PREFIX_MESSAGES
from .tool_records import ToolHistory
from .types import ChatMessage, HistoryEntry


def build_chat_history(messages: list[AnyMessage]) -> list[HistoryEntry]:
    """隐藏首轮资料，按调用 ID 把工具结果回填到调用位置。"""
    tools = ToolHistory()
    history: list[HistoryEntry] = []
    # 开头两条供模型使用，聊天区从用户首次输入开始展示。
    for message in messages[WRITING_PREFIX_MESSAGES:]:
        if isinstance(message, HumanMessage):
            entry: ChatMessage = {"role": "user", "text": message.text}
            references = message.additional_kwargs.get(ATTACHMENT_METADATA_KEY)
            if isinstance(references, list) and references:
                entry["attachments"] = references
            history.append(entry)
        elif isinstance(message, AIMessage):
            if message.text:
                history.append({"role": "assistant", "text": message.text})
            history.extend(tools.start(message))
        elif isinstance(message, ToolMessage):
            tools.finish(message)
    return history

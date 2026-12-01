"""从已保存的历史派生本次模型请求的消息。"""

from langchain_core.messages import AnyMessage, HumanMessage, ToolMessage

from .state import CompressionRecord

_PRESERVED_PREFIX_MESSAGES = 2


def build_model_messages(
    messages: list[AnyMessage], compression: CompressionRecord
) -> list[AnyMessage]:
    """保留开头两条和摘要边界之后的原文，用摘要替换中间消息。"""
    summary = compression["summary"]
    end_id = compression["through_message_id"]
    if not summary or end_id is None:
        return messages

    # 从第三条开始找边界，保护系统提示词和首轮小说资料。
    for index, message in enumerate(
        messages[_PRESERVED_PREFIX_MESSAGES:], start=_PRESERVED_PREFIX_MESSAGES
    ):
        if message.id == end_id:
            prefix = messages[:_PRESERVED_PREFIX_MESSAGES]
            suffix = messages[index + 1 :]
            # 避免切断工具调用与其结果，遇到这种边界时沿用原始历史。
            if isinstance(messages[_PRESERVED_PREFIX_MESSAGES], ToolMessage) or (
                suffix and isinstance(suffix[0], ToolMessage)
            ):
                return messages
            return [
                *prefix,
                HumanMessage(content=f"以下是此前的对话摘要：\n{summary}"),
                *suffix,
            ]

    # 找不到覆盖边界时保留原文，方便继续使用旧状态或分支。
    return messages

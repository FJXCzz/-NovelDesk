"""将检查点历史和引用快照组装成模型消息。"""

from langchain_core.messages import AnyMessage

from ....context.attachments import render_attachments
from ....context.compression import CompressionRecord, build_model_messages

# 首条是系统提示词，第二条是开聊时选入的小说资料。
WRITING_PREFIX_MESSAGES = 2
EMPTY_COMPRESSION: CompressionRecord = {"summary": None, "through_message_id": None}


def prepare_model_messages(
    messages: list[AnyMessage], record: CompressionRecord
) -> list[AnyMessage]:
    """应用历史摘要、清理引用元数据，并展开每条消息的引用。"""
    prepared = build_model_messages(
        messages, record, preserve_prefix=WRITING_PREFIX_MESSAGES
    )
    for index, message in enumerate(prepared):
        rendered = render_attachments(message)
        if rendered is not message:
            if prepared is messages:
                prepared = list(messages)
            prepared[index] = rendered
    return prepared

"""将检查点历史和本轮临时资料组装成模型消息。"""

from langchain_core.messages import AnyMessage, HumanMessage

from ....context.attachments import ATTACHMENT_METADATA_KEY
from ....context.compression import CompressionRecord, build_model_messages

# 首条是系统提示词，第二条是开聊时选入的小说资料。
WRITING_PREFIX_MESSAGES = 2
EMPTY_COMPRESSION: CompressionRecord = {"summary": None, "through_message_id": None}


def prepare_model_messages(
    messages: list[AnyMessage], record: CompressionRecord, model_context: str
) -> list[AnyMessage]:
    """应用历史摘要、清理引用元数据，并附上本轮资料。"""
    prepared = build_model_messages(
        messages, record, preserve_prefix=WRITING_PREFIX_MESSAGES
    )
    for index, message in enumerate(prepared):
        if (
            isinstance(message, HumanMessage)
            and ATTACHMENT_METADATA_KEY in message.additional_kwargs
        ):
            if prepared is messages:
                prepared = list(messages)
            extra = dict(message.additional_kwargs)
            del extra[ATTACHMENT_METADATA_KEY]
            prepared[index] = message.model_copy(update={"additional_kwargs": extra})

    if model_context:
        for index in range(len(prepared) - 1, -1, -1):
            message = prepared[index]
            if isinstance(message, HumanMessage):
                enriched = message.model_copy(
                    update={"content": f"{message.text}\n\n{model_context}"}
                )
                return [*prepared[:index], enriched, *prepared[index + 1 :]]
    return prepared

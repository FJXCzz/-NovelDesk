"""将一次 Agent 运行的文字与候选稿转换为应用事件。"""

from collections.abc import AsyncGenerator
from contextlib import aclosing

from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, ToolMessage
from langgraph.graph.state import CompiledStateGraph

from ...core.runtime_context import AgentRuntimeContext
from .proposal_stream import ProposalStream
from .tool_records import call_events, generating_events, result_event
from .types import ChatEvent


async def stream_reply(
    agent: CompiledStateGraph,
    conversation_id: str,
    messages: list[BaseMessage],
    context: AgentRuntimeContext,
) -> AsyncGenerator[ChatEvent, None]:
    """复用同一条应用事件流发送助手文字与候选稿。"""
    yield {"type": "conversation", "conversation_id": conversation_id}
    proposals = ProposalStream()
    generating: set[str] = set()
    stream = agent.astream(
        {"messages": messages},
        config={"configurable": {"thread_id": conversation_id}},
        context=context,
        # 分片用于预览，节点更新负责校对调用，工具自定义事件交付完整候选。
        stream_mode=["messages", "updates", "custom"],
        durability="async",
        version="v2",
    )
    try:
        async with aclosing(stream):
            async for part in stream:
                if part["type"] == "messages":
                    message, _metadata = part["data"]
                    if isinstance(message, AIMessage):
                        if message.text:
                            yield {"type": "text", "text": message.text}
                        if isinstance(message, AIMessageChunk):
                            for event in generating_events(message, generating):
                                yield event
                            for event in proposals.chunks(message):
                                yield event
                elif part["type"] == "custom" and isinstance(part["data"], dict):
                    for event in proposals.complete(part["data"]):
                        yield event
                elif part["type"] == "updates":
                    for node, update in part["data"].items():
                        if not isinstance(update, dict):
                            continue
                        for message in update.get("messages") or []:
                            if node == "model" and isinstance(message, AIMessage):
                                generating.clear()
                                for event in call_events(message):
                                    yield event
                                for event in proposals.model_result(message):
                                    yield event
                            elif node == "tools" and isinstance(message, ToolMessage):
                                yield result_event(message)
                                for event in proposals.tool_result(message):
                                    yield event
    except Exception:
        for event in proposals.unfinished():
            yield event
        raise
    for event in proposals.unfinished():
        yield event
    yield {"type": "done"}

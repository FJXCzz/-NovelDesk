"""将一次 Agent 运行的文字与候选稿转换为应用事件。"""

import json
from collections.abc import AsyncGenerator
from contextlib import aclosing
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, ToolMessage
from langgraph.graph.state import CompiledStateGraph
from pydantic_core import from_json

from ..core.runtime_context import AgentRuntimeContext
from ..core.tools.proposals import PROPOSAL_KINDS, ProposalKind
from .conversation_types import ChatEvent
from .tool_records import call_events, generating_events, result_event

_TEXT_FIELDS = {
    "prose": "content",
    "overview": "overview",
    "volume_outline": "outline",
    "chapter_outline": "outline",
}
_MISSING_RESULT = "候选稿参数无效，或工具未返回完整稿件。"


@dataclass
class _Proposal:
    """跟踪一次工具调用的参数片段，以及已经发送的预览。"""

    kind: ProposalKind
    proposal_id: str = field(default_factory=lambda: uuid4().hex)
    # 原始参数可以包含半截 JSON，displayed 记录前端已经看过的实际内容。
    arguments: str = ""
    displayed: dict[int, str | dict[str, Any]] = field(default_factory=dict)

    def event(self, phase: str, **payload: Any) -> ChatEvent:
        return {
            "type": "canvas_proposal",
            "phase": phase,
            "kind": self.kind,
            "proposal_id": self.proposal_id,
            **payload,
        }

    def append(self, fragment: str) -> list[ChatEvent]:
        """尝试从新参数片段中得出预览，完整稿由工具校验后提交。"""
        if not fragment:
            return []
        self.arguments += fragment
        try:
            # 参数可能断在字符串或转义符中间。解析器只交回当时可读的内容。
            data = from_json(self.arguments, allow_partial="trailing-strings")
        except ValueError:
            return []
        if not isinstance(data, dict):
            return []

        if self.kind in ("prose", "overview"):
            items = [data]
        else:
            items = data.get("items", [])
            if not isinstance(items, list):
                return []

        if self.kind == "setting_card":
            # 下一项出现后，前一项已经闭合。最后一项在整个 JSON 闭合时也可预览。
            try:
                json.loads(self.arguments)
            except ValueError:
                items = items[:-1]
            return self._card_previews(items)

        field_name = _TEXT_FIELDS[self.kind]
        events = []
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            current = item.get(field_name)
            previous = self.displayed.get(index, "")
            if not isinstance(current, str) or not isinstance(previous, str):
                continue
            # 只追加确定的新文字，先前的预览最终统一用 ready 中的完整稿校准。
            if not current.startswith(previous) or previous == current:
                continue
            self.displayed[index] = current
            events.append(
                self.event(
                    "delta",
                    item_index=index,
                    update={
                        "op": "append_text",
                        "field": field_name,
                        "text": current[len(previous) :],
                    },
                )
            )
        return events

    def _card_previews(self, items: list) -> list[ChatEvent]:
        events = []
        for index, item in enumerate(items):
            if index in self.displayed or not isinstance(item, dict):
                continue
            # 状态工具仅提交原名和状态，完整基础资料会在 ready 时补齐。
            if isinstance(item.get("current_state"), dict) and isinstance(
                item.get("target_name"), str
            ):
                preview = {
                    "name": item["target_name"],
                    "current_state": item["current_state"],
                }
            elif isinstance(item.get("kind"), str) and isinstance(
                item.get("name"), str
            ):
                preview = {
                    key: item[key]
                    for key in ("kind", "name", "description", "default_load")
                    if key in item
                }
            else:
                continue
            self.displayed[index] = preview
            events.append(
                self.event(
                    "delta",
                    item_index=index,
                    update={"op": "preview_item", "data": preview},
                )
            )
        return events


class _ProposalStream:
    """在一轮聊天内关联模型片段、工具调用与最终候选。"""

    def __init__(self) -> None:
        self._pending: dict[str, _Proposal] = {}
        # index 只在一次模型响应内有效，下一步模型调用可以重新使用同一个 index。
        self._indices: dict[int, _Proposal] = {}
        self._finished: set[str] = set()

    def chunks(self, message: AIMessageChunk) -> list[ChatEvent]:
        """从助手流识别候选工具，收集其尚在生成的参数。"""
        events = []
        for chunk in message.tool_call_chunks:
            index = chunk.get("index")
            call_id = chunk.get("id")
            name = chunk.get("name")
            proposal = self._pending.get(call_id) if call_id else None
            if proposal is None and index is not None:
                proposal = self._indices.get(index)
            if proposal is None and name in PROPOSAL_KINDS:
                if call_id in self._finished:
                    continue
                proposal = _Proposal(PROPOSAL_KINDS[name])
                events.append(proposal.event("start"))
            if proposal is None:
                continue
            if index is not None:
                self._indices[index] = proposal
            if call_id:
                self._pending[call_id] = proposal
            events.extend(proposal.append(chunk.get("args") or ""))
        return events

    def model_result(self, message: AIMessage) -> list[ChatEvent]:
        """以模型节点的完整结果绑定调用 ID，并处理无分片或无效参数。"""
        events = []
        # 保留调用在原始响应中的位置，避免无效参数导致有效调用的索引偏移。
        raw = message.additional_kwargs.get("tool_calls")
        indices = (
            {
                entry["id"]: index
                for index, entry in enumerate(raw)
                if isinstance(entry, dict) and isinstance(entry.get("id"), str)
            }
            if isinstance(raw, list)
            else {}
        )
        for index, call in enumerate(message.tool_calls):
            call_id = call.get("id")
            name = call.get("name")
            if name not in PROPOSAL_KINDS or not call_id or call_id in self._finished:
                continue
            if call_id not in self._pending:
                proposal = self._indices.get(indices.get(call_id, index))
                if proposal is None or proposal.kind != PROPOSAL_KINDS[name]:
                    proposal = _Proposal(PROPOSAL_KINDS[name])
                    events.append(proposal.event("start"))
                self._pending[call_id] = proposal

        for call in message.invalid_tool_calls:
            call_id = call.get("id")
            name = call.get("name")
            if call_id and call_id in self._finished:
                continue
            proposal = self._pending.pop(call_id, None)
            if proposal is None and name in PROPOSAL_KINDS:
                proposal = _Proposal(PROPOSAL_KINDS[name])
                events.append(proposal.event("start"))
            if proposal is not None:
                events.append(proposal.event("failed", message=_MISSING_RESULT))
                if call_id:
                    self._finished.add(call_id)
                self._indices = {
                    index: pending
                    for index, pending in self._indices.items()
                    if pending is not proposal
                }

        # 完整模型结果仍未绑定的分片预览无法收到工具回执，在此结束。
        bound = {proposal.proposal_id for proposal in self._pending.values()}
        emitted = set()
        for proposal in self._indices.values():
            if proposal.proposal_id not in bound | emitted:
                events.append(proposal.event("failed", message=_MISSING_RESULT))
                emitted.add(proposal.proposal_id)
        self._indices.clear()
        return events

    def complete(self, data: dict) -> list[ChatEvent]:
        """把工具提交的完整结果关联到此前的候选预览。"""
        call_id = data.get("proposal_tool")
        if not isinstance(call_id, str):
            return []
        proposal = self._pending.pop(call_id, None)
        if proposal is None:
            return []
        self._finished.add(call_id)
        if "items" in data:
            items = [
                {"item_index": index, **item}
                for index, item in enumerate(data["items"])
            ]
            return [proposal.event("ready", items=items)]
        return [proposal.event("failed", message=data["message"])]

    def tool_result(self, message: ToolMessage) -> list[ChatEvent]:
        """参数验证失败时工具可能未执行，用错误回执结束候选。"""
        if message.status == "error":
            return self.complete(
                {"proposal_tool": message.tool_call_id, "message": _MISSING_RESULT}
            )
        return []

    def unfinished(self) -> list[ChatEvent]:
        """一轮结束时关闭仍未收到正式结果的候选，按批次去重。"""
        proposals = {
            proposal.proposal_id: proposal
            for proposal in [*self._pending.values(), *self._indices.values()]
        }
        self._pending.clear()
        self._indices.clear()
        return [
            proposal.event("failed", message=_MISSING_RESULT)
            for proposal in proposals.values()
        ]


async def stream_reply(
    agent: CompiledStateGraph,
    conversation_id: str,
    messages: list[BaseMessage],
    context: AgentRuntimeContext,
) -> AsyncGenerator[ChatEvent, None]:
    """复用同一条应用事件流发送助手文字与候选稿。"""
    yield {"type": "conversation", "conversation_id": conversation_id}
    proposals = _ProposalStream()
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

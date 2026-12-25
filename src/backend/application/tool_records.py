"""将模型调用和工具回执配对，供实时聊天与历史记录共用。"""

from langchain_core.messages import AIMessage, AIMessageChunk, ToolMessage

from .conversation_types import ToolEvent, ToolRecord


def call_events(message: AIMessage) -> list[ToolEvent]:
    """以模型节点的完整参数为准，不向聊天发送尚未闭合的 JSON。"""
    events: list[ToolEvent] = []
    for call in message.tool_calls:
        if call.get("id"):
            events.append(
                {
                    "type": "tool_call",
                    "phase": "start",
                    "name": call["name"],
                    "call_id": call["id"],
                    "args": call["args"],
                }
            )
    for invalid in message.invalid_tool_calls:
        if invalid.get("id"):
            events.append(
                {
                    "type": "tool_call",
                    "phase": "failed",
                    "name": invalid.get("name") or "未知工具",
                    "call_id": invalid["id"],
                    "result": "工具参数无法解析。",
                }
            )
    return events


def result_event(message: ToolMessage) -> ToolEvent:
    """只暴露用于显示的 Skill 名称，避免将内部 artifact 整体发送。"""
    event: ToolEvent = {
        "type": "tool_call",
        "phase": "failed" if message.status == "error" else "completed",
        "call_id": message.tool_call_id,
        "name": message.name or "",
        "result": message.text,
    }
    if isinstance(message.artifact, dict) and isinstance(
        message.artifact.get("skill_name"), str
    ):
        event["skill_name"] = message.artifact["skill_name"]
    return event


class ToolHistory:
    """在调用出现处预留记录，按 ID 回填乱序到达的结果。"""

    def __init__(self):
        self.pending: dict[str, ToolRecord] = {}

    def start(self, message: AIMessage) -> list[ToolRecord]:
        rows = []
        for event in call_events(message):
            row: ToolRecord = {
                "role": "tool",
                "name": event["name"],
                "call_id": event["call_id"],
                "status": "interrupted",
            }
            if event["phase"] == "failed":
                row.update(status="failed", result=event["result"])
            else:
                row["args"] = event["args"]
                self.pending[row["call_id"]] = row
            rows.append(row)
        return rows

    def finish(self, message: ToolMessage) -> None:
        row = self.pending.pop(message.tool_call_id, None)
        if row is None:
            return
        event = result_event(message)
        row.update(status=event["phase"], result=event["result"])
        if "skill_name" in event:
            row["skill_name"] = event["skill_name"]


def generating_events(message: AIMessageChunk, seen: set[str]) -> list[ToolEvent]:
    """分片中已有名称和 ID 时提前展示；没有分片的模型直接走 start。"""
    events = []
    for chunk in message.tool_call_chunks:
        key = chunk.get("id")
        name = chunk.get("name")
        if key and name and key not in seen:
            seen.add(key)
            events.append(
                {
                    "type": "tool_call",
                    "phase": "generating",
                    "call_id": key,
                    "name": name,
                }
            )
    return events

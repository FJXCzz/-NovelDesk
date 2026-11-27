"""写作 Agent 的会话状态。"""

from typing import TypedDict

from langchain.agents import AgentState


class CompressionRecord(TypedDict):
    """保存当前摘要和它覆盖到的最后一条原始消息 ID。"""

    summary: str | None
    through_message_id: str | None


class WritingAgentState(AgentState):
    """在框架的消息历史之外保存当前压缩记录。"""

    compression: CompressionRecord

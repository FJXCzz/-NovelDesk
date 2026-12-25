"""写作 Agent 的会话状态。"""

from langchain.agents import AgentState

from ....context.compression import CompressionRecord


class WritingAgentState(AgentState):
    """在框架的消息历史之外保存当前压缩记录。"""

    compression: CompressionRecord

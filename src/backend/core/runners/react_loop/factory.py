"""组装写作 Agent 的 ReAct 工具循环。"""

from collections.abc import Callable, Sequence
from typing import Any

from langchain.agents import create_agent
from langchain_core.language_models import BaseChatModel
from langchain_core.tools import BaseTool
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph.state import CompiledStateGraph

from ...runtime_context import AgentRuntimeContext
from .middleware import CompressionMiddleware, ModelMessagesMiddleware
from .state import WritingAgentState


def create_writing_agent(
    model: BaseChatModel,
    tools: Sequence[BaseTool | Callable[..., Any] | dict[str, Any]],
    checkpointer: BaseCheckpointSaver,
) -> CompiledStateGraph:
    """用指定模型、工具和保存器创建可复用的写作 Agent。"""
    return create_agent(
        model=model,
        tools=tools,
        state_schema=WritingAgentState,
        # 声明运行上下文的结构，实际数据由每次 astream 调用传入。
        context_schema=AgentRuntimeContext,
        checkpointer=checkpointer,
        middleware=[CompressionMiddleware(), ModelMessagesMiddleware()],
    )

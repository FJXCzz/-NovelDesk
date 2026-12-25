"""按需读取会话已选择的 Skill。"""

from typing import Annotated

from langchain.tools import ToolRuntime, tool
from langchain_core.messages import ToolMessage
from pydantic import Field, PositiveInt

from ..runtime_context import AgentRuntimeContext


@tool
async def load_skill(
    skill_id: Annotated[
        PositiveInt, Field(description="系统提示词中列出的 Skill ID。")
    ],
    runtime: ToolRuntime[AgentRuntimeContext],
) -> ToolMessage:
    """任务需要某个 Skill 的详细指南时，按目录中的 ID 读取完整内容，并依照指南完成任务。"""

    def failure(reason: str) -> ToolMessage:
        return ToolMessage(
            reason, name="load_skill", tool_call_id=runtime.tool_call_id, status="error"
        )

    context = runtime.context
    if skill_id not in context.allowed_skill_ids:
        return failure("该 Skill 不在当前会话的可用范围内。")
    skill = await context.skill_repository.get(skill_id)
    if skill is None:
        return failure("该 Skill 不存在或已删除，无法读取。")
    return ToolMessage(
        skill.content,
        name="load_skill",
        tool_call_id=runtime.tool_call_id,
        artifact={"skill_name": skill.name},
    )

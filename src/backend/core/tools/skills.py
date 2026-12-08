"""按需读取会话已选择的 Skill。"""

from typing import Annotated

from langchain.tools import ToolRuntime, tool
from pydantic import Field, PositiveInt

from ..runtime_context import AgentRuntimeContext


@tool
async def load_skill(
    skill_id: Annotated[
        PositiveInt, Field(description="系统提示词中列出的 Skill ID。")
    ],
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str:
    """任务需要某个 Skill 的详细指南时，按目录中的 ID 读取完整内容，并依照指南完成任务。"""
    context = runtime.context
    if skill_id not in context.allowed_skill_ids:
        return "该 Skill 不在当前会话的可用范围内。"
    skill = await context.skill_repository.get(skill_id)
    if skill is None or not skill.enabled:
        return "该 Skill 已停用或删除，无法读取。"
    return skill.content

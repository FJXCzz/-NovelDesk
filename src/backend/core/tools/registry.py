"""内置业务工具的统一目录与按名称选择。"""

from collections.abc import Sequence

from langchain_core.tools import BaseTool

from .proposals import PROPOSAL_TOOLS
from .skills import load_skill

# 新增业务工具时在此注册，设置 API 与新会话使用同一目录。
_TOOLS = {tool.name: tool for tool in PROPOSAL_TOOLS}


def list_tools() -> list[BaseTool]:
    """返回可供用户勾选的全部工具。"""
    return list(_TOOLS.values())


def select_tools(names: Sequence[str], *, with_skills: bool) -> list[BaseTool]:
    """按稳定的目录顺序选择工具；选了 Skill 时自动加入读取工具。"""
    unknown = set(names) - _TOOLS.keys()
    if unknown:
        raise ValueError(f"未知工具：{', '.join(sorted(unknown))}。")
    tools = [tool for name, tool in _TOOLS.items() if name in names]
    if with_skills:
        tools.append(load_skill)
    return tools

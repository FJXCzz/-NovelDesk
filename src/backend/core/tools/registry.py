"""内置业务工具的统一目录与按名称选择。"""

from collections.abc import Sequence

from langchain_core.tools import BaseTool

from .proposals import (
    propose_chapter_outlines,
    propose_overview,
    propose_prose,
    propose_setting_card_states,
    propose_setting_cards,
    propose_volume_outlines,
)
from .skills import load_skill

# 新增业务工具时登记工具实例和显示名称，模型描述来自工具本身。
_TOOLS = {
    tool.name: (tool, display_name)
    for tool, display_name in (
        (propose_prose, "生成正文"),
        (propose_overview, "生成故事概况"),
        (propose_setting_cards, "创作设定卡"),
        (propose_setting_card_states, "更新设定卡状态"),
        (propose_volume_outlines, "生成卷纲"),
        (propose_chapter_outlines, "生成章纲"),
    )
}


def list_tools() -> list[tuple[BaseTool, str]]:
    """返回可供用户勾选的工具实例与显示名称。"""
    return list(_TOOLS.values())


def select_tools(names: Sequence[str], *, with_skills: bool) -> list[BaseTool]:
    """按稳定的目录顺序选择工具；选了 Skill 时自动加入读取工具。"""
    unknown = set(names) - _TOOLS.keys()
    if unknown:
        raise ValueError(f"未知工具：{', '.join(sorted(unknown))}。")
    tools = [tool for name, (tool, _) in _TOOLS.items() if name in names]
    if with_skills:
        tools.append(load_skill)
    return tools

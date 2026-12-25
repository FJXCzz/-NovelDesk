"""组装新会话的系统提示词。"""

from collections.abc import Sequence


def build_system_prompt(
    base_prompt: str, skills: Sequence[tuple[int, str, str]]
) -> str:
    """在默认正文后追加已选 Skill 的加载指引和目录。"""
    if not skills:
        return base_prompt
    lines = [
        "## 可按需加载的 Skills",
        "",
        "以下是本会话可用的 Skills。",
        "任务与某项 Skill 相关时，先调用 load_skill，传入列出的 ID 读取完整指南，",
        "并遵循其中适用于当前任务的要求。",
        "",
        "已经加载且完整指南仍在当前上下文中的 Skill 无须重复加载。",
        "普通聊天和创意讨论通常无须加载资料创作规范。",
        "",
        *(
            f"- ID {skill_id} | {name}: {description}"
            for skill_id, name, description in skills
        ),
    ]
    return base_prompt + "\n\n" + "\n".join(lines)

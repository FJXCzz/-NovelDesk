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
        "以下是本会话可用的 Skills。任务相关时先调用 load_skill，传入列出的 ID 读取完整指南。",
        "",
        *(
            f"- ID {skill_id} | {name}: {description}"
            for skill_id, name, description in skills
        ),
    ]
    return base_prompt + "\n\n" + "\n".join(lines)

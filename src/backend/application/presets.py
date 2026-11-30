"""写作会话的内置预设。"""

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class WritingPreset:
    """指定首次发送的上下文模式和此会话允许的工具。"""

    context_mode: Literal["none", "outline", "prose"]
    tool_ids: tuple[str, ...] = ()


PRESETS = {
    "brainstorm": WritingPreset(context_mode="none"),
    "outline": WritingPreset(context_mode="outline"),
    "prose": WritingPreset(context_mode="prose"),
}

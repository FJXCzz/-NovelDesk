"""写作会话的内置预设。"""

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class WritingPreset:
    """指定首次发送的上下文模式。"""

    context_mode: Literal["none", "outline", "prose"]


PRESETS = {
    "brainstorm": WritingPreset(context_mode="none"),
    "outline": WritingPreset(context_mode="outline"),
    "prose": WritingPreset(context_mode="prose"),
}

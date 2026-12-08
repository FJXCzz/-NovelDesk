"""每轮 Agent 运行的依赖和权限范围。"""

from dataclasses import dataclass

from ..storage.novel.repository import NovelRepository
from ..storage.settings.repository import SkillRepository


@dataclass(frozen=True)
class AgentRuntimeContext:
    """由应用层注入，工具与中间件共享，不进入模型工具参数。"""

    # 仓储由启动时共享实例提供，小说 ID 约束业务工具查询范围。
    novel_id: int
    repository: NovelRepository
    skill_repository: SkillRepository
    # 会话首次发送选择的 ID，用于每次 Skill 读取前校验。
    allowed_skill_ids: frozenset[int]
    # 本轮附带的资料，只用于实际模型请求。
    model_context: str = ""

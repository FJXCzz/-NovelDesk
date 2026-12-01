"""写作 Agent 的固定候选工具与请求上下文。"""

from dataclasses import dataclass
from typing import Annotated, Literal

from langchain.tools import ToolRuntime, tool
from pydantic import BaseModel, Field, PositiveInt

from ...storage.novel.repository import NovelRepository

type ProposalKind = Literal[
    "prose", "overview", "setting_card", "volume_outline", "chapter_outline"
]
type CardKind = Literal[
    "character", "faction", "location", "item", "world_rule", "other"
]
type NonEmpty = Annotated[str, Field(min_length=1, pattern=r"\S")]

PROPOSAL_KINDS: dict[str, ProposalKind] = {
    "propose_prose": "prose",
    "propose_overview": "overview",
    "propose_setting_cards": "setting_card",
    "propose_volume_outlines": "volume_outline",
    "propose_chapter_outlines": "chapter_outline",
}


class CardContent(BaseModel):
    """与画布设定卡表单对应的候选内容。"""

    kind: Annotated[CardKind, Field(description="设定卡的类别，例如人物、地点或势力。")]
    name: Annotated[NonEmpty, Field(description="候选卡的名称，改名时填新名称。")]
    description: str = Field(
        default="", description="卡片的基础设定，例如身份、性格和经历。"
    )
    current_state: dict[str, str] = Field(
        default_factory=dict,
        description="当前剧情中的状态，用键值记录，例如伤势或物品归属。",
    )


class CardProposal(CardContent):
    """原卡名称用于定位，新名称独立保存在 name。"""

    target_name: NonEmpty | None = Field(
        default=None,
        description="重写已保存的卡时填原卡名称。新建候选时省略。",
    )


class OutlineProposal(BaseModel):
    """模型提出的卷序或章序及相应大纲。"""

    position: Annotated[
        PositiveInt, Field(description="卷序或章序，从 1 开始。例如第 13 章填 13。")
    ]
    title: str = Field(default="", description="本卷或本章的标题，可留空。")
    outline: Annotated[NonEmpty, Field(description="可在画布中审阅的完整大纲。")]


class ChapterOutlineProposal(OutlineProposal):
    """章纲候选可以带模型从用户指令中取得的所属卷序。"""

    volume_position: PositiveInt | None = Field(
        default=None,
        description="用户明确指定章节所属卷时填写卷序，例如第 2 卷填 2。仅参考某卷或未指定所属卷时省略。",
    )


@dataclass(frozen=True)
class ProposalContext:
    """每次 Agent 运行私有的依赖和目标，供工具及中间件读取。"""

    # 小说范围和仓储由应用层提供，工具据此做只读目标定位。
    novel_id: int
    repository: NovelRepository
    # 这是本轮临时提供给模型参考的文字。
    model_context: str = ""


@tool
async def propose_prose(
    position: Annotated[
        PositiveInt, Field(description="已有章节的章序。例如第 13 章填 13。")
    ],
    content: Annotated[NonEmpty, Field(description="完整候选正文，保留自然段和换行。")],
    runtime: ToolRuntime[ProposalContext],
) -> str:
    """用户要求为已有章节写一版或重写整章时，提交完整候选正文供画布审阅。
    用户只讨论情节或点评已有正文时，直接回复。提交候选后可在聊天中简述写作处理。
    """
    context = runtime.context
    chapter_ids = await context.repository.get_chapter_ids_by_position(
        context.novel_id, [position]
    )
    chapter_id = chapter_ids.get(position)
    if chapter_id is None:
        return _failed(runtime, f"找不到第 {position} 章，请先创建章节和大纲。")
    return _ready(
        runtime,
        [
            {
                "target": {"chapter_id": chapter_id},
                "data": {"position": position, "content": content},
            }
        ],
    )


@tool
async def propose_overview(
    overview: Annotated[
        NonEmpty,
        Field(description="可替换当前概况的完整文本，包括故事方向或写作风格。"),
    ],
    runtime: ToolRuntime[ProposalContext],
) -> str:
    """用户要求起草或重写当前小说的故事概况时，提交一份完整候选供画布审阅。
    用户只询问已有概况或讨论写作方向时，直接回复。
    """
    return _ready(
        runtime,
        [
            {
                "target": {"novel_id": runtime.context.novel_id},
                "data": {"overview": overview},
            }
        ],
    )


@tool
async def propose_setting_cards(
    items: Annotated[
        list[CardProposal],
        Field(min_length=1, description="一张或多张完整的设定卡候选。"),
    ],
    runtime: ToolRuntime[ProposalContext],
) -> str:
    """用户要求生成或改写设定卡时，提交一张或多张完整候选。
    改写已保存的卡时，target_name 填原卡名称，name 填新版名称。新建卡时省略
    target_name。用户只询问或点评设定时，直接回复。
    """
    context = runtime.context

    # 新名称属于候选内容。按原名批量查询，保留同名结果以便提示确认。
    names = [item.target_name.strip() for item in items if item.target_name is not None]
    card_ids = await context.repository.find_setting_card_ids_by_name(
        context.novel_id, names
    )
    candidates = []
    for item in items:
        candidate = {"data": item.model_dump(exclude={"target_name"})}
        if item.target_name is not None:
            target_name = item.target_name.strip()
            matches = card_ids.get(target_name, [])
            if len(matches) != 1:
                detail = "找不到" if not matches else "存在多张同名"
                return _failed(
                    runtime, f"{detail}设定卡「{target_name}」，请让用户确认目标。"
                )
            candidate["target"] = {"card_id": matches[0]}
        candidates.append(candidate)
    return _ready(runtime, candidates)


@tool
async def propose_volume_outlines(
    items: Annotated[
        list[OutlineProposal],
        Field(min_length=1, description="一份或多份卷纲候选，每项按卷序定位。"),
    ],
    runtime: ToolRuntime[ProposalContext],
) -> str:
    """用户要求新拟或重写分卷大纲时，提交一份或多份完整卷纲候选。
    position 填目标卷序。拟新卷时填写建议卷序，重写已有卷时填写原卷序。
    用户只讨论分卷安排时，直接回复。
    """
    context = runtime.context
    volume_ids = await context.repository.get_volume_ids_by_position(
        context.novel_id, [item.position for item in items]
    )
    candidates = []
    for item in items:
        volume_id = volume_ids.get(item.position)
        candidate = {"data": item.model_dump()}
        if volume_id is not None:
            candidate["target"] = {"volume_id": volume_id}
        candidates.append(candidate)
    return _ready(runtime, candidates)


@tool
async def propose_chapter_outlines(
    items: Annotated[
        list[ChapterOutlineProposal],
        Field(min_length=1, description="一份或多份章纲候选，每项按全书章序定位。"),
    ],
    runtime: ToolRuntime[ProposalContext],
) -> str:
    """用户要求新拟或重写章节大纲时，提交一份或多份完整章纲候选。
    position 填全书章序。拟新章时填写建议章序，重写已有章时填写原章序。
    用户要求给第 2 卷拟章纲，或明确说要重写第 2 卷中的章纲时，volume_position 填 2。
    只参考该卷或未说明所属卷时省略。重写已有章纲保留原归卷。只讨论时直接回复。
    """
    context = runtime.context
    chapter_ids = await context.repository.get_chapter_ids_by_position(
        context.novel_id, [item.position for item in items]
    )
    # 只有新章需要解析卷序，已有章节保留自身的归卷关系。
    volume_positions = [
        item.volume_position
        for item in items
        if item.position not in chapter_ids and item.volume_position is not None
    ]
    volume_ids = await context.repository.get_volume_ids_by_position(
        context.novel_id, volume_positions
    )
    candidates = []
    for item in items:
        chapter_id = chapter_ids.get(item.position)
        candidate = {"data": item.model_dump(exclude={"volume_position"})}
        if chapter_id is not None:
            candidate["target"] = {"chapter_id": chapter_id}
        elif item.volume_position is not None:
            volume_id = volume_ids.get(item.volume_position)
            if volume_id is None:
                return _failed(
                    runtime, f"找不到第 {item.volume_position} 卷，请先创建该卷。"
                )
            candidate["target"] = {"volume_id": volume_id}
        candidates.append(candidate)
    return _ready(runtime, candidates)


def _ready(runtime: ToolRuntime[ProposalContext], items: list[dict]) -> str:
    """把完整候选送入应用流，回给模型一条简短回执。"""
    runtime.stream_writer({"proposal_tool": runtime.tool_call_id, "items": items})
    return f"已提交 {len(items)} 份候选稿，等待用户确认保存。"


def _failed(runtime: ToolRuntime[ProposalContext], message: str) -> str:
    """结束当前候选预览，并把可纠正的问题回给模型。"""
    runtime.stream_writer({"proposal_tool": runtime.tool_call_id, "message": message})
    return message


PROPOSAL_TOOLS = (
    propose_prose,
    propose_overview,
    propose_setting_cards,
    propose_volume_outlines,
    propose_chapter_outlines,
)

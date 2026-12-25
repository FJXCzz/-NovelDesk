"""写作 Agent 的固定候选工具与请求上下文。"""

from typing import Annotated, Literal

from langchain.tools import ToolRuntime, tool
from langchain_core.messages import ToolMessage
from pydantic import BaseModel, Field, PositiveInt

from ..runtime_context import AgentRuntimeContext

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
    "propose_setting_card_states": "setting_card",
    "propose_volume_outlines": "volume_outline",
    "propose_chapter_outlines": "chapter_outline",
}


class CardProposal(BaseModel, extra="forbid"):
    """模型只填写基础资料，当前状态由后端补齐。"""

    kind: Annotated[CardKind, Field(description="设定卡的类别，例如人物、地点或势力。")]
    name: Annotated[NonEmpty, Field(description="候选卡的名称，改名时填新名称。")]
    description: str = Field(
        default="", description="卡片的基础设定，例如身份、性格和经历。"
    )
    default_load: bool | None = Field(
        default=None, description="新会话是否默认勾选。省略时新卡关闭，已有卡保持原值。"
    )
    target_name: NonEmpty | None = Field(
        default=None, description="修改已保存的卡时填原卡名称。新建时省略。"
    )


class CardStateProposal(BaseModel, extra="forbid"):
    """仅允许指定已有卡及其完整的新状态。"""

    target_name: NonEmpty = Field(description="当前小说内唯一匹配的已保存设定卡名称。")
    current_state: dict[str, str] = Field(
        description="完整当前状态，保留仍有效的键值。空对象会清空状态。"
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


@tool
async def propose_prose(
    position: Annotated[
        PositiveInt, Field(description="已有章节的章序。例如第 13 章填 13。")
    ],
    content: Annotated[NonEmpty, Field(description="完整候选正文，保留自然段和换行。")],
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str | ToolMessage:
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
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str | ToolMessage:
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
        Field(min_length=1, description="一张或多张卡的完整基础资料。"),
    ],
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str | ToolMessage:
    """用户明确要求创建或修改设定卡基础资料时调用。新建省略 target_name，修改填原名。
    填写完整基础设定，按用户要求设置默认加载。新卡状态为空，已有卡保留状态。
    只讨论时直接回复。本工具不能更新当前状态。
    """
    return await _submit_cards(runtime, items)


@tool
async def propose_setting_card_states(
    items: Annotated[
        list[CardStateProposal],
        Field(min_length=1, description="已有卡及其完整新状态。"),
    ],
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str | ToolMessage:
    """仅在用户要求更新已有设定卡当前状态时调用。按原名定位，保留仍有效的状态。
    缺少原状态时先请用户引用卡片，除非用户明确要求完整替换或清空。不能新建卡或修改基础设定。
    """
    return await _submit_cards(runtime, items)


async def _submit_cards(
    runtime: ToolRuntime[AgentRuntimeContext],
    items: list[CardProposal] | list[CardStateProposal],
) -> str | ToolMessage:
    """按原名批量定位，整批验证成功后才向画布提交，仅读取正式资料。"""
    context = runtime.context
    names = [item.target_name.strip() for item in items if item.target_name is not None]
    cards = await context.repository.find_setting_cards_by_name(context.novel_id, names)
    candidates = []
    for item in items:
        if item.target_name is None:
            data = item.model_dump(exclude={"target_name"}, exclude_none=True)
            data.setdefault("default_load", False)
            candidates.append({"data": {**data, "current_state": {}}})
            continue

        name = item.target_name.strip()
        matches = cards.get(name, [])
        if len(matches) != 1:
            detail = "找不到" if not matches else "存在多张同名"
            return _failed(runtime, f"{detail}设定卡「{name}」，请让用户确认目标。")
        card = matches[0]
        # 参数模型限定可修改字段，只合并到副本，避免修改正式资料。
        data = {
            "kind": card.kind,
            "name": card.name,
            "description": card.description,
            "default_load": card.default_load,
            "current_state": dict(card.current_state),
        }
        data.update(item.model_dump(exclude={"target_name"}, exclude_none=True))
        candidates.append({"target": {"card_id": card.id}, "data": data})
    return _ready(runtime, candidates)


@tool
async def propose_volume_outlines(
    items: Annotated[
        list[OutlineProposal],
        Field(min_length=1, description="一份或多份卷纲候选，每项按卷序定位。"),
    ],
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str | ToolMessage:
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
    runtime: ToolRuntime[AgentRuntimeContext],
) -> str | ToolMessage:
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


def _ready(runtime: ToolRuntime[AgentRuntimeContext], items: list[dict]) -> str:
    """把完整候选送入应用流，回给模型一条简短回执。"""
    runtime.stream_writer({"proposal_tool": runtime.tool_call_id, "items": items})
    return f"已提交 {len(items)} 份候选稿，等待用户确认保存。"


def _failed(runtime: ToolRuntime[AgentRuntimeContext], message: str) -> ToolMessage:
    """结束当前候选预览，并把可纠正的问题回给模型。"""
    runtime.stream_writer({"proposal_tool": runtime.tool_call_id, "message": message})
    return ToolMessage(message, tool_call_id=runtime.tool_call_id, status="error")

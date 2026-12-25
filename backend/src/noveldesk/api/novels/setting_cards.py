"""设定卡的增删改查。"""

from typing import Literal

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field

from ...storage.exceptions import MissingParent
from .dependencies import ExistingNovelRepository

type SettingKind = Literal[
    "character", "faction", "location", "item", "world_rule", "other"
]

router = APIRouter(prefix="/novels/{novel_id}/setting-cards")


class CreateSettingCardRequest(BaseModel):
    kind: SettingKind
    name: str
    description: str = ""
    default_load: bool = False
    current_state: dict[str, str] = Field(default_factory=dict)


class UpdateSettingCardRequest(BaseModel):
    kind: SettingKind | None = None
    name: str | None = None
    description: str | None = None
    default_load: bool | None = None
    current_state: dict[str, str] | None = None


class SettingCardResponse(CreateSettingCardRequest):
    model_config = ConfigDict(from_attributes=True)

    id: int
    novel_id: int
    created_at: str
    updated_at: str


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="创建设定卡",
    description="在指定小说下新建设定卡。类型和名称必填，基础描述和当前状态可以留空。",
    response_description="新建后的设定卡。",
    responses={
        404: {"description": "找不到小说。"},
        409: {"description": "创建设定卡期间所属小说已变化。"},
    },
)
async def create_setting_card(
    novel_id: int, body: CreateSettingCardRequest, repository: ExistingNovelRepository
) -> SettingCardResponse:
    try:
        card = await repository.create_setting_card(novel_id, **body.model_dump())
    except MissingParent as error:
        raise HTTPException(
            status_code=409, detail="所属小说已变化，请重新加载。"
        ) from error
    return SettingCardResponse.model_validate(card)


@router.get(
    "",
    summary="列出设定卡",
    description="按设定卡 ID 升序返回指定小说的设定卡。",
    response_description="设定卡列表。",
    responses={
        404: {"description": "找不到小说。"},
    },
)
async def list_setting_cards(
    novel_id: int, repository: ExistingNovelRepository
) -> list[SettingCardResponse]:
    rows = await repository.list_setting_cards(novel_id)
    return [SettingCardResponse.model_validate(row) for row in rows]


@router.get(
    "/{card_id}",
    summary="读取设定卡",
    description="按 ID 读取指定小说内的一张设定卡，包括基础描述和当前状态。",
    response_description="指定的设定卡。",
    responses={
        404: {"description": "找不到小说或设定卡。"},
    },
)
async def get_setting_card(
    novel_id: int, card_id: int, repository: ExistingNovelRepository
) -> SettingCardResponse:
    card = await repository.get_setting_card(novel_id, card_id)
    if card is None:
        raise HTTPException(status_code=404, detail="找不到设定卡。")
    return SettingCardResponse.model_validate(card)


@router.patch(
    "/{card_id}",
    summary="修改设定卡",
    description="只修改传入的字段。传入 current_state 时会整体替换原有状态。",
    response_description="更新后的设定卡。",
    responses={
        404: {"description": "找不到小说或设定卡。"},
    },
)
async def update_setting_card(
    novel_id: int,
    card_id: int,
    body: UpdateSettingCardRequest,
    repository: ExistingNovelRepository,
) -> SettingCardResponse:
    card = await repository.update_setting_card(
        novel_id, card_id, **body.model_dump(exclude_unset=True)
    )
    if card is None:
        raise HTTPException(status_code=404, detail="找不到设定卡。")
    return SettingCardResponse.model_validate(card)


@router.delete(
    "/{card_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除设定卡",
    description="按 ID 删除指定小说内的一张设定卡。",
    response_description="设定卡已删除，响应体为空。",
    responses={
        404: {"description": "找不到小说或设定卡。"},
    },
)
async def delete_setting_card(
    novel_id: int, card_id: int, repository: ExistingNovelRepository
) -> Response:
    if not await repository.delete_setting_card(novel_id, card_id):
        raise HTTPException(status_code=404, detail="找不到设定卡。")
    return Response(status_code=status.HTTP_204_NO_CONTENT)

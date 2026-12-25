"""卷与卷纲的增删改查。"""

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, PositiveInt

from .dependencies import ExistingNovelRepository, handle_order_conflict

router = APIRouter(prefix="/novels/{novel_id}/volumes")


class CreateVolumeRequest(BaseModel):
    position: PositiveInt
    title: str = ""
    outline: str = ""


class UpdateVolumeRequest(BaseModel):
    position: PositiveInt | None = None
    title: str | None = None
    outline: str | None = None


class VolumeResponse(CreateVolumeRequest):
    model_config = ConfigDict(from_attributes=True)

    id: int
    novel_id: int
    created_at: str
    updated_at: str


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="创建卷",
    description="在指定小说下新建卷。卷序必须为正整数，同一本小说中唯一。",
    response_description="新建后的卷资料。",
    responses={
        404: {"description": "找不到小说。"},
        409: {"description": "卷序重复或所属小说已变化。"},
    },
)
async def create_volume(
    novel_id: int, body: CreateVolumeRequest, repository: ExistingNovelRepository
) -> VolumeResponse:
    with handle_order_conflict("卷"):
        volume = await repository.create_volume(novel_id, **body.model_dump())
    return VolumeResponse.model_validate(volume)


@router.get(
    "",
    summary="列出卷",
    description="按卷序升序返回指定小说的卷资料，包括各卷的大纲。",
    response_description="卷列表。",
    responses={
        404: {"description": "找不到小说。"},
    },
)
async def list_volumes(
    novel_id: int, repository: ExistingNovelRepository
) -> list[VolumeResponse]:
    volumes = await repository.list_volumes(novel_id)
    return [VolumeResponse.model_validate(volume) for volume in volumes]


@router.get(
    "/{volume_id}",
    summary="读取卷",
    description="按 ID 读取指定小说内的卷标题、卷序和大纲。",
    response_description="指定的卷资料。",
    responses={
        404: {"description": "找不到小说或卷。"},
    },
)
async def get_volume(
    novel_id: int, volume_id: int, repository: ExistingNovelRepository
) -> VolumeResponse:
    volume = await repository.get_volume(novel_id, volume_id)
    if volume is None:
        raise HTTPException(status_code=404, detail="找不到卷。")
    return VolumeResponse.model_validate(volume)


@router.patch(
    "/{volume_id}",
    summary="修改卷",
    description="只修改传入的卷序、标题或大纲。",
    response_description="更新后的卷资料。",
    responses={
        404: {"description": "找不到小说或卷。"},
        409: {"description": "卷序重复或所属资料已变化。"},
    },
)
async def update_volume(
    novel_id: int,
    volume_id: int,
    body: UpdateVolumeRequest,
    repository: ExistingNovelRepository,
) -> VolumeResponse:
    with handle_order_conflict("卷"):
        volume = await repository.update_volume(
            novel_id, volume_id, **body.model_dump(exclude_unset=True)
        )
    if volume is None:
        raise HTTPException(status_code=404, detail="找不到卷。")
    return VolumeResponse.model_validate(volume)


@router.delete(
    "/{volume_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除卷",
    description="删除指定卷并解除章节的归卷关系，保留章节、大纲和正文。",
    response_description="卷已删除，响应体为空。",
    responses={
        404: {"description": "找不到小说或卷。"},
    },
)
async def delete_volume(
    novel_id: int, volume_id: int, repository: ExistingNovelRepository
) -> Response:
    if not await repository.delete_volume(novel_id, volume_id):
        raise HTTPException(status_code=404, detail="找不到卷。")
    return Response(status_code=status.HTTP_204_NO_CONTENT)

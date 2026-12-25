"""小说项目的 HTTP 接口。"""

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict

from ...application.novel import ConversationBusyError, NovelNotFoundError
from .dependencies import ApplicationDependency, NovelRepositoryDependency

router = APIRouter(prefix="/novels")


class CreateNovelRequest(BaseModel):
    """新建小说时可填写的项目资料。"""

    title: str = ""
    overview: str = ""


class NovelResponse(BaseModel):
    """返回前端的小说资料。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    overview: str
    created_at: str
    updated_at: str


class UpdateNovelRequest(BaseModel):
    """小说项目的可修改字段。"""

    title: str | None = None
    overview: str | None = None


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="新建小说",
    description="提交空对象即可创建空白项目。",
    response_description="新建后的小说资料。",
)
async def create_novel(
    body: CreateNovelRequest, repository: NovelRepositoryDependency
) -> NovelResponse:
    """创建小说项目并返回新记录。"""
    novel = await repository.create_novel(title=body.title, overview=body.overview)
    return NovelResponse.model_validate(novel)


@router.get(
    "",
    summary="列出小说",
    description="按更新时间倒序返回小说列表。",
    response_description="小说项目列表。",
)
async def list_novels(repository: NovelRepositoryDependency) -> list[NovelResponse]:
    """按更新时间列出小说项目。"""
    novels = await repository.list_novels()
    return [NovelResponse.model_validate(novel) for novel in novels]


@router.get(
    "/{novel_id}",
    summary="读取小说",
    description="按小说 ID 获取标题、故事概况和时间信息。",
    response_description="指定小说的资料。",
    responses={
        404: {"description": "找不到小说。"},
    },
)
async def get_novel(
    novel_id: int, repository: NovelRepositoryDependency
) -> NovelResponse:
    novel = await repository.get_novel(novel_id)
    if novel is None:
        raise HTTPException(status_code=404, detail="找不到小说。")
    return NovelResponse.model_validate(novel)


@router.patch(
    "/{novel_id}",
    summary="修改小说",
    description="只更新传入的标题或故事概况。传空字符串可清空对应字段。",
    response_description="更新后的小说资料。",
    responses={
        404: {"description": "找不到小说。"},
    },
)
async def update_novel(
    novel_id: int, body: UpdateNovelRequest, repository: NovelRepositoryDependency
) -> NovelResponse:
    novel = await repository.update_novel(
        novel_id, **body.model_dump(exclude_unset=True)
    )
    if novel is None:
        raise HTTPException(status_code=404, detail="找不到小说。")
    return NovelResponse.model_validate(novel)


@router.delete(
    "/{novel_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除小说",
    description="删除项目资料、会话目录及其检查点。该小说有会话正在处理时返回冲突。",
    response_description="小说已删除，响应体为空。",
    responses={
        404: {"description": "找不到小说。"},
        409: {"description": "该小说有会话正在生成或删除，或小说正在删除。"},
    },
)
async def delete_novel(application: ApplicationDependency) -> Response:
    try:
        await application.delete_novel()
    except NovelNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ConversationBusyError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return Response(status_code=status.HTTP_204_NO_CONTENT)

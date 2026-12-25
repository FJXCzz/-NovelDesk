"""章节目录、单章资料和正文读写。"""

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, PositiveInt

from .dependencies import ExistingNovelRepository, handle_order_conflict

router = APIRouter(prefix="/novels/{novel_id}/chapters")


class CreateChapterRequest(BaseModel):
    position: PositiveInt
    volume_id: PositiveInt | None = None
    title: str = ""
    outline: str = ""
    content: str = ""


class UpdateChapterRequest(BaseModel):
    position: PositiveInt | None = None
    volume_id: PositiveInt | None = None
    title: str | None = None
    outline: str | None = None
    content: str | None = None


class ChapterSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    volume_id: int | None
    position: int
    title: str


class ChapterOutlineResponse(BaseModel):
    outline: str


class ChapterContentResponse(BaseModel):
    content: str


class ChapterResponse(ChapterSummary):
    novel_id: int
    outline: str
    content: str
    created_at: str
    updated_at: str


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="创建章节",
    description="在指定小说下新建章节。章序必须为正整数，同一本小说中唯一。所属卷可留空。",
    response_description="新建后的完整章节资料。",
    responses={
        404: {"description": "找不到小说。"},
        409: {"description": "章序重复或所属资料无效或已变化。"},
    },
)
async def create_chapter(
    novel_id: int, body: CreateChapterRequest, repository: ExistingNovelRepository
) -> ChapterResponse:
    with handle_order_conflict("章"):
        chapter = await repository.create_chapter(novel_id, **body.model_dump())
    return ChapterResponse.model_validate(chapter)


@router.get(
    "",
    summary="列出章节目录",
    description="按章序返回章节 ID、所属卷 ID、章序和标题。打开章节时可以单独加载大纲或正文。",
    response_description="章节目录。",
    responses={
        404: {"description": "找不到小说。"},
    },
)
async def list_chapters(
    novel_id: int, repository: ExistingNovelRepository
) -> list[ChapterSummary]:
    rows = await repository.list_chapter_summaries(novel_id)
    return [ChapterSummary.model_validate(row) for row in rows]


@router.get(
    "/{chapter_id}",
    summary="读取完整章节",
    description="按 ID 读取指定小说内的完整章节资料，包含大纲和正文。",
    response_description="指定的完整章节资料。",
    responses={
        404: {"description": "找不到小说或章节。"},
    },
)
async def get_chapter(
    novel_id: int, chapter_id: int, repository: ExistingNovelRepository
) -> ChapterResponse:
    chapter = await repository.get_chapter(novel_id, chapter_id)
    if chapter is None:
        raise HTTPException(status_code=404, detail="找不到章节。")
    return ChapterResponse.model_validate(chapter)


@router.get(
    "/{chapter_id}/outline",
    summary="读取章节大纲",
    description="单独读取章节大纲。大纲尚未填写时返回空字符串。",
    response_description="包含 outline 字段的对象。",
    responses={
        404: {"description": "找不到小说或章节。"},
    },
)
async def get_chapter_outline(
    novel_id: int, chapter_id: int, repository: ExistingNovelRepository
) -> ChapterOutlineResponse:
    outline = await repository.get_chapter_outline(novel_id, chapter_id)
    if outline is None:
        raise HTTPException(status_code=404, detail="找不到章节。")
    return ChapterOutlineResponse(outline=outline)


@router.get(
    "/{chapter_id}/content",
    summary="读取章节正文",
    description="单独读取章节正文。正文尚未填写时返回空字符串。",
    response_description="包含 content 字段的对象。",
    responses={
        404: {"description": "找不到小说或章节。"},
    },
)
async def get_chapter_content(
    novel_id: int, chapter_id: int, repository: ExistingNovelRepository
) -> ChapterContentResponse:
    contents = await repository.get_chapter_contents(novel_id, [chapter_id])
    if chapter_id not in contents:
        raise HTTPException(status_code=404, detail="找不到章节。")
    return ChapterContentResponse(content=contents[chapter_id])


@router.patch(
    "/{chapter_id}",
    summary="修改章节",
    description="只修改传入的字段。省略 volume_id 会保留原来的归卷关系，传 null 会解除归卷。",
    response_description="更新后的完整章节资料。",
    responses={
        404: {"description": "找不到小说或章节。"},
        409: {"description": "章序重复或所属资料无效或已变化。"},
    },
)
async def update_chapter(
    novel_id: int,
    chapter_id: int,
    body: UpdateChapterRequest,
    repository: ExistingNovelRepository,
) -> ChapterResponse:
    with handle_order_conflict("章"):
        chapter = await repository.update_chapter(
            novel_id, chapter_id, **body.model_dump(exclude_unset=True)
        )
    if chapter is None:
        raise HTTPException(status_code=404, detail="找不到章节。")
    return ChapterResponse.model_validate(chapter)


@router.delete(
    "/{chapter_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除章节",
    description="删除指定章节及其大纲与正文。",
    response_description="章节已删除，响应体为空。",
    responses={
        404: {"description": "找不到小说或章节。"},
    },
)
async def delete_chapter(
    novel_id: int, chapter_id: int, repository: ExistingNovelRepository
) -> Response:
    if not await repository.delete_chapter(novel_id, chapter_id):
        raise HTTPException(status_code=404, detail="找不到章节。")
    return Response(status_code=status.HTTP_204_NO_CONTENT)

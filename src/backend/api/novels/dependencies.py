"""小说路由共用的仓储依赖。"""

from collections.abc import AsyncGenerator, Generator
from contextlib import contextmanager
from typing import Annotated

from fastapi import Depends, HTTPException, Request

from ...application.novel import NovelApplication
from ...storage.exceptions import MissingParent, OrderConflict
from ...storage.novel.repository import NovelRepository


async def _novel_repository(request: Request) -> NovelRepository:
    """取得后端启动时创建的小说仓储。"""
    return request.app.state.novel_repository


NovelRepositoryDependency = Annotated[NovelRepository, Depends(_novel_repository)]


async def _existing_novel_repository(
    novel_id: int, repository: NovelRepositoryDependency
) -> NovelRepository:
    """确认子资源所属的小说存在。"""
    if await repository.get_novel(novel_id) is None:
        raise HTTPException(status_code=404, detail="找不到小说。")
    return repository


ExistingNovelRepository = Annotated[
    NovelRepository, Depends(_existing_novel_repository)
]


@contextmanager
def handle_order_conflict(resource: str) -> Generator[None, None, None]:
    """把卷序或章序冲突和所属记录变化转成 HTTP 409。"""
    try:
        yield
    except (OrderConflict, MissingParent) as error:
        raise HTTPException(
            status_code=409, detail=f"{resource}序号已存在，或所属资料已变化。"
        ) from error


async def _application(
    request: Request, novel_id: int
) -> AsyncGenerator[NovelApplication, None]:
    """借用应用实例，直到 FastAPI 完成整个响应。"""
    registry = request.app.state.novel_applications
    with registry.borrow(novel_id) as application:
        yield application


ApplicationDependency = Annotated[
    NovelApplication, Depends(_application, scope="request")
]

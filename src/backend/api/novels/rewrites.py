"""画布选区的一次性改写接口。"""

import logging
from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ...application.novel import (
    NovelNotFoundError,
    RewriteModelError,
    SelectionRewriteResult,
)
from .dependencies import ApplicationDependency

router = APIRouter(prefix="/novels/{novel_id}")
logger = logging.getLogger(__name__)

type NonBlank = Annotated[str, Field(pattern=r"\S")]


class SelectionRewriteRequest(BaseModel):
    """编辑器提供的选区、用户指令和本轮模型配置。"""

    instruction: NonBlank = Field(description="用户希望怎样改写选区。")
    selected_text: NonBlank = Field(description="画布上的原文，保留空格和换行。")
    context: str = Field(default="", description="供参考的相邻正文或当前整份资料。")
    model_options: dict[str, object] = Field(alias="model_config")


@router.post(
    "/rewrite",
    summary="改写画布选区",
    description="根据指定要求改写选中的文字，返回完整替换建议供画布预览。",
    response_description="可替换选区的完整文字。",
    responses={
        400: {"description": "模型配置无法使用。"},
        404: {"description": "找不到小说。"},
        502: {"description": "模型调用失败，或未返回可用结果。"},
    },
)
async def rewrite_selection(
    body: SelectionRewriteRequest, application: ApplicationDependency
) -> SelectionRewriteResult:
    """用普通 JSON 返回一次改写的结果。"""
    try:
        return await application.rewrite_selection(
            instruction=body.instruction,
            selected_text=body.selected_text,
            context=body.context,
            model_config=body.model_options,
        )
    except NovelNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except RewriteModelError as error:
        logger.warning(
            "选区改写的模型调用失败：%s", type(error.__cause__ or error).__name__
        )
        raise HTTPException(status_code=502, detail=str(error)) from error
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=400, detail="模型配置无法使用。") from error

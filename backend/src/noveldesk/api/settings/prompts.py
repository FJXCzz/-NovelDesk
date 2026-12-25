"""写作预设提示词版本的管理接口。"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request

from ...application.settings import SettingsConflictError, SettingsItemNotFoundError
from ...application.settings.prompts import (
    PromptCatalog,
    PromptSettings,
    PromptVersion,
    VersionId,
)

router = APIRouter(prefix="/prompts", tags=["提示词设置"])
_NOT_FOUND = {404: {"description": "找不到写作预设或提示词版本。"}}


async def _prompt_settings(request: Request) -> PromptSettings:
    return request.app.state.prompt_settings


PromptSettingsDependency = Annotated[PromptSettings, Depends(_prompt_settings)]


@router.get("/{preset_id}", summary="列出提示词版本", responses=_NOT_FOUND)
async def list_prompt_versions(
    preset_id: str, prompts: PromptSettingsDependency
) -> PromptCatalog:
    """返回一个预设的提示词版本和默认选择。"""
    try:
        return await prompts.get(preset_id)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.get("/{preset_id}/{version_id}", summary="读取提示词版本", responses=_NOT_FOUND)
async def get_prompt_version(
    preset_id: str, version_id: VersionId, prompts: PromptSettingsDependency
) -> PromptVersion:
    """读取一个版本的名称和正文。"""
    try:
        return await prompts.get_version(preset_id, version_id)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.put("/{preset_id}/{version_id}", summary="保存提示词版本", responses=_NOT_FOUND)
async def save_prompt_version(
    preset_id: str,
    version_id: VersionId,
    body: PromptVersion,
    prompts: PromptSettingsDependency,
) -> PromptCatalog:
    """按版本 ID 新建或更新提示词。"""
    try:
        return await prompts.save_version(preset_id, version_id, body)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.put(
    "/{preset_id}/{version_id}/default", summary="设置默认提示词", responses=_NOT_FOUND
)
async def set_default_prompt(
    preset_id: str, version_id: VersionId, prompts: PromptSettingsDependency
) -> PromptCatalog:
    """指定新开会话使用的提示词版本。"""
    try:
        return await prompts.set_default(preset_id, version_id)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.delete(
    "/{preset_id}/{version_id}",
    summary="删除提示词版本",
    responses={**_NOT_FOUND, 409: {"description": "该版本仍是默认提示词。"}},
)
async def delete_prompt_version(
    preset_id: str, version_id: VersionId, prompts: PromptSettingsDependency
) -> PromptCatalog:
    """删除非默认版本，返回剩余版本和默认选择。"""
    try:
        return await prompts.delete_version(preset_id, version_id)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except SettingsConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error

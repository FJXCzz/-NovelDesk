"""读取和保存全局应用设置。"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from ...application.settings.app_settings import AppSettings, AppSettingsService

router = APIRouter(prefix="/app", tags=["应用设置"])


async def _service(request: Request) -> AppSettingsService:
    return request.app.state.app_settings


AppSettingsDependency = Annotated[AppSettingsService, Depends(_service)]


@router.get("", summary="读取应用设置")
async def get_app_settings(service: AppSettingsDependency) -> AppSettings:
    return await service.get()


@router.put("", summary="保存应用设置")
async def save_app_settings(
    settings: AppSettings, service: AppSettingsDependency
) -> AppSettings:
    return await service.save(settings)

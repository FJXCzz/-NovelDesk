"""管理 NovelDesk 全局模型配置的 HTTP 接口。"""

from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel

from ...application.settings import SettingsConflictError, SettingsItemNotFoundError
from ...application.settings.model_profiles import (
    ModelProfileCatalog,
    ModelProfileInput,
    ModelProfiles,
    ProfileId,
)


class ModelProfileRoute(APIRoute):
    """保存请求含密钥，校验失败时避免回显输入值。"""

    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        handle = super().get_route_handler()

        async def validate_request(request: Request) -> Response:
            try:
                return await handle(request)
            except RequestValidationError as error:
                details = [
                    {"loc": item["loc"], "msg": item["msg"], "type": item["type"]}
                    for item in error.errors()
                ]
                raise HTTPException(status_code=422, detail=details) from None

        return validate_request


router = APIRouter(
    prefix="/model-profiles", tags=["模型配置"], route_class=ModelProfileRoute
)


async def _model_profiles(request: Request) -> ModelProfiles:
    """取出启动时创建的共享模型配置服务。"""
    return request.app.state.model_profiles


ModelProfilesDependency = Annotated[ModelProfiles, Depends(_model_profiles)]


@router.get(
    "",
    summary="列出模型配置",
    description="列出可供会话选择的模型配置及当前全局默认 ID。",
    response_description="模型配置集合及默认选择。",
)
async def list_model_profiles(profiles: ModelProfilesDependency) -> ModelProfileCatalog:
    return await profiles.get()


class CreatedModelProfile(BaseModel):
    id: int


@router.post("", status_code=201, summary="新建模型配置")
async def create_model_profile(
    body: ModelProfileInput, profiles: ModelProfilesDependency
) -> CreatedModelProfile:
    return CreatedModelProfile(id=await profiles.create_profile(body))


@router.put(
    "/{profile_id}/default",
    summary="设置全局默认模型",
    description="默认配置用于未选择模型的新会话和选区改写。",
    response_description="更新后的配置集合及默认选择。",
    responses={404: {"description": "找不到指定的模型配置。"}},
)
async def set_default_model_profile(
    profile_id: ProfileId, profiles: ModelProfilesDependency
) -> ModelProfileCatalog:
    try:
        return await profiles.set_default(profile_id)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.put(
    "/{profile_id}",
    summary="保存模型配置",
    description="按 ID 更新已有模型配置。依赖该 ID 的会话会在下次生成时读取新配置。",
    response_description="更新后的配置集合及默认选择。",
)
async def save_model_profile(
    profile_id: ProfileId, body: ModelProfileInput, profiles: ModelProfilesDependency
) -> ModelProfileCatalog:
    try:
        return await profiles.save_profile(profile_id, body)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.delete(
    "/{profile_id}",
    summary="删除模型配置",
    description="删除未被会话引用、且未设为全局默认的配置。",
    response_description="更新后的配置集合及默认选择。",
    responses={
        404: {"description": "找不到指定的模型配置。"},
        409: {"description": "该配置仍为全局默认，或仍被会话引用。"},
    },
)
async def delete_model_profile(
    profile_id: ProfileId, profiles: ModelProfilesDependency
) -> ModelProfileCatalog:
    try:
        return await profiles.delete_profile(profile_id)
    except SettingsItemNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except SettingsConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error

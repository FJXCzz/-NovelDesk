"""全局应用设置的默认值和读写。"""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from ...storage.settings.app_settings import AppSettingsRepository

# 这个范围内的整数在浏览器和 Python 之间传递时保持精确。
_MAX_SAFE_INTEGER = 2**53 - 1


class AppSettings(BaseModel):
    """所有会话共用的上下文压缩规则。"""

    model_config = ConfigDict(extra="forbid", from_attributes=True, frozen=True)

    compression_trigger_tokens: Annotated[
        int, Field(strict=True, gt=0, le=_MAX_SAFE_INTEGER)
    ]
    compression_keep_recent_turns: Annotated[
        int, Field(strict=True, ge=0, le=_MAX_SAFE_INTEGER)
    ]


DEFAULT_APP_SETTINGS = AppSettings(
    compression_trigger_tokens=32_000,
    compression_keep_recent_turns=4,
)


class AppSettingsService:
    def __init__(self, repository: AppSettingsRepository) -> None:
        self._repository = repository

    async def get(self) -> AppSettings:
        row = await self._repository.get()
        return (
            AppSettings.model_validate(row) if row is not None else DEFAULT_APP_SETTINGS
        )

    async def save(self, settings: AppSettings) -> AppSettings:
        await self._repository.save(
            compression_trigger_tokens=settings.compression_trigger_tokens,
            compression_keep_recent_turns=settings.compression_keep_recent_turns,
        )
        return settings

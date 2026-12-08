"""读取和管理全局模型配置。"""

from asyncio import Lock
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PositiveInt,
    SecretStr,
    field_validator,
    model_validator,
)

from ...core.llm.config import LLMConfig
from ...storage.novel.repository import NovelRepository
from ...storage.settings.models import ModelProfileRow
from ...storage.settings.repository import ModelProfileRepository
from . import SettingsConflictError, SettingsItemNotFoundError

type ProfileId = PositiveInt
type Effort = Annotated[
    str, Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
]


class ModelProfile(BaseModel):
    """一套由设置页维护的模型和推理选项。"""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    name: Annotated[str, Field(min_length=1, pattern=r"\S")]
    config: dict[str, object]
    supported_reasoning_efforts: list[Effort] = Field(default_factory=list)
    default_reasoning_effort: Effort | None = None

    @field_validator("config")
    @classmethod
    def normalize_config(cls, config: dict[str, object]) -> dict[str, object]:
        """集中校验连接参数，避免凭据或另一份思考程度进入配置。"""
        if "api_key" in config:
            raise ValueError("请使用独立的 api_key 字段保存密钥。")
        if "reasoning_effort" in config:
            raise ValueError("请用配置的思考程度字段设置推理强度。")
        validated = LLMConfig.model_validate(config)
        if any(
            key == "api_key"
            or key.endswith("_api_key")
            or key in {"default_headers", "extra_headers"}
            for key in validated.extra_options
        ):
            raise ValueError("请通过 API Key 字段保存凭据。")
        if "reasoning_effort" in validated.extra_options:
            raise ValueError("请用配置的思考程度字段设置推理强度。")
        reserved = LLMConfig.model_fields.keys() | {
            "configurable_fields",
            "config_prefix",
        }
        if reserved.intersection(validated.extra_options):
            raise ValueError("额外模型参数不能覆盖模型配置字段。")
        return validated.model_dump(mode="json", exclude={"api_key"}, exclude_none=True)

    @model_validator(mode="after")
    def check_reasoning_choices(self) -> "ModelProfile":
        choices = self.supported_reasoning_efforts
        if len(choices) != len(set(choices)):
            raise ValueError("思考程度选项不能重复。")
        if (
            self.default_reasoning_effort is not None
            and self.default_reasoning_effort not in choices
        ):
            raise ValueError("默认思考程度必须来自支持的选项。")
        return self


class ModelProfileInput(ModelProfile):
    """保存请求和后端模型解析使用的配置，可持有密钥。"""

    api_key: SecretStr | None = None

    @field_validator("api_key")
    @classmethod
    def check_api_key(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return None
        key = value.get_secret_value().strip()
        if not key:
            raise ValueError("请填写 API Key，或明确清除已保存的 Key。")
        return SecretStr(key)

    def resolve(self, effort: str | None) -> LLMConfig:
        """用会话设置覆盖此配置的默认思考程度。"""
        if effort is not None and effort not in self.supported_reasoning_efforts:
            raise ValueError(
                f"模型配置「{self.name}」不支持思考程度「{effort}」，请选择其他选项或恢复默认。"
            )
        if self.api_key is None:
            raise ValueError(f"请在设置中为模型「{self.name}」填写 API Key。")
        config = LLMConfig.model_validate({**self.config, "api_key": self.api_key})
        effective_effort = self.default_reasoning_effort if effort is None else effort
        if effective_effort is not None:
            config.extra_options["reasoning_effort"] = effective_effort
        return config


class ModelProfileSummary(ModelProfile):
    """设置页读取的配置，只标识是否已保存密钥。"""

    has_api_key: bool


def _public_profile_fields(row: ModelProfileRow) -> dict[str, object]:
    return {
        "name": row.name,
        "config": {key: value for key, value in row.config.items() if key != "api_key"},
        "supported_reasoning_efforts": row.supported_reasoning_efforts,
        "default_reasoning_effort": row.default_reasoning_effort,
    }


def _storage_values(
    profile: ModelProfileInput, api_key: SecretStr | None
) -> dict[str, object]:
    values = profile.model_dump(mode="json", exclude={"api_key"})
    # 这是写入 SQLite 的配置，保留模型供应商实际需要的原始 Key。
    if api_key is not None:
        values["config"]["api_key"] = api_key.get_secret_value()
    return values


class ModelProfileCatalog(BaseModel):
    """供设置页使用的模型列表及默认选择。"""

    default_profile_id: ProfileId | None = None
    profiles: dict[ProfileId, ModelProfileSummary] = Field(default_factory=dict)


class ModelProfiles:
    """读取模型配置并保护会话对配置的引用。"""

    def __init__(
        self, repository: ModelProfileRepository, novels: NovelRepository
    ) -> None:
        self._repository = repository
        self._novels = novels
        # 同一 worker 内协调默认选择、会话引用写入和配置删除。
        self._write_lock = Lock()

    async def get(self) -> ModelProfileCatalog:
        rows = await self._repository.list_profiles()
        return ModelProfileCatalog(
            default_profile_id=next((row.id for row in rows if row.is_default), None),
            profiles={
                row.id: ModelProfileSummary(
                    **_public_profile_fields(row),
                    has_api_key=bool(row.config.get("api_key")),
                )
                for row in rows
            },
        )

    async def get_profile(
        self, profile_id: int | None = None
    ) -> tuple[int, ModelProfileInput]:
        """读取指定配置，省略 ID 时读取当前默认。"""
        if profile_id is None:
            row = await self._repository.get_default()
            if row is None:
                raise ValueError("请先在设置中选择全局默认模型配置。")
        else:
            row = await self._repository.get(profile_id)
            if row is None:
                raise SettingsItemNotFoundError(f"找不到模型配置「{profile_id}」。")
        return row.id, ModelProfileInput(
            **_public_profile_fields(row), api_key=row.config.get("api_key")
        )

    async def load_default_llm_config(self) -> LLMConfig:
        """读取当前全局默认项并解析它的运行配置。"""
        _, profile = await self.get_profile()
        return profile.resolve(None)

    @asynccontextmanager
    async def changing_selection(self) -> AsyncIterator[None]:
        """在检查配置和保存会话引用之间，防止配置被删除。"""
        async with self._write_lock:
            yield

    async def create_profile(self, profile: ModelProfileInput) -> int:
        return await self._repository.create(_storage_values(profile, profile.api_key))

    async def save_profile(
        self, profile_id: int, profile: ModelProfileInput
    ) -> ModelProfileCatalog:
        # 省略 Key 时保留数据库里的原值，显式 null 时移除它。
        # 和其他设置写操作共用锁，避免读旧值后覆盖另一个请求写入的新 Key。
        async with self._write_lock:
            key = profile.api_key
            if "api_key" not in profile.model_fields_set:
                _, previous = await self.get_profile(profile_id)
                key = previous.api_key
            if not await self._repository.update(
                profile_id, _storage_values(profile, key)
            ):
                raise SettingsItemNotFoundError(f"找不到模型配置「{profile_id}」。")
        return await self.get()

    async def set_default(self, profile_id: int) -> ModelProfileCatalog:
        async with self._write_lock:
            if not await self._repository.set_default(profile_id):
                raise SettingsItemNotFoundError(f"找不到模型配置「{profile_id}」。")
        return await self.get()

    async def delete_profile(self, profile_id: int) -> ModelProfileCatalog:
        async with self._write_lock:
            row = await self._repository.get(profile_id)
            if row is None:
                raise SettingsItemNotFoundError(f"找不到模型配置「{profile_id}」。")
            if row.is_default:
                raise SettingsConflictError("请先切换全局默认模型，再删除该配置。")
            if await self._novels.has_model_profile_reference(profile_id):
                raise SettingsConflictError(
                    "仍有会话使用这套配置，请先切换这些会话的模型。"
                )
            await self._repository.delete(profile_id)
        return await self.get()

"""维护写作预设的提示词版本和默认选择。"""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from ...storage.settings.repository import PromptVersionRepository
from ..presets import PRESETS
from . import SettingsConflictError, SettingsItemNotFoundError

type VersionId = Annotated[
    str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
]
type NonBlank = Annotated[str, Field(pattern=r"\S")]


class PromptVersion(BaseModel):
    """一份提示词的设置页名称及供模型使用的正文。"""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    name: NonBlank
    content: NonBlank


class PromptCatalog(BaseModel):
    """一个写作预设的全部版本与默认版本 ID。"""

    default_version: VersionId
    versions: dict[VersionId, PromptVersion]


class PromptSettings:
    """供开聊和设置页共同读取，集中校验版本的写入和删除。"""

    def __init__(self, repository: PromptVersionRepository) -> None:
        self._repository = repository

    @staticmethod
    def _check_preset(preset_id: str) -> None:
        if preset_id not in PRESETS:
            raise SettingsItemNotFoundError(f"找不到写作预设「{preset_id}」。")

    async def get(self, preset_id: str) -> PromptCatalog:
        self._check_preset(preset_id)
        rows = await self._repository.list_versions(preset_id)
        default = next((row.version_id for row in rows if row.is_default), None)
        if default is None:
            raise SettingsItemNotFoundError(f"预设「{preset_id}」的提示词尚未初始化。")
        return PromptCatalog(
            default_version=default,
            versions={
                row.version_id: PromptVersion.model_validate(row) for row in rows
            },
        )

    async def get_version(self, preset_id: str, version_id: str) -> PromptVersion:
        self._check_preset(preset_id)
        row = await self._repository.get(preset_id, version_id)
        if row is None:
            raise SettingsItemNotFoundError(f"找不到提示词版本「{version_id}」。")
        return PromptVersion.model_validate(row)

    async def default_content(self, preset_id: str) -> str:
        self._check_preset(preset_id)
        row = await self._repository.get_default(preset_id)
        if row is None:
            raise SettingsItemNotFoundError(f"预设「{preset_id}」的提示词尚未初始化。")
        return row.content

    async def build_system_prompt(
        self, preset_id: str, skills: list[tuple[int, str, str]]
    ) -> str:
        """首轮将选中 Skill 的目录附到默认提示词，不加载正文。"""
        prompt = await self.default_content(preset_id)
        if not skills:
            return prompt
        lines = [
            "## 可按需加载的 Skills",
            "以下是本会话可用的 Skills。任务相关时先调用 load_skill，传入列出的 ID 读取完整指南。",
            "",
            *(
                f"- ID {skill_id} | {name}: {description}"
                for skill_id, name, description in skills
            ),
        ]
        return prompt + "\n\n" + "\n".join(lines)

    async def save_version(
        self, preset_id: str, version_id: str, version: PromptVersion
    ) -> PromptCatalog:
        self._check_preset(preset_id)
        await self._repository.save(
            preset_id, version_id, name=version.name, content=version.content
        )
        return await self.get(preset_id)

    async def set_default(self, preset_id: str, version_id: str) -> PromptCatalog:
        self._check_preset(preset_id)
        if not await self._repository.set_default(preset_id, version_id):
            raise SettingsItemNotFoundError(f"找不到提示词版本「{version_id}」。")
        return await self.get(preset_id)

    async def delete_version(self, preset_id: str, version_id: str) -> PromptCatalog:
        self._check_preset(preset_id)
        deleted = await self._repository.delete_non_default(preset_id, version_id)
        if deleted is None:
            raise SettingsItemNotFoundError(f"找不到提示词版本「{version_id}」。")
        if not deleted:
            raise SettingsConflictError("请先切换默认提示词，再删除该版本。")
        return await self.get(preset_id)

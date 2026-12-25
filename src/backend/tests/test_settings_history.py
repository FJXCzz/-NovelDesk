"""使用独立的临时 SQLite 数据库验证设置和会话历史。"""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from sqlalchemy.exc import IntegrityError

from src.backend.application.novel import NovelApplication
from src.backend.application.settings import (
    SettingsConflictError,
    SettingsItemNotFoundError,
)
from src.backend.application.settings.model_profiles import (
    ModelProfileInput,
    ModelProfiles,
)
from src.backend.application.settings.prompts import PromptSettings, PromptVersion
from src.backend.storage.database import (
    create_db_engine,
    create_session_factory,
    init_db,
)
from src.backend.storage.exceptions import (
    DuplicateSkillName,
    MissingParent,
    OrderConflict,
)
from src.backend.storage.novel.repository import NovelRepository
from src.backend.storage.settings.model_profiles import ModelProfileRepository
from src.backend.storage.settings.prompts import PromptVersionRepository
from src.backend.storage.settings.seed import seed_default_prompts
from src.backend.storage.settings.skills import SkillRepository


class SettingsHistoryTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        engine = create_db_engine(Path(directory.name) / "test.sqlite")
        self.addAsyncCleanup(engine.dispose)
        await init_db(engine)
        factory = create_session_factory(engine)
        await seed_default_prompts(factory)
        self.skills = SkillRepository(factory)
        self.novels = NovelRepository(factory)
        self.profiles = ModelProfiles(ModelProfileRepository(factory), self.novels)
        self.prompts = PromptSettings(PromptVersionRepository(factory))
        self.app = NovelApplication(
            1,
            self.novels,
            self.prompts,
            AsyncMock(),
            self.profiles,
            AsyncMock(),
            AsyncMock(),
        )
        self.fields = {
            "name": "测试",
            "config": {"model": "fake", "model_provider": "openai"},
            "supported_reasoning_efforts": ["low", "high"],
            "default_reasoning_effort": "low",
        }

    async def test_secret_and_default(self):
        profiles = self.profiles
        pid = await profiles.create_profile(
            ModelProfileInput(**self.fields, api_key="fixture-secret")
        )
        await profiles.set_default(pid)
        with self.assertRaises(SettingsItemNotFoundError):
            await profiles.set_default(999)
        catalog = await profiles.save_profile(pid, ModelProfileInput(**self.fields))
        self.assertNotIn("fixture-secret", catalog.model_dump_json())
        self.assertTrue(catalog.profiles[pid].has_api_key)
        self.assertEqual(
            (await profiles.load_default_llm_config()).api_key.get_secret_value(),
            "fixture-secret",
        )
        with self.assertRaises(SettingsConflictError):
            await profiles.delete_profile(pid)
        await profiles.save_profile(pid, ModelProfileInput(**self.fields, api_key=None))
        self.assertFalse((await profiles.get()).profiles[pid].has_api_key)

    async def test_selection_and_reference(self):
        pid = await self.profiles.create_profile(
            ModelProfileInput(**self.fields, api_key="test")
        )
        await self.profiles.set_default(pid)
        saved = {"model_profile_id": pid, "reasoning_effort": "high"}
        config, selection = await self.profiles.resolve_for_conversation(saved=saved)
        self.assertEqual(selection, saved)
        self.assertEqual(config.extra_options["reasoning_effort"], "high")
        config, selection = await self.profiles.resolve_for_conversation(
            saved=saved, effort_given=True
        )
        self.assertEqual(selection, {"model_profile_id": pid})
        self.assertEqual(config.extra_options["reasoning_effort"], "low")
        other = await self.profiles.create_profile(
            ModelProfileInput(**{**self.fields, "name": "备用"}, api_key="test")
        )
        await self.profiles.set_default(other)
        _, selection = await self.profiles.resolve_for_conversation(
            saved=saved, model_profile_id=other
        )
        self.assertEqual(selection, {"model_profile_id": other})
        novel = await self.novels.create_novel()
        await self.novels.create_conversation(
            novel.id, preset="outline", agent_config={}, model_config=saved
        )
        with self.assertRaises(SettingsConflictError):
            await self.profiles.delete_profile(pid)

    async def test_prompts(self):
        prompts = self.prompts
        await prompts.save_version(
            "outline", "v1", PromptVersion(name="新", content="新内容")
        )
        await prompts.set_default("outline", "v1")
        self.assertEqual(await prompts.default_content("outline"), "新内容")
        with self.assertRaises(SettingsConflictError):
            await prompts.delete_version("outline", "v1")
        self.assertNotIn("v0", (await prompts.delete_version("outline", "v0")).versions)
        self.assertEqual((await prompts.get("prose")).default_version, "v0")

    async def test_history(self):
        refs = [{"label": "资料", "content": "快照"}]
        items = [
            SystemMessage("规则"),
            HumanMessage("资料"),
            HumanMessage("问题", additional_kwargs={"noveldesk_attachments": refs}),
            AIMessage(
                "说明",
                tool_calls=[{"id": "a", "name": "load_skill", "args": {"skill_id": 1}}],
            ),
            ToolMessage("指南", tool_call_id="a"),
            AIMessage("完成"),
        ]
        saved = AsyncMock()
        saved.checkpoint = {"channel_values": {"messages": items}}
        self.app._read_conversation_checkpoint = AsyncMock(return_value=(None, saved))
        history = await self.app.get_history("test")
        self.assertEqual(
            [item["role"] for item in history],
            ["user", "assistant", "tool", "assistant"],
        )
        self.assertEqual(history[0]["attachments"], refs)
        self.assertEqual(history[2]["result"], "指南")

    def test_reject_reserved_options(self):

        from src.backend.core.llm.config import LLMConfig

        with self.assertRaisesRegex(ValueError, "config_prefix"):
            LLMConfig(
                model="test",
                model_provider="openai",
                extra_options={"config_prefix": "x"},
            )

    async def test_order_conflict_rolls_back(self):
        nid = (await self.novels.create_novel()).id
        await self.novels.create_volume(nid, position=1)
        second = await self.novels.create_volume(nid, position=2)
        with self.assertRaises(OrderConflict):
            await self.novels.update_volume(nid, second.id, position=1)
        self.assertEqual((await self.novels.get_volume(nid, second.id)).position, 2)
        with self.assertRaises(MissingParent):
            await self.novels.create_volume(nid + 1, position=1)
        with self.assertRaises(IntegrityError):
            await self.novels.create_volume(nid, position=0)

    async def test_duplicate_skill_name(self):
        fields = {"name": "人物", "description": "描述", "content": "内容"}
        await self.skills.create(**fields)
        with self.assertRaises(DuplicateSkillName):
            await self.skills.create(**fields)

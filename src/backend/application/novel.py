"""小说应用层，负责协调会话、写作资料和 Agent。"""

from collections.abc import AsyncGenerator, Generator, Sequence
from contextlib import aclosing, contextmanager

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langgraph.checkpoint.base import BaseCheckpointSaver, CheckpointTuple
from langgraph.graph.state import CompiledStateGraph

from ..context.attachments import (
    ATTACHMENT_METADATA_KEY,
    AttachmentBuilder,
    ChatAttachment,
)
from ..context.compression import estimate_input_tokens
from ..context.initial import (
    DEFAULT_INITIAL_CONTEXT_MAX_CHARS,
    DEFAULT_RECENT_PROSE_CHARS,
    InitialContextBuilder,
)
from ..context.system_prompt import build_system_prompt
from ..core.llm.config import LLMConfig
from ..core.llm.factory import create_model
from ..core.runners.react_loop.factory import create_writing_agent
from ..core.runners.react_loop.messages import EMPTY_COMPRESSION, prepare_model_messages
from ..core.runtime_context import AgentRuntimeContext
from ..core.tools.registry import select_tools
from ..storage.novel.models import Conversation
from ..storage.novel.repository import NovelRepository
from ..storage.settings.repository import SkillRepository
from .conversation_types import (
    AgentConfig,
    ChatEvent,
    ChatMessage,
    ContextUsage,
    HistoryEntry,
)
from .presets import PRESETS, WritingPreset
from .reply_stream import stream_reply
from .rewrites import SelectionRewriteResult, rewrite_selection
from .settings.app_settings import AppSettingsService
from .settings.model_profiles import ModelProfiles
from .settings.prompts import PromptSettings
from .tool_records import ToolHistory


class NovelNotFoundError(LookupError):
    """指定的小说不存在。"""


class ConversationNotFoundError(LookupError):
    """这本小说下没有指定会话。"""


class ConversationBusyError(RuntimeError):
    """会话正在生成或正在删除。"""


class NovelApplication:
    """为一本小说持有处理写作会话所需的依赖。"""

    def __init__(
        self,
        novel_id: int,
        repository: NovelRepository,
        prompts: PromptSettings,
        checkpointer: BaseCheckpointSaver,
        model_profiles: ModelProfiles,
        skill_repository: SkillRepository,
        app_settings: AppSettingsService,
    ) -> None:
        self._novel_id = novel_id
        self._repository = repository
        self._prompts = prompts
        self._model_profiles = model_profiles
        self._skill_repository = skill_repository
        self._app_settings = app_settings
        self._checkpointer = checkpointer
        self._context_builder = InitialContextBuilder(repository)
        self._attachment_builder = AttachmentBuilder(repository)
        # 以下运行标记只在本进程内共享。生成与删除的互斥依赖单 worker 部署。
        # 已登记会话按 ID 计数，首轮尚未绑定会话 ID 时用 None 计数。
        self._active_runs: dict[str | None, int] = {}
        # 清理检查点期间，同一会话不能开始生成或重复删除。
        self._deleting_conversations: set[str] = set()
        # 整本小说删除期间，拒绝该小说下的新生成和单会话删除。
        self._deleting_novel = False

    async def start_conversation(
        self,
        text: str,
        *,
        preset_id: str,
        agent_config: AgentConfig,
        model_profile_id: int | None = None,
        reasoning_effort: str | None = None,
        target_chapter_id: int | None = None,
        setting_card_ids: Sequence[int] = (),
        max_chars: int = DEFAULT_INITIAL_CONTEXT_MAX_CHARS,
        recent_prose_chars: int = DEFAULT_RECENT_PROSE_CHARS,
    ) -> AsyncGenerator[ChatEvent, None]:
        """准备首轮消息，登记会话并流式发送。"""
        with self._generating(None):
            if not text.strip():
                raise ValueError("请输入要发送的消息。")
            preset = PRESETS.get(preset_id)
            if preset is None:
                raise ValueError(f"未知写作预设：{preset_id}。")

            if await self._repository.get_novel(self._novel_id) is None:
                raise NovelNotFoundError(f"找不到小说 {self._novel_id}。")

            skills = await self._skill_repository.list_skills(agent_config.skill_ids)
            missing = set(agent_config.skill_ids) - {skill.id for skill in skills}
            if missing:
                raise ValueError(f"以下 Skill 不存在：{sorted(missing)}。")
            runtime_context = AgentRuntimeContext(
                self._novel_id,
                self._repository,
                self._skill_repository,
                frozenset(agent_config.skill_ids),
            )
            base_prompt = await self._prompts.default_content(preset_id)
            prompt = build_system_prompt(
                base_prompt,
                [(skill.id, skill.name, skill.description) for skill in skills],
            )
            context = await self._build_first_context(
                preset,
                target_chapter_id,
                setting_card_ids,
                max_chars,
                recent_prose_chars,
            )
            # 首轮资料单独保存，聊天历史和压缩都依赖开头两条消息的固定位置。
            messages = [
                SystemMessage(content=prompt),
                HumanMessage(content=context),
                HumanMessage(content=text),
            ]
            async with self._model_profiles.changing_selection():
                llm_config, selection = await self._conversation_model(
                    model_profile_id=model_profile_id, reasoning_effort=reasoning_effort
                )
                agent = await self._create_agent(llm_config, agent_config)
                conversation = await self._repository.create_conversation(
                    self._novel_id,
                    preset=preset_id,
                    model_config=selection,
                    agent_config=agent_config.model_dump(),
                )

            # 在向客户端发出会话 ID 前登记该 ID，覆盖首轮流式生成。
            with self._generating(conversation.id):
                async with aclosing(
                    stream_reply(agent, conversation.id, messages, runtime_context)
                ) as events:
                    async for event in events:
                        yield event

    async def send_message(
        self,
        conversation_id: str,
        text: str,
        *,
        model_profile_id: int | None = None,
        reasoning_effort: str | None = None,
        effort_given: bool = False,
        attachments: list[ChatAttachment] | None = None,
    ) -> AsyncGenerator[ChatEvent, None]:
        """在现有会话末尾追加用户消息，并流式返回回复。"""
        with self._generating(conversation_id):
            if not text.strip():
                raise ValueError("请输入要发送的消息。")
            conversation = await self._repository.get_conversation(
                self._novel_id, conversation_id
            )
            if conversation is None:
                raise ConversationNotFoundError(
                    f"当前小说下找不到会话 {conversation_id}。"
                )

            references = await self._attachment_builder.build(
                self._novel_id, attachments or []
            )
            # 续聊从会话目录恢复能力，系统提示词随已有检查点恢复。
            capabilities = AgentConfig.model_validate(conversation.agent_config)
            runtime_context = AgentRuntimeContext(
                self._novel_id,
                self._repository,
                self._skill_repository,
                frozenset(capabilities.skill_ids),
            )
            saved_config = conversation.model_config
            async with self._model_profiles.changing_selection():
                llm_config, selection = await self._conversation_model(
                    saved=saved_config,
                    model_profile_id=model_profile_id,
                    reasoning_effort=reasoning_effort,
                    effort_given=effort_given,
                )
                agent = await self._create_agent(llm_config, capabilities)

                # 同一线程恢复历史。若首轮只登记了目录，拒绝在空状态上续聊。
                snapshot = await agent.aget_state(
                    {"configurable": {"thread_id": conversation_id}}
                )
                if not snapshot.values or not snapshot.values.get("messages"):
                    raise ValueError("该会话还没有保存的首轮消息，请重新开始写作会话。")

                if selection != saved_config:
                    updated = await self._repository.update_conversation(
                        self._novel_id, conversation_id, model_config=selection
                    )
                    if updated is None:
                        raise ConversationNotFoundError(
                            f"当前小说下找不到会话 {conversation_id}。"
                        )

            # 将原文快照和标签一起存入用户消息，聊天正文保持独立。
            metadata = {ATTACHMENT_METADATA_KEY: references} if references else {}
            messages = [HumanMessage(content=text, additional_kwargs=metadata)]
            async with aclosing(
                stream_reply(agent, conversation_id, messages, runtime_context)
            ) as events:
                async for event in events:
                    yield event

    @contextmanager
    def _generating(self, conversation_id: str | None) -> Generator[None, None, None]:
        """登记生成过程，阻止生成期间清理同一份检查点。"""
        if self._deleting_novel or (
            conversation_id is not None
            and (
                conversation_id in self._deleting_conversations
                or conversation_id in self._active_runs
            )
        ):
            raise ConversationBusyError("小说或会话正在处理，请稍后重试。")

        # 检查和登记之间没有 await，同一事件循环中的其他协程无法插入。
        self._active_runs[conversation_id] = (
            self._active_runs.get(conversation_id, 0) + 1
        )
        try:
            yield
        finally:
            self._active_runs[conversation_id] -= 1
            if self._active_runs[conversation_id] == 0:
                del self._active_runs[conversation_id]

    async def rename_conversation(self, conversation_id: str, title: str) -> None:
        """更新当前小说下的会话标题。"""
        if self._deleting_novel or conversation_id in self._deleting_conversations:
            raise ConversationBusyError("小说或会话正在删除，请稍后重试。")
        updated = await self._repository.update_conversation(
            self._novel_id, conversation_id, title=title
        )
        if updated is None:
            raise ConversationNotFoundError(f"当前小说下找不到会话 {conversation_id}。")

    async def delete_conversation(self, conversation_id: str) -> None:
        """先清除会话检查点，再删除会话目录记录。"""
        if (
            self._deleting_novel
            or conversation_id in self._active_runs
            or conversation_id in self._deleting_conversations
        ):
            raise ConversationBusyError("会话正在生成或删除，请稍后重试。")

        self._deleting_conversations.add(conversation_id)
        try:
            conversation = await self._repository.get_conversation(
                self._novel_id, conversation_id
            )
            if conversation is None:
                raise ConversationNotFoundError(
                    f"当前小说下找不到会话 {conversation_id}。"
                )
            # 两个数据库分别提交。先清检查点，清理失败时保留目录供重试。
            await self._checkpointer.adelete_thread(conversation_id)
            if not await self._repository.delete_conversation(
                self._novel_id, conversation_id
            ):
                raise ConversationNotFoundError(
                    f"当前小说下找不到会话 {conversation_id}。"
                )
        finally:
            self._deleting_conversations.remove(conversation_id)

    async def delete_novel(self) -> None:
        """先清除小说下的会话检查点，再事务性删除小说资料。"""
        if self._deleting_novel or self._active_runs or self._deleting_conversations:
            raise ConversationBusyError("小说下有会话正在处理，请稍后重试。")

        self._deleting_novel = True
        try:
            conversations = await self.list_conversations()
            # 每个会话单独清理。后续步骤失败时，先前清理的检查点可能已提交。
            for conversation in conversations:
                await self._checkpointer.adelete_thread(conversation.id)
            if not await self._repository.delete_novel(self._novel_id):
                raise NovelNotFoundError(f"找不到小说 {self._novel_id}。")
        finally:
            self._deleting_novel = False

    async def list_conversations(self) -> list[Conversation]:
        """列出这本小说的会话，区分空列表和小说不存在。"""
        if await self._repository.get_novel(self._novel_id) is None:
            raise NovelNotFoundError(f"找不到小说 {self._novel_id}。")
        return await self._repository.list_conversations(self._novel_id)

    async def _read_conversation_checkpoint(
        self, conversation_id: str
    ) -> tuple[Conversation, CheckpointTuple | None]:
        """确认归属，并读取会话最新的已保存状态。"""
        conversation = await self._repository.get_conversation(
            self._novel_id, conversation_id
        )
        if conversation is None:
            raise ConversationNotFoundError(f"当前小说下找不到会话 {conversation_id}。")
        saved = await self._checkpointer.aget_tuple(
            {"configurable": {"thread_id": conversation_id}}
        )
        return conversation, saved

    async def get_context_usage(self, conversation_id: str) -> ContextUsage:
        """只读估算下一次请求会带入的已保存上下文。"""
        conversation, saved = await self._read_conversation_checkpoint(conversation_id)
        settings = await self._app_settings.get()
        estimated_tokens = 0
        if saved is not None:
            state = saved.checkpoint["channel_values"]
            messages = state.get("messages", [])
            record = state.get("compression", EMPTY_COMPRESSION)
            # 草稿和续聊附件只在提交时加入，本次查询使用已保存的消息。
            prepared = prepare_model_messages(messages, record)
            capabilities = AgentConfig.model_validate(conversation.agent_config)
            tools = select_tools(
                capabilities.tool_names, with_skills=bool(capabilities.skill_ids)
            )
            estimated_tokens = estimate_input_tokens(prepared, list(tools))

        return {
            "estimated_input_tokens": estimated_tokens,
            "compression_trigger_tokens": settings.compression_trigger_tokens,
        }

    async def get_history(self, conversation_id: str) -> list[HistoryEntry]:
        """读回供聊天区展示的用户、助手与工具记录。"""
        _, saved = await self._read_conversation_checkpoint(conversation_id)
        if saved is None:
            return []
        messages = saved.checkpoint["channel_values"].get("messages", [])
        tools = ToolHistory()
        history: list[HistoryEntry] = []
        # 开头两条供模型使用，聊天区从用户首次输入开始展示。
        for message in messages[2:]:
            if isinstance(message, HumanMessage):
                entry: ChatMessage = {"role": "user", "text": message.text}
                references = message.additional_kwargs.get(ATTACHMENT_METADATA_KEY)
                if isinstance(references, list) and references:
                    entry["attachments"] = references
                history.append(entry)
            elif isinstance(message, AIMessage):
                if message.text:
                    history.append({"role": "assistant", "text": message.text})
                history.extend(tools.start(message))
            elif isinstance(message, ToolMessage):
                tools.finish(message)
        return history

    async def rewrite_selection(
        self,
        *,
        instruction: str,
        selected_text: str,
        context: str,
    ) -> SelectionRewriteResult:
        """独立调用模型改写选区，供画布预览。"""
        if await self._repository.get_novel(self._novel_id) is None:
            raise NovelNotFoundError(f"找不到小说 {self._novel_id}。")

        config = await self._model_profiles.load_default_llm_config()
        return await rewrite_selection(
            config,
            instruction=instruction,
            selected_text=selected_text,
            context=context,
        )

    async def _conversation_model(
        self,
        *,
        saved: dict[str, object] | None = None,
        model_profile_id: int | None = None,
        reasoning_effort: str | None = None,
        effort_given: bool = False,
    ) -> tuple[LLMConfig, dict[str, object]]:
        """按本轮与已保存的会话选择，确定配置和思考程度。"""
        previous = saved or {}
        previous_id = previous.get("model_profile_id")
        requested_id = model_profile_id or (
            previous_id if isinstance(previous_id, int) else None
        )
        profile_id, profile = await self._model_profiles.get_profile(requested_id)
        effort = reasoning_effort
        if not effort_given and effort is None and profile_id == previous_id:
            saved_effort = previous.get("reasoning_effort")
            if isinstance(saved_effort, str):
                effort = saved_effort

        selection: dict[str, object] = {"model_profile_id": profile_id}
        if effort is not None:
            selection["reasoning_effort"] = effort
        return profile.resolve(effort), selection

    async def _create_agent(
        self, config: LLMConfig, capabilities: AgentConfig
    ) -> CompiledStateGraph:
        """按本轮配置组装写作 Agent。"""
        tools = select_tools(
            capabilities.tool_names, with_skills=bool(capabilities.skill_ids)
        )
        settings = await self._app_settings.get()
        return create_writing_agent(
            create_model(config),
            tools=tools,
            checkpointer=self._checkpointer,
            compression_trigger_tokens=settings.compression_trigger_tokens,
            compression_keep_recent_turns=settings.compression_keep_recent_turns,
            load_summary_config=self._model_profiles.load_default_llm_config,
        )

    async def _build_first_context(
        self,
        preset: WritingPreset,
        target_chapter_id: int | None,
        setting_card_ids: Sequence[int],
        max_chars: int,
        recent_prose_chars: int,
    ) -> str:
        """使用预设选取首次发送的小说资料。"""
        if preset.context_mode == "outline":
            return await self._context_builder.build_outline_context(
                self._novel_id, setting_card_ids, max_chars=max_chars
            )
        if preset.context_mode == "prose":
            if target_chapter_id is None:
                raise ValueError("正文预设需要指定目标章节。")
            return await self._context_builder.build_prose_context(
                self._novel_id,
                setting_card_ids,
                target_chapter_id=target_chapter_id,
                max_chars=max_chars,
                recent_prose_chars=recent_prose_chars,
            )
        return "本次会话未附加小说资料。"

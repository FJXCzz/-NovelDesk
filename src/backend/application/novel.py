"""小说应用层，负责协调会话、写作资料和 Agent。"""

from collections.abc import AsyncGenerator, Sequence
from contextlib import aclosing

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph.state import CompiledStateGraph

from ..context.initial import InitialContextBuilder
from ..core.llm.config import LLMConfig
from ..core.llm.factory import create_model
from ..core.runners.react_loop.factory import create_writing_agent
from ..storage.novel.repository import NovelRepository
from ..storage.settings.repository import SettingsRepository
from .conversation_types import ChatEvent, ChatMessage
from .presets import PRESETS, WritingPreset


class ConversationNotFoundError(LookupError):
    """这本小说下没有指定会话。"""


class NovelApplication:
    """为一本小说持有处理写作会话所需的依赖。"""

    def __init__(
        self,
        novel_id: int,
        repository: NovelRepository,
        settings: SettingsRepository,
        checkpointer: BaseCheckpointSaver,
    ) -> None:
        self._novel_id = novel_id
        self._repository = repository
        self._settings = settings
        self._checkpointer = checkpointer
        self._context_builder = InitialContextBuilder(repository)

    async def start_conversation(
        self,
        text: str,
        *,
        preset_id: str,
        model_config: dict[str, object],
        target_chapter_id: int | None = None,
        setting_card_ids: Sequence[int] = (),
        max_chars: int = 12_000,
        recent_prose_chars: int = 5_000,
    ) -> AsyncGenerator[ChatEvent, None]:
        """准备首轮消息，登记会话并流式发送。"""
        if not text.strip():
            raise ValueError("请输入要发送的消息。")
        preset = PRESETS.get(preset_id)
        if preset is None:
            raise ValueError(f"未知写作预设：{preset_id}。")

        llm_config = _validate_model_config(model_config)
        agent = self._create_agent(llm_config)
        prompt = await self._get_default_prompt(preset_id)
        context = await self._build_first_context(
            preset, target_chapter_id, setting_card_ids, max_chars, recent_prose_chars
        )
        messages = [
            SystemMessage(content=prompt),
            HumanMessage(content=context),
            HumanMessage(content=text),
        ]
        conversation = await self._repository.create_conversation(
            self._novel_id,
            preset=preset_id,
            model_config=_persistent_config(llm_config),
        )

        async with aclosing(
            self._stream_reply(agent, conversation.id, messages)
        ) as events:
            async for event in events:
                yield event

    async def send_message(
        self,
        conversation_id: str,
        text: str,
        *,
        model_config: dict[str, object] | None = None,
    ) -> AsyncGenerator[ChatEvent, None]:
        """在现有会话末尾追加用户消息，并流式返回回复。"""
        if not text.strip():
            raise ValueError("请输入要发送的消息。")
        conversation = await self._repository.get_conversation(
            self._novel_id, conversation_id
        )
        if conversation is None:
            raise ConversationNotFoundError(f"当前小说下找不到会话 {conversation_id}。")

        saved_config = conversation.model_config
        effective_config = model_config if model_config is not None else saved_config
        if effective_config is None:
            raise ValueError("请提供该会话的完整模型配置。")
        llm_config = _validate_model_config(effective_config)
        agent = self._create_agent(llm_config)

        snapshot = await agent.aget_state(
            {"configurable": {"thread_id": conversation_id}}
        )
        if not snapshot.values or not snapshot.values.get("messages"):
            raise ValueError("该会话还没有保存的首轮消息，请重新开始写作会话。")

        if model_config is not None:
            persistent_config = _persistent_config(llm_config)
            if persistent_config != saved_config:
                updated = await self._repository.update_conversation(
                    self._novel_id, conversation_id, model_config=persistent_config
                )
                if updated is None:
                    raise ConversationNotFoundError(
                        f"当前小说下找不到会话 {conversation_id}。"
                    )

        messages = [HumanMessage(content=text)]
        async with aclosing(
            self._stream_reply(agent, conversation_id, messages)
        ) as events:
            async for event in events:
                yield event

    async def get_history(self, conversation_id: str) -> list[ChatMessage]:
        """读回供聊天区展示的用户与助手消息。"""
        conversation = await self._repository.get_conversation(
            self._novel_id, conversation_id
        )
        if conversation is None:
            raise ConversationNotFoundError(f"当前小说下找不到会话 {conversation_id}。")
        saved = await self._checkpointer.aget_tuple(
            {"configurable": {"thread_id": conversation_id}}
        )
        if saved is None:
            return []
        messages = saved.checkpoint["channel_values"].get("messages", [])
        history: list[ChatMessage] = []
        # 开头两条供模型使用，聊天区从用户首次输入开始展示。
        for message in messages[2:]:
            if isinstance(message, HumanMessage):
                history.append({"role": "user", "text": message.text})
            elif isinstance(message, AIMessage) and message.text:
                history.append({"role": "assistant", "text": message.text})
        return history

    def _create_agent(self, config: LLMConfig) -> CompiledStateGraph:
        """按本轮配置组装写作 Agent。"""
        return create_writing_agent(
            create_model(config), tools=[], checkpointer=self._checkpointer
        )

    async def _stream_reply(
        self,
        agent: CompiledStateGraph,
        conversation_id: str,
        messages: list[BaseMessage],
    ) -> AsyncGenerator[ChatEvent, None]:
        """把 LangGraph 的文字片段转换成聊天事件。"""
        yield {"type": "conversation", "conversation_id": conversation_id}
        config = {"configurable": {"thread_id": conversation_id}}
        stream = agent.astream(
            {"messages": messages},
            config=config,
            stream_mode="messages",
            durability="sync",
        )
        async with aclosing(stream):
            async for message, _metadata in stream:
                if isinstance(message, AIMessage) and message.text:
                    yield {"type": "text", "text": message.text}
        yield {"type": "done"}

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

    async def _get_default_prompt(self, preset_id: str) -> str:
        """读取该预设当前默认版本的系统提示词。"""
        if preset_id not in PRESETS:
            raise ValueError(f"未知写作预设：{preset_id}。")

        key = f"presets.{preset_id}.prompts"
        setting = await self._settings.get_setting(key)
        if setting is None:
            raise ValueError(f"预设 {preset_id} 的提示词设置尚未初始化。")

        value = setting.value
        if not isinstance(value, dict):
            raise TypeError(f"预设 {preset_id} 的提示词设置应为 JSON 对象。")

        version_id = value.get("default_version")
        versions = value.get("versions")
        if not isinstance(version_id, str) or not isinstance(versions, dict):
            raise TypeError(f"预设 {preset_id} 的默认版本或版本列表无效。")

        version = versions.get(version_id)
        content = version.get("content") if isinstance(version, dict) else None
        if not isinstance(content, str) or not content.strip():
            raise ValueError(
                f"预设 {preset_id} 的默认版本 {version_id} 缺少有效提示词。"
            )
        return content


def _persistent_config(config: LLMConfig) -> dict[str, object]:
    """导出写入会话目录的模型参数。"""
    return config.model_dump(mode="json", exclude={"api_key"}, exclude_none=True)


def _validate_model_config(config: dict[str, object]) -> LLMConfig:
    """校验可保存的模型参数，运行时密钥由模型集成读取。"""
    options = dict(config)
    if options.get("api_key") is not None:
        raise ValueError("运行时密钥应由后端配置。")

    effort = options.pop("reasoning_effort", None)
    validated = LLMConfig.model_validate(options)
    if {
        "api_key",
        "openai_api_key",
        "default_headers",
        "extra_headers",
    } & validated.extra_options.keys():
        raise ValueError("额外模型参数中的认证配置应由后端提供。")
    if effort is not None:
        if not isinstance(effort, str):
            raise TypeError("推理强度应为字符串。")
        if "reasoning_effort" in validated.extra_options:
            raise ValueError("请只配置一次推理强度。")
        validated.extra_options["reasoning_effort"] = effort
    return validated

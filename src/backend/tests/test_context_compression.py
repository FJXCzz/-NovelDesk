import json
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import AsyncMock, patch

from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.messages.utils import count_tokens_approximately
from langgraph.checkpoint.memory import InMemorySaver
from pydantic import Field

from src.backend.application.conversations.reply_stream import stream_reply
from src.backend.context.compression import build_model_messages, plan_compression
from src.backend.core.runners.react_loop.factory import create_writing_agent
from src.backend.core.runners.react_loop.messages import (
    EMPTY_COMPRESSION,
    prepare_model_messages,
)
from src.backend.core.runtime_context import AgentRuntimeContext

PREFIX = [SystemMessage(content="系统提示"), HumanMessage(content="首轮资料")]
TOOL_TURN = [
    HumanMessage(content="第一轮", id="q1"),
    AIMessage(
        content="",
        tool_calls=[{"name": "load_skill", "args": {"skill_id": 7}, "id": "call1"}],
    ),
    ToolMessage(content="完整 Skill 指南", tool_call_id="call1"),
    AIMessage(content="第一轮结束", id="a1"),
]
SECOND_TURN = [
    HumanMessage(content="第二轮", id="q2"),
    AIMessage(content="第二轮结束", id="a2"),
]
THIRD_TURN = [
    HumanMessage(content="第三轮", id="q3"),
    AIMessage(content="第三轮结束", id="a3"),
]


class CompressionPlanTests(TestCase):
    def test_selects_whole_tool_turn_and_extends_summary(self):
        messages = [*PREFIX, *TOOL_TURN, *SECOND_TURN, THIRD_TURN[0]]
        plan = plan_compression(
            messages,
            messages,
            EMPTY_COMPRESSION,
            trigger_tokens=1,
            keep_recent_turns=1,
            preserve_prefix=2,
            tools=[],
        )
        self.assertEqual(plan.through_message_id, "a1")
        self.assertEqual(plan.messages, TOOL_TURN)

        messages = [
            *PREFIX,
            *TOOL_TURN,
            *SECOND_TURN,
            *THIRD_TURN,
            HumanMessage("继续"),
        ]
        record = {"summary": "旧摘要", "through_message_id": "a1"}
        prepared = build_model_messages(messages, record, preserve_prefix=2)
        plan = plan_compression(
            messages,
            prepared,
            record,
            trigger_tokens=1,
            keep_recent_turns=1,
            preserve_prefix=2,
            tools=[],
        )
        self.assertEqual(prepared[3:], messages[6:])
        self.assertEqual(plan.through_message_id, "a2")
        self.assertEqual(plan.previous_summary, "旧摘要")
        self.assertEqual(plan.messages, SECOND_TURN)

    def test_budget_counts_saved_attachment_and_keeps_required_turns(self):
        messages = [*PREFIX, *TOOL_TURN, *SECOND_TURN, THIRD_TURN[0]]
        messages[2] = messages[2].model_copy(
            update={
                "additional_kwargs": {
                    "noveldesk_attachments": [
                        {"label": "旧稿", "content": "附件" * 200}
                    ]
                }
            }
        )
        prepared = prepare_model_messages(messages, EMPTY_COMPRESSION)
        self.assertIn("引用 1 · 旧稿", prepared[2].text)
        self.assertNotIn("附件", messages[2].text)
        self.assertNotIn("noveldesk_attachments", prepared[2].additional_kwargs)
        self.assertEqual(prepared, prepare_model_messages(messages, EMPTY_COMPRESSION))
        trigger = count_tokens_approximately(messages, chars_per_token=2.0)
        for model_messages, recent, should_compress in (
            (messages, 1, False),
            (prepared, 1, True),
            (prepared, 6, False),
        ):
            with self.subTest(recent=recent, should_compress=should_compress):
                plan = plan_compression(
                    messages,
                    model_messages,
                    EMPTY_COMPRESSION,
                    trigger_tokens=trigger,
                    keep_recent_turns=recent,
                    preserve_prefix=2,
                    tools=[],
                )
                self.assertEqual(plan is not None, should_compress)
                if plan:
                    self.assertIn("附件", plan.messages[0].text)
                    compressed = prepare_model_messages(
                        messages,
                        {
                            "summary": "概要",
                            "through_message_id": plan.through_message_id,
                        },
                    )
                    self.assertNotIn("附件", str(compressed))
        self.assertEqual(messages[-1].content, "第三轮")


class RecordedModel(FakeMessagesListChatModel):
    requests: list[list] = Field(default_factory=list)

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        self.requests.append(messages)
        return super()._generate(messages, stop, run_manager, **kwargs)


class CompressionStreamTests(IsolatedAsyncioTestCase):
    async def test_summary_is_saved_and_not_sent_to_chat_stream(self):
        chat = RecordedModel(
            responses=[
                AIMessage("正常回复", id="chat-1"),
                AIMessage("正常回复", id="chat-2"),
            ]
        )
        summary = RecordedModel(
            responses=[AIMessage("内部摘要", id="internal-summary")]
        )
        load_config = AsyncMock()
        agent = create_writing_agent(
            chat,
            [],
            InMemorySaver(),
            compression_trigger_tokens=1,
            compression_keep_recent_turns=0,
            load_summary_config=load_config,
        )
        runtime = AgentRuntimeContext(1, None, None, frozenset())

        with patch(
            "src.backend.core.runners.react_loop.middleware.create_model",
            return_value=summary,
        ):
            first_events = [
                event
                async for event in stream_reply(
                    agent, "test", [*PREFIX, HumanMessage("初次问题")], runtime
                )
            ]
            load_config.assert_not_awaited()
            second_events = [
                event
                async for event in stream_reply(
                    agent, "test", [HumanMessage("续聊问题")], runtime
                )
            ]

        load_config.assert_awaited_once()
        summary_source = json.loads(summary.requests[0][1].text)
        self.assertEqual(summary_source["新增旧对话"][0]["content"], "初次问题")
        self.assertNotIn("续聊问题", summary.requests[0][1].text)
        for events in (first_events, second_events):
            self.assertEqual(
                [event["text"] for event in events if event["type"] == "text"],
                ["正常回复"],
            )
        actual = [message.text for message in chat.requests[-1]]
        self.assertEqual(
            actual,
            ["系统提示", "首轮资料", "以下是此前的对话摘要：\n内部摘要", "续聊问题"],
        )

        snapshot = await agent.aget_state({"configurable": {"thread_id": "test"}})
        self.assertEqual(snapshot.values["compression"]["summary"], "内部摘要")
        self.assertEqual(
            [message.text for message in snapshot.values["messages"]][2:],
            ["初次问题", "正常回复", "续聊问题", "正常回复"],
        )

from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langgraph.checkpoint.memory import InMemorySaver

from src.backend.application.conversations.reply_stream import stream_reply
from src.backend.application.conversations.tool_records import ToolHistory
from src.backend.core.runners.react_loop.factory import create_writing_agent
from src.backend.core.runtime_context import AgentRuntimeContext
from src.backend.core.tools.skills import load_skill


class ChatModel(FakeMessagesListChatModel):
    def bind_tools(self, tools, **kwargs):
        return self


class ToolTests(IsolatedAsyncioTestCase):
    async def test_skill_stream_and_history(self):
        calls = [
            {"name": "load_skill", "args": {"skill_id": i}, "id": str(i)}
            for i in (1, 2)
        ]
        model = ChatModel(
            responses=[AIMessage("先看指南", tool_calls=calls), AIMessage("已完成")]
        )
        agent = create_writing_agent(
            model,
            [load_skill],
            InMemorySaver(),
            compression_trigger_tokens=10000,
            compression_keep_recent_turns=1,
            load_summary_config=AsyncMock(),
        )
        repo = AsyncMock()
        repo.get.return_value = SimpleNamespace(name="人物规范", content="完整指南")
        context = AgentRuntimeContext(1, None, repo, frozenset({1}))
        events = [
            e
            async for e in stream_reply(
                agent,
                "test",
                [SystemMessage("系统"), HumanMessage("资料"), HumanMessage("开始")],
                context,
            )
        ]
        records = [e for e in events if e["type"] == "tool_call"]
        self.assertEqual(
            [e["phase"] for e in records if e["call_id"] == "1"][-2:],
            ["start", "completed"],
        )
        self.assertEqual(
            [e["phase"] for e in records if e["call_id"] == "2"][-2:],
            ["start", "failed"],
        )
        self.assertFalse(any(e["type"] == "canvas_proposal" for e in events))
        snapshot = await agent.aget_state({"configurable": {"thread_id": "test"}})
        messages = snapshot.values["messages"]
        history = ToolHistory()
        rows = history.start(messages[3])
        for msg in reversed(messages):
            if isinstance(msg, ToolMessage):
                history.finish(msg)
        self.assertEqual(rows[0]["skill_name"], "人物规范")
        self.assertEqual(rows[0]["result"], "完整指南")
        self.assertEqual(rows[1]["status"], "failed")
        self.assertEqual(ToolHistory().start(messages[3])[0]["status"], "interrupted")

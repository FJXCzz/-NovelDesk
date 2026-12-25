from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase

from pydantic import ValidationError

from src.backend.application.conversations.proposal_stream import _Proposal
from src.backend.core.tools.proposals import (
    CardProposal,
    CardStateProposal,
    propose_setting_card_states,
    propose_setting_cards,
)
from src.backend.storage.database import (
    create_db_engine,
    create_session_factory,
    init_db,
)
from src.backend.storage.novel.repository import NovelRepository


class CardToolsTest(IsolatedAsyncioTestCase):
    def test_fields_and_preview(self):
        with self.assertRaises(ValidationError):
            CardProposal(name="林舟", kind="character", current_state={})
        with self.assertRaises(ValidationError):
            CardStateProposal(target_name="林舟", current_state={}, default_load=True)
        preview = _Proposal("setting_card").append(
            '{"items":[{"target_name":"林舟","current_state":{}}]}'
        )
        self.assertEqual(
            preview[0]["update"]["data"], {"name": "林舟", "current_state": {}}
        )

    async def test_candidates(self):
        with TemporaryDirectory() as folder:
            engine = create_db_engine(Path(folder) / "test.sqlite")
            try:
                await init_db(engine)
                repo = NovelRepository(create_session_factory(engine))
                novel = await repo.create_novel()
                card = await repo.create_setting_card(
                    novel.id,
                    kind="character",
                    name="林舟",
                    description="骑士",
                    current_state={"伤势": "受伤"},
                    default_load=True,
                )
                events = []
                runtime = SimpleNamespace(
                    context=SimpleNamespace(repository=repo, novel_id=novel.id),
                    tool_call_id="test",
                    stream_writer=events.append,
                )
                await propose_setting_cards.coroutine(
                    [
                        CardProposal(
                            name="林",
                            target_name="林舟",
                            kind="character",
                            description="剑士",
                        ),
                        CardProposal(name="城", kind="location"),
                    ],
                    runtime,
                )
                old, new = events.pop()["items"]
                self.assertEqual(old["data"]["current_state"], card.current_state)
                self.assertTrue(old["data"]["default_load"])
                self.assertFalse(new["data"]["default_load"])
                self.assertEqual(new["data"]["current_state"], {})
                state = CardStateProposal(target_name="林舟", current_state={})
                await propose_setting_card_states.coroutine([state], runtime)
                item = events.pop()["items"][0]
                self.assertEqual(item["target"], {"card_id": card.id})
                self.assertEqual(
                    item["data"],
                    {
                        "name": "林舟",
                        "kind": "character",
                        "description": "骑士",
                        "default_load": True,
                        "current_state": {},
                    },
                )
                self.assertEqual(
                    (await repo.get_setting_card(novel.id, card.id)).current_state,
                    card.current_state,
                )
                await propose_setting_card_states.coroutine(
                    [state, CardStateProposal(target_name="未知", current_state={})],
                    runtime,
                )
                self.assertIn("message", events.pop())
                await repo.create_setting_card(novel.id, kind="character", name="林舟")
                await propose_setting_card_states.coroutine([state], runtime)
                self.assertIn("message", events.pop())
            finally:
                await engine.dispose()

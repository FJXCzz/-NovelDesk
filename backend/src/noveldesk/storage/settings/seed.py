"""为尚未初始化的写作预设写入默认提示词。"""

import json
from pathlib import Path

from sqlalchemy import literal, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .models import PromptVersionRow

_DEFAULT_PROMPTS = Path(__file__).with_name("default_prompts.json")


async def seed_default_prompts(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    prompts = json.loads(_DEFAULT_PROMPTS.read_text(encoding="utf-8"))
    async with session_factory.begin() as session:
        for preset_id, content in prompts.items():
            # 只在预设还没有版本时播种，避免恢复用户已删除的 v0。
            existing = (
                select(PromptVersionRow.version_id)
                .where(PromptVersionRow.preset_id == preset_id)
                .exists()
            )
            statement = insert(PromptVersionRow).from_select(
                ["preset_id", "version_id", "name", "content", "is_default"],
                select(
                    literal(preset_id),
                    literal("v0"),
                    literal("初始默认"),
                    literal(content),
                    literal(True),
                ).where(~existing),
            )
            await session.execute(statement)

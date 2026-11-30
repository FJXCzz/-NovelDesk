"""为缺少设置的写作预设写入初始提示词。"""

import json
from pathlib import Path

from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .models import Setting

_DEFAULT_PROMPTS = Path(__file__).with_name("default_prompts.json")


async def seed_default_prompts(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """补齐缺失的提示词设置，保留数据库中的已有记录。"""
    prompts = json.loads(_DEFAULT_PROMPTS.read_text(encoding="utf-8"))
    rows = [
        {
            "key": key,
            "value": {
                "default_version": "v0",
                "versions": {"v0": {"name": "初始默认", "content": content}},
            },
        }
        for key, content in prompts.items()
    ]
    statement = (
        insert(Setting)
        .values(rows)
        .on_conflict_do_nothing(index_elements=[Setting.key])
    )
    async with session_factory.begin() as session:
        await session.execute(statement)

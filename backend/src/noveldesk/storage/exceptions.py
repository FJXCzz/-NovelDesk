"""将已知 SQLite 写入冲突转换为仓储异常。"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy.exc import IntegrityError


class OrderConflict(Exception):
    """同一本小说的卷序或章序重复。"""


class MissingParent(Exception):
    """写入时所属记录已不存在。"""


class DuplicateSkillName(Exception):
    """技能名已被占用。"""


_UNIQUE_ERRORS = {
    "UNIQUE constraint failed: skills.name": DuplicateSkillName,
    "UNIQUE constraint failed: volumes.novel_id, volumes.position": OrderConflict,
    "UNIQUE constraint failed: chapters.novel_id, chapters.position": OrderConflict,
}


@asynccontextmanager
async def translate_conflicts() -> AsyncIterator[None]:
    """包在事务外层，确保回滚后才向调用方报告冲突。"""
    try:
        yield
    except IntegrityError as error:
        name = getattr(error.orig, "sqlite_errorname", None)
        if name == "SQLITE_CONSTRAINT_FOREIGNKEY":
            raise MissingParent from error
        if name == "SQLITE_CONSTRAINT_UNIQUE":
            conflict = _UNIQUE_ERRORS.get(str(error.orig))
            if conflict:
                raise conflict from error
        # 未知约束可能是程序错误，保留原异常供定位。
        raise

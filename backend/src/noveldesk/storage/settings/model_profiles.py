from dataclasses import dataclass

from pydantic import SecretStr
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .models import ModelProfileRow


@dataclass(frozen=True)
class StoredProfile:
    """读取时分离公开配置和密钥，避免业务层依赖 SQLite 的 JSON 布局。"""

    id: int
    is_default: bool
    fields: dict[str, object]
    api_key: SecretStr | None

    @classmethod
    def from_row(cls, row: ModelProfileRow) -> "StoredProfile":
        config = dict(row.config)
        key = config.pop("api_key", None)
        return cls(
            row.id,
            row.is_default,
            {
                "name": row.name,
                "config": config,
                "supported_reasoning_efforts": row.supported_reasoning_efforts,
                "default_reasoning_effort": row.default_reasoning_effort,
            },
            SecretStr(key) if key else None,
        )


def _storage_values(
    values: dict[str, object], api_key: SecretStr | None
) -> dict[str, object]:
    """只在写库时还原密钥，并复制配置避免改变调用方数据。"""
    config = dict(values["config"])
    config.pop("api_key", None)
    if api_key is not None:
        config["api_key"] = api_key.get_secret_value()
    return {**values, "config": config}


class ModelProfileRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def list_profiles(self) -> list[StoredProfile]:
        async with self._session_factory() as session:
            return [
                StoredProfile.from_row(row)
                for row in await session.scalars(
                    select(ModelProfileRow).order_by(ModelProfileRow.id)
                )
            ]

    async def get(self, profile_id: int) -> StoredProfile | None:
        async with self._session_factory() as session:
            row = await session.get(ModelProfileRow, profile_id)
            return StoredProfile.from_row(row) if row else None

    async def get_default(self) -> StoredProfile | None:
        async with self._session_factory() as session:
            row = await session.scalar(
                select(ModelProfileRow).where(ModelProfileRow.is_default.is_(True))
            )

            return StoredProfile.from_row(row) if row else None

    async def create(
        self, values: dict[str, object], *, api_key: SecretStr | None
    ) -> int:
        async with self._session_factory.begin() as session:
            row = ModelProfileRow(**_storage_values(values, api_key))
            session.add(row)
            await session.flush()
            return row.id

    async def update(
        self, profile_id: int, values: dict[str, object], *, api_key: SecretStr | None
    ) -> bool:
        statement = (
            update(ModelProfileRow)
            .where(ModelProfileRow.id == profile_id)
            .values(**_storage_values(values, api_key))
        )
        async with self._session_factory.begin() as session:
            return (
                await session.scalar(statement.returning(ModelProfileRow.id))
            ) is not None

    async def set_default(self, profile_id: int) -> bool:
        async with self._session_factory.begin() as session:
            # 先清旧默认，再设新默认，避免触发只能有一个默认值的唯一索引。
            # 目标不存在时回滚整个事务，恢复旧默认。
            await session.execute(
                update(ModelProfileRow)
                .where(ModelProfileRow.is_default.is_(True))
                .values(is_default=False)
            )
            updated = await session.scalar(
                update(ModelProfileRow)
                .where(ModelProfileRow.id == profile_id)
                .values(is_default=True)
                .returning(ModelProfileRow.id)
            )
            if updated is None:
                await session.rollback()
                return False
            return True

    async def delete(self, profile_id: int) -> bool:
        statement = delete(ModelProfileRow).where(ModelProfileRow.id == profile_id)
        async with self._session_factory.begin() as session:
            return (
                await session.scalar(statement.returning(ModelProfileRow.id))
            ) is not None

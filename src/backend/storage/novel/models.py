"""小说项目及其会话目录的数据库映射。"""

from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column

from ..base import Base, TimestampMixin


class Novel(TimestampMixin, Base):
    __tablename__ = "novels"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(Text, default="")
    overview: Mapped[str] = mapped_column(Text, default="")


class SettingCard(TimestampMixin, Base):
    __tablename__ = "setting_cards"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('character', 'faction', 'location', 'item', 'world_rule', 'other')",
            name="ck_setting_cards_kind",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    novel_id: Mapped[int] = mapped_column(ForeignKey("novels.id"), index=True)
    kind: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text, default="")
    default_load: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false()
    )
    current_state: Mapped[dict[str, str]] = mapped_column(
        JSON(none_as_null=True), default=dict
    )


class Volume(TimestampMixin, Base):
    __tablename__ = "volumes"
    __table_args__ = (
        CheckConstraint("position > 0", name="ck_volumes_positive_position"),
        UniqueConstraint("novel_id", "position", name="uq_volumes_novel_position"),
        UniqueConstraint("novel_id", "id", name="uq_volumes_novel_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    novel_id: Mapped[int] = mapped_column(ForeignKey("novels.id"))
    position: Mapped[int]
    title: Mapped[str] = mapped_column(Text, default="")
    outline: Mapped[str] = mapped_column(Text, default="")


class Chapter(TimestampMixin, Base):
    __tablename__ = "chapters"
    __table_args__ = (
        CheckConstraint("position > 0", name="ck_chapters_positive_position"),
        UniqueConstraint("novel_id", "position", name="uq_chapters_novel_position"),
        ForeignKeyConstraint(
            ["novel_id", "volume_id"],
            ["volumes.novel_id", "volumes.id"],
            name="fk_chapters_volume_in_novel",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    novel_id: Mapped[int] = mapped_column(ForeignKey("novels.id"))
    volume_id: Mapped[int | None]
    position: Mapped[int]
    title: Mapped[str] = mapped_column(Text, default="")
    outline: Mapped[str] = mapped_column(Text, default="")
    content: Mapped[str] = mapped_column(Text, default="")


def new_conversation_id() -> str:
    return str(uuid4())


class Conversation(TimestampMixin, Base):
    __tablename__ = "conversations"

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=new_conversation_id)
    novel_id: Mapped[int] = mapped_column(ForeignKey("novels.id"), index=True)
    title: Mapped[str] = mapped_column(Text)
    preset: Mapped[str] = mapped_column(Text)
    agent_config: Mapped[dict[str, object]] = mapped_column(JSON(none_as_null=True))
    model_config: Mapped[dict[str, object] | None] = mapped_column(
        JSON(none_as_null=True)
    )

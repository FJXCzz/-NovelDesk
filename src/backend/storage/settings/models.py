"""模型配置、提示词版本和 Skills 的数据库表。"""

from typing import ClassVar

from sqlalchemy import JSON, Boolean, Index, Integer, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from ..base import Base, TimestampMixin


class SkillRow(TimestampMixin, Base):
    """一个可按需加载的自定义 Skill。"""

    __tablename__ = "skills"
    __table_args__: ClassVar = {"sqlite_autoincrement": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    description: Mapped[str] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class ModelProfileRow(Base):
    __tablename__ = "model_profiles"
    __table_args__ = (
        Index(
            "uq_model_profiles_default",
            "is_default",
            unique=True,
            sqlite_where=text("is_default = 1"),
        ),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    config: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)
    supported_reasoning_efforts: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    default_reasoning_effort: Mapped[str | None] = mapped_column(Text)
    is_default: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("0")
    )


class PromptVersionRow(Base):
    __tablename__ = "prompt_versions"
    __table_args__ = (
        Index(
            "uq_prompt_versions_default",
            "preset_id",
            unique=True,
            sqlite_where=text("is_default = 1"),
        ),
    )

    preset_id: Mapped[str] = mapped_column(Text, primary_key=True)
    version_id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    is_default: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("0")
    )

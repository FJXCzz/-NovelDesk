"""创建聊天模型所需的运行时配置。"""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, SecretStr


class LLMConfig(BaseModel):
    """保存模型标识、连接参数和可选的生成参数。"""

    model_config = ConfigDict(extra="forbid")

    model: str = Field(min_length=1)
    model_provider: str = Field(min_length=1)
    base_url: str | None = None
    api_key: SecretStr | None = None
    timeout: float | None = Field(default=None, gt=0)
    max_retries: int | None = Field(default=None, ge=0)
    temperature: float | None = None
    max_tokens: int | None = Field(default=None, gt=0)
    extra_options: dict[str, Any] = Field(default_factory=dict)

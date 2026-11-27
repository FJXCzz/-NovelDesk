"""通过 LangChain 创建聊天模型。"""

from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel

from .config import LLMConfig


def create_model(config: LLMConfig) -> BaseChatModel:
    """根据配置创建固定的聊天模型，沿用未指定参数的默认值。"""
    # 保留显式字段的唯一入口，并让模型类型在创建时确定。
    reserved = LLMConfig.model_fields.keys() | {"configurable_fields", "config_prefix"}
    conflicts = reserved.intersection(config.extra_options)
    if conflicts:
        names = ", ".join(sorted(conflicts))
        raise ValueError(f"extra_options 中包含保留字段：{names}")

    options = config.model_dump(
        exclude={"model", "model_provider", "api_key", "extra_options"},
        exclude_none=True,
    )
    if config.api_key is not None:
        options["api_key"] = config.api_key.get_secret_value()
    options.update(config.extra_options)
    return init_chat_model(
        model=config.model,
        model_provider=config.model_provider,
        **options,
    )

# 模型连接

`LLMConfig` 校验模型名、供应商、地址、密钥和生成参数。`create_model()` 将配置交给 LangChain 的 `init_chat_model()`，返回可供运行器使用的聊天模型。少见参数通过 `extra_options` 传入。

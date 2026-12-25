# 模型连接

`LLMConfig` 校验模型名、供应商、地址、密钥和生成参数。`create_model()` 将配置交给 LangChain 的 `init_chat_model()`，返回可供运行器使用的聊天模型。少见参数通过 `extra_options` 传入。

## 参数如何传递

`model` 和 `model_provider` 交给 `init_chat_model()` 选择模型集成。可选地址、超时、重试、温度和输出 token 上限只在配置有值时传入。额外供应商参数放在 `extra_options`，覆盖显式字段或填写工厂保留的动态配置字段时会报错。模型配置服务读取数据库中的 API Key 并包装为 `SecretStr`。工厂取出原始值，显式传给 LangChain 的模型适配器。

每次发送时应用层解析会话的模型配置 ID 和思考程度，再把这次的运行配置交给工厂。


LLMConfig 在配置解析时拒绝 extra_options 覆盖显式字段和 LangChain 的动态配置入口。工厂调用前再次执行同一检查，防止后续修改字典绕过验证。

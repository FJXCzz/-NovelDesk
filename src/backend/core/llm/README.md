# 模型连接

`LLMConfig` 校验模型名、供应商、地址、密钥和生成参数。`create_model()` 将配置交给 LangChain 的 `init_chat_model()`，返回可供运行器使用的聊天模型。少见参数通过 `extra_options` 传入。

## 参数如何传递

`model` 和 `model_provider` 交给 `init_chat_model()` 选择模型集成。可选地址、超时、重试、温度和输出 token 上限只在配置有值时传入。额外供应商参数放在 `extra_options`，覆盖显式字段或填写工厂保留的动态配置字段时会报错。运行时若有显式密钥，从 `SecretStr` 取出后传给模型。设置服务禁止通过设置接口保存凭据。

每次发送时应用层解析会话的模型配置 ID 和思考程度，再把这次的运行配置交给工厂。

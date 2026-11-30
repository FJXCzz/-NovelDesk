# ReAct 运行器

`create_writing_agent()` 使用 LangChain 的 `create_agent()` 组装写作 Agent。`state.py` 定义消息和压缩记录的状态，`middleware.py` 补齐初始压缩记录，并在模型调用前使用 `messages.py` 生成本次请求的消息列表。

当前支持用已有摘要替代请求中的一段历史原文。原始消息随会话状态保存在检查点中。自动生成摘要的规则仍待实现。

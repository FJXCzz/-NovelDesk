# Agent 核心

核心层包含 [模型连接](llm/README.md)、[运行器](runners/README.md) 和 [工具入口](tools/README.md)。应用层传入模型配置、工具与保存器，再通过运行器创建 Agent。

## 调用关系

应用层从设置服务取得模型配置，模型工厂将它变成聊天模型。ReAct 工厂再把模型、工具、状态、中间件和保存器装入执行图。每次运行通过 `thread_id` 定位状态，并传入 `runtime_context.py` 定义的 `AgentRuntimeContext`，其中包含当前小说、仓储、允许的 Skill ID 和本轮引用。工具从共享运行上下文读取这些依赖，模型的工具 schema 只包含模型应填写的参数。模型可以直接回复，也可以先执行工具再根据回执继续运行。应用层将框架流转成聊天和画布事件。

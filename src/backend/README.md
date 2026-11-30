# NovelDesk 后端

`main.py` 创建 FastAPI 应用。启动时初始化小说库、默认提示词和 LangGraph 检查点，创建小说应用注册表并启动闲置清理任务。关闭时先停止清理任务，再释放数据库资源。

从项目根目录运行 `uv run uvicorn src.backend.main:app`。数据目录默认为 `data`，可用 `NOVELDESK_DATA_DIR` 指定。

各包的职责见 [API](api/README.md)、[应用层](application/README.md)、[上下文](context/README.md)、[Agent 核心](core/README.md) 和 [存储](storage/README.md)。代码行为变更时，同步更新对应包的 README。

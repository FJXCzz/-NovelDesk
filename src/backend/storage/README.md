# SQLite 存储

`database.py` 创建 SQLAlchemy 异步引擎和会话工厂，在新数据库中初始化应用表。业务查询和写入由 [小说仓储](novel/README.md) 和 [设置仓储](settings/README.md) 负责。LangGraph 的会话状态使用独立的 SQLite 检查点保存器。

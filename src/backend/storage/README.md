# SQLite 存储

`database.py` 创建 SQLAlchemy 异步引擎和会话工厂，在新数据库中初始化应用表。业务查询和写入由 [小说仓储](novel/README.md) 和 [设置仓储](settings/README.md) 负责。LangGraph 的会话状态使用独立的 SQLite 检查点保存器。

## 两个 SQLite 文件

| 文件 | 管理者 | 内容 |
| --- | --- | --- |
| `noveldesk.sqlite` | SQLAlchemy 仓储 | 小说资料、会话目录、模型配置、提示词版本和 Skills。 |
| `checkpoints.sqlite` | LangGraph `AsyncSqliteSaver` | 按会话线程保存 Agent 状态，包括消息和压缩字段，以及执行检查点所需的数据。 |

会话目录的 UUID 同时用作检查点的 `thread_id`。两个文件分别提交。删除会话时先清检查点，再删目录。整本删除会逐个清理检查点，然后在业务库的一次事务里删除小说及关联记录。如果清理中途出错，已清理的线程可能已经提交，业务库目录保留用于重试。

业务库在每条连接启用外键约束，由 SQLAlchemy 的事务事件显式发送 `BEGIN`。应用复用引擎和会话工厂，仓储根据操作创建短期会话。写操作在事务成功退出时提交，抛出异常时回滚。启动时使用当前 ORM 映射创建缺少的表。开发阶段使用当前版本的表结构初始化空数据目录。


exceptions.py 在事务回滚后将卷章序号冲突、Skill 重名、外键失效转换为具体异常。未知完整性错误会原样抛出。

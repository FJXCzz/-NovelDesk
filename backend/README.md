# NovelDesk 后端

`src/noveldesk/main.py` 创建 FastAPI 应用。启动时初始化小说库（含 Skills 表和会话能力配置）、默认提示词和 LangGraph 检查点，创建小说应用注册表并启动闲置清理任务。关闭时先停止清理任务，再释放数据库资源。

从项目根目录运行 `uv run --project backend --locked uvicorn noveldesk.main:app`。进入 `backend/` 后也可运行 `uv run --locked uvicorn noveldesk.main:app`。这两种方式都使用仓库根目录的 `data/`，可用 `NOVELDESK_DATA_DIR` 指定其他目录，建议填写绝对路径。仓库根目录的 `data/` 已被 Git 忽略。

各包的职责见 [API](src/noveldesk/api/README.md)、[应用层](src/noveldesk/application/README.md)、[上下文](src/noveldesk/context/README.md)、[Agent 核心](src/noveldesk/core/README.md) 和 [存储](src/noveldesk/storage/README.md)。代码行为变更时，同步更新对应包的 README。

## 回归测试

后端测试集中放在 [tests/](tests/)，文件名使用 `test_*.py`。从项目根目录运行 `uv run --project backend --locked python -m unittest discover -s backend/tests -v`。测试验证默认数据目录，并在临时目录启动应用、检查两份数据库。其他测试覆盖设定卡工具、上下文压缩、工具调用事件和历史恢复。若继续划分子目录，给子目录添加 `__init__.py`，确保 Python 3.12 的 unittest 能递归发现测试。

## 启动和请求流程

在项目根目录先运行 `uv sync --project backend --locked`，再运行上面的启动命令，打开 `http://127.0.0.1:8000/docs`。可以通过设置接口创建模型配置并设为默认，再创建小说和发送消息。生成请求使用该模型配置中保存的 API Key。

FastAPI 的 `lifespan` 打开业务数据库，初始化表和默认提示词，再打开独立的检查点库。小说仓储、Skill 仓储、设置服务和应用实例注册表放进 `app.state` 供路由使用。小说资料查询经 API 调用仓储。聊天经 API 借用 `NovelApplication`，再由应用层组织上下文和 Agent，并把应用事件转换成 SSE。关闭服务时依次停止注册表扫描、关闭检查点连接和释放 SQLAlchemy 引擎。使用一个 worker，保证会话生成和删除共享同一套进程内运行标记。

前端使用手动选卡。自动上下文压缩按「设置 → 上下文压缩」中的全局规则运行。自动推荐设定卡和主动停止暂缓。


设置测试在临时数据库验证模型选择、密钥保留与清除、默认项回滚、提示词删除保护和会话引用。历史测试覆盖首轮隐藏消息、引用与工具回执的顺序。

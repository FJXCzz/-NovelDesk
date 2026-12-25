# NovelDesk

NovelDesk 是一个面向长篇小说创作的本地 AI 写作工作台。它将小说资料管理、多轮创作对话和稿件编辑画布整合在网页中，帮助作者从新书构思、世界观与人物设定，一直推进到分卷大纲、章节大纲和正文写作。

## 主要功能

- **小说库和资料管理** — 按小说维护故事概况、设定卡、卷纲、章纲和正文。设定卡可以记录人物、势力、地点、物品、世界规则及其当前状态。
- **分工明确的写作会话** — 提供新书构思、大纲与设定、正文写作三种预设。支持自定义系统提示词、模型配置、工具和 Skills。
- **流式生成与编辑画布** — 助手的回复和稿件候选实时显示。可以比较多份候选、编辑 Markdown 原文、预览、撤销和重做，并在确认后保存正式资料。
- **引用与 AI 改写** — 支持引用已有小说资料、画布片段及聊天选区。每轮引用统一编号，也可以在画布选中文字后提出局部改写要求。
- **上下文管理** — 根据写作目标组装故事资料、前文正文和大纲，支持上下文用量估算和自动压缩。原始聊天历史通过检查点持久化。
- **模型接入** — 支持配置 OpenAI 兼容的模型 API，管理不同模型及其推理强度、温度、超时和重试参数。

## 快速开始

### 环境准备

- Windows（提供一键启动脚本）
- [uv](https://docs.astral.sh/uv/)，用于管理 Python 3.12 和后端依赖
- [Node.js](https://nodejs.org/) 和 npm（开发验证使用 Node.js 24）
- 支持 OpenAI 兼容接口的模型服务、API 地址及 API Key

下载或克隆仓库后，在项目根目录双击 [start.cmd](start.cmd)，也可以在 PowerShell 中运行：

```powershell
.\start.cmd
```

脚本启动 FastAPI 后端和 Vite 前端。首次运行会根据锁文件准备依赖。两个终端都启动后，在浏览器打开 <http://127.0.0.1:5173/>。

### 配置与使用

1. 进入「设置 → 模型配置」，添加模型名称、API 地址及 API Key，并设置全局默认模型。选择服务商支持的思考强度。
2. 在小说库中创建小说，进入写作工作区。
3. 新建会话，选择写作预设，按需选择设定卡、工具和 Skills。
4. 输入创作要求。AI 的聊天回复出现在会话区，生成的正式资料候选出现在画布列表。
5. 在画布中审核和编辑候选，点击「保存资料」将确认的内容写入小说库。

停止服务时，在两个启动终端中分别按 Ctrl+C。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 前端 | React、TypeScript、Vite、TanStack Query、react-markdown |
| 后端 | Python 3.12、FastAPI、Uvicorn |
| 模型和 Agent | LangChain、LangGraph |
| 持久化 | SQLite、SQLAlchemy 异步 ORM、aiosqlite、LangGraph SQLite Checkpointer |
| 流式通信 | Server-Sent Events（SSE） |
| 工程工具 | uv、npm、Ruff、pre-commit、Vitest |

## 项目结构

```text
NovelDesk/
├── src/
│   ├── backend/
│   │   ├── api/            HTTP 和 SSE 接口
│   │   ├── application/    小说应用与会话协调
│   │   ├── context/        资料引用、上下文组装和压缩
│   │   ├── core/           模型适配、Agent 运行器和工具
│   │   ├── storage/        数据库模型与仓储
│   │   ├── tests/          后端回归测试（unittest）
│   │   └── main.py        FastAPI 应用入口
│   └── frontend/          React 网页应用
│       ├── src/            前端源码
│       └── tests/          前端回归测试（Vitest）
├── start.cmd              Windows 一键启动
├── pyproject.toml         Python 项目配置
└── uv.lock                Python 依赖锁文件
```

各模块的详细职责、API 协议及开发说明见：

- [后端开发文档](src/backend/README.md)
- [前端开发文档](src/frontend/README.md)
- [小说及会话 API](src/backend/api/novels/README.md)
- [模型、提示词及应用设置 API](src/backend/api/settings/README.md)

## 开发与测试

也可以在项目根目录分别启动前后端。

后端：

```powershell
uv sync --locked
uv run --locked uvicorn src.backend.main:app --host 127.0.0.1 --port 8000 --reload
```

API 文档位于 <http://127.0.0.1:8000/docs>。

前端（另一个终端）：

```powershell
cd src/frontend
npm ci
npm run dev
```

Vite 开发服务器默认代理 API 请求至本地后端。后端采用单 worker 运行，以协调同一小说下的会话生成与删除。

验证代码时，在项目根目录运行：

```powershell
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked python -m unittest discover -s src/backend/tests
```

在 `src/frontend` 目录运行：

```powershell
npm test
npm run build
```

## 本地数据

应用启动时自动初始化默认数据目录 `data/`，其中 `noveldesk.sqlite` 保存小说资料及应用设置，`checkpoints.sqlite` 保存对话执行状态与检查点。可通过环境变量 `NOVELDESK_DATA_DIR` 设置其他目录。

API Key 当前以明文形式保存于本机业务数据库中，使用者应妥善保管数据库及备份。Git 已忽略 `data/`、SQLite 数据库、环境文件和本地依赖目录。分享项目源码时，保留这些忽略规则。

NovelDesk 当前面向本地个人写作使用，并持续完善创作流程、上下文管理和交互体验。


旧库升级时先停止后端并备份 data/noveldesk.sqlite。若 setting_cards 缺少 default_load 列，在该数据库执行一次 [升级 SQL](scripts/migrations/001_add_default_load.sql)，再启动新版。新库无需执行，旧卡默认不加载。

## 提交前回归测试

首次克隆并安装前后端依赖后，在根目录执行 `uv run --locked pre-commit install`。每次本地提交都会运行`src/backend/tests/` 中的 unittest 和 `src/frontend/tests/` 中的 Vitest，包括仅修改文档的提交。任一失败会中止提交。Python 改动还会运行 Ruff。可用 `uv run --locked pre-commit run --all-files` 手动检查。生产构建单独运行。

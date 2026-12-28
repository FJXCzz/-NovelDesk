# NovelDesk

NovelDesk 是一个面向长篇小说创作的AI 写作工作台。它将小说资料管理、多轮创作对话和稿件编辑画布整合在网页中，帮助作者从新书构思、世界观与人物设定，一直推进到分卷大纲、章节大纲和正文写作。

[快速开始](#快速开始) · [创作流程](#创作流程) · [系统架构](#系统架构) · [开发与测试](#开发与测试) · [本地数据](#本地数据)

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

在画布选择具体类别后，可用「保存全部」提交无冲突的稿件，或用「清除已保存」移除已保存且没有新改动的画布稿件。清除不会删除正式资料。详见[批量操作说明](frontend/README.md#按类别批量操作)。

停止服务时，在两个启动终端中分别按 Ctrl+C。

## 创作流程

工作区有三块可调整宽度的面板。**写作会话**用来讨论与下达任务，**小说资料**展示已经保存的内容，**画布**接收候选稿并提供编辑和对照。一本小说可以建立多个独立会话，共享同一套正式资料。

| 新会话预设 | 适合做什么 | 自动准备的资料 |
| --- | --- | --- |
| 新书构思 | 比较题材、讨论主线、试拟故事概况 | 从创作要求开始，无需已有大纲 |
| 大纲与设定 | 规划卷章、建立人物和世界规则 | 故事概况、所选设定卡、卷纲和章纲 |
| 正文写作 | 围绕已建章节写正文 | 概况、所选卡片、较早的大纲、近期完整章节和目标章纲 |

### 从构思到写完第一章

1. 在新书构思会话中讨论方向。确定后提出「把刚才确认的方案整理成故事概况候选稿」，到画布检查并保存。
2. 用大纲与设定会话拟人物卡。基础设定可以记录身份、性格和对白习惯。「当前状态」适合记录伤势、位置等随剧情变化的信息。经常用到的卡片可以勾选「默认加载」，新建会话时再检查选中范围。
3. 可以先生成卷纲，也可以直接拟章纲。如果要把章节放进指定卷，先保存该卷，再明确提出「为第 1 卷拟第 1 至 3 章的大纲」。保存需要的章纲。
4. 新建正文写作会话，选择第 1 章和相关卡片。发送「按照本章目标写第一章正文」。正文工具按章序查找已有章节，画布收到候选后可以编辑、预览 Markdown、查看已保存版本或选区改写。
5. 确认稿件后手动保存。需要同步人物近况时，可以再让助手提出状态候选。状态工具只更新已有卡的当前状态，基础设定候选保留原状态。

### 让模型使用合适的资料

- **会话能力**。新会话按需勾选工具和 Skills。六个业务工具分别提交概况、设定卡、卡片状态、卷纲、章纲、正文候选。生成候选需要服务商支持工具调用。
- **写作规范**。在设置页为 Skill 填写名称、简介和完整指南。首次发送把所选 Skill 的目录加入系统提示词，模型可用 `load_skill` 按需读取完整指南。工具调用记录可在聊天区查看。
- **后续引用**。首轮资料随历史保留。资料变化后，可在续聊中引用新内容，也可以引用画布或聊天选区。引用按本轮顺序编号，检查点保存当时的原文快照。
- **模型选择**。聊天沿用会话的模型选择，可以切换配置及思考强度。选区改写和自动摘要使用全局默认模型。若服务商不支持推理强度，留空即可。

## 系统架构

```mermaid
flowchart TD
    UI[React 工作区] -->|HTTP 请求| API[FastAPI 路由]
    API -->|普通响应或 SSE| UI
    API -->|资料读写| Storage[SQLAlchemy 仓储]
    API -->|会话与设置| App[应用层]
    App --> Storage
    App --> Context[上下文组装]
    App --> Runner[LangChain Agent]
    Runner --> Context
    Runner --> LLM[模型服务]
    Runner --> Tools[候选工具与 Skill 读取]
    Tools -->|查询资料| Storage
    Runner --> Saver[LangGraph Checkpointer]
    Saver --> History[(checkpoints.sqlite)]
    Storage --> DB[(noveldesk.sqlite)]
```

### 一条聊天消息如何变成候选稿

1. **接收请求**。FastAPI 校验参数，按小说 ID 获取共享的 `NovelApplication`。首次发送创建会话目录，续聊校验会话归属。应用层解析模型选择，按会话配置组装 Agent。
2. **恢复历史**。会话 ID 同时作为 LangGraph 的 `thread_id`。首轮保存系统提示词、初始资料和用户输入，续聊从检查点恢复消息。模型配置与会话历史分开管理，切换模型仍可接着聊。
3. **准备输入**。正文模式按字符预算从目标章倒推，最近正文只取完整章节。目标章只提供章纲，后续章节不自动带入。会话变长后，模型调用前估算消息和工具定义的 token 用量。超过阈值且有可压缩内容时，把旧摘要和中间已结束的轮次合成新摘要，保留前两条消息、最近指定轮次和当前轮。
4. **执行工具**。模型可以直接回答，也可以发起工具调用。工具从运行上下文获取小说范围，校验参数后提交候选，再把回执交给模型。模型可以继续调用工具或给出最终回复。
5. **流式展示**。同一条 HTTP 响应通过 SSE 发送聊天文字、工具记录和候选事件。`messages` 提供文字和参数分片，`updates` 校对完整调用及工具回执，`custom` 交付候选。画布按候选 ID 区分调用，按条目索引区分同一批次的稿件。部分模型只在参数完整时提供候选。
6. **历史与保存**。检查点按执行步骤异步写入，保存原始历史、滚动摘要和覆盖边界。界面从完整历史恢复聊天记录，模型请求只展开未被摘要覆盖的消息。生成中刷新页面可能丢失尚未完成的片段。候选完成后，用户点击保存才会通过资料接口写入正式内容。

详见[会话与流式事件](backend/src/noveldesk/application/conversations/README.md)、[上下文规则](backend/src/noveldesk/context/README.md)、[工具参数](backend/src/noveldesk/core/tools/README.md)和[设置仓储](backend/src/noveldesk/storage/settings/README.md)。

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
├── backend/
│   ├── src/noveldesk/       Python 包
│   │   ├── api/            HTTP 接口与 SSE
│   │   ├── application/    小说、会话与设置协调
│   │   ├── context/        资料引用、上下文组装与压缩
│   │   ├── core/           模型适配、运行器与工具
│   │   ├── storage/        数据库模型与仓储
│   │   └── main.py         FastAPI 入口
│   ├── tests/              unittest 回归测试
│   ├── pyproject.toml      Python 项目配置
│   └── uv.lock             Python 依赖锁文件
├── frontend/
│   ├── src/
│   │   ├── app/            页面切换和工作区入口
│   │   ├── features/       小说库、工作区、会话、资料、画布、设置
│   │   ├── shared/         公共组件、请求客户端、类型与偏好
│   │   └── main.tsx        React 入口
│   ├── tests/              Vitest 回归测试
│   ├── package.json        前端脚本与依赖
│   └── package-lock.json   npm 依赖锁文件
├── data/                   本地运行数据，Git 忽略
├── scripts/                数据库升级脚本
├── AGENTS.md               维护指南与回归约定
└── start.cmd               Windows 一键启动
```

各模块的详细职责、API 协议及开发说明见：

- [后端开发文档](backend/README.md)
- [前端开发文档](frontend/README.md)
- [小说及会话 API](backend/src/noveldesk/api/novels/README.md)
- [模型、提示词及应用设置 API](backend/src/noveldesk/api/settings/README.md)

### 前端状态与交互

[工作区](frontend/src/features/workspace/README.md) 管理一本小说的共享草稿、分栏和按会话区分的引用。[聊天](frontend/src/features/chat/README.md) 负责发起请求、恢复历史和显示工具记录。候选事件经过工作区交给[画布](frontend/src/features/canvas/README.md)，同一份草稿可在多处查看。正式资料通过 TanStack Query 查询，手动保存后刷新对应缓存。未保存的编辑和撤销历史留在当前页面，刷新前请先保存。

## 开发与测试

前后端分别管理依赖。从仓库根目录执行以下命令。uv 在 `backend/.venv` 中以可编辑方式安装 `noveldesk`。从旧目录结构升级后，请重新安装下方的 pre-commit 钩子，并将 IDE 解释器切换到新环境。

后端：

```powershell
uv sync --project backend --locked
uv run --project backend --locked uvicorn noveldesk.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir backend/src
```

API 文档位于 <http://127.0.0.1:8000/docs>。

前端（另一个终端）：

```powershell
cd frontend
npm ci
npm run dev
```

Vite 开发服务器默认代理 API 请求至本地后端。后端采用单 worker 运行，以协调同一小说下的会话生成与删除。

验证代码时，在项目根目录运行：

```powershell
uv run --project backend --locked ruff check backend
uv run --project backend --locked ruff format --check backend
uv run --project backend --locked python -m unittest discover -s backend/tests
```

在 `frontend` 目录运行：

```powershell
npm test
npm run build
```

## 本地数据

从仓库根目录或 backend 目录启动时，默认都使用仓库根目录的 `data/`，其中 `noveldesk.sqlite` 保存小说资料及应用设置，`checkpoints.sqlite` 保存对话执行状态与检查点。可通过环境变量 `NOVELDESK_DATA_DIR` 设置其他目录。

API Key 当前以明文形式保存于本机业务数据库中，使用者应妥善保管数据库及备份。Git 已忽略 `data/`、SQLite 数据库、环境文件和本地依赖目录。分享项目源码时，保留这些忽略规则。

备份时先停止后端，再复制整个数据目录。恢复时保持两份数据库来自同一次备份，确保会话目录与检查点对应。使用外部模型服务时，本轮模型输入会发送到所配置的服务，可能包含小说正文、引用和 Skill 指南。请按资料敏感程度选择服务。

### 升级已有数据库


旧库升级时先停止后端并备份 data/noveldesk.sqlite。若 setting_cards 缺少 default_load 列，在该数据库执行一次 [升级 SQL](scripts/migrations/001_add_default_load.sql)，再启动新版。新库无需执行，旧卡默认不加载。

## 提交前回归测试

首次克隆并安装前后端依赖后，在根目录执行 `uv run --project backend --locked pre-commit install`。每次本地提交都会运行 `backend/tests/` 中的 unittest 和 `frontend/tests/` 中的 Vitest，包括仅修改文档的提交。任一失败会中止提交。Python 改动还会运行 Ruff。可用 `uv run --project backend --locked pre-commit run --all-files` 手动检查。生产构建单独运行。维护约定见 [AGENTS.md](AGENTS.md)。

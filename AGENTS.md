# NovelDesk 维护指南

## 1. 开始工作

1. 先读[根目录 README](README.md) 了解使用流程，再按任务阅读[后端说明](backend/README.md)、[前端说明](frontend/README.md) 和涉及包的 README。
2. 运行 `git status --short`，确认已有改动。保留用户未提交的工作，避免覆盖、重置或顺手格式化无关文件。
3. 从实际入口追踪调用链，核对数据结构、调用方和测试。发现文档与实现不一致时，区分当前行为和计划修改的目标。
4. 修改前明确用户能观察到的结果，选择能验证该结果的测试。涉及存储、接口或流式消息时，同时查找读取和写入路径。

## 2. 与开发者协作

- 用户提出方案时，先独立判断，说明收益、成本和可能遗漏的场景，再给建议。已有设计足够时说明原因。
- 用户只要求解释、比较或先讨论时，保持文件不变。确认进入实现后，在约定范围内完成修改、验证和文档同步。
- 讲解 Python、FastAPI、数据库和 LangChain 时，从项目里的实际调用举例。先说明谁调用、传什么、返回什么、改变哪些状态，再解释语法。
- 用户要求逐行讲解时，按执行顺序串起相关文件，区分框架自动完成的步骤和项目自己实现的逻辑。
- 交付时说明改动、验证结果、未验证项和使用者需要执行的操作。区分已修改、已提交和已推送。

## 3. 架构与开发原则

- 优先复用现有框架和模块。引入新依赖或抽象前，说明它能解决的具体问题。
- 按职责组织代码，避免循环依赖。功能流程、接口和数据结构详见对应包的 README。
- 后端使用 uv，前端使用 npm。修改依赖时同步对应锁文件，避免无关升级。

### 后端开发规范

- 后端源码位于 `backend/src/noveldesk/`。[API](backend/src/noveldesk/api/README.md) 负责请求校验和响应。简单资料读写可直接调用仓储，跨模块协调交给[应用层](backend/src/noveldesk/application/README.md)。
- [上下文](backend/src/noveldesk/context/README.md) 负责准备模型输入，[核心](backend/src/noveldesk/core/README.md) 负责模型、运行器和工具。应用层和核心层避免依赖 HTTP 路由或请求类。
- [存储层](backend/src/noveldesk/storage/README.md) 管理查询、事务和数据库异常。复用引擎与会话工厂，按需创建数据库会话，避免在事务中等待模型生成。
- 异步请求链使用异步数据库和模型接口。长期资源在应用启动时初始化，关闭时释放。
- 校验小说、会话和资料的归属。部分更新要区分未传字段、显式清空和合法的空值或 false。
- 新增接口时补充标题、描述、输入输出和错误响应。协议变化时同步检查前端调用、类型和历史数据读取。

### 前端开发规范

- 参考[前端代码分工](frontend/README.md#代码分工)。页面切换放在 `app/`，业务组件和 Hook 放在 `features/`，`shared/` 避免反向依赖业务页面。
- 局部交互状态由组件维护，跨栏目状态由共同父组件或对应 Hook 协调。服务端数据通过 TanStack Query 复用，写入后检查缓存刷新。
- 调整布局或状态归属时，验证会话切换、隐藏栏目、未保存编辑和流式生成能否正常工作。

## 4. 数据安全与数据库维护

- 不读取或提交真实密钥、小说数据库、检查点或备份。测试使用临时目录、虚构资料和模拟模型。
- 保持默认数据目录为仓库根目录的 `data/`，保留环境变量和显式路径覆盖能力。
- 表结构变更时同时检查新库初始化和旧库升级，说明备份与迁移步骤并在临时库验证。禁止通过删除用户数据库解决迁移问题。

## 5. 代码注释与文档维护

- 沿用模块现有的命名和格式。Python 公共函数补充类型标注，前端保持 TypeScript 严格检查。
- 函数职责、关键分支和不明显的状态字段用中文解释。复杂逻辑前说明设计原因和需要保持的条件，避免逐行复述语法。
- 修改功能时同步更新相关包 README。涉及架构、启动或使用流程时更新根目录 README。维护约定变更时同步本文件。
- 文档区分当前限制和未来计划。路径调整后检查本地链接、启动脚本、测试发现路径与提交钩子。

## 6. 测试与 Git 工作流

在仓库根目录执行。首次安装或更换 Python 环境后，重新安装提交钩子。

```powershell
uv sync --project backend --locked
npm --prefix frontend ci
uv run --project backend --locked pre-commit install
```

按修改范围运行检查。前端改动还要单独验证生产构建。

```powershell
uv run --project backend --locked python -m unittest discover -s backend/tests
npm --prefix frontend test
npm --prefix frontend run build
uv run --project backend --locked pre-commit run --all-files
```

- 新增或修复行为时补回归测试。后端文件使用 `test_*.py`，前端使用 `*.test.ts` 或 `*.test.tsx`。
- 提交前检查 `git diff --cached` 和 `git diff --cached --check`。大改动按独立、可验证的步骤分批提交，提交信息说明改动目的。
- [pre-commit](.pre-commit-config.yaml) 每次提交运行前后端回归测试，纯文档提交也会运行。Python 文件额外执行 Ruff。钩子改写文件后先检查差异再暂存，禁止跳过钩子。
- 只有用户明确要求时才推送远端。推送后核对远端分支和本地提交 ID。

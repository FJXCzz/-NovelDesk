# 小说项目 API

启动后端后，`/docs` 可查看全部接口的标题、行为说明和响应，`/openapi.json` 提供可供客户端读取的 OpenAPI 定义。

`projects.py` 负责创建小说和列出项目。`conversations.py` 负责会话列表、首次发送、续聊和聊天历史。

| 接口 | 返回 |
| --- | --- |
| `POST /novels` | 新建项目和小说 ID，状态码为 `201`。请求体传 `{}` 可以创建空白项目。 |
| `GET /novels` | 按更新时间倒序排列的小说列表。 |
| `GET /novels/{novel_id}/conversations` | 会话 ID、标题、预设和时间。小说存在但没有会话时返回空列表，小说不存在时返回 `404`。 |
| `POST /novels/{novel_id}/conversations` | 新建会话并用 SSE 返回首轮回复。 |
| `POST /novels/{novel_id}/conversations/{conversation_id}/messages` | 用 SSE 返回续聊回复。 |
| `GET /novels/{novel_id}/conversations/{conversation_id}/messages` | 返回已保存的聊天消息。 |

流式接口通过 `text/event-stream` 返回 SSE。每条 `data:` 后是一个 JSON 对象。先发 `conversation`（含 `conversation_id`），再发零条或多条 `text`（含 `text`）。生成成功以 `done` 收尾，流开始后生成失败以 `error`（含 `message`）收尾。会话路由按小说 ID 借用应用实例，借用覆盖整个响应。

## 小说资料管理

| 接口 | 操作 |
| --- | --- |
| `GET /novels/{novel_id}` | 读取项目资料。 |
| `PATCH /novels/{novel_id}` | 修改标题或故事概况。 |
| `DELETE /novels/{novel_id}` | 删除小说、项目资料和该小说下的会话历史。 |
| `GET`、`POST /novels/{novel_id}/setting-cards` | 列出和创建设定卡。 |
| `GET`、`PATCH`、`DELETE /novels/{novel_id}/setting-cards/{card_id}` | 读取、修改和删除设定卡。 |
| `GET`、`POST /novels/{novel_id}/volumes` | 列出卷纲和创建卷。 |
| `GET`、`PATCH`、`DELETE /novels/{novel_id}/volumes/{volume_id}` | 读取、修改和删除卷。删卷后保留卷内章节与正文。 |
| `GET`、`POST /novels/{novel_id}/chapters` | 读取轻量章节目录和创建章节。 |
| `GET`、`PATCH`、`DELETE /novels/{novel_id}/chapters/{chapter_id}` | 读取完整章节、保存修改和删除章节。 |
| `GET /novels/{novel_id}/chapters/{chapter_id}/outline` | 单独读取章节大纲。 |
| `GET /novels/{novel_id}/chapters/{chapter_id}/content` | 单独读取章节正文。 |
| `DELETE /novels/{novel_id}/conversations/{conversation_id}` | 删除指定会话的检查点和目录记录。 |

章节目录只返回 ID、章序、所属卷 ID 和标题，前端可以按章加载正文。`PATCH` 只更新传入的字段，章节传 `volume_id: null` 表示取消归卷。成功创建返回 `201`，成功删除返回 `204`。卷序或章序冲突返回 `409`。

删除会话或小说前，应用会检查相关会话是否仍在生成。正在生成时返回 `409`。检查点清理成功后才删除业务库里的记录。

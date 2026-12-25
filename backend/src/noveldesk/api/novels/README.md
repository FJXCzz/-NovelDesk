# 小说项目 API

启动后端后，`/docs` 可查看全部接口的标题、行为说明和响应，`/openapi.json` 提供可供客户端读取的 OpenAPI 定义。

`projects.py` 管理小说项目，`setting_cards.py`、`volumes.py` 与 `chapters.py` 管理对应资料。`conversations.py` 处理会话目录、发送、历史、重命名和删除，`rewrites.py` 处理独立选区改写。

| 接口 | 返回 |
| --- | --- |
| `POST /novels` | 新建项目和小说 ID，状态码为 `201`。请求体传 `{}` 可以创建空白项目。 |
| `GET /novels` | 按更新时间倒序排列的小说列表。 |
| `GET /novels/{novel_id}/conversations` | 会话 ID、标题、预设、时间和 `agent_config`。小说存在但没有会话时返回空列表，小说不存在时返回 `404`。 |
| `POST /novels/{novel_id}/conversations` | 新建会话并用 SSE 返回首轮回复。 |
| `POST /novels/{novel_id}/conversations/{conversation_id}/messages` | 用 SSE 返回续聊回复。 |
| `GET /novels/{novel_id}/conversations/{conversation_id}/messages` | 返回已保存的聊天消息及用户消息的引用快照。 |
| `GET /novels/{novel_id}/conversations/{conversation_id}/context-usage` | 返回已保存上下文的输入用量估算和当前全局压缩阈值。 |

## 会话上下文用量

`context-usage` 返回 `estimated_input_tokens` 和 `compression_trigger_tokens`。估算使用最新检查点，把已覆盖的旧历史换成摘要，并计入该会话选中的工具定义。请求只读取已保存内容，含未压缩消息的引用快照，不含尚未发送的资料。会话还未产生检查点时用量为 0。会话不存在或不属于当前小说时返回 `404`。

## 聊天模型选择

首次发送可传整数 `model_profile_id` 和 `reasoning_effort`。省略配置 ID 时，后端选用并记住当时的全局默认配置。续聊省略这两个字段时沿用已保存的选择，切换配置 ID 时原来的思考程度覆盖清除。传 `reasoning_effort: null` 可恢复所选配置的默认思考程度。会话列表返回这两个字段，便于恢复模型选择。会话始终按配置 ID 读取模型。

全局配置的读写见 [模型配置 API](../README.md#全局模型配置)。显式指定的思考程度必须在所选配置的支持列表内。没有可用默认时，用户需要先设置默认或在新会话选择一套配置。

## 会话工具与 Skills

新建会话的请求体可传：

```json
{
  "text": "请检查当前的大纲",
  "preset_id": "outline",
  "agent_config": {
    "tool_names": ["propose_chapter_outlines"],
    "skill_ids": [1, 3]
  }
}
```

`tool_names` 从 `GET /settings/tools` 取得，`skill_ids` 从 `GET /settings/skills` 取得 ID。未知工具或不存在的 Skill 返回 400，尚未登记会话。`agent_config` 及其中未提供的列表默认使用空列表；前端默认勾选全部业务工具，发送实际选择。选了 Skill 时自动提供 `load_skill`，它无需出现在 tool_names 中。

会话目录返回创建时保存的 `agent_config`。续聊请求只使用已有的能力选择，并可照常切换模型。Skill 回执作为内部工具消息保存；画布只在候选工具调用时产生候选事件。

## 首次发送的资料预算

首次发送可传 `max_chars` 和 `recent_prose_chars`。默认分别为 100,000 和 10,000 字符。`max_chars` 必须大于 0，限制首轮小说资料的总长度。`recent_prose_chars` 必须大于等于 0，只对正文模式有效，设为 `0` 时前文只使用大纲。省略字段时使用对应的后端默认值。

## 聊天流与画布候选

首次发送和续聊都返回 `text/event-stream`。一次 POST 的响应同时承载聊天文字和画布候选。每个事件是一行 `data: <JSON 对象>` 加一个空行。网络读取的一段数据可能包含半条或多条事件，客户端按 SSE 边界处理后再解析 JSON。

| `type` | 字段 | 含义 |
| --- | --- | --- |
| `conversation` | `conversation_id` | 响应的第一条事件，标识会话。 |
| `text` | `text` | 左侧助手回复的一段文字。 |
| `canvas_proposal` | `phase`、`kind`、`proposal_id` 及阶段字段 | 右侧的一批候选稿。 |
| `done` | 无 | 本轮 Agent 正常结束。 |
| `error` | `message` | 流开始后本轮 Agent 发生错误。 |

路由先用 `anext()` 推进应用生成器取得第一条事件。这样请求校验或会话准备错误仍可用常规 HTTP 状态码返回。开始发送响应后，错误通过 SSE `error` 报告。会话路由按小说 ID 借用应用实例，借用覆盖整个响应。响应结束或断开时，路由关闭编码流和应用流，释放本轮运行标记。

### 候选阶段

`proposal_id` 由后端生成，标识一次工具调用。一次聊天可以发出多批候选。每批中的 `item_index` 从零开始，前端用 `proposal_id + item_index` 更新对应预览。

| `phase` | 阶段字段 | 前端处理 |
| --- | --- | --- |
| `start` | 无 | 显示该批候选正在生成。 |
| `delta` | `item_index`、`update` | 更新对应项的临时预览。 |
| `ready` | `items` | 以完整结果更新预览，开放编辑和保存。每项含 `item_index`、`data`，可附 `target`。 |
| `failed` | `message` | 结束这批预览并提示原因。同轮已经完成的其他批次仍可用。 |

`delta.update` 有两种结构。文本用 `{"op":"append_text","field":"content","text":"楼道里"}`，字段也可以是 `overview` 或 `outline`。设定卡用 `{"op":"preview_item","data":{...}}` 预览一条已经解析的卡片。模型逐段返回工具参数时才会有 `delta`。工具参数只在末尾到达时，客户端直接收到 `start` 和 `ready`。连接断开时，客户端将尚未收到 `ready` 或 `failed` 的预览标为中断。

### 候选内容与保存

| `kind` | `data` 字段 | `target` |
| --- | --- | --- |
| `prose` | `position`、`content` | `chapter_id`，正文要求目标章节已存在。 |
| `overview` | `overview` | `novel_id`。 |
| `setting_card` | `kind`、`name`、`description`、`default_load`、`current_state` | 按原名唯一匹配时带 `card_id`。新卡和未保存的卡片候选没有正式 ID，保存时可在画布选定更新目标。 |
| `volume_outline` | `position`、`title`、`outline` | 已有卷带 `volume_id`。新卷保留建议卷序。 |
| `chapter_outline` | `position`、`title`、`outline` | 已有章带 `chapter_id`。新章可带由模型填写的所属卷序解析出的 `volume_id`。 |

下面是一条完整章纲候选事件。第一项更新已有章节，第二项可用于建新章。

```text
data: {"type":"canvas_proposal","phase":"ready","proposal_id":"p1","kind":"chapter_outline","items":[{"item_index":0,"target":{"chapter_id":57},"data":{"position":13,"title":"夜航","outline":"林舟在雨里发现船不见了。"}},{"item_index":1,"data":{"position":14,"title":"来客","outline":"许岚带来一封信。"}}]}

```

`ready` 结束这批候选，后面还可以继续收到助手文字或下一批候选。画布按小说和目标归档，版本号由前端编排。保存已有资料走现有 `PATCH`。新卷、章或卡片用现有 `POST` 创建，正式 ID 从创建响应取得。新章的 `target.volume_id` 只用于填写所属卷，创建还是更新章节由 `chapter_id` 决定。

### 指定新章的所属卷

用户可在聊天里说「给第 2 卷拟章纲」。模型为每项填写 `volume_position`，工具按当前小说查卷，成功后在新章候选的 `ready` 中附上 `target.volume_id`。只引用某卷大纲或未指定归属时，留空。改写已有章纲会保留现有归属，正式建章仍须用户确认保存。

### 续聊引用

`attachments` 用于 `POST /novels/{novel_id}/conversations/{conversation_id}/messages`。画布、小说资料和聊天区选中文字的引用都用这个字段。

```json
{
  "text": "第 2 章的反转铺垫够吗？",
  "attachments": [
    {"kind": "overview"},
    {"kind": "chapter_outline", "resource_id": 57},
    {"kind": "prose", "resource_id": 57, "content": "门缝里透出一点微光。"},
    {"kind": "chat_quote", "label": "引用助手回复", "content": "可以在第二章提前交代门锁坏了。"}
  ]
}
```

| 字段 | 用途 |
| --- | --- |
| `kind` | `overview`、`setting_card`、`volume_outline`、`chapter_outline`、`prose` 或 `chat_quote`。 |
| `resource_id` | 正式设定卡、卷或章节的 ID。概况自动取路由所指的小说。 |
| `content` | 当前文字。正式资料省略它时由后端读取已保存的内容。有未保存改动或只附正文片段时，可显式传文本。 |
| `draft` | 未保存候选的 `proposal_id` 和从零开始的 `item_index`，须同时提供全文或片段 `content`。可带 `label` 供历史展示。 |

聊天选区用 `chat_quote`，必须带非空的 `content`，可带 `label`，省略 `resource_id` 和 `draft`。选区原文随消息保存。

模型输入中的附件标题按本次 `attachments` 数组顺序生成，例如「引用 1 · 故事概况」「引用 2 · 引用助手回复」。各种附件共用一个编号序列，每条消息都从 1 开始。

每条续聊最多 12 份附件，渲染后合计最多 12,000 字符。格式不合法返回 `422`。资料已删除、不属于当前小说或合计超限时，流开始前返回 `400`。

聊天历史的用户消息可以带 `attachments`。每项含 `kind`、`label`、`resource_id` 和 `draft`。新消息另含 content，保存发送时的原文，旧消息可能只有标签和标识。无引用的用户消息和助手消息沿用原格式。首次发送继续使用原有写作预设和资料选择。候选 SSE 的格式保持一致。

## 画布选区改写

`POST /novels/{novel_id}/rewrite` 用于画布上的「AI 改写」。请求带用户指令和选区。后端使用当前全局默认模型。可选的 `context` 提供相邻正文或当前整份短资料。

```json
{
  "instruction": "把这句写得紧张一点",
  "selected_text": "他推门走进屋里。",
  "context": "前文是楼道忽然停电，后文是屋里响起了钟声。"
}
```

成功返回 `200` 与 `{"replacement_text":"他的手停在门把上。"}`。响应为普通 JSON，画布收到后可预览，再由用户决定是否应用和保存。接口通过一次模型调用生成建议，聊天历史和小说资料由原有接口管理。

全局默认模型未设置或无法使用时返回 `400`，小说不存在返回 `404`，缺少必填字段或指令、选区为空白返回 `422`，模型调用或结果解析失败返回 `502`。改写使用全局默认模型所保存的 API Key。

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
| `PATCH /novels/{novel_id}/conversations/{conversation_id}` | 接收 `title`，去除首尾空白后要求 1～120 字符，更新会话标题并返回 `204`。 |
| `DELETE /novels/{novel_id}/conversations/{conversation_id}` | 删除指定会话的检查点和目录记录。 |

章节目录只返回 ID、章序、所属卷 ID 和标题，前端可以按章加载正文。`PATCH` 只更新传入的字段，章节传 `volume_id: null` 表示取消归卷。成功创建返回 `201`，成功删除返回 `204`。卷序或章序冲突返回 `409`。

删除会话或小说前，应用会检查相关会话是否仍在生成。正在生成时返回 `409`。检查点清理成功后才删除业务库里的记录。

## 首次发送和续聊的请求区别

首次发送时，`preset_id` 选 `brainstorm`、`outline` 或 `prose`。`prose` 需要当前小说下的 `target_chapter_id`，可同时提交手动选中的卡片 ID。例如：

```json
{
  "preset_id": "prose",
  "target_chapter_id": 57,
  "setting_card_ids": [4, 8],
  "text": "根据写作目标起草本章。"
}
```

收到 `conversation` 事件后，用其中的 ID 发起后续请求。续聊提交 `text`，可同时提交模型选择和本轮引用。首轮选卡会成为持久化的首轮资料，续聊引用随用户消息保存，历史接口返回原文快照。

创建卷或章时，请求仍需提供正整数 `position`。画布使用候选稿中的建议序号填表，用户可以调整。成功创建后使用响应返回的正式 ID 更新候选关联。


设定卡 POST 可传 default_load，默认 false。PATCH 省略该字段时保留原值。两种卡片工具共用 setting_card，状态预览只含 name 和 current_state，ready 含整卡与目标 card_id（新卡除外）。


## 工具调用记录

SSE 的 tool_call 事件含 call_id、name 和 phase。可选的 generating 表示开始生成参数，start 带完整 args，completed 或 failed 带 result。加载成功还含 skill_name。参数无法解析时可直接 failed。画布仍走 canvas_proposal，回执成功仅表示已提交候选。

历史列表新增 role=tool，含 call_id、name、status 以及可用的 args、result、skill_name。status 为 completed、failed 或 interrupted（尚无结果）。旧记录可能只有 Skill ID，旧工具返回普通错误文本时没有结构化失败标记。

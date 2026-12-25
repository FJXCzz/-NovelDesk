# 设置 API

全局设置路由位于 `/settings`。模型配置接口见 [模型配置](../README.md#全局模型配置)。

## 全局应用设置

- `GET /settings/app` 读取压缩设置，未保存时返回默认值。
- `PUT /settings/app` 写入 `compression_trigger_tokens`（正整数）和 `compression_keep_recent_turns`（非负整数）。

默认值分别为 32,000 token 和 4 轮。保存后的设置从下次发送开始影响模型请求。

## 提示词版本

`preset_id` 为 `brainstorm`、`outline` 或 `prose`。版本 ID 在单个预设内唯一，例如 `v0`。

| 接口 | 用途 |
| --- | --- |
| `GET /settings/prompts/{preset_id}` | 返回全部 `versions` 和当前 `default_version`。 |
| `GET /settings/prompts/{preset_id}/{version_id}` | 返回指定版本的 `name` 和 `content`。 |
| `PUT /settings/prompts/{preset_id}/{version_id}` | 传入 `name` 和 `content`，按版本 ID 新建或修改。 |
| `PUT /settings/prompts/{preset_id}/{version_id}/default` | 将已有版本设为默认，无需请求体。 |
| `DELETE /settings/prompts/{preset_id}/{version_id}` | 删除非默认版本。 |

写入成功返回更新后的版本集合和默认 ID。未知预设或版本返回 `404`，名称或正文为空白返回 `422`。删除默认版本返回 `409`，应先选择新的默认版本。

默认选择和提示词编辑应用于之后新建的会话。已有会话从检查点恢复开聊时保存的系统提示词，删除版本后也能继续使用该历史。

## Skills 和业务工具

| 接口 | 用途 |
| --- | --- |
| `GET /settings/tools` | 返回可勾选业务工具的数组，每项含 `name`、`display_name`（界面显示名称）、`description`（工具文档字符串生成的描述）。 |
| `GET /settings/skills` | 列出所有 Skill 摘要，含 `id`、`name`、`description`、创建与更新时间。 |
| `GET /settings/skills/{skill_id}` | 读取详情，额外返回完整 `content`。 |
| `POST /settings/skills` | 创建 Skill，返回 201 和详情。 |
| `PUT /settings/skills/{skill_id}` | 修改 Skill，返回详情。 |
| `DELETE /settings/skills/{skill_id}` | 删除 Skill，返回 204。 |

创建和修改请求使用 `{"name":"章节检查","description":"检查章节的叙事连贯性","content":"# 检查指南\n……"}`。三个字符串必填且不得为空白。ID 由数据库分配，名称唯一，重复时返回 409。查找不存在的 ID 返回 404。删除后该 Skill 从可选目录移除，已有会话再次读取时工具返回不可用提示。

新会话从工具目录勾选名称、从 Skill 目录勾选 ID。选中任一 Skill 时，读取工具由后端自动加入。技能详情及完整正文按需查询。

## 读取与写入链路

模型与提示词路由都从 `request.app.state` 取得启动时创建的共享服务。模型 Key 通过保存请求的 `api_key` 字段提交，返回的配置仅包含 `has_api_key`。创建、编辑和设默认分别有独立操作。提示词按预设 ID 和版本 ID 定位，同一键再次保存会更新名称和正文，默认标记由专用接口修改。设置页返回的目录由应用层聚合仓储读出的记录。

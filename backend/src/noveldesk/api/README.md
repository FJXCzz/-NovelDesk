# HTTP API

小说项目与会话的路由集中在 [novels 包](novels/README.md)。FastAPI 接收请求并校验字段，再通过仓储或应用层执行操作。全局设置路由集中在 [settings 包](settings/README.md)。

## 全局模型配置

| 接口 | 用途 |
| --- | --- |
| `GET /settings/model-profiles` | 返回 `profiles`（按配置 ID 索引）和 `default_profile_id`，未选择默认时为 `null`。 |
| `POST /settings/model-profiles` | 新建配置，返回 `201` 和数据库分配的整数 `id`。 |
| `PUT /settings/model-profiles/{profile_id}` | 按整数 ID 修改已有配置。配置不存在时返回 `404`。 |
| `PUT /settings/model-profiles/{profile_id}/default` | 将指定的已有配置设为默认，无需请求体。 |
| `DELETE /settings/model-profiles/{profile_id}` | 删除单套配置，返回更新后的配置集合。当前默认或仍被会话引用时返回 `409`，配置不存在时返回 `404`。 |

创建和更新使用同一种请求体，例如：

```json
{
  "name": "写作模型",
  "api_key": "your-provider-key",
  "config": {"model": "your-model", "model_provider": "openai", "temperature": 0.7},
  "supported_reasoning_efforts": ["low", "high"],
  "default_reasoning_effort": "low"
}
```

不提供思考程度选项的模型使用空列表和空默认值。默认思考程度必须位于支持列表里。请求顶层的 `api_key` 由后端写入数据库 `config` JSON。更新时省略该字段保留原值，传新值替换，传 `null` 清除。读取模型目录只返回普通配置和 `has_api_key`。`profiles` 的字典键在 JSON 中是字符串，`default_profile_id`、创建响应的 `id` 和聊天请求的 `model_profile_id` 都是整数。首次发送与续聊提交配置 ID 和可选覆盖，选区改写只使用当前全局默认。

## 路由、应用与仓储

FastAPI 负责解析路径、校验请求体、生成 OpenAPI，并把业务结果转换成 HTTP 响应。普通小说资料读写调用仓储，涉及模型、运行状态或检查点的操作交给应用层。设置路由使用启动时构造的共享设置服务。

聊天通过同一个 POST 响应发送助手文字与画布候选。后端先运行到第一条会话事件，让准备阶段失败仍能返回 HTTP 错误。开始发送响应后，生成失败通过 SSE `error` 通知。协议和状态码见 [小说 API](novels/README.md)。


卷章排序、设定卡所属小说和 Skill 重名冲突由仓储识别，接口按具体异常返回 HTTP 409，保留原有响应正文。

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
  "config": {"model": "your-model", "model_provider": "openai", "temperature": 0.7},
  "supported_reasoning_efforts": ["low", "high"],
  "default_reasoning_effort": "low"
}
```

不提供思考程度选项的模型使用空列表和空默认值。默认思考程度必须位于支持列表里。模型地址、生成参数和额外选项属于 `config`，API 密钥由后端运行环境提供。`profiles` 的字典键在 JSON 中是字符串，`default_profile_id`、创建响应的 `id` 和聊天请求的 `model_profile_id` 都是整数。首次发送与续聊提交配置 ID 和可选覆盖，选区改写只使用当前全局默认。

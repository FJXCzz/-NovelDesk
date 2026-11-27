# 写作预设的提示词设置

`settings` 表用 `key` 和 JSON `value` 保存提示词。每个预设使用一条记录，包含它的全部提示词版本和当前默认版本。

| 预设 | 会话的 `preset` | 设置键 |
| --- | --- | --- |
| 新书构思 | `brainstorm` | `presets.brainstorm.prompts` |
| 大纲与设定 | `outline` | `presets.outline.prompts` |
| 正文写作 | `prose` | `presets.prose.prompts` |

## JSON 格式

以下是 `presets.prose.prompts` 的示例。

```json
{
  "default_version": "v0",
  "versions": {
    "v0": {
      "name": "初始默认",
      "content": "按写作目标输出小说正文，保留自然段和换行。"
    },
    "v1": {
      "name": "强调人物语气",
      "content": "按写作目标输出小说正文，保持各角色的说话方式一致。"
    }
  }
}
```

`default_version` 指向 `versions` 里的一个版本。版本 ID 在同一预设内唯一。`name` 供前端显示，`content` 是实际使用的系统提示词。

## 初始化与读取

- 初始化时从 JSON 种子数据导入缺少的预设记录，将默认版本设为 `v0`。如果某个键已有记录，就保留该记录内的版本和默认选择。运行时从数据库读取 `v0` 和后续版本。
- 新会话第一次发送时，应用层的 `get_default_prompt(preset_id)` 用预设 ID 生成设置键，通过 `SettingsRepository.get_setting(key)` 读取记录，再返回 `default_version` 对应的 `content`。应用把文本放入会话的第一条 `SystemMessage`。
- 续聊时，Agent 从检查点恢复该会话原来使用的提示词。默认版本的变更应用于之后创建的会话。

## 前端设置页

应用按预设的设置键读取一条记录，即可把该预设的版本列表和默认版本一起返回前端。用户选定新的默认版本时，应用先验证该版本存在，再更新 `default_version` 并通过 `set_setting(key, value)` 保存整份 JSON。增加版本时，把新版本加入 `versions` 后保存整份 JSON。默认版本通过用户的单独选择更新。

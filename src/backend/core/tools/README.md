# Agent 工具

`proposals.py` 固定提供五个提交候选的工具，三个写作预设共用。

| 工具 | 模型填写的参数 |
| --- | --- |
| `propose_prose` | 已有章节的章序 `position` 和完整正文 `content`。 |
| `propose_overview` | 当前小说的完整概况 `overview`。 |
| `propose_setting_cards` | `items` 中每项包含 `kind`、`name`、`description`、`current_state`。更新已有卡时填写原名 `target_name`，新增时省略。 |
| `propose_volume_outlines` | `items` 中每项包含建议卷序 `position`、`title`、`outline`。 |
| `propose_chapter_outlines` | `items` 中每项包含建议章序 `position`、`title`、`outline`，可选 `volume_position` 为用户明确指定的所属卷序。 |

`ProposalContext` 由应用层在每次运行时传入，包含小说、只读查询所需的仓储、以及本轮引用文本。工具按该小说范围查询正式 ID，卡名出现多条匹配时返回失败，请用户确认。续聊的通用 `attachments` 可为提问或写作提供参考。候选设定卡通过 `target_name` 关联已有资料，用户也可在画布保存时选择要更新的资料。

章纲工具只为新章解析 `volume_position`。没指定归属卷时省略，只引用某卷同样留空。已有章节保留归卷。如果新章指定的卷尚未创建，该批候选会提示失败。

每个工具的 docstring 说明什么时候提交候选。参数结构包含 `Field(description=...)`，例如卷序、章序和设定卡原名的填写方法。用户只讨论或点评资料时，Agent 可以直接回复。

每个工具收齐参数后校验并通过 `runtime.stream_writer` 提交完整候选，再向模型返回简短回执。保存由用户确认后调用资料 API。前端事件格式见 [聊天流与画布候选](../../api/novels/README.md#聊天流与画布候选)。

## 参数、候选和回执

模型看到工具名、描述和入参结构。模型填写卷序、章序和候选内容，程序传入小说 ID 和仓储。工具收齐参数后在当前小说内定位目标，并通过 `stream_writer()` 把结果交给画布流。模型收到简短工具回执，可以继续回复或调用其他工具。

定位已有目标失败时，工具会将原因同时交给画布流和模型。批量卡片或章纲有一项无法通过定位校验时，该工具调用整批失败。候选批次上的正式 ID 只用于指向已有资料，实际保存由资料 API 完成。

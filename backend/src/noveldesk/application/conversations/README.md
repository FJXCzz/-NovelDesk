# 会话

presets.py 定义三种预设，types.py 声明输入、聊天历史和应用事件。NovelApplication 校验小说、会话和运行配置，再交给这里处理。

## 一次回复

reply_stream.py 消费 LangGraph 的三路输出。messages 提供助手文字和工具参数分片，updates 提供节点完成后的调用和回执，custom 收到工具确认的候选。API 层负责把应用事件编码为 SSE。

proposal_stream.py 在单次回复内跟踪模型调用索引、工具调用 ID 和候选 ID。参数未齐时只显示预览。完整结果到达后以 ready 为准，异常或缺失回执会结束未完成的候选。生成候选不会写入小说表。

## 历史恢复

history.py 跳过系统提示词和首轮资料，恢复用户输入、引用快照和助手文字。tool_records.py 为实时和历史展示提供工具记录。结果按调用 ID 回填，多个工具返回顺序不同也能对应。历史读取使用完整消息，不展开模型使用的摘要。

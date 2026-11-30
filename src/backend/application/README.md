# 应用层

`NovelApplication` 绑定一本小说，负责校验会话归属、准备首轮提示词和小说资料、组织 Agent 流式回复和查询历史。`presets.py` 定义三种写作预设，`conversation_types.py` 定义聊天消息和事件结构。

`NovelApplicationRegistry` 按小说 ID 按需创建和复用应用实例。请求结束时归还实例并记录最后使用时间。后台默认每 60 秒扫描一次，移除闲置满 15 分钟且没有请求使用的实例。会话历史保存在 SQLite 中，应用实例回收后仍可通过会话 ID 读取。

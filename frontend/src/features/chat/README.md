# 写作会话

Chat 只负责导航开关和三个视图的布局。useChat 在每本小说的工作区中运行一次，按会话键保存输入、模型选择和流式回复。首次发送取得正式 ID 后再迁移运行记录，切换会话不会让片段串到另一个会话。请求未被接受时恢复输入和引用，已接受时优先回读历史。

ConversationList 管理列表和右键菜单。MessageList 处理跟随滚动、长消息、引用原文和工具记录。ConversationOptions 展示首轮选项和已有会话能力，ChatInput 处理输入框及模型选择，AttachmentPicker 查询可引用资料。attachments.ts 统一引用标识和显示编号。

stream.ts 解析 SSE 并合并聊天事件。画布候选经工作区转发，聊天组件不保存正式资料。

# HTTP API

`conversations.py` 提供创建会话、续聊和历史查询。两个 `POST` 返回 SSE，历史 `GET` 返回 JSON。SSE 依次发送会话 ID、文字片段和结束事件，生成失败时发送错误事件。

路由通过请求级依赖向应用注册表借用当前小说的 `NovelApplication`。流式请求会持有借用，直到响应结束或连接断开。

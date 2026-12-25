# 前端公共能力

api/client.ts 封装请求、错误处理和小说路径；types.ts 定义多处共用的数据结构。components 包含统一弹窗、Markdown 渲染与基础控件。utils/preferences.ts 读写浏览器偏好，styles 维护全局和跨模块样式。

功能专用的请求、交互和样式放在对应 features 目录。公共模块不依赖具体页面。

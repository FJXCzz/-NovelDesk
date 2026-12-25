# 全局设置

Settings 负责切换页签。ModelSettings 管理配置列表、默认模型、密钥和推理强度表单。reasoning-presets 只提供选项建议。PromptSettings 按写作预设管理提示词版本。两个页面各自调用 useSettingsAction，复用操作状态处理，不共享表单数据。

Skills 管理指南，AppSettings 维护上下文压缩参数。服务端数据通过 TanStack Query 读取，编辑中的表单由各自的组件维护。模型配置引用和默认项的删除限制由后端校验。

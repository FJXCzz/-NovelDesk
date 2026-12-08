# 应用层设置

- `model_profiles.py` 保存模型配置、按 ID 或当前默认读取，校验模型参数和允许的思考程度。删除前检查是否为默认配置或被任一会话引用。会话自己的模型选择由 `NovelApplication` 决定。
- `prompts.py` 统一负责读取、保存、删除提示词版本和设置默认。首次发送读取默认版本的正文并组装已选 Skills 的目录。设置接口和聊天使用同一服务。
- `__init__.py` 定义设置项不存在和冲突两类业务异常，HTTP 层将它们映射为 404 或 409。

普通编辑由仓储直接更新对应行。切换默认使用数据库事务。一个后端 worker 内，会话保存模型引用、编辑模型配置、设置全局默认和删除配置共用模型设置锁。会话进入模型生成前释放该锁。

接口见 [设置 API](../../api/settings/README.md)，存储格式见 [设置仓储](../../storage/settings/README.md)。

## 一次模型选择

`get_profile(id)` 读取指定配置，省略 ID 就查询全局默认，返回数据库 ID、经过校验的后端配置和保存的 Key。`resolve(effort)` 按会话覆盖或配置默认值生成 `LLMConfig`，将有效思考程度放进额外模型参数，并将保存的 Key 交给模型。设置页的读取结果只包含 `has_api_key`。会话目录只写入配置 ID 和显式思考程度。设置页更新配置后，下次发送按同一 ID 读取新值。

`PromptSettings.default_content()` 以预设 ID 查询默认提示词行，取出正文。设置页使用的版本目录由各行临时聚合。`build_system_prompt(preset_id, skills)` 在默认正文后追加所选 Skill 的 ID、名称和简介，以及按需调用 `load_skill` 的指引。没有选择 Skills 时返回默认正文。默认版本和 Skill 目录调整用于新会话，原会话保存的系统消息随检查点恢复。

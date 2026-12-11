# 毛绒行业模板 / Plush Industry Template

毛绒行业模板把可复用的岗位、菜单和客户实施约定集中在 `templateConfig.mjs`。当前身份为 `candidate`，运行开关为 `runtimeEnabled=false`。

<!-- dev-docs:overview -->

| 配置组 | 评审内容 |
| --- | --- |
| 岗位与入口 | 默认角色、桌面菜单和岗位任务模式 |
| 字段和标识 | 字段显示、编号规则与导入模板 |
| 交付和验收 | 培训验收清单和暂缓项 |
- yoyoosun 只能作为候选输入来源，不代表单客户样本已经成为行业默认。
- 不创建运行时配置加载器。
- 不改 seed。
- 不恢复产品内 docs registry。
- 不执行真实导入。
- 不改变 schema、migration、后端 RBAC、Workflow / Fact usecase 或事实规则。

行业模板是 Product Core 的配置输入，不是客户运行时租户。

# 角色与权限 / Roles And Permissions

查岗位职责、权限矩阵和页面入口。

<a id="先读哪几份--reader-paths"></a>
## 主要阅读入口 / Reader Paths

<!-- dev-docs:overview -->

<!-- dev-docs:cards -->

- [角色权限矩阵](角色权限矩阵.md) 查功能权限、读取范围和任务可办条件。
- [菜单与正式入口](../../design/菜单与正式入口合同.md) 菜单可见性、可用性和动作执行权限。
- [角色与流程编排](多甲方角色能力与流程编排.md) 查预设岗位、责任池、客户配置及审批归属。

查手机岗位的前端入口看[前端 README](../../../web/README.md)。

## 真源边界 / Source Boundary

前端隐藏不构成安全边界。实际权限需核对后端 RBAC、owner / assignee、super admin 边界及权限测试。

## 更新规则 / Maintenance

职责或权限变化时同步矩阵、API / RBAC 测试与实际页面；文档索引遵循[统一同步规则](../../README.md#索引同步--index-sync)。

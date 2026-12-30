# ERP 前端配置 / ERP Frontend Config

本文是 `web/src/erp/config/` 的目录入口。前端运行、构建和登录入口说明仍先看 [web/README.md](../../../README.md)；当前业务真源、Workflow / Fact / RBAC 边界仍回到 [docs/当前真源与交接顺序.md](../../../../docs/当前真源与交接顺序.md)、后端 usecase、JSON-RPC 和测试。

## 目录职责

本目录维护正式 ERP 的前端导航、客户投影、字段／打印／状态展示与帮助配置。研发控制台的工具导航、文档、测试及配置预检位于 `web/src/dev-workbench/config/`。业务权限、配置生效、领域动作、结构和发布各自查正式后端与对应回执。

## 主要分组

<!-- dev-docs:overview -->

| 分组           | 典型文件                                                                                                                            | 职责                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 正式入口与菜单 | `seedData.mjs`、`menuPermissions.mjs`、`businessModules.mjs`、`appRegistry.mjs`、`entryConfig.mjs`                                  | 桌面菜单、岗位入口、权限码映射和登录入口展示            |
| 客户配置投影   | `customerMenuConfig.mjs` | 消费静态品牌和菜单候选。生效范围继续读当前会话。 |
| 控制台工具入口 | `web/src/dev-workbench/config/` 的 `devWorkspaceTools.mjs`、`devRoutes.mjs`、`devDocs.mjs`、`devCustomerConfigRoute.mjs` | 独立维护 `/__dev/*` 的导航、文档与配置预检，测试和原型同在控制台。 |
| 展示配置       | `commandCenter.mjs`、`dashboardModules.mjs`、`workflowStatus.mjs`、`printTemplates.mjs`                                             | 工作概览、看板、Workflow 状态、打印模板说明与字段预检展示       |
| 岗位与页内帮助 | `roleHelpContent.mjs`、`businessUsabilityCatalog.mjs`、`businessHandbook.mjs` | 岗位导航说明、页内办理规则和离线产品手册来源 |

## 边界

- 前端隐藏菜单、按钮或字段不是安全边界；后端仍按 RBAC、active module states、业务状态机、Workflow / Fact usecase、幂等和审计决定是否允许写入。
- `seedData.mjs` 和 `menuPermissions.mjs` 是前端导航 / 权限码消费层，不新增后端权限语义；新增敏感动作应先有后端权限码和 JSON-RPC 守卫。
- `customerMenuConfig.mjs` 的静态客户配置只控制候选品牌、菜单和展示，不代表 active customer config revision 已发布或已生效。
- `/__dev` 工具各由控制台入口装配。测试数据准备使用 loopback Bridge 的固定 profile 调用既有 seed 和验收入口，保持与正式菜单、RBAC 及生产构建隔离。
- 配置文件里的测试通常锁住展示合同和入口边界，不证明目标环境 release evidence、真实账号 RBAC 或客户验收完成。

业务对象类型、名称与所属模块来自 `server/internal/biz/workflow_task_catalog.json.documents` 的同源生成目录，由 `businessModules.mjs` 统一接入：菜单标签由页面 `title` 派生，列表标题、任务关联信息和“单据类型”选项复用 `getBusinessDocumentTitle()`；`section_key` 保留单据分类，任务筛选独立区分采购与委外、仓储与出货。收货入库等汇总入口内的具体记录使用各自登记的名称；打印模板名称沿用纸面合同。

## 打印模板说明

打印中心以一句用途、正式纸面缩略图和三条分区说明展示五种模板。`printTemplates.mjs` 的 `summary` 提供用途，`guide` 的每项包含 `title`、`description` 和定位正式纸面区域的 `selector`；编号由同一数组生成，不另维护示意图字段或图片。

`PrintTemplateGuide.jsx` 复用五种正式纸面组件，用 `inert` 隔离编辑、选择和上传操作，并按实际尺寸缩放和定位编号；只展示通用样例，不读写工作台草稿或业务数据。新增模板时补齐分区说明、纸面组件和区域定位回归。模板切换仍以 URL 为准，顶部“打开编辑与打印”沿用现有账号、客户与草稿入口。

## 修改后验证

按改动范围选取测试文件，从仓库根目录运行。控制台导航和旧名称搜索使用同一份工具目录。

```bash
node scripts/qa/run-test-gate.mjs --kind node --label focused -- node --test --test-reporter=tap \
  web/src/erp/config/{seedData,menuPermissions,entryConfig}.test.mjs \
  web/src/dev-workbench/config/{devWorkspaceTools,devTesting}.test.mjs
GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --check
```

若改动正式菜单、岗位入口、客户配置投影或 dev-only 文档 / 测试入口，还应补对应 `scripts/qa/*` 守卫和 `web/README.md` / 正式文档口径检查。

# 永绅 yoyoosun 客户配置 / Yoyoosun Customer Config

`yoyoosun` 是永绅的稳定客户 key。本目录维护客户配置草案及已接入的品牌和菜单。部署为单客户实例，无 runtime tenant 或 `tenant_id`。后端 RBAC、Workflow / Fact、Ent schema、迁移和真实导入各按正式合同处理。

<!-- dev-docs:overview -->

| 要找什么 | 实际入口与边界 |
| --- | --- |
| 已接入的品牌、菜单与资源 | [公开资源和品牌](#品牌菜单与公开资源)逐项核对授权目录与实际启动配置 |
| 字段、编号和导入设计 | [字段与导入草案](#字段与导入草案)供评审，正式状态另按发布合同核对 |
| 生成正式客户配置 | [正式发布输入](#正式发布输入)从编译产物核对客户身份和配置版本 |

客户工程指导图保存在客户专属 Private 仓库。dev server 和生产 overlay 只发布 `public-assets/` 中经审查的品牌资源。

## 品牌、菜单与公开资源

- `menuConfig.mjs`：永绅前端品牌和桌面菜单配置源。部署时把经过审查的 `customer-config.example.js` 发布为静态根路径 `customer-config.js`，并只复制 `public-assets/` 到 `/customer-assets/yoyoosun/`。菜单隐藏不是安全边界，后端仍以 RBAC、active revision、模块状态和业务 usecase 校验为准。

  当前桌面采用 `sectioned`，按工作中心、业务模块、工具与查询、系统管理展示，不生成“常用工作”分组。权限关系的菜单预览复用同一展示配置、侧栏过滤和模块合并；已保存的岗位推荐或自定义排列不会在此模式下改变侧栏。

- `customer-config.example.js`：永绅 yoyoosun 前端部署注入示例。默认产品 Web 包只带中性的 `web/public/customer-config.js` 占位，不能把本示例复制进 Product Core 默认产物。

- `public-assets/`：唯一允许复制到公开前端产物的客户静态资源。桌面端使用蓝色“永”字 favicon（`brand.faviconHref`），手机端使用青绿色“永”字 favicon（`brand.mobileFaviconHref`）；登录页随“电脑版 / 手机版”选择即时切换。未配置手机端图标时沿用 `brand.faviconHref`；打印工作区继续使用模板专属图标。
- 版本化配置和试用 fixture 不保存真实员工姓名、手机号或签字人；真实合同经办信息由客户 active revision 或本单 `contract_party_snapshot` 受控维护并审计。

## 字段与导入草案

- `fieldNumberingConfig.mjs`：永绅 yoyoosun 字段显示和编号规则配置草案。该文件当前 `runtimeEnabled=false`，只作为 Customer Config 评审清单；不接前端运行时、不改后端、不改 schema、不执行导入。

- `importConfig.mjs`：永绅 yoyoosun 导入与客户差异配置草案。该文件根据已提取的 Excel evidence、产品核心边界和客户台账收口导入顺序、字段映射分组、人工 review 队列、禁止自动导入目标和 deferred runtime 项；当前 `runtimeEnabled=false`，不嵌入 raw rows，不接 loader，不执行真实导入。

## 本地客户包与权限范围

- `customerPackage.mjs`：永绅客户包声明源。raw 包保持 `runtimeEnabled=false / previewOnly=true`；`localTestApplyEnabled=true` 只允许 `start:yoyoosun` 的 loopback 开发入口编译内容寻址的本地测试版本，并且仍需由本地 Make 入口显式开放的后端 gate 接收。

  默认后端和正式 manifest 路径均拒绝该 local-test 标记，正式发布仍必须通过 release-ready 与 evidence 门禁。两条路径都不改变 schema、RBAC 或 Workflow / Fact 底线。
  - 模块、页面、角色和责任池由 catalog、active revision 与后端 RBAC 共同收窄；客户包不安装代码或模块。
  - `roleFlowMatrix.mjs` 中每个角色的 `menuSurfaces` 使用真实 runtime page key；其 `capabilityKeys` 必须覆盖页面 catalog 登记的全部读取合同。仅为页面联查补充的客户、供应商、材料、产品、库存等窄读取权限不会自动开放对应独立菜单，最终菜单由编译后的 `rolePageProjections` 继续收窄。
  - 客户包角色能力只编译为 `access_entitlements`；`role_profiles` 没有加权字段，角色撤权使用 `revokes`，后端 RBAC 是不可突破的上限。
  - 九个业务角色的客户 entitlement 均包含通用审批与退回能力上限，但这不授予跨池办理。当前正式三类审批默认由销售、采购、财务分别主办，老板只作 `escalation/300`；最终办理仍要求 active/stored revision、精确责任池成员、owner / assignee、状态、version 和幂等同时满足。
  - 字段投影只发布 `customers.default`、`suppliers.default`、`sales_orders.default` 的列表 / CSV 列 `visible`。当前是 Product Core 的 `visible=true` 默认值，没有永绅专属隐藏，也不控制表单 label / editable / required；详见 `docs/customers/yoyoosun/客户配置草案.md` 的配置投影边界。
  - 打印默认值只覆盖采购合同、加工合同的买方 / 委托方抬头，供应商 / 加工方和明细继续来自业务快照。
  - Dry Run 不写数据库；本地测试应用只写共享开发库的客户配置控制面，并要求管理员显式确认。正式发布仍需 release readiness，rollback 只回滚配置 revision，不回滚业务数据或数据库备份。

## 正式发布输入

- `releasePackage.mjs`：显式评审后的正式 manifest 输入，只把同一受控包切换为 `release_ready / runtimeEnabled / publishEnabled`，并关闭本地测试应用标记。

  raw 包仍保持草案，正式编译只从该独立登记入口读取；`packageKey` 保持稳定；修改可发布内容（包括编译器生成的快照结构与目录元数据）后，编译器从完整内容自动生成新 revision，无需人工递增包名。已发布版本及其快照保持不变，不用当前编译器重建后覆盖旧版本。

可继续配置品牌与主题、打印模板及经确认的合同方默认值、角色与权限模板、初始化数据。

## 校验命令

```bash
cd "$(git rev-parse --show-toplevel)"
node scripts/qa/customer-config-boundaries.mjs
node scripts/qa/customer-package-lint.mjs --customer yoyoosun
node scripts/qa/customer-config-runtime-manifest.mjs --customer yoyoosun --mode preview
node scripts/qa/customer-config-runtime-manifest.mjs --customer yoyoosun --mode compile
```

预览和正式 payload 分开生成：

```bash
node scripts/qa/customer-package-lint.mjs --customer yoyoosun --out output/customers/yoyoosun/customer-package-preview.json
node scripts/qa/customer-config-runtime-manifest.mjs --customer yoyoosun --mode preview --out output/customers/yoyoosun/customer-config-preview-manifest.json
node scripts/qa/customer-config-runtime-manifest.mjs --customer yoyoosun --mode compile --out output/customers/yoyoosun/customer-config-runtime-manifest.json
```

这些报告只写入 `output/`，不纳入 git。

`customer-package-preview.json` 和 `--mode preview` 产物都只用于评审，不能提交给后端 validate / publish，也不会被自动升级成 runtime；只有 `--mode compile` 从 `releasePackage.mjs` 生成的 `customer-config-runtime-manifest.json` 才是正式 payload。

脚本本身不调用后端、不激活、不导入业务数据。

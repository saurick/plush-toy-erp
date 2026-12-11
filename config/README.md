# 配置目录 / Config Directory

本目录保存产品化、客户差异和私有化复制相关配置。这里不是运行时多租户目录，也不是部署主路径；具体配置能否进入 runtime，必须看对应子目录 README、配置文件状态和正式文档。

## 目录职责

<!-- dev-docs:overview -->

| 路径                           | 职责                                                                                                            | 当前边界                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `catalog/`                     | 客户配置包允许引用的模块、能力、页面、字段、责任池、策略和命令 key                                              | 服务客户包 lint / preview 和 runtime manifest 编译；不驱动 Workflow / Fact runtime、不写事实          |
| `schemas/`                     | 客户配置包声明结构和边界校验规则                                                                                | 不是 Ent schema、Atlas migration、JSON-RPC contract 或 runtime loader                                 |
| `customers/<customer-key>/`    | 单个客户配置包；`demo` 是最小 smoke fixture，`reference-customer` 是中性工程参考，`yoyoosun` 是当前真实客户配置 | 不代表 SaaS tenant，不新增 `tenant_id`，不替代后端 RBAC、Workflow / Fact usecase、schema 或 migration |
| `industry-templates/plush/`    | 毛绒行业模板候选配置                                                                                            | 当前是 candidate，不是默认 runtime loader，不把单客户资料写成 Product Core                            |
| `private-deployment-template/` | 多客户私有化复制模板候选                                                                                        | 不创建第二套部署主路径，不 fork 核心代码，不在客户服务器构建镜像                                      |

## 公开隐私告知配置

`config/customers/<customer-key>/customer-config.example.js` 的 `legalNotice` 是登录前公开规则中的客户事实来源，包含版本、生效日期、个人信息处理者、联系渠道、主要存储位置、跨境口径和实际外部处理方。

Product Core 提供中性正文与最小默认值，不硬编码真实客户名称；正式交付必须确认该配置与目标部署、短信服务和客户内部 retention 制度一致。任何实质变化都会改变前端内容指纹，并要求登录账号重新“已阅读并知悉”。

该配置不是同意记录、签署合同或数据库权限真源。正式委托处理边界见 `docs/engineering/security/`；真实签署协议和客户联系人保留在客户受控资料中。

## 主路径

### 登记配置并生成预览

- 可复用 key 先登记到 `config/catalog/`，结构边界先进入 `config/schemas/`。
- 本机工作台读取[标准 JSON 模板](customers/reference-customer/customer-draft.template.json)，生成并登记独立的 `config/customers/<customer-key>/customerPackage.json`。[检查和预览](customers/reference-customer/README.md#new-customer-draft)从登记取得这份文件。中性 demo 只用于本地验证。真实客户差异决策同步到对应客户资料与交付矩阵。
- 客户包流程结构当前只能进入 lint / preview；如需进入后端 `customer_config`，必须先通过 `customer-config-runtime-manifest` 生成受控 manifest，再走后端 validate / publish / activate。raw 客户包不直接 publish、不 activate、不 rollback，也不接 Workflow / Fact runtime。

### 永绅本地联调

- 永绅本地联调只有一条受控例外：`pnpm start:yoyoosun` 只执行预检并启动 Vite，不自动写库；登录后由管理员在 `/__dev/customer-config?customer=yoyoosun` 显式确认，才能生成并应用内容寻址、长度不超过 64 的 `local_test_apply` revision。

  该入口同时要求 `start:yoyoosun` 的客户上下文、loopback `API_ORIGIN`，以及由本地 `make run / make dev_restart` 显式开放的后端 local-test gate；后端按 pgx 最终连接配置把 DSN 固定到共享开发 PostgreSQL `192.168.0.133:5432` 的 `plush_erp` / `plush_erp_*_dev` 数据库，其他共享库使用者也会看到 active revision 切换。

  正式 validator / executor 和默认后端均拒绝 local-test marker，production 配置还会拒绝携带本地 gate 开关，不能把这条路径用于正式 publish / activate。

### 页面和岗位能力

- Runtime manifest 的页面投影必须来自已登记正式菜单 key；manifest 编译器和后端 `validate_customer_config / publish_customer_config` 都会拒绝缺失、空列表或未知 page key 的 `compiled_snapshot.pages`，旧 active revision 缺 pages 或无有效 pages 时 `get_effective_session` 不回退 RBAC 全量页面。
- 每个正式页面还必须在 `config/catalog/customerPackageCatalog.mjs` 登记能力门禁：`requiredCapabilityKeys` 表示必须全部具备，`requiredAnyCapabilityKeys` 表示至少具备一项；两组同时存在时同时满足。

  客户角色的 `menuSurfaces` 只有在其能力集合满足页面读取合同后才能编译；编译结果写入 `compiled_snapshot.rolePageProjections`，用于把“页面所需的窄引用读取权限”和“角色真正可见的菜单”分开，避免补一个引用读取权限就意外开放整个主数据页面。
- 动作能力只有一个客户配置加法真源：`access_entitlements`。`role_profiles` 只保留角色启停、能力包标记和 `revokes`；最终动作集合按 `后端 RBAC ∩ 模块状态 ∩ access_entitlements - role_profiles.revokes` 逐角色计算，再对多角取并集。

### 审批责任

- “权限管理 → 审批责任”只承接 Product Core 登记的销售订单、采购订单和 Shipment 财务放行三类可配置责任。runtime manifest 为三类事项生成固定 `approval.*` 责任池，业务管理角色为 `primary/100`，老板为 `escalation/300`；管理员以新 immutable revision 覆盖角色或具名成员。

  启用事项至少需要一个成员；停用事项可以无成员，并在创建 ProcessInstance 前阻断相应的新流程，不终止旧 revision 的在途实例。收付款、库存人工调整和生产异常同样由 manifest 选择正式 ProcessRuntime，但审批 / 执行责任池由 Product Core 合同固定，不进入这三项可配置模板。没有正式门禁的 PMC / 工程自由审批继续失败关闭。

### 字段显示与发布范围

- Runtime manifest 的字段策略不是 catalog fields 全量发布；当前只发布 `customers.default`、`suppliers.default` 和 `sales_orders.default`，前端仅消费列表 / CSV 导出列的 `visible`。

  默认值为 `visible=true`；reference 工程样例仅隐藏低风险的 `suppliers.default.supplier_type`，yoyoosun 未配置隐藏规则。该合同不驱动表单 label、editable、required。

  BOM、采购、委外、质检、库存、出货和财务字段只属于正式业务字段合同，不是 active field policy；`sales_order_items` 的款式 / 颜色尺码仍是导入 / 客户评审草案。

  后端 `validate_customer_config / publish_customer_config` 会拒绝其他 surface / field key，`get_effective_session` 输出会过滤旧 revision 中的非法字段策略。

### 产品与部署归属

- 行业通用能力进入 Product Core 前，必须回到代码、测试、产品 / 架构文档和客户差异边界复核。
- 私有化部署资料进入 `deployments/<customer-key>/`；当前产品部署真源仍是 `server/deploy/compose/prod`。

## 不在本目录承接

- 不承接真实客户原始 Excel / PDF / 图片；原件进入客户专属私有仓库或受控对象存储，Product Core 只保留通用工具、合成 fixture、manifest 结构和脱敏映射。
- 不承接真实 `.env`、secret、证书私钥、数据库备份或生产日志。
- 不承接 Ent schema、Atlas migration、RBAC 权限码、Workflow / Fact 规则或 JSON-RPC usecase。
- 不承接 SaaS tenant runtime loader、license、billing 或客户工单系统。

## 相关入口

- 客户配置 catalog：`config/catalog/README.md`
- 客户配置 schema：`config/schemas/README.md`
- 中性 demo 客户配置包：`config/customers/demo/README.md`
- 标准样例客户配置包：`config/customers/reference-customer/README.md`
- 永绅客户配置包：`config/customers/yoyoosun/README.md`
- 行业模板说明：`config/industry-templates/plush/README.md`
- 私有化复制模板说明：`config/private-deployment-template/README.md`
- 当前真源索引：`docs/当前真源与交接顺序.md`
- 文档清单：`docs/文档清单.md`

## 校验命令

```bash
cd "$(git rev-parse --show-toplevel)"
node scripts/qa/customer-package-lint.mjs --customer yoyoosun
node scripts/qa/customer-package-lint.mjs --customer demo
node scripts/qa/customer-package-lint.mjs --all
node scripts/qa/customer-package-lint.mjs --customer yoyoosun --mode compile
node scripts/qa/customer-package-lint.mjs --customer yoyoosun --mode preview --out output/customers/yoyoosun/customer-package-preview.json
node scripts/qa/customer-config-runtime-manifest.mjs --customer yoyoosun --mode preview
node scripts/qa/customer-config-runtime-manifest.mjs --customer demo --mode preview
node scripts/qa/customer-config-runtime-manifest.mjs --all --mode preview
```

`customer-package-lint` 只做 raw 客户包结构、边界和 preview 检查，输出目录在 `output/` 下，不纳入 git；当前登记包均为 draft，因此 `customer-config-runtime-manifest` CLI 显式使用 `--mode preview` 生成不可发布的受控 manifest 形状，不上传文件、不调用后端、不 activate、不 rollback、不导入业务数据。

当前 raw 包 `activate` / `rollback` 模式会被脚本拒绝；本地测试应用不是 CLI 模式，只能从上述 Vite 开发入口显式触发。正式发布、目标环境部署和客户签收仍按正式 release evidence 路径执行。

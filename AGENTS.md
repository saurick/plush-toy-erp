# plush-toy-erp 个人开发约定

沿用全局规则，项目事实查文档、代码、迁移和测试。

<!-- dev-docs:overview -->

1. 核对[真源](#按需读取与当前真源)与[工作区](#个人开发方式与工作区)。
2. 按[项目 Skills](#项目-skills)选[验证](#测试与验收)，涉及[部署与迁移](#部署迁移与收口)另核授权。

## AGENTS 体积治理

按全局阈值治理。仓内运行 `bash scripts/qa/agents-size.sh`。

## 按需读取与当前真源

- 入口不明查 `README.md` 和 `docs/当前真源与交接顺序.md`。路线图只管长期方向。交接留路径、约束、证据和未决项。
- 外部项目与 ChatGPT 原文不入仓，结论须本仓复核。历史查 Git，发布、恢复和验收查回执。
- 客户 key 为 `yoyoosun`，不恢复 `current` 目录或旧工作区别名。

## 个人开发方式与工作区

- 共用本地 `main`，单一写入者。并行写入、分支、PR、Worktree 须明确授权。PR CI 按需验证。
- 自主委派限必要只读排查、审查和独立验证。实施子代理须明确授权且为唯一写入者。主代理负责范围、业务、架构和验收。
- 按[协作入口](.agents/skills/plush-chat-collaboration/SKILL.md#chat-entry)分工。重要取舍主动讨论，新模块和复杂业务闭环主动评审、本地通过后送验。
- 负责人[预授权](.agents/skills/plush-chat-collaboration/SKILL.md#chat-preauthorization)持续至撤回，仅向既有 ChatGPT 项目「plush-toy-erp｜Codex 协作」提供必要脱敏材料和获准的只读 MCP 证据。本轮限制优先，超范围另行确认。

### 甲方输入

- 甲方为 `yoyoosun`，只认负责人带回本任务并标注“甲方提出 / 要求 / 反馈 / 确认”的材料。判断、聊天和样本不自动成为需求。
- **只读和路径限制优先**。问答、仅评估遇新反馈只提示未登记，明确要求才写。其余场景含单独转交意见，自动更新完整仓库的 `docs/customers/yoyoosun/甲方反馈记录.md`，不随源码包分发。
- 只记收到日期、来源、事项、脱敏摘要与附件引用。去重补充，实质变化保留前后记录，无新意见不写。原件留客户 Private。备忘不证明需求、实现、发布或验收，不授权实施、Git 或发布，不增状态、编号或会话文件。
- 按[开发循环](docs/engineering/模块实施治理.md#1-当前开发模式)一次交付一个可验证目标，覆盖真源、状态、权限、异常恢复和易用性，不拆多阶段计划。甲方只确认目标、关键责任、高风险选择及使用结果。对外只说业务范围、固定版本、发布情况、已知边界与反馈结果。

### 需求变更

- 获准实施的新需求或实质规则调整按[需求追踪](web/dev-server/README.md#change-trace)查重登记或续记。仅追加明确确认的脱敏决定，不复制聊天。讨论、只读评估和普通技术维护不自动登记。
- 同一决定关联验证，交接留 `--decision 记录ID:版本`，获准提交才传项目入口。核同版 CI、发布和目标回执，验收须有明确反馈和对应部署。专用库不可用报未登记及续接信息，不另建台账或冒认关联。

### Git 与交接

- 首次写入前和收口按全局只读 Git 规则核对 HEAD、index、`index.lock`、status 与精确 diff。共享 Local 禁普通 `git status`、常驻调度、租约、登记、后台轮询、定时唤醒和广播。
- 获准提交后仅用[项目提交入口](scripts/README.md#git-commit-entry) `python3 scripts/git-hooks/commit-scope.py`，传已审 `--base` 和精确文件或 `--patch`。互斥、暂存、hooks、提交由入口负责，禁止外部预暂存、通用脚本和裸提交。仅复用与候选完全相同的暂存，其他内容保留。
- 当前提交会话核对冲突与交接，验证后串行提交，不联系或唤醒其他会话。活动写入、归属不明、暂缓、不可分依赖或索引异常仅阻断相关部分。
- 获推送授权且未指定目标时推到 GitLab `origin/main`。获准[正式 GPT Review](docs/engineering/持续交付设计.md#github-单向镜像与-gpt-review)须核实本次推送 SHA 在 GitLab `main` 通过 `CI Gate` 且 GitHub `main` 已镜像同一 SHA，以推送前后 SHA 锁定范围。
- 待提交或交接时在最终答复留被动 `Git handoff record`，列文件或片段、分组与中文意图、验证与盲区、外部脏文件、commit / push 授权。不产生授权或调度。
- 不恢复执行规格目录、短任务模板或本地审查报告目录。

## 过程记录

仅跨会话续接、阻塞、显著风险、schema / migration、发布 / 回滚、重大决策或用户要求时更新 `progress.md`。纯讨论可跳过。只留活跃项、风险、下一步和证据入口。普通闭环查 Git 和测试，hook 只检查。

## 项目 Skills

- 按[项目路由](.agents/skills/README.md)选专项，按需读适用规则与分支。运行、观测、错误、安全隐私与发布回滚用 `$plush-operations-governance`。收口与原生锁用 `$git-closeout-coordination`，混合提交与跨会话依赖用 `$plush-git-conflict-coordination`。
- 审查改动用全局 `$code-review-governance` 和[项目审查风险表](docs/engineering/模块实施治理.md#project-review-risks)。已有结果查[能力证据](docs/product/产品能力进度台账.md#capability-evidence)。
- 改 Skill 跑 `node scripts/qa/skill-health.mjs` 与 scoped `git diff --check`，按[维护与验证](.agents/skills/README.md#skill-validation)同步必要索引、元数据和工作台路线。

## Product Core 与客户差异

- 单仓、单客户私有部署。customer key 只选配置与部署，不是运行时租户。SaaS、多租户、license、计费和客户工单须用户明确提出并经专项评审。
- 配置、开关、RBAC、角色模板和 Workflow 责任决定岗位。客户差异归初始化、权限、打印模板、字段显示与必填、编号、菜单或客户扩展。核心 usecase 禁硬编码客户身份、资料、流程、字段或报表。权限码只表业务能力与敏感动作。
- 产品仓只收经审查的脱敏分类、配置、seed/demo、模板或导入适配。真实 Excel、PDF、图片、私密 manifest 和评审信息留客户 Private 或客户确认的受控存储；永绅真源为 `plush-toy-erp-customer-yoyoosun-private`。
- 普通构建、测试、CI、源码包和镜像不得依赖私有仓、凭据或真实原件。私有仓在兄弟目录或 CI multi-checkout 绑定产品版本校验，不作 submodule/subtree。外置先审引用、入口、测试、备份和回滚，须完成私有仓推送、远端回读、完整性及 manifest 验证。

## 系统分层与 Workflow / Fact

- Workflow 管任务、事件、责任和状态；MasterData 管主数据；Fact 管采购、库存、质检、生产、出货、财务事实；RBAC 管角色、权限、owner/assignee 与敏感操作。API/UI、帮助/QA、交付、报表/审计/集成各守职责。
- Workflow task done 不等于 Fact posted，payload 只作展示快照。`warehouse_inbound done` 不自动采购/库存入账；质检任务完成不等于质检事实完成。`shipment_release done` 仅表示 `shipping_released`，应收/开票至少在真实 `shipped` 后再评审。
- `WorkflowUsecase` 不写库存、出货、财务、应收、应付、发票或收付款事实。已迁后端的动作禁止前端再派生或双写。
- 规则和写入口唯一，校验、编排与事务完整。其他层依合同调用或展示。扩展须说明缺口和收益，缺陷修归属模块。

## 已有真源与新增对象门禁

不得无评审重复设计下列真源：

- 主数据：`units`、`materials`、`products`、`warehouses`
- 库存：`inventory_txns`、`inventory_balances`、`inventory_lots`
- BOM：`bom_headers`、`bom_items`
- 采购：`purchase_receipts/items`、`purchase_returns/items`、`purchase_receipt_adjustments/items`
- 质检：`quality_inspections`
- RBAC：`roles`、`permissions`、`role_permissions`、`admin_user_roles`、`admin_users.is_super_admin`

新增表、字段或配置先评审复用、别名、扩展与迁移，避免跨层双轨。

## 字段与主路径修复

- 正式写入只经受控 Go repository/usecase，禁止临时 SQL、页面脚本或其他服务旁路写表。前端不补造事实或硬编码单页特例。
- 按全局字段规则加查 Workflow 快照、Fact、客户配置、打印与导入。修统一算法，清理误导锚点和后处理。临时方案须有正式边界、测试和退出路径，不放宽识别、权限、状态、幂等或命名。

## 生命周期与删除语义

- 主数据默认启停，来源单取消/关闭/归档，事实与台账取消、冲正、调整或只读，Workflow 用状态和事件。移除草稿明细不删除业务对象。已生效、过账或被引用对象禁止物理删除。
- 删除/恢复须有后端用例、RBAC、审计、引用检查和测试。列表不设通用删除壳。归档仍可查、引用和审计；回收站仅用于有恢复用例的真实软删除。

## 测试与验收

- 按 `$plush-test-governance` 和[测试策略](docs/engineering/testing/自动化测试策略.md)选测，按需查 `scripts/qa/README.md` 对应章节。Node 定向测试走统一门禁。超范围或预算先说明并确认，非标准目标和本地 `--full` 不静默升级。共享配置、真实数据、Git、发布分别授权。
- 同版同范围同状态只补缺口。完整 stdout/stderr 留文件或工具记录，报退出码、关键错误、日志位置与未验项。
- 改代码核对[日志与 Trace](docs/engineering/observability/日志链路追踪与审计.md)关联、分类、脱敏和恢复，复用组件避免重复埋点。动作、状态、关键字段、审批、权限或敏感访问变化按[业务审计](docs/engineering/observability/日志链路追踪与审计.md#audit-change-review)同步记录、入口和测试，能追溯操作者、对象、变化及结果。

## 试用模拟与数据

- yoyoosun 暂无可执行真实导入。试用仅 seed、fixture 或手工模拟，不冒充真实导入、客户确认或出货、库存、财务事实。自动 seed/fixture/Workflow 复用服务端命名校验，普通主数据不用开发阶段命名。
- 登记开发库日常手测只维护一份当前模拟数据，可重建模拟业务数据不留备份。一次性验证库用后清理。

## 文档与目录同步

- 可从[文档阅读](/__dev/docs)按[真源与展示](docs/engineering/文档阅读与维护规范.md#source-and-presentation)核对同版原文。Skill 读指定文件。
- 改代码或 Skill 同轮核对文档与工作台，按[文档规范](docs/engineering/文档阅读与维护规范.md)和 `$plush-docs-governance` 更新并验证受影响入口、目录、清单和引用。长期文档中文名与正文配英文锚点，README/AGENTS/CHANGELOG、生成或外部固定路径除外。
- 聊天、工作台和 ERP 遵循[可视化表达规范](docs/design/可视化表达规范.md#visualization-choices)。流程、异常、状态、动作、守卫、结果或恢复变化按[流程与规则同步](docs/architecture/业务链与运行轨迹边界.md#flow-rule-sync)核对业务链路四页签与测试，以领域规则为准。
- 工作台的业务关系、流程、审批、依赖和状态转换须在对应视图画出关键路径与条件。按[关系图验收](docs/design/可视化表达规范.md#workbench-relation-proof)核方向、分支、回接和终点。精确值、权限矩阵和证据留表格或正文。
- 能力台账随能力边界、状态或关键阻塞更新，客户矩阵只随启用、发布或验收更新，真源索引只随入口或主路径更新。

## 部署、迁移与收口

- 修改 `server/internal/data/model/schema/**` 按[领域治理](.agents/skills/plush-domain-boundary-governance/SKILL.md#domain-workflow)从仓库根执行 `make -C server data`，审查并纳入 Ent、Atlas migration、`atlas.sum`，再跑 `bash scripts/qa/db-guard.sh`。hook 只检查。
- 数据库改动含精度、枚举、状态及转换：收口前在 `server/` 跑 `make migrate_check`（工作区合同，不连库）、`make migrate_audit`（只读审计登记开发库），查 seed/fixture。存量转换用现库备份隔离升级，覆盖已过账事实、冻结快照与历史缺值，空库不能替代。审计失败、缺必要迁移或零漂移等证据均报 `incomplete`，本轮处理或交接。
- 指定交付登记开发环境时，主动预检、准备并解决范围内阻塞。**共享开发库取得当次 `ready` 后**说明范围、恢复演练和服务影响，须用户针对该计划确认一次；交付授权不替代确认，失效重做。按[运行治理](.agents/skills/plush-operations-governance/SKILL.md#operations-workflow)执行同次迁移、后端切换和已授权配置，真实页面点验通过才报生效。未 apply 明示。隔离库走 lifecycle，其他目标走正式流程。
- 本地前端用工作区 Vite 热更新，禁制品覆盖。后端切换前查迁移、编译和验证，失败保留原进程，不报新版启动。数据库与数量规则实证存量升级、附件恢复和候选业务。预检失败或超时只阻断业务，保留恢复页，禁跳检、自动迁移和自动重试。启动与迁移修复实测 `pnpm start`、故障迁移页、恢复后业务入口及同名回归。
- 发布按[部署约定](docs/engineering/部署约定.md)核对提交/镜像、迁移、配置、回滚、副本与恢复回执。Compose 用 `server/deploy/compose/prod`，线上 Atlas 用指定宿主工具和串行锁。备份工具/配置修改同轮安装并实证定时执行，沿用已授权 PD-SSD 加密备份；清理保留当前与回滚版本。

## 前端、原型与错误

- 按 `$plush-page-design-governance` 直显关键正文、字段与操作。长记录遵循[查阅规范](docs/engineering/前端实现与交互约定.md#content-visibility)。按[共享控件边界](docs/engineering/前端实现与交互约定.md#共享控件样式边界--shared-control-style-boundary)跑 `pnpm --dir web css` 和浏览器隔离回归，禁全局或单页补丁绕检。
- 共享组件、布局、导航或操作变化按[设计同步](.agents/skills/plush-page-design-governance/references/page-semantics.md#design-sync)核四页签并实测。工作台复用[页面组合](docs/design/ui-design/交互设计说明.md#workbench-patterns)。[高保真交付](.agents/skills/plush-page-design-governance/references/prototype-delivery.md)缺回执只报草稿。原型只作输入，Draft/To Implement/Current 与实现、测试、运行态分开核对。
- 同权限任务的核心信息、动作、追踪和结果两端一致。手机只办任务，不跳来源单，完整单据在电脑查。仅“切换工作入口”可换端，其余用 `useBusinessNavigate` / `BusinessLink` 和手机路由边界。
- Ant Design 动态表单用所属 form，不用警告或隐藏实例兜底。错误码复用真源、生成码表、wrapper 和同步守卫。
- 权限、状态、RPC 标识及公开约束按[公共契约](docs/engineering/跨层公共契约与生成规范.md#修改步骤--maintenance)同源生成，授权、流转与事实归后端。API 增删、改名、合同变化同轮同步正式合同、模拟样例、消费者和“接口与集成”生成物，清理失效关联并只读检查，不另建清单。

## 项目设计边界

- 以正式设计、代码和测试为准。普通模块不编号，不用历史阶段编号或字母子阶段。P0–P2 只表风险。修订查 Git / 发布身份，按[版本边界](docs/engineering/跨层公共契约与生成规范.md#版本边界--version-boundaries)核版本，通过 `phase-label-boundaries`。
- 未采用的草稿、实验、别名和样例无兼容义务，从代码、目标 Schema、seed/fixture、API、UI、文档和测试全链清除。落库残留用新 migration 一次清理，不改已执行迁移。存量引用或旧测试不能要求保留 alias、fallback、双写、兼容读取或退出路径。
- 正式事实与审计留存、数据完整性、事务、迁移追溯、网络重试和幂等 receipt replay 仍须保证。

# plush-toy-erp 个人开发约定

沿用全局规则。这里保留 ERP 特有的业务边界、授权和验证入口。

<!-- dev-docs:overview -->

1. 核对[真源](#按需读取与当前真源)与[工作区](#个人开发方式与工作区)。
2. 按[项目 Skills](#项目-skills)选[验证](#测试与验收)，涉及[部署与迁移](#部署迁移与收口)另核授权。

## AGENTS 体积治理

按全局阈值治理。仓内运行 `bash scripts/qa/agents-size.sh`。

## 按需读取与当前真源

- 「控制台」默认指研发控制台（`/__dev`，`web/src/dev-workbench/`）。「工作概览」是 ERP 首页（`/erp/dashboard`）。建模工作台、打印工作台按全名定位。遇到旧称「工作台」先按页面、路由和上下文确认对象。
- 入口不明查 `README.md` 和 `docs/当前真源与交接顺序.md`。长期方向见[产品取舍](docs/README.md#product-direction)。
- 外部项目与 ChatGPT 原文不入仓，结论须本仓复核。历史查 Git，发布、恢复和验收查回执。
- 客户 key 为 `yoyoosun`，不恢复 `current` 目录或旧工作区别名。

## 个人开发方式与工作区

- 共用本地 `main`，单会话内单一写入者；跨会话改不同文件/子视图（即使同在 `dev-workbench` 或 `flow-state` 目录下）默认不传 `--scope` 免 Worktree 并行直跑（禁触碰他人改动）；仅明确触及同一共享生成物或热点单文件（如 `public-contracts`、`db-migrate`、`file:<精确文件名>`）才传窄粒度 `--scope`（禁滥用宽泛目录锁）。`--scope` 按 FIFO 公平票号默认 `--scope-wait-sec 0` 不限时排队，除非用户当轮指定上限，禁擅传 `1800` 或 `--timeout`。仅 Git 暂存/提交/推送、数据库迁移与全库刷数串行互斥。分支、PR、Worktree 须明确授权。PR CI 按需验证。
- 问答、评估、审查默认只读。Codex 起手可独立做高保真与可视化。Gemini 起手支持双主脑：Carbon 起手只做讨论规划、交互规格、反例裁决与只读终审（禁写高保真，编码下放 Neon 或 Codex）；Neon 起手统筹定界终审并可直接产出高保真原型与局部视觉微调（免套娃派 Neon）。非直办编码时本地工具连续 3 步未收口即硬熔断下放，沙箱外本机刷库、服务端口、门禁锁与截图交 Helium。其他实施子代理须明确授权。
- Gemini 先查[本机调用开关](web/dev-server/README.md#gemini-delegation)。关闭或未知时不查额度、不调用 Codex，已开始任务自然结束。开启、无锁且 Codex 百分比额度 > 0% 时，本轮实施、修复或跑测授权自动覆盖单向委派本机 Codex（`write: true` 为唯一写入者，仅排查或仅准跑测时不改代码）。额度不明不调，零额度仅用户明确指定才调。降级说明状态，显式派 Neon 做高保真与复杂逻辑、Helium 做常规改码与本机验证。
- 按[协作入口](.agents/skills/plush-chat-collaboration/SKILL.md#chat-entry)分工。本项目网页协作的默认模型和档位按[场景选档](.agents/skills/plush-chat-collaboration/SKILL.md#chat-effort)执行，用户指定优先。重要取舍主动讨论，新模块和复杂业务闭环主动评审、本地通过后送验。
- 负责人[预授权](.agents/skills/plush-chat-collaboration/SKILL.md#chat-preauthorization)持续至撤回，仅向既有 ChatGPT 项目「plush-toy-erp｜Codex 协作」提供必要脱敏材料和获准的只读 MCP 证据。本轮限制优先，超范围另行确认。
- 同会话切换写入者前核对本任务脏改动与 `index.lock`，确认本会话原写入已退出（不因同仓无关模块的其他会话而整仓硬停）。满足调用条件时，高风险、新模块、迁移或 Neon（含起手直出与子代理产出）高保真转开发前先派只读 Codex 做施工前源码反例审计。常规实施审施合一，首步核对现仓真源与契约，无冲突同线程实施，硬反例停写上报当前主脑，限 1 轮，未收敛或重度架构死锁交负责人（Neon 起手可提示手切 Carbon）。派单期间本会话 Gemini 停写等待，主脑只读复核 `git diff` 摘要、门禁回执与实页图，仍获准时缺口退同一 Codex 会话续修。仅用户指定或高风险确需独立复核时用只读 `codex_review`。严禁 Codex 调用 Gemini，网页 ChatGPT 预授权与会话接口仅归 Codex。

### 甲方输入

- 甲方为 `yoyoosun`，只认负责人带回本任务并标注“甲方提出 / 要求 / 反馈 / 确认”的材料。判断、聊天和样本不自动成为需求。
- **只读和路径限制优先**。问答、仅评估遇新反馈只提示未登记，明确要求才写。其余场景含单独转交意见，自动更新完整仓库的 `docs/customers/yoyoosun/甲方反馈记录.md`，不随源码包分发。
- 只记收到日期、来源、事项、脱敏摘要与附件引用。去重补充，实质变化保留前后记录，无新意见不写。原件留客户 Private。备忘不证明需求、实现、发布或验收，不授权实施、Git 或发布，不增状态、编号或会话文件。
- 按[开发循环](docs/engineering/模块实施治理.md#1-当前开发模式)一次交付一个可验证目标，覆盖真源、状态、权限、异常恢复和易用性。甲方只确认目标、关键责任、高风险选择和使用结果。对外只说业务范围、固定版本、发布情况、已知边界和反馈结果。

### 需求变更

- 获准实施的新需求或实质规则调整按[需求追踪](web/dev-server/README.md#change-trace)查重登记或续记。仅追加明确确认的脱敏决定，不复制聊天。讨论、只读评估和普通技术维护不自动登记。
- 同一决定关联验证，交接留 `--decision 记录ID:版本`，获准提交才传项目入口。核同版 CI、发布和目标回执，验收须有明确反馈和对应部署。专用库不可用报未登记及续接信息，不另建台账或冒认关联。

### Git 与交接

- Antigravity 独立端和 Gemini 内置端均可完整承接任务。同一会话一次只由一端执行，另一端只读。原端本轮及相关子任务已结束，接手端可在原会话直接继续，无需另写交接摘要。中断或状态不明时，先只读核对终端、子代理和实际结果，避免重复执行。跨端仍遵守工作区单一写入者和资料授权边界。
- 首次写入前和收口按全局只读 Git 规则核对 HEAD、index、`index.lock`、status 与精确 diff。共享 Local 禁普通 `git status`、常驻调度、租约、登记、后台轮询、定时唤醒和广播。
- 获准提交后仅用[项目提交入口](scripts/README.md#git-commit-entry) `python3 scripts/git-hooks/commit-scope.py`，传已审 `--base` 和精确文件或 `--patch`。互斥、暂存、hooks、提交由入口负责，禁止外部预暂存、通用脚本和裸提交。仅复用与候选完全相同的暂存，其他内容保留。
- 当前提交会话核对冲突与交接，验证后串行提交，不联系或唤醒其他会话。活动写入、归属不明、暂缓、不可分依赖或索引异常仅阻断相关部分。
- 获推送授权且未指定目标时推到 GitLab `origin/main`。获准[正式 GPT Review](docs/engineering/部署约定.md#github-单向镜像与-gpt-review)须核实本次推送 SHA 在 GitLab `main` 通过 `CI Gate` 且 GitHub `main` 已镜像同一 SHA，以推送前后 SHA 锁定范围。
- 待提交或交接时在最终答复留被动 `Git handoff record`，列文件或片段、分组与中文意图、验证与盲区、外部脏文件、commit / push 授权。不产生授权或调度。
- 不恢复执行规格目录、短任务模板或本地审查报告目录。

<a id="mac-downloads"></a>

### Mac 下载与归档

- 代理下载或另存的普通附件、原稿和导出件，直接存入 `~/Documents/Plush/<类别>/`。只保留「原型评审、流程图表、项目资料、导出文件」一级分类，分类下不建子目录。核对内容后去重，不同版本用文件名区分。依赖相对路径的多文件资料整包保存。用户指定位置、原型工作目录、QA 和发布回执沿用各自约定。客户原件和私密资料只进受控存储。
- 先选目标目录。浏览器强制落到 `~/Downloads` 时，只移动已确认下载完成且属于本轮的文件。交付前核对最终文件直接位于所属分类下，下载根目录没有本轮散件。不改全局下载设置，不扫移其他任务的文件。

## 过程记录

仅跨会话续接、阻塞、显著风险、schema / migration、发布 / 回滚、重大决策或用户要求时更新 `progress.md`。只留活跃项、风险、下一步和证据入口。普通闭环查 Git 和测试。

## 项目 Skills

- 按[项目路由](.agents/skills/README.md)选专项。运行、观测、错误、安全隐私和发布回滚用 `$plush-operations-governance`，混合提交与跨会话依赖用 `$plush-git-conflict-coordination`。
- 审查改动用全局 `$code-review-governance` 和[项目审查风险表](docs/engineering/模块实施治理.md#project-review-risks)。已有结果查[能力证据](docs/README.md#capability-evidence)。
- 改 Skill 跑 `node scripts/qa/skill-health.mjs` 与 scoped `git diff --check`，按[维护与验证](.agents/skills/README.md#skill-validation)同步必要索引、元数据和控制台路线。

## Product Core 与客户差异

- 单仓、单客户私有部署。customer key 只选配置与部署，不是运行时租户。SaaS、多租户、license、计费和客户工单须用户明确提出并经专项评审。
- 配置、开关、RBAC、角色模板和 Workflow 责任决定岗位。客户差异归初始化、权限、打印模板、字段显示与必填、编号、菜单或客户扩展。核心 usecase 禁硬编码客户身份、资料、流程、字段或报表。权限码只表业务能力与敏感动作。
- 产品仓只收经审查的脱敏分类、配置、seed/demo、模板或导入适配。真实 Excel、PDF、图片、私密 manifest 和评审信息留客户 Private 或客户确认的受控存储；永绅真源为 `plush-toy-erp-customer-yoyoosun-private`。
- 普通构建、测试、CI、源码包和镜像不得依赖私有仓、凭据或真实原件。私有仓在兄弟目录或 CI multi-checkout 绑定产品版本校验，不作 submodule/subtree。外置先审引用、入口、测试、备份和回滚，须完成私有仓推送、远端回读、完整性及 manifest 验证。

## 系统分层与 Workflow / Fact

- 按[分层扩展原则](docs/architecture/架构决策.md#layered-extension)定位变化，优先复用所属模块和已登记配置。新增接入方式沿用领域用例，验证原有入口与新入口的授权、业务结果和异常恢复。
- Workflow 管任务、事件、责任和状态；MasterData 管主数据；Fact 管采购、库存、质检、生产、出货、财务事实；RBAC 管角色、权限、owner/assignee 与敏感操作。API/UI、帮助/QA、交付、报表/审计/集成各守职责。
- Workflow task done 不等于 Fact posted，payload 只作展示快照。`warehouse_inbound done` 不自动采购/库存入账；质检任务完成不等于质检事实完成。`shipment_release done` 仅表示 `shipping_released`，应收/开票至少在真实 `shipped` 后再评审。
- `WorkflowUsecase` 不写库存、出货、财务、应收、应付、发票或收付款事实。已迁后端的动作禁止前端再派生或双写。
- 规则和写入口唯一，校验、编排与事务完整。按[建模分工](docs/architecture/业务节点驱动规范.md#modeling-responsibilities)用 BPMN 表达跨岗流程、DMN 决策表解释复杂判断、状态机描述单个对象。模型引用领域规则，权限、数据来源和已发生事实各查原证。

## 已有真源与新增对象门禁

- **复用与例外**　改动前按影响查同类实现、[公共契约](docs/engineering/跨层公共契约与生成规范.md)与门禁。涉及共享行为时跨 ERP、移动端、研发控制台、服务端和脚本查消费者。同义规则共用真源和实现，校验与提示同源。不得用参数、默认值、局部分支或样式绕过约定。确需例外，在所属契约写明依据和范围。
- **验收实际行为**　按用户目标验证实际行为和反例。发现分叉或要求全局统一、彻底替换或移除时，查全使用方和残留路径，授权内修正并补回归。全局结论须覆盖各入口，列明未验范围。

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
- 字段加查 Workflow 快照、Fact 和客户配置。修统一算法，清理误导锚点和后处理。临时方案须有正式边界、测试和退出路径，不放宽识别、权限、状态、幂等或命名。

## 生命周期与删除语义

- 主数据默认启停，来源单取消/关闭/归档，事实与台账取消、冲正、调整或只读，Workflow 用状态和事件。移除草稿明细不删除业务对象。已生效、过账或被引用对象禁止物理删除。
- 删除/恢复须有后端用例、RBAC、审计、引用检查和测试。列表不设通用删除壳。归档仍可查、引用和审计；回收站仅用于有恢复用例的真实软删除。

## 测试与验收

- 本机 AI 临时 QA、Playwright 验证走[产物登记入口](scripts/qa/README.md#output-rotation)，Style L1 用独立临时批次。退出清掉本轮可重建副本，失败现场、交付件和正式验收证据分开保留。
- 按 `$plush-test-governance` 和[测试策略](docs/engineering/testing/自动化测试策略.md)选测，按需查 `scripts/qa/README.md` 对应章节。Node 定向测试走统一门禁。超范围或预算先说明并确认，非标准目标和本地 `--full` 不静默升级。共享配置、真实数据、Git、发布分别授权。
- 优先复用同版同范围同状态的有效证据。证据冲突、失效或覆盖不足时按影响补查复验，正式门禁照常执行。留存完整 stdout/stderr，报退出码、关键错误、日志位置与未验项。
- 改代码核对[日志与 Trace](docs/engineering/observability/日志链路追踪与审计.md)关联、分类、脱敏和恢复，复用组件避免重复埋点。动作、状态、关键字段、审批、权限或敏感访问变化按[业务审计](docs/engineering/observability/日志链路追踪与审计.md#audit-change-review)同步记录、入口和测试，能追溯操作者、对象、变化及结果。

## 试用模拟与数据

- yoyoosun 暂无可执行真实导入。试用仅 seed、fixture 或手工模拟，不冒充真实导入、客户确认或出货、库存、财务事实。自动 seed/fixture/Workflow 复用服务端命名校验，普通主数据不用开发阶段命名。
- 登记开发库仅留一份当前手测模拟数据，可重建模拟数据不备份。一次性验证库、临时构建依赖用后清理并读回。

## 文档与目录同步

- 可从[文档阅读](/__dev/docs)按[真源与展示](docs/engineering/文档阅读与维护规范.md#source-and-presentation)核对同版原文。Skill 读指定文件。
- 改代码或 Skill 按[文档规范](docs/engineering/文档阅读与维护规范.md)和 `$plush-docs-governance` 同步并验证受影响的文档、控制台入口与引用。长期文档用中文名与英文锚点，README/AGENTS/CHANGELOG、生成或外部固定路径除外。
- 聊天、文档、控制台和 ERP 按[可视化约束](docs/design/可视化表达规范.md#notation-policy)选图。标准能表达时禁止自造记法。语义、数据口径与导出一致性强制校验，布局按实页评审。流程、异常、状态、动作、守卫、结果或恢复变化按[流程与规则同步](docs/architecture/业务链与运行轨迹边界.md#flow-rule-sync)核对业务链路四页签与测试，以领域规则为准。
- 控制台的业务关系、流程、审批、依赖和状态转换按[关系图验收](docs/design/可视化表达规范.md#workbench-relation-proof)画出关键路径和条件，核对方向、分支、回接和终点。精确值、权限矩阵和证据留表格或正文。
- 能力边界归业务专题，客户启用查有效配置，发布与验收查同版回执，真源索引只随入口或主路径更新。

## 部署、迁移与收口

- 修改 `server/internal/data/model/schema/**` 按[领域治理](.agents/skills/plush-domain-boundary-governance/SKILL.md#domain-workflow)从仓库根执行 `make -C server data`，审查并纳入 Ent、Atlas migration、`atlas.sum`，再跑 `bash scripts/qa/db-guard.sh`。hook 只检查。
- 数据库改动含精度、枚举、状态及转换：收口前在 `server/` 跑 `make migrate_check`（工作区合同，不连库）、`make migrate_audit`（只读审计登记开发库），查 seed/fixture。存量转换用现库备份隔离升级，覆盖已过账事实、冻结快照与历史缺值，空库不能替代。审计失败、缺必要迁移或零漂移等证据均报 `incomplete`，本轮处理或交接。
- 获准实施涉及迁移或交付登记开发环境时，按[运行治理](.agents/skills/plush-operations-governance/SKILL.md#operations-workflow)主动执行 `make -C server migrate`。登记共享开发库的常规结构变更通过审计与恢复演练后自动迁移、切换、验证并留痕，免人工确认。数据损失风险或无法判定时先审查并取得当次确认。预检失败、身份漂移、结果未知则停止并读回。未 apply 明示，真实页面点验通过才报生效。隔离库走 lifecycle，其他目标另核授权。
- 本地前端用工作区 Vite 热更新，禁制品覆盖；改 Vite Node 侧插件（`web/dev-server/**` 及被其引用的配置）须支持开发态重载或安全重启运行中的本机前端/控制台，并在真实访问端口点验通过才报生效。后端切换前查迁移、编译和验证，失败保留原进程，不报新版启动。数据库与数量规则实证存量升级、附件恢复和候选业务。预检失败或超时只阻断业务，保留恢复页，启动和刷新禁跳检、自动迁移和自动重试。启动与迁移修复实测 `pnpm start`、故障迁移页、恢复后业务入口及同名回归。
- 发布按[部署约定](docs/engineering/部署约定.md)核对提交/镜像、迁移、配置、回滚、副本与恢复回执。Compose 用 `server/deploy/compose/prod`，线上 Atlas 用指定宿主工具和串行锁。备份工具/配置修改同轮安装并实证定时执行，沿用已授权 PD-SSD 加密备份；清理保留当前与回滚版本。

## 前端、原型与错误

- **凡是给人看的信息都要便于理解和查证。** 业务端、通知、错误、日志、追踪、审计、测试、交付、文档与导出按[阅读、查证与机器核验](docs/design/可视化表达规范.md#information-audience)验收。研发控制台给人用，AI 辅助开发。结论、风险与下一步直接可见，人工可查必要明细，AI 按同源的授权契约和结构化原证核对。禁止让人解读机器输出才能判断，或让工具靠解析界面文案认定事实。所有渠道守权限和脱敏边界。
- [同一任务就地完成](docs/design/可视化表达规范.md#页内理解与上下文--in-context-reading)。[按用户意图区分导航与隐式跳转](docs/engineering/前端实现与交互约定.md#explicit-navigation)。保留正常页签、目录、路由和主从选择。同级入口稳定可见，跨任务操作写明去向，保存、筛选、悬停或聚焦不能擅自换页。控制台按 `$plush-workbench-visualization` 核对。
- 按 `$plush-page-design-governance` 禁止折叠正文或整表。表内分组与行资料默认展开，可收放。见[查阅规范](docs/engineering/前端实现与交互约定.md#content-visibility)。按[共享控件边界](docs/engineering/前端实现与交互约定.md#共享控件样式边界--shared-control-style-boundary)跑 `pnpm --dir web css` 和浏览器隔离回归，禁全局或单页补丁绕检。
- 共享组件、布局、导航或操作变化按[设计同步](.agents/skills/plush-page-design-governance/references/page-semantics.md#design-sync)核四页签并实测。控制台复用[页面组合](docs/design/ui-design/交互设计说明.md#workbench-patterns)。[高保真交付](.agents/skills/plush-page-design-governance/references/prototype-delivery.md)缺回执只报草稿。原型只作输入，Draft/To Implement/Current 与实现、测试、运行态分开核对。
- 同权限任务的核心信息、动作、追踪和结果两端一致。手机只办任务，不跳来源单，完整单据在电脑查。仅“切换工作入口”可换端，其余用 `useBusinessNavigate` / `BusinessLink` 和手机路由边界。
- Ant Design 动态表单用所属 form，不用警告或隐藏实例兜底。错误码复用真源、生成码表、wrapper 和同步守卫。
- 权限、状态、RPC 标识及公开约束按[公共契约](docs/engineering/跨层公共契约与生成规范.md#修改步骤--maintenance)同源生成，授权、流转与事实归后端。API 增删、改名、合同变化同轮同步正式合同、模拟样例、消费者和“接口与集成”生成物，清理失效关联并只读检查，不另建清单。

## 项目设计边界

- 普通模块不编号，不用历史阶段编号或字母子阶段。按[版本边界](docs/engineering/跨层公共契约与生成规范.md#版本边界--version-boundaries)核对 Git 和发布身份，通过 `phase-label-boundaries`。
- 未采用的草稿、实验、别名和样例无兼容义务，从代码、目标 Schema、seed/fixture、API、UI、文档和测试全链清除。落库残留用新 migration 一次清理，不改已执行迁移。存量引用或旧测试不能要求保留 alias、fallback、双写、兼容读取或退出路径。
- 正式事实与审计留存、数据完整性、事务、迁移追溯、网络重试和幂等 receipt replay 仍须保证。

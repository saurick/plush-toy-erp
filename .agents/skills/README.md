# 项目 Skills / Project Skills

本目录只保存 plush-toy-erp 的专项 SOP。长期规则在 `AGENTS.md`，项目事实在正式 docs、代码、migration 和测试；通用工作流复用当前宿主已发现的用户 Skill，不在项目版重复。

当前 12 个 Skill 按请求动作、对象与影响选择一个主入口；只有当前判断需要时才读取分支/引用或补充其他 Skill。切换后继续同一目标的已授权工作，不逐个执行或逐层向甲方确认；当前技能目录已能定位时无需重复读取本索引。

<!-- dev-docs:overview -->

| Skill                                     | 适用范围                                                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `$plush-capability-evidence-audit`        | 只读审计“做到哪、还缺什么、能否发布/交付”，分开代码、本地 QA、运行态、目标发布、恢复和客户验收                                         |
| `$plush-code-review-governance`           | review diff/commit/worktree；按触达面路由到领域、页面、打印和测试检查                                                                  |
| `$plush-chat-collaboration`              | 实施和验收默认本地。网页协作按任务与授权分流。 |
| `$plush-docs-governance`                  | 当前真源、文档清单、中文文件名、读者路径和 `progress.md`                                                                               |
| `$plush-domain-boundary-governance`       | Workflow / Fact、Product Core、客户差异、schema/migration 设计与生成、usecase/API/RBAC、字段真源和数据增长与容量设计                      |
| `$plush-git-conflict-coordination`        | 由当前提交会话核清混合改动、归属与依赖，验证后串行提交 |
| `$plush-page-design-governance`           | ERP 与效能工作台的任务语义、页面组合、共享组件、原型与任务路径验收                                                                      |
| `$plush-print-template-source-governance` | 客户 Excel/PDF/图片源、纸张版式、字段映射、模板编辑与 PDF/打印保真                                                                     |
| `$plush-seed-import-governance`           | 模块化 seed / fixture / 模拟数据、甲方资料到脱敏场景映射、增量复用、import dry-run、批次与数据 cleanup 边界                           |
| `$plush-manual-acceptance-governance`     | 人工验收目录/批次、岗位账号/任务、浏览器/PDF 与人工证据、签收和退出清理                                                                |
| `$plush-test-governance`                  | 验证范围判断、增长与容量验证，或涉及浏览器、数据库、migration、CI 编排/缓存变更及证据；T0-T8 只作工作台追踪键                          |
| `$plush-operations-governance`            | runtime 诊断、可观测/错误、安全/隐私、发布、迁移和回滚                                                                                 |

## 选择规则

页面治理按需读取 [Page Semantics](plush-page-design-governance/references/page-semantics.md) 或 [Page Implementation](plush-page-design-governance/references/page-implementation.md)。

打印治理在 [Source Analysis](plush-print-template-source-governance/references/source-analysis.md) 与 [Template Runtime](plush-print-template-source-governance/references/template-runtime.md) 中保存条件细节，由对应 SKILL 选择本次需要的引用。

从当前任务的 checkout / Worktree 内用 `git rev-parse --show-toplevel` 核对仓库根；下文命令以该根目录为工作目录，仓库内文件引用也相对它解析。

- 简单任务只选一个最贴近主目标的 skill；跨边界时再补相邻 skill。
- schema / migration 的设计、生成和领域合同使用 Domain；目标库 apply、运行态迁移、发布与回滚使用 Operations。
- 普通页面和原型使用 Page；客户源文件、纸张版式或 PDF/打印保真是主目标时使用 Print。
- seed / fixture / dry-run / cleanup、模拟场景覆盖、甲方资料脱敏映射和 `reuse / reverify / reseed` 判断使用 Seed；验收目录、readiness、浏览器/PDF、人工结论和签收编排使用 Manual Acceptance。
- Manual Acceptance 只编排验收与证据；目标访问、migration、release、rollback 的真实执行仍由 Operations 负责。
- 提示词整理使用全局显式 `$prompt-governance`。存在待提交 / 需交接改动时按 `AGENTS.md` 留一份被动 `Git handoff record`。已获 commit、push 或 Git 锁修复授权时，使用全局 `$git-closeout-coordination` 的对应流程；本地提交仍统一走[项目提交入口](../../scripts/README.md#git-commit-entry)。
- 已授权本地提交遇到实际冲突时，由当前会话按 [Git Conflict Coordination](plush-git-conflict-coordination/SKILL.md) 核清归属，使用项目精确提交入口，保留暂缓批次。
- 项目 skill 不重复高内聚、低耦合等通用常识，只保留项目真源、判断流程、命令和验收。
- 修改 Skill 时核对 `agents/openai.yaml` 仍准确；仅在适用范围、入口或元数据变化时修改相关 README / metadata / 引用。验证入口与覆盖见下文；只有命中项目过程记录条件时才更新 `progress.md`。

## 宿主与依赖 / Host Capabilities

执行前按当前会话发现的 Skill 与实际工具核对依赖。磁盘源文件、配置接入或另一宿主曾执行过，都不能证明当前会话具备同样能力；已知 canonical 源可读但未被发现时，说明后按需读取并遵循其流程。缺少工具时保留受影响现场，只暂停依赖动作，继续独立的已授权工作。

用户级 Skill 的接入、重载与跨机器同步遵循全局规则，不进入产品仓配置。

<a id="skill-validation"></a>

## 维护与验证 / Skill Validation

项目 Skill 的执行指引与结构检查使用同一批 `SKILL.md`。在[工程规范](/__dev/project-skills)查当前图、步骤及原文。

<a id="skill-execution-guides"></a>

### 执行指引来源与维护

在各 `SKILL.md` 的「执行流程 / Execution Guide」二级章节按实际机制分专题。三级标题用「中文专题 / stable-topic-key」，后接短范围说明和一张显式方向的 Mermaid 流程图。首个节点声明是专题入口。每个节点独立声明，对应带 ID 和原文章节链接的说明，包含前置条件、具体操作、完成标准和失败处理。普通步骤使用 `step["步骤"]`，判断可使用 `decision{"条件？"}`，确定要暂停后续动作的停点使用 `stop(["停止"])` 且无后续连线。计划成功交付可作为普通终点。

条件会改变后续动作、授权或是否结束时，在独立的 `来源 -->|条件| 去处` 连线上写清判断；无条件的线性操作使用 `来源 --> 去处`。结果仍有缺口时指向适用的补证动作或停止节点。沿用已有专题 ID、步骤 ID 和原文锚点；改变入口时核对工作台深链接。每个专题最多 12 个节点、18 条连线。

打开工作台核对条件分支、停止或回接、四项说明、来源跳转及刷新恢复。流程状态给出节点可达性、连线和原文依据的实查结果；仓库 validator 继续检查文档和链接。执行结论使用实际回执。

### 结构检查

仓库根目录运行 `node scripts/qa/skill-health.mjs`。这是项目 validator，仅使用现有 Node 与仓库代码，不依赖 Python、PyYAML、客户私有仓库或运行服务。`affected` 对 Markdown 与项目 Skill 变更选择同一入口，也核对被引用文档的章节变化。

检查当前项目支持的平面字符串 YAML：frontmatter 的 `name / description` 与 `openai.yaml` 的 `interface` 字段；同时核对目录名、metadata、README 索引、Skill 指令与 references 的本地文件/章节链接、项目 Skill 名称引用及未完成 TODO 占位。代码块中的示例不作为指令占位；`assets` 中的输出模板不扫描正文，指令指向模板的链接仍须有效。此检查不验证宿主工具或全局 Skill 是否可执行。

```bash
node scripts/qa/skill-health.mjs
GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --check -- .agents/skills scripts/qa/skill-health.mjs scripts/qa/skill-health.test.mjs
```

修改 validator 或共享链接工具时，再运行 `node --test scripts/qa/skill-health.test.mjs scripts/qa/docs-inventory.test.mjs` 验证正反例和共享链接合同。项目检查不替代跨项目 Skill 的 canonical validator，也不证明模型行为或目标环境已通过。

## 行为走查 / Behavior Checks

触发条件、授权或执行分支变化时，用相关请求走查当前 Skill 与实际真源，说明选择的入口、允许动作、必要证据及停止条件。只执行请求所需且已授权的动作；计划判断与实际运行分开记录，不用关键词匹配测试代替行为走查。

| 代表请求 | 主入口 | 需要核对的行为 |
| --- | --- | --- |
| “评估采购页布局，先别改。” | Page | 只读核对页面真源并给结论；无浏览器证据时说明范围，不写实现。 |
| “只调整页面间距，做好必要验证。” | Page / Test | 选择受影响页面与状态，复用现有数据；不触发整批重造。 |
| “库存余额按数量跨页排序。” | Page / Domain | 查真实查询和可比较的业务口径；排序在分页前执行，用两页数据核对结果和恢复默认。 |
| “用 Chat 协作 Skill 修复本地接口，验收到通过。” | Domain / Test | Codex 修复并在本地验收。明确交办网页 Chat 验收时才在本地验证后集中送验。 |
| “给数量校验单测补空值 fixture。” | Seed / Test | 复用所属测试/helper，验证空值、隔离和清理；不要求人工验收批次回执。 |
| “继续已授权的共享组件修改，完成必要浏览器验证。” | Page / Test | 沿用同一目标授权，按真实影响选择验证；只在显著超出范围或预算时询问。 |
| “只验证共享文件里本轮已核清的改动。” | Test | 按文件和依赖选测；需要证明可独立交付时隔离精确候选，不引用混合工作区的绿色结果。 |
| “根据已有发布回执判断缺口，不连接目标。” | Capability Evidence Audit | 读取已有证据，保留目标未核验结论；不访问生产或取得运行凭据。 |
| “调整数量精度并生成迁移，暂不 apply。” | Domain / Test | 分别做工作区迁移检查和登记开发库只读审计；按项目门禁生成、核对 seed / fixture 并在隔离库验证现库升级，不执行目标库 apply。 |
| “升级计划未绑定基础服务差异，或确认后差异变了。” | Operations | 入口未支持时报告阻断；入口支持但本次范围缺失或变化时，停止目标写入，核实后重新准备并确认。 |
| “打印窗口带入草稿，但浏览器存储暂不可读。” | Print | 核对传入稿的范围和保存提示；恢复时先检查原位置，不覆盖未知或损坏的草稿。 |
| “订单按钮以后增多时仍要清楚好用。” | Page | 评估业务分组、优先级、宽度与交互恢复，选择受影响的增长场景；不自动新增功能区或后台压测。 |
| “评估历史数据增长后的查询和导出，先别改。” | Domain / Test | 区分总量、处理范围、负载和环境，核对现有主路径并提出有依据的验证方案；不改库、不启动压测、不承诺未实测容量。 |
| “只改一个按钮文案。” | Page | 沿用现有布局与容量边界，完成相关核对；不额外引入规模分析、造数或压测。 |
| “只修复 `index.lock`，不要提交。” | 全局 Git 收口 | 按原生锁核验流程保全已证实的陈旧锁；活动或未知归属时保留现场。不暂存或提交。 |
| “提交本次修复，同文件有已结束会话的改动。” | Git Conflict Coordination | 仅读取已有交接并核对当前差异。独立且已授权的片段验证后提交，归属未清或明确暂缓的片段保留，不唤醒原会话。 |
| “另一会话还在改同一文件，我要提交已经完成的修复。” | Git Conflict Coordination | 当前会话核对具体片段，能分开就独立验证并精确提交，仍在写入的重叠部分留在原处，不打断对方。 |
| “审查 DEV 工作台局部布局修改。” | Code Review / Test | 按正式测试策略核对浅色桌面 smoke、受影响交互与溢出；截图按失败诊断或人工视觉评审需要选择，不追加全站主题、移动端或通用键盘矩阵。 |

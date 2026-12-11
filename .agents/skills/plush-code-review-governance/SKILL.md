---
name: plush-code-review-governance
description: 项目代码审查治理（plush-toy-erp）。Use when reviewing plush diffs, commits, pull requests, or working-tree changes for correctness, project boundaries, regressions, and missing validation.
---

# Plush 代码审查治理 Code Review Governance

从当前任务的 checkout / Worktree 内用 `git rev-parse --show-toplevel` 核对仓库根；下文命令以该根目录为工作目录，仓库内文件引用也相对它解析。

用这个 skill 审查 `plush-toy-erp` 的代码和正式文档改动。默认只审查，不改代码。

<a id="review-scope"></a>

## 范围解析 Scope

<!-- dev-docs:overview -->

| 审查情境 | 核对范围 |
| --- | --- |
| 已指定 commit、branch、文件、目录或 PR | 按指定对象审查。 |
| 独立审查且无指定范围 | 只读盘点 status 和 diff，再按当前请求与已核对交接确认归属。 |
| 当前会话完成实现后自审 | 查本轮相关改动。工作区有多项任务时，按最近请求与实际差异收窄。 |

将结论绑定仓库代码、正式文档、测试与当前 diff，并核清各自的文件和改动片段。

## Truth Routing / 按范围读取

独立审查且范围不明时做只读概览。已指定固定提交、路径或 PR 时直接看对应差异和必要依赖，工作区自审才按实际需要核对 index 与工作区两层差异。

```bash
GIT_OPTIONAL_LOCKS=0 git status --short --untracked-files=all
GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --stat
```

再只读触达范围需要的真源：

- 范围、目录职责或当前入口不清时，读 `README.md` 与 `docs/当前真源与交接顺序.md`。
- 测试策略或证据边界受影响时读 `docs/engineering/testing/自动化测试策略.md`；QA / 脚本合同受影响时读 `scripts/README.md` 与对应脚本说明。
- 前端任务直达相关页面/组件/测试，入口或设计系统合同不清时才读 `web/README.md`。
- 服务端、schema、事实层任务读相关 `biz / data / service / schema / migration` 和测试，职责或运行入口不清时才读 `server/README.md`。
- 文档或页面设计相关改动需要同时按项目 docs/page governance skill 的规则审查，但本 skill 不要求它们必须一起触发。

<a id="review-risks"></a>

## 高风险检查 Risk Checklist

重点审这些问题：

- Workflow / Fact 边界：`WorkflowUsecase` 不能直接写库存、出货、财务、应收、应付、发票或收付款事实；task done 不等于 fact posted。
- 事实真源：不要新增与现有 `units / materials / products / warehouses / inventory_txns / purchase_receipts / quality_inspections / RBAC` 等语义重复的表、字段或配置。
- RBAC / API：前端隐藏菜单不是安全边界；后端权限、角色、`owner_role_key`、`assignee_id`、`task_status_key` 要闭环。
- 字段残值和缺值：涉及默认带值、保存映射、来源切换、清空来源、列表、详情、打印、导出、搜索时，检查旧值残留和真源缺失回补。
- 前端事实边界：前端不能本地补造后端事实、长期承担业务一致性，或把 workflow payload 当事实真源。
- 删除 / 回收站：业务对象没有后端 usecase、RBAC、审计和引用检查时，不应出现通用删除/回收站主路径。
- 页面设计：业务页面不要露裸数据库 ID；按钮、字段、筛选、状态、空态和快捷入口必须有真实业务意义和可验证结果。
- 用户可见字段：业务前端不要展示 `idempotency_key`、幂等键、内部主键、内部引用、trace / request / raw ID 等工程实现字段；需要防重、追溯或关联时，由系统隐藏携带并展示可读业务编号、来源单据、状态或“已关联”反馈。
- 客户差异：`yoyoosun` 可以是种子客户样本，不能硬编码进通用产品核心 usecase。
- 部署与 migration：schema 变更必须走 Ent + Atlas；发布不能假设低配服务器可构建。
- 错误码：新增/修改错误码必须保持服务端真源、前端生成码表、消费层和测试同步。
- 文档漂移：代码能力层级、菜单、API、部署、产品状态、真源变了，要检查相关 README、当前真源、产品/架构文档和 `progress.md`。

<a id="review-gates"></a>

## 项目审查门禁 Project Review Gates

- 复用优先：新增 helper、组件、schema、migration、API、RBAC 权限、Workflow 规则、客户配置、QA 脚本或部署步骤时，检查现有能力是否可以承接；如果新增复杂度没有清晰收益，应作为风险指出。
- 主路径优先：警惕为通过当前页面或当前测试而加入局部 fallback、重复派生、页面私有真源、宽松校验、隐藏兼容分支或后处理补丁。
- 范围克制：按当前目标判断各层必要性；必要的 schema、API、UI、文档和测试可组成同一闭环，不因层数多就要求拆任务或中间审批，任务外扩展才指出。
- 可回归：功能、页面、文档或部署变化必须能说明验证层级；“测试通过”不能替代业务真源、权限、旧数据、浏览器状态、migration 和文档同步检查。
- 失败语义：缺字段、数据损坏或读取失败不能显示为无记录。写入或清理只完成一部分、超时或结果未知时，按原合同读回状态并核对重试幂等；未证实完成时保留待处理标记。
- 视觉证据：按[正式页面验证边界](../../../docs/engineering/testing/自动化测试策略.md#页面覆盖率与试用账号)和实际影响核对真实浏览器回归、相关 DOM / box metrics 及目标交互断言。DEV 工作台沿用浅色桌面 smoke，检查受影响渲染、关键交互和页面级横向溢出；不追加暗色、移动端、通用键盘流程或每次成功截图门禁。业务岗位移动端、打印/PDF 及真实自定义交互继续按各自合同验证。
- 截图证据充足性：因失败诊断、人工视觉评审或模板保真需要截图时，选择 exact changed / problem state、修复后及相关边界，结合目标行/单元格/按钮/焦点和 overflow / clipping / adjacent layout 核对；不以固定数量代替证明，也不要求无关状态留图。
- 噪点判断：抗锯齿、字体渲染、截图压缩或 1px 内 subpixel 差异通常是 rendering noise；真实遮挡、溢出、误高亮、错误焦点、PDF 缺字或业务误导是 product defect，不能用“截图噪点”带过。
- 可读可维护：代码和文档应简洁直接，命名和结构符合项目现有风格；明显难懂、重复、硬编码客户特例或让后续 AI 容易误判的实现，即使短期可运行，也应列为质量风险。

质量问题不等于一律阻断。若改动很小、属于 docs/skill-only 或低风险局部修正，review 应按影响面控制验证深度；但必须明确为什么当前复杂度和验证范围是恰当的。

## 验证建议 Validation

- 先看已有测试是否覆盖改动的 happy path、非法状态、权限、幂等、事务失败、旧数据或页面状态。
- 前端样式/布局默认至少要求目标页面浏览器级回归；共享组件或全局样式按影响面升级。
- 文档/Skill-only 改动检查 scoped diff 格式与相关引用；触达项目 Skills 时按[维护与验证](../README.md#skill-validation)运行项目 validator。
- 不要为 docs-only 或 skill-only 改动机械运行迁移、全量 UI 回归或重型服务端测试，除非 touched path 需要。

<a id="review-output"></a>

## 输出要求 Output

按 code review 姿态输出：

1. Findings first，按严重度排序，带文件行号、影响和建议。
2. 无问题时明确写“未发现阻塞问题”。
3. 写清审查范围、已读真源、已跑或未跑的验证。
4. 只列与本次改动相关的剩余盲区，不机械枚举未触达的测试或环境。
5. 默认不附长篇改动总结，除非用户要求。

## 执行流程 / Execution Guide

### 范围与风险检查 / inspect

默认只审查当前指定改动；按触达面检查真实消费者、领域边界和必要文档。

```mermaid
flowchart LR
  scope["确定候选"]
  truth["查明真源"]
  risk["检查边界"]
  consumer["核对<br/>消费者"]

  scope --> truth
  truth --> risk
  risk --> consumer
  consumer -->|发现合同冲突| truth
```

- `scope` [确定候选](#review-scope)
  - 前置条件：用户已指定审查对象，或本会话实现范围可核对。
  - 具体操作：读取指定提交、文件或精确 diff；独立审查先只读盘点，按当前请求与交接划定候选。
  - 完成标准：候选基线、路径和其他改动分开，审查不产生修改或提交授权。
  - 失败处理：归属不清时缩小到可证实范围；不把全部脏文件当成同一任务。
- `truth` [查明真源](#review-scope)
  - 前置条件：候选范围和基线明确。
  - 具体操作：沿调用方、数据来源、正式合同和测试确认行为；服务端看 biz/data/service，页面看实际组件与消费者。
  - 完成标准：每个重要行为能指向责任模块和真实调用入口。
  - 失败处理：发现仅被测试引用的字段或抽象时继续查动态调用与公开合同，证实失效后提出清理建议。
- `risk` [检查边界](#review-risks)
  - 前置条件：已掌握受影响主路径。
  - 具体操作：检查权限、状态、事务、幂等、字段清空与回补、Workflow/Fact、删除语义、客户差异和错误码；只展开实际触达项。
  - 完成标准：正常与失败路径的风险、影响对象及触发条件清楚。
  - 失败处理：不靠新增 fallback、放宽条件或页面补事实掩盖缺陷；证据不够时记录待核验而非断言漏洞。
- `consumer` [核对消费者](#review-gates)
  - 前置条件：改动影响页面、文档、生成物或交付合同。
  - 具体操作：核对真实页面与共享样板、接口生成物、README 和正式设计是否同步；视觉问题结合浏览器和盒模型判断。
  - 完成标准：没有遗漏必需消费者，也没有把渲染噪点当产品缺陷。
  - 失败处理：缺少运行或纸面证据时明确盲区，转入“验证与结论”选择必要检查。

### 验证与结论 / verify

用最小充分验证支撑审查结论；修复只在同时获得实施授权时执行。

```mermaid
flowchart LR
  plan["选择验证"]
  run["读取结果"]
  findings["核实问题"]
  report["提交审查<br/>结论"]

  plan --> run
  run --> findings
  findings -->|结论成形或有未验证项| report
  findings -->|有必要且能安全补证| plan
```

- `plan` [选择验证](#review-gates)
  - 前置条件：已识别改动与高风险路径。
  - 具体操作：检查已有同名测试和浏览器证据，按影响选择静态、领域、接口、页面、迁移或恢复检查。
  - 完成标准：验证能覆盖具体风险，范围与资源预算相称。
  - 失败处理：目标环境不可用时保留未验证；不机械升级到全量 QA。
- `run` [读取结果](#review-gates)
  - 前置条件：检查可执行且在已有授权内。
  - 具体操作：运行选定检查并读取完整摘要，核对执行数、失败、跳过、版本和环境；复现时使用受控数据。
  - 完成标准：证据可绑定候选，缺失和失败没有被写成通过。
  - 失败处理：测试异常先定位环境或断言问题，不放宽测试；如需修改候选以修复发现，保留审查结论和具体建议，实施沿本轮已有授权办理。
- `findings` [核实问题](#review-output)
  - 前置条件：代码路径与验证结果已收集。
  - 具体操作：对每个候选问题核对可达触发、实际影响、位置与修复建议，按风险排序并删除无证据猜测。
  - 完成标准：每条发现可复查，严重度与实际影响相符。
  - 失败处理：存在反证时修正或撤回发现，不能因为测试红色直接认定本轮代码有错。
- `report` [提交审查结论](#review-output)
  - 前置条件：问题与盲区已核实。
  - 具体操作：先列发现；无阻塞时明确说明，并给审查范围、实际验证和相关未覆盖项。
  - 完成标准：结论清楚，既不替代发布验收，也不暗示已经修复。
  - 失败处理：发现新差异或版本漂移时只复查相关路径，更新结论后再交付。

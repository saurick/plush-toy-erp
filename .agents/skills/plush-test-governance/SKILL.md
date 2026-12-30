---
name: plush-test-governance
description: 按改动选择最小充分验证（plush-toy-erp）。用于选测、Node 门禁、浏览器、数据库、迁移、CI 与缓存，判断证据缺口。
---

<a id="plush-test-governance"></a>

# 项目测试治理 / Plush Test Governance

**按风险选择充分的验证。** 从能暴露偏差的反例入手。优先复用同版、同范围、同状态的有效证据，项目正式门禁照常执行。

<!-- dev-docs:overview -->

| 验证目标 | 核验依据 | 验证边界 |
| --- | --- | --- |
| 页面办理闭环 | 浏览器操作、异常和恢复 | 组件通过还缺真实入口 |
| 写入正确性 | 事务、读回与重试 | 接口成功还缺事实对账 |
| 存量升级 | 现库备份隔离升级 | 空库通过还缺历史数据 |
| 版本交付条件 | 同一提交的 CI、制品和目标回执 | 本机通过还缺目标与签收证据 |

## 真源路由 / Truth Routing

按[自动化测试策略](../../../docs/engineering/testing/自动化测试策略.md)定覆盖。入口或适用范围不明再查[QA 入口](../../../scripts/qa/README.md)、脚本帮助和实现。`T0-T8` 仅作控制台追踪键，历史报告按原版本解读。

<a id="qa-flow-sync"></a>

## QA / Hook 图文同步

| 变化 | 同轮核对 |
| --- | --- |
| QA、Hook、full、strict 或 CI 的顺序、条件、并行与恢复 | 按[门禁图文同步](../../../scripts/qa/README.md#quality-gate-guide-sync)更新流程、节点、索引及指引。查 Mermaid、行为和受影响浏览器路径 |
| 增删用例、改名或改组 | 更新目录和发现器，清掉失效入口。仅改数据或断言且流程未变时保留原图 |
| CI 分片、依赖、缓存或并发 | 按[CI 变更与提速](../../../scripts/qa/README.md#ci-变更与提速--ci-change-safety)核对覆盖、隔离和同口径实测收益 |

图示、Hook 启用和执行结果分别取证。语义以执行代码为准，不为画图复制实现。

<a id="test-node-gate"></a>

## Node 测试运行保护 / Node Test Safety

在仓库根执行定向测试，读取完整摘要。整组使用 `pnpm --dir web test` 或 `run-node-tests.mjs`。

```bash
node scripts/qa/run-test-gate.mjs --kind node --label focused -- node --test --test-reporter=tap <测试路径>
```

- [原生保护](../../../scripts/qa/native/README.md)与[资源上限](../../../scripts/qa/README.md#node-test-resource-limits)共用预算。macOS 源码与安装版不一致时停止依赖测试并协调维护。冻结副本同步 C、Bootstrap 和通用保护器。改保护先隔离验证，再按授权安装读回。
- DOM 仅断言文本、属性、数量、存在性或身份比较结果。禁止深比较或整对象输出 DOM、Window、React Fiber。故障注入限受限隔离子进程。超限、超时或失败先查因，保留失败，禁止删例、放宽或原样重跑。

<a id="test-workflow"></a>

## 工作流

<!-- dev-docs:steps -->

1. **定范围** 在仓库根按全局只读 Git 规则核对本轮差异、依赖、版本及外部改动。已有记录先核适用性。证据冲突、失效或覆盖不足时，按影响补查依赖并复验。
2. **读计划** `bash scripts/qa/affected.sh --plan` 后按需 `--run`。重复 `--file <仓库相对路径>` 只限定选测，证明独立交付用基线加精确候选的隔离副本。
3. **补缺口** 按风险选同名测试、生成、浏览器、PDF 或迁移检查。缺条件标明受阻，修复后复验受影响项。

共享配置、真实数据写入、Git 和发布分别授权。全量、strict、Full Acceptance 或超预算按 AGENTS 先核对范围、开销和停止条件，禁止静默升级。提交、推送、同 SHA 的 CI 与镜像审查按 QA 正式入口。

<a id="test-risk-boundaries"></a>

## 风险边界

| 触达面 | 反例和对账 |
| --- | --- |
| 文档与 Skill | 锚点、真实消费者，执行图的分支、回接和终点 |
| [面向人的信息](../../../docs/design/可视化表达规范.md#information-audience) | 同一案例先从默认画面或报告判断，再查明细，独立按标识核对原证。覆盖改名、零与缺失、失败与未完成、换批和返回。核对脱敏、错误分类、计数与退出码。 |
| [业务建模](../../../docs/architecture/各类流程建模边界评审.md#modeling-responsibilities) | 用领域边界用例核对输出、流程分支、状态守卫与不变事实。唯一命中表遍历声明的有限取值，查漏项、重叠、冲突和无法单独命中的行。查依赖缺失或回环、越权、返回恢复及只读边界 |
| Workflow / ProcessRuntime | 状态、原因、版本、幂等、责任人、终态。任务完成不代写 Fact |
| 来源单与事实 | 非法状态、重复提交、回滚、取消或冲正，核对余额与流水 |
| API / RBAC | 未登录、停用、越权、角色与超级管理员。核对后端权限 |
| 页面与样式 | 默认、交互、恢复、相邻布局、长值和异常数据 |
| 数据准备和配置 | 模拟与真实隔离、演练、批次、读回、失败停止和清理 |

数据库改动按[迁移规则](../../../AGENTS.md#部署迁移与收口)核对生成、零漂移与 seed / fixture。`make migrate_check` 查离线合同，`make migrate_audit` 只读审计登记库。存量转换用现库备份隔离升级，实际 apply 另报。

<a id="growth-capacity-validation"></a>

## 增长与容量验证 / Growth and Capacity Validation

长列表、矩阵与报告用[首屏测量](../../../web/scripts/README.md#first-screen-checks)覆盖真实增长、阻断和窄屏，不以 DOM 存在或自动滚动后的可见性代替首屏。反例包括祖先裁剪、覆盖层、缺少同级入口和切换来源残留。

页面增长测实际交互。查询、导出、批量或并发风险按[压力测试](../../../scripts/qa/README.md#核心业务压力测试--pressure)与[控制台入口](../../../docs/engineering/研发效能工作台设计.md#pressure-workbench)选档。固定版本、环境与负载，分清总量、单次范围和并发。对照延迟、吞吐、错误、资源、业务对账与恢复清理。仅报告实测范围和阈值，列出外推缺口。

<a id="test-output"></a>

## 输出

<!-- dev-docs:paths -->

- **单项结果** 先给结论、实际执行数与证据入口。零执行、缺摘要、意外跳过均不得报通过。
- **多项覆盖** 按风险并排显示环境、版本、通过／失败／跳过和未验证项。计划、已执行、受阻、不适用分开，命令与日志就近可查。
- **失败定位** 列出首个偏差、并列阻塞、影响与复验入口。先后决定结果时画[用例时序](../../../docs/design/可视化表达规范.md#test-case-sequence)，耗时比较按同一批次画等待与并行，并行耗时不可相加当作总时长。

## 执行流程 / Execution Guide

### 影响面与选测 / select

从最怕漏掉的错误选检查。必要验证直接做，显著扩域先说明与确认。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  scope["核对<br/>范围"]
  risk["判断<br/>风险"]
  plan["读取<br/>计划"]
  environment["执行<br/>条件"]
  ready["交付计划<br/>或转执行"]
  blocked(["记录<br/>缺口"])

  scope --> risk
  risk --> plan
  plan --> environment
  environment -->|发现新风险| risk
  environment -->|仅需计划| ready
  environment -->|有可执行检查| ready
  environment -->|需执行但均受阻| blocked
```

- `scope` [核对本轮范围](#test-workflow)
  - 前置条件：有待验证的目标、改动或问题。
  - 具体操作：只读核对版本、差异、文件归属和依赖。
  - 完成标准：能定位候选、环境和待证行为。
  - 失败处理：独立证据不足时用基线加候选的隔离副本。
- `risk` [映射验证层级](#test-risk-boundaries)
  - 前置条件：已知业务、接口、页面、数据库或交付影响。
  - 具体操作：按出错后果选验证，列出最可能漏掉的权限、状态、异常或恢复反例。
  - 完成标准：每项风险有对应证据或缺口。
  - 失败处理：不能用静态、空库或模拟结果替代运行、存量、发布和客户证据。
- `plan` [读取定向计划](#test-workflow)
  - 前置条件：已核对范围和依赖。
  - 具体操作：按本轮路径读 affected 计划，补遗漏的专项。
  - 完成标准：每项高风险都有检查或明确缺口。
  - 失败处理：超预算先说明范围、开销与停止条件。
- `environment` [核对执行条件](#test-workflow)
  - 前置条件：计划和授权范围已定。
  - 具体操作：分开核对环境、账号、数据、工具和资源保护。
  - 完成标准：已区分可执行项与受阻项。
  - 失败处理：不替换证据环境，不伪造结果。

- `ready` [交付计划或转入执行](#test-workflow)
  - 前置条件：已选定检查。
  - 具体操作：只需计划即交付，需要执行则进入「执行与结果判断」。
  - 完成标准：能区分计划、执行结果和待补条件。
  - 失败处理：新增风险时重新选测。
- `blocked` [记录验证缺口](#test-output)
  - 前置条件：必需检查均无法运行。
  - 具体操作：列出缺少的环境、资源或授权，以及恢复条件。
  - 完成标准：报告标明未执行，计划不作回执。
  - 失败处理：仍无法核验时保留未验证状态。

### 执行与结果判断 / run

多项结果按风险对照。失败标首个偏差和复验条件，未测项单列。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  run["执行<br/>检查"]
  summary{"核对<br/>摘要"}
  repair["定位<br/>并复验"]
  report["报告<br/>结果"]

  run --> summary
  summary -->|通过且充分| report
  summary -->|可修复或补验| repair
  summary -->|缺条件或证据| report
  repair -->|已修复或可补验| run
  repair -->|仍有阻断| report
```

- `run` [执行所选检查](#test-node-gate)
  - 前置条件：具备运行条件，资源保护与源码一致。
  - 具体操作：Node 定向测试使用 `node scripts/qa/run-test-gate.mjs --kind node --label focused -- node --test --test-reporter=tap <测试路径>`；其他检查走已有正式入口。
  - 完成标准：有完整执行摘要，资源、超时与清理有界。
  - 失败处理：保护器版本不符、超限或超时即保留失败、停依赖检查，禁裸跑绕过。
- `summary` [核对结果摘要](#test-output)
  - 前置条件：检查结束或明确失败。
  - 具体操作：对照退出码、执行数、通过、失败、跳过和日志，核实版本与覆盖。
  - 完成标准：执行数非零、无意外跳过，分列通过、失败与未验。
  - 失败处理：缺 summary、零测试或意外 skip 不算通过，先查范围、运行器和环境。
- `repair` [定位并复验](#test-workflow)
  - 前置条件：失败或漏测且本轮可处理。
  - 具体操作：从代码、测试、环境、数据找根因。修复后只复验受影响项。
  - 完成标准：原场景有结论，未通过项仍保留。
  - 失败处理：禁止放宽断言、删例、整对象输出日志或无依据重跑。
- `report` [报告证据边界](#test-output)
  - 前置条件：已核清覆盖或查明取证障碍。
  - 具体操作：单项短答，多项按风险对照实际命令、环境、通过、失败、跳过和未验处。时序问题标出首个偏差。
  - 完成标准：结论限于实测，列出盲区和最小下一步。
  - 失败处理：缺证报 blocked 或 missing，其他层通过不能代替。

### 增长与容量验证 / growth

仅在功能、数据规模、查询、导出、并发或资源路径受影响时执行本专题。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  assumption["容量<br/>假设"]
  recipe["选取<br/>场景"]
  measure["执行<br/>并核对"]
  result["限定<br/>结论"]

  assumption --> recipe
  recipe --> measure
  measure -->|完成或受阻| result
  measure -->|配方缺口| recipe
```

- `assumption` [确定容量假设](#growth-capacity-validation)
  - 前置条件：涉及增长敏感路径或用户要求测容量。
  - 具体操作：列出总量、单次范围、批次、并发、热点、目标延迟和部署资源，区分已知依据和未知量。
  - 完成标准：能解释负载和通过标准，不承诺未测规模。
  - 失败处理：规模未知列假设与最小验证方案，不直接加缓存、队列或分库。
- `recipe` [选择受控配方](#growth-capacity-validation)
  - 前置条件：已确定风险和资源预算。
  - 具体操作：复用现有压力测试和浏览器增长场景，选择必要档位、数据与负载，固定源码、环境、隔离和清理方案。
  - 完成标准：配方覆盖目标链路，含正常、失败恢复和业务对账检查点。
  - 失败处理：配方不足说明缺口。超预算或涉及共享写入先核授权。
- `measure` [执行并核对](#growth-capacity-validation)
  - 前置条件：配方、环境、数据和停止条件就绪。
  - 具体操作：读取实际延迟、吞吐、错误、资源占用及数量/事实对账，同时验证取消、恢复与清理，保存同版本报告。
  - 完成标准：性能与正确性都有真实样本，负载与环境可比较。
  - 失败处理：资源、错误率或对账触发停止条件即停并留证，禁只挑成功样本报容量。
- `result` [限定容量结论](#growth-capacity-validation)
  - 前置条件：完整报告和清理结果可查。
  - 具体操作：说明源码、数据、负载、环境、阈值与边界，记录未覆盖规模和需要升级的条件。
  - 完成标准：结论限于实测，短档不外推生产或长期稳定性。
  - 失败处理：样本不足、环境不可比或清理未完成时保留缺口，不给无依据容量数字。

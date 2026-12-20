---
name: plush-seed-import-governance
description: 数据准备、模拟场景与导入（plush-toy-erp）；验收目录、检查与签收编排使用验收治理。Use for modular seed/fixtures/demo data, customer-source-to-synthetic mapping, incremental reuse, import dry-runs, batch identity, cleanup and customer-data boundaries.
---

# Plush Seed / 导入治理 Seed Import Governance

**先找能复用的数据，再决定重验或重造。** 单模块直接用所属 fixture、helper 或 runner。整批才按下表判断。

<!-- dev-docs:overview -->

| 整批变化 | 动作 | 核对结果 |
| --- | --- | --- |
| 仅 UI、文案、性能或发布 SHA 改变 | 复用 `reuse` | 实时查 target、core 和 readiness |
| 仅验证合同改变 | 同批重验 `reverify` | 相关合同、就绪和浏览器结果 |
| 数据合同或造数逻辑改变 | 定向刷新 `reseed` | 直接变化模块与登记依赖。局部范围无法证明时扩大到完整业务阶段 |

<a id="seed-sources"></a>

## Truth Routing / 真源路由

<!-- dev-docs:paths -->

- **独立样例** 查模块文档、构造入口和测试。纯内存不读凭据，不造批次版本或回执。
- **登记整批** 按[完整覆盖](references/full-dataset-coverage.md)读取业务链与验证摘要、阶段登记、指纹、依赖和上一批回执。当前数量以 runner 与合同为准。
- **客户来源** 按[脱敏模拟](references/customer-source-to-synthetic.md)区分原始观察、推测、设计与确认。原件在受控存储。

<a id="seed-rules"></a>

## 项目规则 Project Rules

试用只用 seed、fixture 或手工模拟。当前无可执行的 yoyoosun 真实导入。模拟不能证明客户确认、真实导入、出货、库存或财务事实。

仅通过受控 Go repository、usecase、API 或登记 runner 写入。禁止 SQL、浏览器脚本和复制数据行补场景。不得污染核心、权限或长期结构。

整批入口、helper、常量或合同变化同步阶段逻辑指纹、依赖图和回归。独立 fixture 仅在共享构造被整批消费时追查阶段影响。跨页账号、任务、附件、来源驱动事实、就绪、浏览器与签收编排用 `$plush-manual-acceptance-governance`。

<a id="seed-workflow"></a>

## 工作流 Workflow

<!-- dev-docs:steps -->

1. **确认范围** 定用途、来源、可写对象和恢复边界。访问环境前核对目标库、迁移、批次标识与清理路径。
2. **预演** 复用正式 runner 和稳定前缀。导入、清理及共享写入先 dry-run 或 plan。按上表区分直接变化和受影响依赖。
3. **同批读回** 经授权写入后，从 API、页面、查询或测试核对关系、数量、状态、权限、图片和隔离。查异常恢复、纠正与清理。

整批回执保留复用判断、`reusedStages`、`logicChangedStages`、`dependencyRefreshedStages` 与 `refreshedStages`。

## 输出 Output

小样例只报构造、验证、清理和盲区。整批按模块列“变化、动作、读回、退出”。跨模块画依赖传播，区分直接刷新和连带刷新。附适用的目标、来源、profile、dataVersion、run id、写入影响及恢复路径。

## 执行流程 / Execution Guide

### 单测与模块数据 / module

普通 fixture 和单模块 seed 走所属测试与 runner，不自动升级为整批验收准备。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  scope["明确<br/>用途"]
  reuse["选择<br/>入口"]
  build["构造与<br/>验证"]
  cleanup["隔离与<br/>清理"]

  scope --> reuse
  reuse --> build
  build -->|场景验证完成或需退出| cleanup
  build -->|构造缺陷| reuse
```

- `scope` [定义数据用途](#seed-workflow)
  - 前置条件：本轮只涉及普通 fixture 或单模块 seed。整批、导入及独立清理走各自专题。
  - 具体操作：确定用途、对象、正常与边界场景、允许写入和退出路径；纯内存 fixture 不要求运行环境凭据。
  - 完成标准：数据范围与验证目的明确，模拟与真实数据区分。
  - 失败处理：需要人工验收目录或目标试用时转对应治理，不把数据准备当验收或发布完成。
- `reuse` [定位既有构造入口](#seed-rules)
  - 前置条件：场景与所属模块明确。
  - 具体操作：复用现有测试 helper、Go repository/usecase/API 或登记 runner，检查正式命名、图片、关系与状态合同。
  - 完成标准：构造逻辑有唯一归属，未旁路写业务表或污染 RBAC/schema。
  - 失败处理：缺正式入口时先核对系统能力；不通过临时 SQL、浏览器脚本或复制表行补场景。
- `build` [构造并测试场景](#seed-workflow)
  - 前置条件：允许范围和隔离机制就绪。
  - 具体操作：构造本模块需要的正常、异常、纠正、缺值与图片样例，运行对应测试并核对关系、数量、权限和幂等。
  - 完成标准：样例能证明本次目标，结果是虚构模拟且可定位、可复跑。
  - 失败处理：失败时修所属构造或业务规则；不把不支持能力伪装成已支持。
- `cleanup` [核对隔离与清理](#seed-workflow)
  - 前置条件：构造与检查已有结果。
  - 具体操作：按所属测试/runner 清理本轮临时数据，确认没有残留写入其他批次，报告实际测试与盲区。
  - 完成标准：隔离与回收完成；未清内容和正式事实边界明确。
  - 失败处理：实际环境或批次身份不明时停止清理，保留证据，不扩大为全库重置。

### 整批复用与刷新 / batch

登记整批模拟数据按当前摘要、指纹和依赖判断 reuse、reverify 或 reseed。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  identity["批次<br/>身份"]
  decision{"变更<br/>范围"}
  reuse["复用<br/>批次"]
  reverify["同批<br/>重验"]
  plan["审查<br/>计划"]
  run["定向<br/>刷新"]
  planout["交付<br/>计划"]
  blocked(["记录<br/>阻断"])
  receipt["核对<br/>回收"]

  identity --> decision
  decision -->|数据和验证合同均未变化| reuse
  decision -->|只有验证合同变化| reverify
  decision -->|数据合同或造数逻辑变化| plan
  decision -->|身份或影响未核清| blocked
  reuse --> receipt
  reverify --> receipt
  plan -->|范围明确且写入已授权| run
  plan -->|只需计划且范围已核清| planout
  plan -->|需要刷新但缺执行条件| blocked
  run -->|结果已读回| receipt
  run -->|未完成且结果待核| blocked
```

- `identity` [核对批次身份](#seed-workflow)
  - 前置条件：本次针对登记整批 runner 或既有模拟批次。
  - 具体操作：读取目标、migration、dataVersion/run id、业务链与验证摘要、阶段指纹、依赖图和上一批回执。
  - 完成标准：比较基线可识别，当前阶段与数量来自正式 registry。
  - 失败处理：身份或合同版本不一致时暂停受影响写入，不依赖旧报告强行复用。
- `decision` [判断变化范围](#seed-rules)
  - 前置条件：当前与基线摘要、指纹均可核对。
  - 具体操作：仅 UI/文案/性能/发布 SHA 变化不重造；验证变化只重验；数据或造数逻辑变化按直接模块和登记依赖闭包刷新。
  - 完成标准：每个模块明确复用、重验或刷新及原因。
  - 失败处理：无法证明局部影响时补查依赖，必要时扩大到完整业务阶段，不随意新建阶段版本。

- `reuse` [核对可复用批次](#seed-workflow)
  - 前置条件：既有批次身份可信，数据与验证合同保持一致。
  - 具体操作：保持同一批数据，实时核对 target、core 和 readiness。
  - 完成标准：复用依据、批次与当前验证结果可回查。
  - 失败处理：readiness 或身份不一致时先核对原因，继续保留已有数据现场。
- `reverify` [同批数据重验](#seed-workflow)
  - 前置条件：只有验证合同变化，数据合同、造数逻辑和批次仍一致。
  - 具体操作：保留同批数据，重跑受影响的合同、readiness、浏览器检查并读取回执。
  - 完成标准：验证结果绑定原批次和当前验证合同。
  - 失败处理：验证失败时核对根因；发现数据合同变化后回到影响判断。
- `plan` [审查运行计划](#seed-workflow)
  - 前置条件：已确定本批需要刷新的直接变化与登记依赖范围。
  - 具体操作：使用现有 runner 生成计划，检查阶段逻辑文件指纹登记、依赖、稳定批次前缀和清理边界；共享写入按授权核对。
  - 完成标准：计划只含必要范围，可在执行前明确检查。
  - 失败处理：依赖缺失、计划不支持或授权不足时保留计划并暂停相应写入。
- `run` [刷新变化与依赖](#seed-workflow)
  - 前置条件：计划有效且动作在授权内。
  - 具体操作：执行 reseed，仅刷新直接变化模块与登记依赖闭包，然后用同批身份读回。
  - 完成标准：复用与刷新阶段及业务结果有回执，正常、异常、纠正和图片覆盖满足当前承诺范围。
  - 失败处理：部分失败先按回执定位已完成与未完成阶段，修复后按幂等合同恢复，不重复写入未知结果。
- `receipt` [核对结果与回收](#seed-workflow)
  - 前置条件：runner 已完成或明确中断。
  - 具体操作：核对数量、状态、关系、权限与图片实际显示，保存 reusedStages、logicChangedStages、dependencyRefreshedStages、refreshedStages 及退出路径。
  - 完成标准：同一批次证据完整，模拟 Fact 不被描述为客户真实业务。
  - 失败处理：缺少前后对账或退出证据时报告缺口，不以一个子链绿色宣称整批就绪。

- `planout` [交付刷新计划](#seed-workflow)
  - 前置条件：本次只需计划，可核实变化模块和影响范围。
  - 具体操作：按模块列复用、重验、刷新与退出条件。标出直接变化和依赖传播，不执行造数。
  - 完成标准：计划可审，尚未写入，不宣称批次已刷新。
  - 失败处理：范围仍不明时记录缺口，不升级为整批执行。
- `blocked` [记录刷新阻断](#seed-workflow)
  - 前置条件：必要条件不齐，或执行后尚无法判定哪些阶段已写入。
  - 具体操作：保留计划、实际批次和待核查项。写入结果未知时先读回已完成与未完成的阶段。
  - 完成标准：现有数据受到保护，下一步对应具体证据或授权。
  - 失败处理：证据仍不足时保留本批现场，暂停依赖的重跑或清理。

### 客户来源到模拟场景 / source

只将经核实的脱敏业务特征转为模拟配方，真实原件继续保存在受控 Private 来源。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  source["锁定<br/>来源"]
  classify["观察与<br/>推测"]
  recipe["脱敏<br/>配方"]
  verify["隔离<br/>验证"]
  result["模拟<br/>场景"]

  source --> classify
  classify --> recipe
  recipe --> verify
  verify -->|配方有误| recipe
  verify -->|已读回或缺口已明确| result
```

- `source` [冻结来源身份](#seed-sources)
  - 前置条件：已授权读取明确的私有来源。
  - 具体操作：记录 manifest、摘要、页/表引用与读取时间，复用正式 extract/dry-run 工具；不把原件复制进 Product Core。
  - 完成标准：来源可回查，产品仓和日志没有真实原件、凭据或不必要 PII。
  - 失败处理：来源、版本或访问范围不明时停止读取受影响内容，不扩大搜集私有资料。
- `classify` [区分观察与推测](#seed-sources)
  - 前置条件：已提取字段、关系、单位和业务用语。
  - 具体操作：将 source_observed、inferred、coverage_designed、confirmed 分开，歧义词先标 unresolved，再与当前业务合同核对。
  - 完成标准：可用于模拟的事实与待确认推断分开，未支持能力明确。
  - 失败处理：无法映射的含义不自动升级为需求，也不从提取结果直接写业务表。
- `recipe` [形成脱敏配方](#seed-rules)
  - 前置条件：结构特征已映射到现有字段、状态、权限与 Workflow/Fact 边界。
  - 具体操作：用明显虚构值保留结构与数量关系，替换公司、人员、订单号、金额与自由文本，归入唯一现有造数阶段。
  - 完成标准：配方可复用、不可还原客户身份，来源类别与断言清楚。
  - 失败处理：存在稀有组合或隐私回溯风险时继续脱敏；客户映射细节留受控派生区。
- `verify` [隔离验证并读回](#seed-workflow)
  - 前置条件：配方、阶段归属与允许写入已明确。
  - 具体操作：先在专用批次或隔离库 dry-run，核对幂等、恢复、关系、数量和权限，再用 API、页面与测试分别读回。
  - 完成标准：模拟场景与现有能力一致，是否进入长期批次有依据。
  - 失败处理：验证失败时修配方或报告能力缺口；不把模拟结果写成真实导入或客户确认。

- `result` [交付模拟场景](#seed-rules)
  - 前置条件：已验证配方或定位无法验证的部分。
  - 具体操作：对照脱敏来源特征、模拟场景、读回与隔离清理结果。
  - 完成标准：可区分样本特征、推断和已验证行为。
  - 失败处理：未核实的映射保留待核，不写成甲方确认。

### 导入演练与退出 / retire

导入、初始化、共享写入和清理都先审查计划，回收必须绑定明确批次与生命周期。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  boundary["核对<br/>目标"]
  dryrun{"计划<br/>检查"}
  planonly["演练<br/>计划"]
  execute["授权内<br/>执行"]
  readback["读回<br/>并交接"]
  done["报告<br/>结果"]
  blocked(["保留<br/>现场"])

  boundary --> dryrun
  dryrun -->|计划支持且已授权执行| execute
  dryrun -->|只要求演练且计划可审| planonly
  dryrun -->|入口不支持或执行条件不足| blocked
  execute --> readback
  readback -->|证实未执行且需要改计划| dryrun
  readback -->|实际结果已核清| done
  readback -->|仍有未知结果| blocked
```

- `boundary` [核对目标与边界](#seed-workflow)
  - 前置条件：本次明确需要导入演练、初始化或清理。
  - 具体操作：检查 target DB/env、migration、run id/prefix、数据归属、允许动作和隔离恢复路径。
  - 完成标准：目标、批次及授权一致；当前没有可直接执行的 yoyoosun 真实数据导入。
  - 失败处理：身份未知、真实导入未获授权或需要旁路写表时停止对应动作。
- `dryrun` [先执行计划检查](#seed-workflow)
  - 前置条件：目标边界已核清，已有正式 runner。
  - 具体操作：先 dry-run/plan，核对将写入或退出的对象、引用和事实生命周期；标明不支持或退休入口。
  - 完成标准：计划具体可审，未包含其他批次、已过账事实物理删除或长期运行依赖。
  - 失败处理：计划越界或脚本仅支持计划时保留结果，不转用直接 SQL 或通用 RPC 绕过。

- `planonly` [交付演练计划](#seed-workflow)
  - 前置条件：本次只要求 dry-run 且已有可审计划。
  - 具体操作：交付拟处理对象、引用关系、拒绝项和必要授权的范围。
  - 完成标准：受影响批次与风险可核对，计划与实际写入回执分开。
  - 失败处理：无法定位对象或计划不完整时报告对应缺口。
- `execute` [执行授权动作](#seed-workflow)
  - 前置条件：计划与授权仍一致，正式入口支持该动作。
  - 具体操作：经受控入口执行适用的模拟写入或取消、归档、停用；沿用幂等和批次身份。
  - 完成标准：实际动作范围与计划相符，过程有可核对回执。
  - 失败处理：超时、部分成功或结果未知时先读回已执行状态，再按正式恢复路径处理，不盲目重放。
- `readback` [读回并交接](#seed-workflow)
  - 前置条件：动作结束或明确停止。
  - 具体操作：核对 API/page/query/test 的关系、状态、数量与隔离，说明实际写入、未清对象和 cleanup/rollback。
  - 完成标准：结果与退出范围清楚，审计和已过账事实保留。
  - 失败处理：无法证明清理完成时记录缺口和负责人，不宣称已清空或继续扩大删除。
- `done` [报告执行结果](#seed-workflow)
  - 前置条件：已读回本次批次的实际变化。
  - 具体操作：交付执行与退出回执，注明部分完成、未清对象和负责人。
  - 完成标准：可按批次追溯，不把部分成功写成全部完成。
  - 失败处理：回执不符时保留差异，暂停依赖写入。
- `blocked` [保留现场](#seed-workflow)
  - 前置条件：缺少执行条件或无法核实结果。
  - 具体操作：保留计划、批次与可查证据，报告阻断原因。
  - 完成标准：能区分未执行与已发出但结果未知。
  - 失败处理：未取得新证据前不重放写入。

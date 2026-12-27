---
name: plush-domain-boundary-governance
description: 领域设计与生成（plush-toy-erp），不执行目标库迁移或发布。Use for schema/migration design, repo/usecase/API/RBAC, Workflow/Fact, Product Core and field truth.
---

# Plush 业务边界治理 Domain Boundary Governance

**从业务结果反查写入责任与只读范围。** 后端模块变更从这里进入，跨层问题直接画清交接条件与结果。

<!-- dev-docs:overview -->

| 判定事项 | 负责层 | 最易混淆的边界 |
| --- | --- | --- |
| 基础资料来源 | MasterData | 当前默认与历史快照 |
| 任务责任与实际授权 | Workflow、RBAC | 任务责任与实际授权 |
| 入账依据 | Fact | 任务完成与事实过账 |
| 页面展示范围 | API、UI | 查询投影与正式写入 |
| 客户差异 | 配置、模板、适配 | 客户特例与 Product Core |

## Truth Routing / 真源路由

以模块文档、当前代码、schema、迁移与测试为准。入口不明查 README 和 `docs/当前真源与交接顺序.md`。

## 项目规则 Project Rules

按[名动分离与五元组契约](../../../docs/architecture/业务节点驱动规范.md#node-paradigm-and-formula)和[编排与交接](../../../docs/architecture/业务节点驱动规范.md#map-composition)标注对象、动作、条件、结果和重复引用。新增或修改业务动作前，用[只读编排检查](../../../scripts/qa/README.md#business-map-check)（`node scripts/qa/business-map.mjs --node <编号>`）读取单节点 `nodeRole`、`fiveTuple` 与 `decisionKeys`，分清 `L3` 协同流转与 `L4` 唯一领域写入口，再核实领域读回；纯被动载体不挂载写权限、DMN 决策或过账责任。`WorkflowUsecase` 不写库存、出货或财务事实。单客户私有化，SaaS、多租户与许可须用户明确提出并专项评审。

<a id="domain-boundaries"></a>

## 项目边界门禁 Project Boundary Gates

按[建模分工](../../../docs/architecture/各类流程建模边界评审.md#modeling-responsibilities)确定对象和粒度。流程引用决策结果，状态机按对象核对合法转换。独立决策追到领域函数，列出输入来源、上游依赖、适用边界、命中策略和输出。简单条件留在分支，禁止把状态转换、审批节点或事实清单逐条转成决策。权限、事务和事实各查原证。

新增表、字段、配置、权限或接口前，查已有表、repo、usecase、API 和 helper。说明复用缺口、收益和退出条件。修正式主路径，禁止前端补事实、临时脚本写入、重复派生或放宽校验掩盖合同缺陷。

<a id="domain-workflow"></a>

## 工作流 Workflow

<!-- dev-docs:steps -->

1. **定位** 固定对象、字段真源、标识、状态、权限及派生值。按影响查[规模与并发](#data-scale-and-concurrency)。
2. **实现** 规则、事务、幂等和异常恢复归唯一写入口。同步 API、UI、文档和测试。旧实验无兼容义务，已落库残留走正式迁移。
3. **验证** 按影响查单元、集成、契约、浏览器和迁移。覆盖越权、非法状态、重放与回滚。

| 触达面 | 需要对照的证据 |
| --- | --- |
| 字段链路 | 新建默认、编辑覆盖、切换和清空来源、历史缺值与快照。对账列表、详情、搜索、打印和导出 |
| [版本身份](../../../docs/engineering/跨层公共契约与生成规范.md#版本边界--version-boundaries) | 区分落盘原件与同次构建投影。仅独立跨发布读写且格式不兼容时保留格式版本。配置复用内容 revision，查启动边界，禁递增包名或版本白名单解堵 |
| 版本回归 | 跑命名门禁。查内容变与不变、跨配置启动、冻结身份回滚、完成检查、密码轮换及错误环境与标记拒绝。新写校验不套历史读取，删除快照、哈希、回执或结构前验证转换与回放 |
| [数据库](../../../AGENTS.md#部署迁移与收口) | 生成与零漂移、离线合同、登记库只读审计、seed / fixture、现库备份隔离升级分别取证，标明实际 apply 状态 |

<a id="domain-runtime-boundary"></a>

### 目标环境执行 / Target Runtime

配置校验、发布、过渡检查、激活与读回，目标库迁移或回滚转 `$plush-operations-governance`。先核字段与配置身份，再按目标核授权和恢复，不直接改库。

<a id="data-scale-and-concurrency"></a>

## 数据规模与并发 / Data Scale and Concurrency

仅对规模敏感路径查总量、扫描与返回范围、批次、读写比例、并发和热点。沿 repo、usecase 与 API 核对索引、过滤、分页排序、逐项查询、汇总导出与内存。并发写守住事务、权限、幂等、冻结快照与恢复。

结合资源和响应目标，先修有实证的瓶颈。新增缓存、队列或分区须说明一致性代价、运维成本与升级条件。假设写入模块设计，按 `$plush-test-governance` 实测。未知容量不得外推。

<a id="domain-api"></a>

## API 合同与控制台同步 / API Contract Sync

按[公共契约](../../../docs/engineering/跨层公共契约与生成规范.md#修改步骤--maintenance)核对分发、参数、返回和用例。合同变化含权限、状态、幂等和错误。

<!-- dev-docs:checks -->

- **来源** 更新 `server/docs/api.md` 的中文用途与约束、`server/cmd/public-contracts/testdata/rpc_examples.json` 的模拟值与来源。提取不足修生成器。
- **消费者** 同步权限、公共 RPC、DEV 源码索引和控制台的接口与集成。删除或改名清理旧样例、调用与关联。纯实现改动查生成零漂移。
- **实测** 核对权限和相关回归。影响控制台才查对应解析与浏览器。样例、来源和生成检查不能代替行为验证。

<a id="domain-output"></a>

## 输出 Output

跨层交接画职责与事实写点。字段变化并排看“来源、切换或清空、读回、缺口”。补必要的实测与未决项。只评估时交付依据和验证建议。

## 执行流程 / Execution Guide

### 真源与业务实现 / domain

先确定业务归属和唯一写入入口，再完成同一目标的各层实现。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  outcome["业务<br/>目标"]
  truth["核对<br/>真源"]
  implement["领域<br/>实现"]
  verify["验证<br/>边界"]
  report["交付<br/>结论"]

  outcome --> truth
  truth -->|仅评估或设计| report
  truth -->|已授权实施| implement
  implement --> verify
  verify -->|可修复的缺陷| implement
  verify -->|已通过或受阻| report
```

- `outcome` [确定业务结果](#domain-boundaries)
  - 前置条件：可定位用户目标和当前模块。
  - 具体操作：区分 MasterData、Workflow、Fact、RBAC 和 API/UI，标明结果、责任层和允许范围。客户差异先查配置。
  - 完成标准：流程、决策、状态守卫能回到同一业务依据，字段和写入口各有归属，任务完成与事实入账分开。
  - 失败处理：模块责任不清时读正式设计与代码，不能先新增相近表、状态或配置。
- `truth` [复查既有真源](#domain-workflow)
  - 前置条件：已圈定字段、状态、权限和标识。
  - 具体操作：沿表、repo、usecase、API、helper 和实际调用方查复用。涉及规模时核分页、排序、汇总、导出和并发成本。
  - 完成标准：能定位唯一修改处，说明新增复杂度的收益。
  - 失败处理：路径重复先查公开合同与落库情况。只读时报告，获实施授权才清理。
- `implement` [完成受影响实现](#domain-workflow)
  - 前置条件：领域归属、数据合同与事务边界已定。
  - 具体操作：在正式 repo/usecase/API 校验和编排，同步权限、错误码、页面与输出。覆盖默认、编辑、换源、清空和历史缺值。
  - 完成标准：同一动作事务完整，前端不代写事实，实际调用方已同步。
  - 失败处理：权限、状态或映射偏差修主路径，禁临时 SQL、页面脚本和放宽测试。
- `verify` [核对行为边界](#domain-workflow)
  - 前置条件：实现和生成物可查。
  - 具体操作：按影响验证正常、非法状态、无权限、幂等、回滚、冻结快照与输出。数据库和 API 变更转对应专题。
  - 完成标准：正反例都有证据，未测容量和目标状态标为未验证。
  - 失败处理：按责任层修复复验。生成、审计或存量升级未完成就报 incomplete。

- `report` [交付领域结论](#domain-output)
  - 前置条件：评估结束或已有实施与验证结果。
  - 具体操作：跨层画出谁决定、谁写入、谁读取。字段变化对照切换与清空前后的实际值，指出缺失证据。
  - 完成标准：建议、实现、实际迁移分别标明状态。
  - 失败处理：证据不足时只报告已核实范围，不推定目标已生效。

### 数据库与迁移 / database

离线合同和存量审计均通过后，涉及存量转换还要验证隔离升级。实际迁移另走运行治理及授权。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 50, "padding": 6}}}%%
  baseline["核对<br/>存量"]
  generate["生成<br/>迁移"]
  audit["合同与<br/>审计"]
  upgrade["隔离<br/>升级"]
  boundary["报告<br/>边界"]
  incomplete(["记录<br/>缺口"])

  baseline -->|结构变更| generate
  baseline -->|仅核规则或转换| audit
  generate -->|生成与守卫通过| audit
  generate -->|受阻或未证零漂移| incomplete
  audit -->|均通过，需转换| upgrade
  audit -->|均通过，免转换| boundary
  upgrade -->|升级对账通过| boundary
  audit -->|结构候选有误| generate
  audit -->|审计或转换检查受阻| incomplete
  upgrade -->|缺升级证据| incomplete
```

- `baseline` [核对存量与影响](#domain-workflow)
  - 前置条件：涉及 schema、精度、枚举约束或数据转换。
  - 具体操作：核 schema、已执行迁移、存量规则与 seed，列出冻结快照、已过账事实和历史缺值的升级风险。
  - 完成标准：已判定是否需迁移和存量转换，历史迁移未改写。
  - 失败处理：来源或迁移状态未知先保全并暂停相关判断。空库不替代存量。
- `generate` [生成正式迁移](#domain-workflow)
  - 前置条件：schema 修改获准，目标结构已定。
  - 具体操作：从仓库根运行 `make -C server data`，审查 Ent、Atlas migration 和 atlas.sum，再跑 `bash scripts/qa/db-guard.sh`。hook 只检查。
  - 完成标准：生成物与源一致，有正式迁移或生成零漂移证据。
  - 失败处理：生成失败、缺迁移或夹带无关变更时查因纠正，不手改生成物或报完成。
- `audit` [检查合同与存量](#domain-workflow)
  - 前置条件：迁移候选已定。
  - 具体操作：从仓库根用 `make -C server migrate_check` 查工作区合同（不连库），再用 `make -C server migrate_audit` 只读审计登记开发库。查 seed / fixture 是否生成违规数据。
  - 完成标准：迁移合同与当前存量审计通过，seed 约束一致。
  - 失败处理：审计失败即修转换或构造逻辑，缺证标 incomplete，不等下次启动。
- `upgrade` [验证隔离升级](#domain-workflow)
  - 前置条件：需转换存量，有受控现库备份和隔离库。
  - 具体操作：按隔离库生命周期验证升级，覆盖已过账事实、冻结快照、历史缺值与附件恢复；核对前后数量、关系和候选业务。
  - 完成标准：有真实存量升级、业务读回与清理记录，空库结果不替代。
  - 失败处理：转换或对账失败保留隔离证据，修候选复验，禁在共享或生产库试错。
- `boundary` [报告迁移边界](#domain-output)
  - 前置条件：生成、合同、审计与升级各有适用结论。
  - 具体操作：列明候选 migration、验证范围、剩余缺口和是否 apply；需要目标执行时转运行治理，沿用既有准备与确认链。
  - 完成标准：分列实现验证与实际 apply，不推定写入身份或授权。
  - 失败处理：缺授权、恢复条件或目标证据时仅停对应 apply，其余授权工作继续。

- `incomplete` [记录未完成的数据库证据](#domain-output)
  - 前置条件：合同、生成、存量审计、隔离升级或对账缺证。
  - 具体操作：记录候选版本、已有结果、失败点和缺证项。授权内可修的先修再验。
  - 完成标准：报告标明 incomplete，并明确实际 apply 状态。
  - 失败处理：缺环境或证据时保留隔离现场，将后续核验与目标写入分开。

### 接口与运行交接 / contract

公开合同变化同步全部正式消费者；配置激活、迁移和发布交运行治理执行。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  contract["核对<br/>合同"]
  generate["生成与<br/>同步"]
  verify["验证<br/>合同"]
  runtime["交接<br/>执行"]
  close["本地<br/>结果"]

  contract --> generate
  generate --> verify
  verify -->|明确需要目标操作| runtime
  verify -->|仅实现或本地验证| close
  verify -->|合同缺陷| contract
```

- `contract` [核对接口合同](#domain-api)
  - 前置条件：接口增删改名，或请求、返回、权限、状态、幂等、错误行为有变。
  - 具体操作：对照真实分发、参数、返回映射和 usecase，同步 API 文档与模拟样例。仅改实现时核实合同未变。
  - 完成标准：公开字段、权限、状态与错误含义有唯一来源。
  - 失败处理：提取工具不支持当前结构时扩展工具，不手改生成物或在文档里补造能力。
- `generate` [同步生成与调用](#domain-api)
  - 前置条件：正式合同和源实现一致。
  - 具体操作：运行现有生成及只读检查，同步公共 RPC 标识、DEV 源码索引和控制台的接口与集成；删除旧调用方、样例与失效关联。
  - 完成标准：生成零漂移，真实调用方和权限登记都已同步。
  - 失败处理：发现遗漏消费者时补齐同一目标，不保留无来源 alias 或双写。
- `verify` [验证合同结果](#domain-api)
  - 前置条件：生成和调用方已更新。
  - 具体操作：验证正常、边界、权限、状态和错误行为；控制台解析或交互变化时核对对应页面与浏览器。
  - 完成标准：实测符合合同，来源关联和样例不算执行证据。
  - 失败处理：失败时回查真实业务入口和返回映射，按影响修复再验。
- `runtime` [交接目标执行](#domain-runtime-boundary)
  - 前置条件：还需配置激活、目标迁移、发布或回滚。
  - 具体操作：固定版本与配置身份，列出已验、未 apply 项和运行前提。由运行治理核授权、计划、恢复和读回。
  - 完成标准：候选和执行入口可查，实施授权不含发布。
  - 失败处理：没有目标身份、授权或写前检查证据时保留交接，停止相应目标写入。

- `close` [交付本地验证结果](#domain-output)
  - 前置条件：仅需领域实现、合同检查或本地验证。
  - 具体操作：记录变更入口、生成与消费者同步结果、运行边界和未核验项。
  - 完成标准：本地证据可查，迁移、激活、发布状态分列。
  - 失败处理：适用的证据仍有缺口时明确标记，并继续可独立完成的验证。

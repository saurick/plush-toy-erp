---
name: plush-operations-governance
description: 实时环境与运行操作（plush-toy-erp），不用于仅核对已有证据。Use for runtime fixes, live target checks, observability, secrets/privacy, migration, release or rollback.
---

<a id="operations-scope"></a>

# Plush 运行与发布治理 / Operations Governance

**先定目标、允许动作和恢复点。** 诊断默认只读。只核已有材料时，直接查[产品能力证据表](../../../docs/product/产品能力进度台账.md#capability-evidence)。

<a id="operations-routing"></a>

## Router / 分支路由

<!-- dev-docs:overview -->

| 目标 | 优先展示 | 专项细节按需查 |
| --- | --- | --- |
| 定位故障 | 一次请求的时间线，标出首个异常与影响 | `$runtime-diagnostics` |
| 日志和错误 | 成功、业务拒绝、系统失败对应的提示、错误码与诊断 | `$observability-error-governance` |
| 访问与隐私 | 资产、角色、允许与拒绝、审计和回收结果 | `$security-privacy-governance` |
| 迁移、发布与配置 | 候选、确认计划、目标读回同列比较 | `$release-governance` |
| 回滚与恢复 | 恢复点、演练、实际恢复、对账和冒烟 | `$release-governance` |

## Truth Routing / 真源路由

诊断先核环境、请求窗口、Network 和只读状态。沿浏览器、API/RPC、用例、库与迁移找首个偏差，按需查 RBAC、配置、版本、日志与测试。

部署查正式约定、门禁、deploy README 和当前 Compose/config。按[凭据生命周期](../../../scripts/deploy/README.md#release-credential-lifecycle)核对 GitLab 令牌复用、换发和同用途清理。下载停滞按[来源与代理选择](../../../docs/engineering/部署约定.md#下载缓慢时的来源与代理选择--download-routing)比较授权路径的吞吐、稳定性和校验。

<a id="operations-rules"></a>

## Project Rules / 项目边界

- 后端执行 RBAC。诊断用 `request_id / trace_id / task_id / domain id` 关联。岗位提示用中文，原始异常留内部。密钥、客户资料、生产配置、导出和截图按敏感信息处理，隐藏完整令牌、DSN 和无关个人信息。
- 低配目标只加载受控构建产物。Atlas 按正式入口执行。预检或编译失败保留原进程与恢复页，不自动迁移、重试或跳检。
- 配置沿校验、发布、过渡检查、激活、有效会话读回逐项查证。保留候选和生效版本，禁止直改库或只改现场配置。

<a id="operations-workflow"></a>

## Shared Workflow / 共用工作流

发布、迁移执行、密钥变更、恢复和清理分别核授权。写前取证与预检，写后从同一目标读回。不确定执行结果先只读核对。

| 对象 | 写入前 | 停止或恢复 |
| --- | --- | --- |
| 正式升级 | 按[晋级合同](../../../scripts/deploy/README.md#promotion-与传输)把基础服务的镜像、资源、配置差异绑定确认计划，执行前复核 | 入口不支持即停，勿反复准备。差异缺失、不明或变化时停止目标写入，待可核实后重新准备并确认 |
| 登记共享开发库 | 按[部署规则](../../../AGENTS.md#部署迁移与收口)与[迁移入口](../../../scripts/README.md#推荐顺序)走迁移页或 `server/` 的 `make migrate`。`make migrate_status` 只读 | 隔离库走生命周期。测试、生产或归属不清先按正式目标核验 |
| 制品清理 | 先盘点磁盘、Docker、容器、当前和回滚制品。仅按正式脚本及保留策略执行 | 禁止无条件 prune。保护 volume、数据库、`/data`、env、上传、证书与运行依赖，清理后复查 |

**登记共享开发库** 在 `server/` 操作。日常开发涉及迁移时主动办理，启动、刷新、只读诊断不触发迁移。

<!-- dev-docs:steps -->

1. **日常升级** 运行 `make migrate`。按[升级范围](../../../server/docs/ent.md#shared-dev-upgrade)检查整批待迁移文件。常规结构变更通过审计、备份和隔离演练后自动停写、验证新恢复点、迁移并切换，无需再问。
2. **例外审查** 数据损失风险或无法判定时停在 `ready`，说明范围、影响和恢复证据，获当次确认后沿同次输出执行 `make migrate_execute`。单独 `make migrate_prepare` 只准备。计划漂移、检查失败或结果未知时停止并核对。
3. **结果** 核对版本、结构、运行及业务，查[操作记录](/__dev/database-migration?view=history)。停服后证实未写库时可恢复匹配的原服务；提交未知保持停写，不重试。已提交不自动覆盖数据库。

<a id="operations-stop"></a>

## Stop Conditions / 停止条件

仅停依赖动作，保留现场和失败回执。

- 目标、数据归属、提交、镜像、配置版本、库或迁移序列无法唯一确认。
- 生产或共享数据修复、破坏性迁移、改写历史、强推、不可逆密钥轮换缺授权或恢复方案。
- 预检、迁移状态、健康与就绪、业务冒烟、读回或对账失败。只有本地或历史证据就只报对应范围。

<a id="operations-output"></a>

## Output / 输出要求

先给首个失败点或目标结论。发布按“本地 QA、制品、迁移与配置、目标运行、恢复、客户验收”对照实际动作、证据和缺口。绑定提交、镜像、目标、健康与就绪、冒烟及回滚点。备份与恢复演练分别证明。补脱敏与恢复边界，同步必要文档，按项目条件更新进展。

## 执行流程 / Execution Guide

### 现场诊断与修复 / diagnose

实时问题先只读取证；只有核对目标与既有授权后，才进入相应写入或修复路径。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  scope["固定<br/>目标"]
  reproduce["最小<br/>复现"]
  cause["定位<br/>故障"]
  repair["授权内<br/>修复"]
  verify["现场<br/>复验"]
  report["交付<br/>诊断"]
  blocked(["记录<br/>受阻"])

  scope --> reproduce
  reproduce --> cause
  cause -->|需要且已授权| repair
  cause -->|只读核验完成| verify
  repair --> verify
  verify -->|只读结论已核实或修复通过| report
  verify -->|仍失败且可继续定位| cause
  verify -->|缺少必要证据或条件| blocked
```

- `scope` [固定目标与分支](#operations-scope)
  - 前置条件：用户要求诊断运行问题或核验实时目标。
  - 具体操作：核对环境、入口、允许动作与停止条件，区分已有证据审计和当前现场；只查历史证据时转能力审计。
  - 完成标准：已定位目标和排查分支，默认只读，未扩大写入。
  - 失败处理：目标或授权不明时先保留最小现场，只暂停依赖它的动作。
- `reproduce` [采集最小复现](#operations-routing)
  - 前置条件：目标环境可确认且允许读取。
  - 具体操作：记录请求、时间窗、request/trace id、错误和只读状态，核对版本、配置与数据库迁移身份。
  - 完成标准：已定位到浏览器、API、usecase、数据库、权限或部署层。
  - 失败处理：无法复现时保留实际样本与缺口，不凭旧日志猜当前根因或反复重启。
- `cause` [核对失败真源](#operations-workflow)
  - 前置条件：有最小请求和失败层证据。
  - 具体操作：沿正式入口核对代码、配置、权限、依赖和迁移状态，比较同一时间与版本的日志，确定修复责任层。
  - 完成标准：根因、影响对象与最小修复明确。
  - 失败处理：证据冲突时补读相关来源；不顺手改数据、跳过迁移预检或叠加盲目重试。
- `repair` [执行授权修复](#operations-workflow)
  - 前置条件：根因已核实，拟执行动作已获授权。
  - 具体操作：按所属入口修代码或配置；涉及数据、apply、发布、secret 或恢复时先满足对应写前检查与恢复条件。
  - 完成标准：动作符合候选，改前证据和结果可查。
  - 失败处理：缺授权、目标身份或恢复条件时留候选、停相关写入。启动预检失败保留原进程与恢复页。
- `verify` [复验现场结果](#operations-output)
  - 前置条件：已有修复或只读诊断结果。
  - 具体操作：复现原请求并核对日志、健康与业务结果；本地启动变更实测 `pnpm start`、故障下迁移页可达和恢复后业务入口。
  - 完成标准：结果符合预期，启动、数据库与业务恢复分别有证据。
  - 失败处理：仍失败回原层补证。目标未验时，编译或本地 QA 通过不能证明已恢复。

- `report` [交付诊断与证据](#operations-output)
  - 前置条件：只读诊断有结论或修复已复验。
  - 具体操作：单点直答，跨层画一次请求的时间线，标出首个异常、影响、已做操作与依据。
  - 完成标准：区分只读诊断结论和服务恢复证据。
  - 失败处理：范围外问题单列，不顺带修改其他目标。
- `blocked` [记录核验受阻](#operations-stop)
  - 前置条件：缺少必要核验条件。
  - 具体操作：保存最近可核对的状态，说明缺项与恢复入口。
  - 完成标准：受影响目标保持未验证，独立工作可继续。
  - 失败处理：没有新依据时不反复重启或重放请求。

### 日志与错误治理 / observe

只为受影响链路补充必要观测，用户提示、内部诊断与业务审计各守边界。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  trace["追踪<br/>链路"]
  contract["提示与<br/>诊断"]
  implement["完善<br/>观测"]
  verify["验证<br/>恢复"]
  report["交付<br/>结果"]

  trace --> contract
  contract -->|需要修改且已获授权| implement
  contract -->|仅核对或已有覆盖| verify
  implement --> verify
  verify -->|合同不符且有条件修正| contract
  verify -->|核对完成或缺口已明确| report
```

- `trace` [定位链路与责任](#operations-routing)
  - 前置条件：涉及错误、日志、trace、指标或恢复。
  - 具体操作：沿入口、usecase、依赖和返回路径查 request/trace/domain id 及统一组件，定位缺失关联和结果分类。
  - 完成标准：链路标识、错误码和日志各有归属，无重复埋点。
  - 失败处理：链路身份不一致时先修统一入口，不在各页临时拼接派生 ID。
- `contract` [区分提示与诊断](#operations-rules)
  - 前置条件：已定位错误来源和注册表。
  - 具体操作：维护一码一义和跨层生成合同，区分成功、业务拒绝、系统失败；用户用岗位语言，内部保留必要诊断。
  - 完成标准：错误含义、严重度、恢复动作与消费者一致。
  - 失败处理：外部差异按正式边界处理，禁透传 err.message、stack 或用成功提示掩盖错误。
- `implement` [完善受影响观测](#operations-workflow)
  - 前置条件：已证实观测缺口且获准实施。
  - 具体操作：复用统一日志、trace、timeout/retry 和健康机制；仅记录必要字段，检查 secret、完整 token/DSN 与客户 PII 脱敏。
  - 完成标准：能检索、分类并指导恢复，无多余敏感数据或重型后台设施。
  - 失败处理：发现泄漏或重试副作用时停止相关输出或动作，修主路径并按真实边界恢复。
- `verify` [验证关联与恢复](#operations-output)
  - 前置条件：有观测证据或已完成获准改动。
  - 具体操作：覆盖成功、业务拒绝、系统失败、超时和恢复，核对端到端关联、结果分类、提示与脱敏；业务审计单独核验。
  - 完成标准：信号与业务结果一致，能按日志复现和定位。
  - 失败处理：关联缺失、重复写入或脱敏失败需修复复验。日志不替代审计。

- `report` [交付观测核对结果](#operations-output)
  - 前置条件：已核对目标链路或定位缺项。
  - 具体操作：对照用户提示、错误分类与脱敏诊断，标出仍待验证的边界。
  - 完成标准：技术观测和业务审计分别有结论。
  - 失败处理：缺证据时保留缺口，不补造链路或审计记录。

### 权限与隐私操作 / security

敏感访问和变更按资产、目标、最小权限及既有授权核对，用户独有验证不能绕过。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  assets["核查<br/>授权"]
  boundary["核对<br/>权限"]
  change["授权内<br/>变更"]
  readback["验证<br/>并回收"]
  report["报告<br/>回收"]
  blocked(["暂停<br/>变更"])

  assets --> boundary
  boundary -->|需要且已授权| change
  boundary -->|仅核验| readback
  change --> readback
  readback -->|权限与回收已核实| report
  readback -->|权限不符且可继续核对| boundary
  readback -->|无法核实或超出授权| blocked
```

- `assets` [核对资产与授权](#operations-routing)
  - 前置条件：需访问权限、secret、客户资料或生产配置。
  - 具体操作：识别资产、目标、允许动作、授权来源与凭据入口，确认当前工具真实具备需要的能力。
  - 完成标准：按最小范围访问，客户资料受控，读写分开。
  - 失败处理：缺凭据、登录、信任或用户确认时仅停该步，不查无关账户或扩权。
- `boundary` [核对权限主路径](#operations-rules)
  - 前置条件：资产和目标可确认。
  - 具体操作：核对后端 RBAC、角色、owner/assignee 和敏感动作；客户端隐藏不是安全边界，日志与导出只保留必要信息。
  - 完成标准：允许与拒绝路径、审计和隐私边界可验证。
  - 失败处理：授权缺口或泄漏先留脱敏证据，获准后修责任层。前端开关不替代后端校验。
- `change` [实施允许的变更](#operations-workflow)
  - 前置条件：动作已获明确授权，必要预检和恢复方案就绪。
  - 具体操作：通过正式配置、凭据或权限入口执行最小变更，保留脱敏 before evidence，不在仓库或报告记录完整密钥。
  - 完成标准：身份、范围与结果可查，仍能恢复和回收。
  - 失败处理：不可逆轮换、生产修复或范围变化未获准就停写。失败不清空未知配置和凭据。
- `readback` [验证并回收](#operations-output)
  - 前置条件：已执行变更或访问。
  - 具体操作：分别验证合法与无权限请求、目标会话有效结果、审计与脱敏；按本次允许范围回收临时访问并报告残留。
  - 完成标准：有效权限与预期一致，敏感输出和临时能力已核对。
  - 失败处理：读回不符先留证再走正式恢复，不能只凭 UI 判断权限。

- `report` [报告权限与回收](#operations-output)
  - 前置条件：已在授权内读回。
  - 具体操作：按角色对照允许与拒绝的结果、审计记录和临时访问回收状态。
  - 完成标准：结果可追溯，未披露凭据或多余个人信息。
  - 失败处理：回收仍有缺口时明确残留及后续责任。
- `blocked` [暂停依赖权限的变更](#operations-stop)
  - 前置条件：权限状态或后续授权不明。
  - 具体操作：保留脱敏证据，停止依赖动作，报告所缺条件。
  - 完成标准：分列已执行和待核动作。
  - 失败处理：不探查其他账户，不扩大权限重试。

### 迁移与发布 / release

固定候选、目标与恢复点，按正式计划执行；低配目标只加载制品，不在目标机临时构建。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 46, "nodeSpacing": 120, "padding": 6}}}%%
  candidate["发布<br/>身份"]
  prepare["准备<br/>计划"]
  formal["正式<br/>目标差异"]
  ready{"共享库<br/>风险判断"}
  confirm{"执行前<br/>复核"}
  execute["正式<br/>执行"]
  smoke["目标<br/>读回"]
  receipt["目标<br/>回执"]
  planout["交付<br/>计划"]
  stop(["记录<br/>阻断"])
  readback(["只读<br/>核实"])

  candidate --> prepare
  prepare -->|正式目标预检通过且需执行| formal
  prepare -->|共享开发库已就绪且需执行| ready
  prepare -->|仅准备计划且预检通过| planout
  prepare -->|预检阻断| stop
  formal -->|目标和差异均可核实| confirm
  formal -->|差异缺失或不符| stop
  ready -->|常规变更或风险计划已确认| confirm
  ready -->|风险未确认或用户暂缓| stop
  ready -->|计划失效可重做| prepare
  confirm -->|计划有效且已授权| execute
  confirm -->|计划漂移且可重新准备| prepare
  confirm -->|授权、身份或恢复条件未满足| stop
  execute -->|执行成功| smoke
  execute -->|失败或结果未知| readback
  smoke -->|健康、业务和对账均通过| receipt
  smoke -->|核验失败或证据不足| stop
```

- `candidate` [固定发布身份](#operations-workflow)
  - 前置条件：已明确授权迁移或发布准备。
  - 具体操作：按当前真源绑定候选，核对 commit/image、config revision、目标 DB、migration 序列、备份闭环和 rollback point。
  - 完成标准：候选、目标和恢复点唯一，本地与目标证据分开。
  - 失败处理：身份、备份或恢复依据缺失时先补只读准备，暂停依赖的写入。
- `prepare` [生成可审计划](#operations-workflow)
  - 前置条件：已确定发布或迁移正式入口和候选。
  - 具体操作：运行对应 preflight；共享开发库使用 `make migrate`，只需准备时用 `make migrate_prepare`；发布计划绑定镜像、基础服务资源和配置差异。
  - 完成标准：计划完整、预检通过，可逐项核对拟写内容。
  - 失败处理：无法绑定差异、预检失败或状态未知，停相关执行，不反复准备或跳检。
- `formal` [核对正式目标差异](#operations-workflow)
  - 前置条件：正式目标预检通过且任务含执行。
  - 具体操作：核对目标、制品、迁移及适用的基础服务配置和资源差异是否绑定本次计划。
  - 完成标准：差异逐项对应候选，未混用共享开发库计划。
  - 失败处理：证据缺失或不符时停止写入，查明差异再准备。
- `ready` [核对共享开发库风险](#operations-workflow)
  - 前置条件：登记共享开发库已取得 ready 回执且需迁移。
  - 具体操作：常规结构变更自动继续，超出范围时说明数据风险、恢复演练和服务影响并取得确认。
  - 完成标准：通过自动判定或已取得同一次有效计划的风险确认。
  - 失败处理：风险未确认则停在计划；失效后重新准备，不复用旧确认。
- `confirm` [复核执行前条件](#operations-stop)
  - 前置条件：已有计划且目标需要执行。
  - 具体操作：执行前复核目标、候选、适用的配置和基础服务差异及授权。共享开发库仅执行同一份已验证计划。
  - 完成标准：身份和计划未漂移，动作仍在明确授权内。
  - 失败处理：差异缺失、无法核实或已变化时暂停写入，重新准备具体候选后按风险确认。
- `execute` [通过正式入口执行](#operations-workflow)
  - 前置条件：执行前复核全部通过。
  - 具体操作：按项目 Compose、制品与串行迁移入口执行；共享库由 `make migrate` 自动接续，需确认时用同次 `make migrate_execute`，目标只 load、迁移、启动和检查。
  - 完成标准：每个动作有明确结果，制品、迁移与配置身份一致。
  - 失败处理：失败、超时或结果未知先停依赖动作并读回，禁自动 apply、无条件重试或旁路 SQL。
- `smoke` [核对目标结果](#operations-output)
  - 前置条件：已执行或需判定部分结果。
  - 具体操作：从目标读取 migration/config、health/ready、业务 smoke 与日志，按版本和环境保存回执，必要恢复走对应专题。
  - 完成标准：目标当前运行证据可查，发布与客户验收分开。
  - 失败处理：健康、smoke 或对账失败不报发布完成，留证并保留获准恢复入口。
- `receipt` [交付目标运行回执](#operations-output)
  - 前置条件：已核实版本、健康、业务冒烟和必要对账。
  - 具体操作：并排核对候选、实际执行与目标读回，附恢复点和待确认项。
  - 完成标准：回执绑定同一版本与环境，客户签收单独判定。
  - 失败处理：回执与目标不符时撤回完成判断，重新核对证据。

- `planout` [交付可审计划](#operations-output)
  - 前置条件：仅准备计划且预检通过。
  - 具体操作：交付计划、候选与目标身份、预检和恢复点回执。
  - 完成标准：计划可审，执行前仍须另核授权和现场。
  - 失败处理：计划不再适用时保留原因，需执行时按当前目标重新准备。
- `stop` [记录阻断](#operations-stop)
  - 前置条件：预检、差异、授权、当次确认、恢复或执行后核验未通过。
  - 具体操作：保留计划、实际执行状态和阻断证据，暂停依赖动作；执行后核验失败时评估已授权的恢复入口。
  - 完成标准：列出缺项、已完成与未执行动作。
  - 失败处理：入口仍不支持或条件仍缺失时保留现场，取得必要证据后再判断。
- `readback` [只读核对实际状态](#operations-stop)
  - 前置条件：动作已发出，失败或结果待核。
  - 具体操作：先用正式入口读回目标和操作状态，核对已完成的动作，再判断适用的恢复。
  - 完成标准：执行与恢复各有证据，依赖未知结果的写入已暂停。
  - 失败处理：状态仍未知时保留现场；有新证据和有效计划才恢复依赖动作。

### 客户配置激活 / config

客户配置沿 validate、publish、transition check、activate、effective-session readback 的正式链路推进。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  validate["校验<br/>候选"]
  publish["发布<br/>配置"]
  transition["过渡<br/>检查"]
  activate["激活与<br/>读回"]
  state["报告<br/>状态"]

  validate -->|校验通过且已授权发布| publish
  validate -->|仅校验或校验受阻| state
  publish -->|需要并允许推进激活| transition
  publish -->|仅发布候选或结果待核| state
  transition -->|过渡通过且已授权激活| activate
  transition -->|目标或候选无法核验| state
```

- `validate` [校验候选配置](#operations-rules)
  - 前置条件：客户、配置目标和允许范围已定。
  - 具体操作：读取唯一配置源与当前 revision，执行正式 validate，核对 Product Core、功能、菜单、角色及字段边界。
  - 完成标准：候选有效，差异可查，客户 key 不作租户标识。
  - 失败处理：来源冲突或非法差异先修正式配置，不直接写库或只改 live config。
- `publish` [发布配置候选](#operations-rules)
  - 前置条件：候选有效且发布已授权。
  - 具体操作：通过正式 publish 入口固定候选身份，保留发布结果与可回查 revision。
  - 完成标准：发布内容匹配候选，未激活时不报生效。
  - 失败处理：发布失败或响应未知先核对已有结果，不重复制造多个未知候选。
- `transition` [核对激活过渡](#operations-rules)
  - 前置条件：已发布候选，需在目标激活。
  - 具体操作：执行 transition check，核对目标当前 revision、变化影响、授权和恢复条件；只推进明确允许的过渡。
  - 完成标准：过渡检查通过，目标与计划身份一致。
  - 失败处理：条件不满足或目标漂移时暂停 activate，保留现有有效配置。
- `activate` [激活并核对会话](#operations-rules)
  - 前置条件：过渡检查与激活授权有效。
  - 具体操作：通过正式 activate 入口激活，用 effective-session readback 核对真实会话中的菜单、权限、配置身份和业务结果。
  - 完成标准：目标会话实际使用预期配置，发布与生效证据分开。
  - 失败处理：读回失败或不符走正式恢复。本地文件或刷新 UI 不证明生效。

- `state` [报告配置当前状态](#operations-output)
  - 前置条件：仅校验或发布候选，或下一步缺身份、证据或授权。
  - 具体操作：分别记录候选校验、发布 revision、目标有效 revision 和未完成项。发布结果未知时先读回候选身份。
  - 完成标准：分列候选发布和目标激活状态。
  - 失败处理：目标漂移时暂停依赖写入，重新核对目标、过渡与允许范围。

### 回滚与恢复 / recovery

先确认要回退的层次与恢复点，完成目标恢复与对账。只有本次另需清理制品时，才进入“制品清理”专题。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  scope["恢复<br/>范围"]
  prepare["核对<br/>副本"]
  restore["执行<br/>恢复"]
  verify["恢复<br/>验证"]
  receipt["恢复<br/>回执"]
  blocked(["暂停<br/>执行"])

  scope --> prepare
  prepare --> restore
  restore -->|执行结果明确| verify
  restore -->|部分完成或结果未知| blocked
  verify -->|恢复与对账通过| receipt
  verify -->|恢复不符且可重新评估| scope
  verify -->|缺少核验或继续处置条件| blocked
```

- `scope` [界定恢复层次](#operations-stop)
  - 前置条件：用户明确要求恢复，或发布失败且恢复已授权。
  - 具体操作：区分代码、配置、migration 和数据恢复，核对目标、影响、允许动作、备份与 rollback point。
  - 完成标准：已界定恢复范围，代码回退不自动包含数据回退。
  - 失败处理：恢复点、归属或授权不足时保留现场，暂停受影响写入并给具体缺口。
- `prepare` [核对可恢复副本](#operations-workflow)
  - 前置条件：目标与恢复范围已确认。
  - 具体操作：按正式备份恢复合同核对当前副本、完整性、恢复回执、所需制品与配置；固定执行前证据和停止条件。
  - 完成标准：已验证恢复依赖，不能只看备份是否存在。
  - 失败处理：副本或恢复演练证据不足时补核验，不能在唯一现场上试错。
- `restore` [执行正式恢复](#operations-workflow)
  - 前置条件：恢复方案有效且操作已授权。
  - 具体操作：按对应代码、配置或数据恢复入口串行执行，保留原始事实与审计，记录实际完成和未完成动作。
  - 完成标准：动作符合计划，结果可复核。
  - 失败处理：失败、部分完成或结果未知先停依赖动作并读回，不盲目重放或扩大回退。
- `verify` [验证恢复结果](#operations-output)
  - 前置条件：已有恢复结果。
  - 具体操作：核对目标版本、配置、migration、health/ready、业务 smoke、数量与关系对账，并读取恢复回执。
  - 完成标准：目标恢复到预期安全点，数据与业务结果一致。
  - 失败处理：任一关键检查失败都保留恢复未完成，回查对应层而非仅重启服务。

- `receipt` [交付恢复回执](#operations-output)
  - 前置条件：目标版本、数据和业务检查通过。
  - 具体操作：按恢复点对照恢复前后范围、业务账和运行证据。
  - 完成标准：可逐层核对恢复对象与结果。
  - 失败处理：缺少关键回执时保留未完成状态。
- `blocked` [暂停依赖恢复结果的动作](#operations-stop)
  - 前置条件：仅部分恢复、结果未知或无法继续。
  - 具体操作：先只读核对实际目标与可用副本，报告未恢复范围。
  - 完成标准：现场与恢复入口保留，已执行项可追溯。
  - 失败处理：状态仍不明时不重放恢复，不清理副本。

### 制品清理 / cleanup

仅在本次明确需要清理制品时执行；普通清理不要求先做回滚或数据恢复。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  inventory["盘点<br/>保留项"]
  plan["审查<br/>对象"]
  execute["受控<br/>清理"]
  verify["运行<br/>核对"]

  inventory --> plan
  plan -->|范围清楚且已授权| execute
  execute --> verify
  plan -->|归属不明| inventory
```

- `inventory` [核对保留范围](#operations-workflow)
  - 前置条件：清理目标、授权和环境可确认。
  - 具体操作：记录磁盘、Docker 占用和容器状态，核对当前版本、需保留的回滚包与正式回执；识别数据库、上传、配置、证书和其他运行依赖。
  - 完成标准：能区分必留项与可重建项，运行版本可查。
  - 失败处理：版本、归属或恢复保留策略不明时先补核对，不以空间不足为由全删。
- `plan` [审查清理对象](#operations-workflow)
  - 前置条件：已核清保留范围。
  - 具体操作：通过项目正式脚本或清单确定明确过期、可重建的制品，检查候选是否仍被容器、回滚或运行依赖使用。
  - 完成标准：待清项有归属和理由，不含当前版本、必要回滚和回执。
  - 失败处理：唯一副本、引用或授权有变，移出候选并保全。不默认 image prune -a 或扩域。
- `execute` [执行受控清理](#operations-workflow)
  - 前置条件：清单匹配现场，操作仍在授权内。
  - 具体操作：按正式入口清理本次已核实对象；禁止 volume prune，不删除数据库、data、env、上传、证书与运行依赖。
  - 完成标准：清理对象符合计划，部分成功和失败有记录。
  - 失败处理：异常先停后续依赖清理，读回已完成项，不盲目重跑或扩大删除。
- `verify` [核对运行状态](#operations-output)
  - 前置条件：清理结束或中断。
  - 具体操作：记录清理后的磁盘、Docker 占用和容器状态。核实服务、保留制品和恢复证据可用，报告释放量与保留项。
  - 完成标准：运行状态和保留项符合约定，结果可查。
  - 失败处理：服务或保留项异常时留证，按授权恢复。未核实不报清理完成。

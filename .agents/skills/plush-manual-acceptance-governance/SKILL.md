---
name: plush-manual-acceptance-governance
description: 验收编排与证据（plush-toy-erp），目标环境操作使用运行治理。Use for acceptance catalogs/batches, datasets/accounts, browser/PDF and human checks, signoff and retirement.
---

<a id="plush-manual-acceptance-governance"></a>

# 人工验收治理 / Plush Manual Acceptance Governance

**一项验收绑定一批数据。** 先选本次允许的动作，只核对相应证据。

<a id="acceptance-profiles"></a>

## Profiles / 档位选择

<!-- dev-docs:overview -->

| 档位 | 可做 | 不能据此判定 |
| --- | --- | --- |
| Local plan | 目录、数据计划、演练与静态检查。不连服务、不取凭据 | 数据已就绪 |
| Local simulated apply | 核实本地环境与确认词，写模拟数据并读回 | 真实导入 |
| Local browser/PDF | 用正式试用账号只读检查。登录和审计可能留痕 | 目标已发布 |
| Target trial/UAT | 核对目标证明、隧道和独立凭据，按授权试用 | 生产写入或正式发布 |
| Release/customer acceptance | 读取发布、恢复和业务负责人签收凭证 | 业务负责人已签收 |

逐步标明 `no-write`、`simulated-write`、`target-write` 或 `human-only`。不清楚按高风险处理。apply、目标访问、人工签收和退出分别核授权。

## Truth Routing / 真源路由

查 `scripts/qa/README.md`、`manual-acceptance-*.mjs` 的帮助与测试。以当前 `manual-acceptance-catalog.mjs --format json` 读取数量和版本。客户验收查 `docs/customers/<customer-key>/` 下的 `试用人员全页面手工验收清单.md`、`客户交付矩阵.md` 与 `客户闭环交付验收清单.md`。目标与发布另查 server、scripts 的 deploy README 和正式回执。

<a id="acceptance-workflow"></a>

## Workflow / 工作流

<!-- dev-docs:steps -->

1. **定范围** 用 `GIT_OPTIONAL_LOCKS=0 git status --short` 保留外部改动，固定客户、目标、档位、dataset、版本、run id、允许写入与停止条件。仅计划到此交付目录和计划。
2. **核环境** 实际执行才查 URL、主机、库、迁移、有效配置、账号、RBAC、报告目录和确认词。凭据分离，仅经环境变量传入。
3. **同批读回** 只读复用已有批次。获准准备才按脚本生成来源、账号、任务、附件和来源驱动的事实。写后查数量、状态、权限、幂等与报告身份。
4. **走任务** 先查 readiness。局部只测命中项，整批按[完整覆盖](../plush-seed-import-governance/references/full-dataset-coverage.md#coverage-contract)核图片、恢复与纠正前后。目标试用绑定 attestation，发布另核版本、迁移、健康与就绪、冒烟、备份恢复和回滚。
5. **退出** 有授权先 dry-run，再取消、归档或停用允许的模拟源数据。保留已过账事实和审计。列出未清对象、路径与负责人。

<a id="acceptance-stop"></a>

## Stop Conditions / 停止条件

任一项命中，停止对应写入并留证。禁止跳步、旧报告替代、伪造空结果或通用 RPC 补写。

- 目标、库、有效配置、批次或报告版本不符，缺确认词、独立凭据或目标证明。
- 入口仅计划、已停用或不支持。需要直改生产库、绕权限和用例、上传真实原件、迁移发布或删除已过账事实。
- readiness 阻断、浏览器或 PDF 返回 4xx/5xx、关键读回不一致、人工项未确认。

## Validation / 验证要求

脚本变更先 `node --check` 再走[定向门禁](../plush-test-governance/SKILL.md#test-node-gate)。适用的目录、计划、写入、读回、就绪、浏览器、PDF 与退出报告绑定同批，保存到忽略的 `output/**` 或指定目录。排除凭据、完整 DSN、客户原件与未脱敏个人信息。

<a id="acceptance-output"></a>

## Output / 输出合同

以岗位和任务为行，按需对照数据、交互、PDF、人工结论与回执。区分可达、通过、失败与未验。标明档位、目标、批次、写入和清理。交付时分列试用、发布、恢复与签收。

## 执行流程 / Execution Guide

### 计划与环境准入 / plan

按验收目标选 profile，冻结范围与写入分类；Local plan 到计划输出即结束，不连接服务。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  scope["验收<br/>范围"]
  catalog["生成<br/>目录"]
  gate{"环境<br/>就绪？"}
  ready["进入<br/>验收"]
  planout["交付<br/>计划"]
  blocked(["记录<br/>阻断"])

  scope --> catalog
  catalog -->|Local plan| planout
  catalog -->|需要运行检查| gate
  gate -->|运行条件满足| ready
  gate -->|条件缺失| blocked
```

- `scope` [固定验收范围](#acceptance-profiles)
  - 前置条件：目标客户、能力或验收问题已明确。
  - 具体操作：确定 customer、target、profile、dataset/version/run id、允许写入、禁止路径和停止条件；保留其他会话改动。
  - 完成标准：本轮验收边界与无写入/模拟写入/目标写入/人工判断分类清楚。
  - 失败处理：范围或写入性质无法确定时先核对合同，不拿默认 profile 代替授权。
- `catalog` [生成当前目录](#acceptance-workflow)
  - 前置条件：范围与 profile 已明确。
  - 具体操作：读取当前脚本帮助和测试，生成 catalog JSON 与数据计划；数量、模板、账号与支持阶段均从现行合同读取。
  - 完成标准：清单和计划绑定当前范围，没有复制历史统计。
  - 失败处理：入口标明 retired、unsupported 或 plan-only 时保留该限制，不用旧报告替代。
- `gate` [核对环境门禁](#acceptance-workflow)
  - 前置条件：所选 profile 确实需要运行服务；Local plan 不进入此步。
  - 具体操作：核对 URL/host、DB、migration、客户配置 revision、账号/RBAC、独立凭据、报告目录和必要确认词。
  - 完成标准：环境、批次、凭据与允许动作相符，准备进入本地检查或目标专题。
  - 失败处理：身份不一致、凭据或 attestation 缺失时暂停相关执行，凭据不写命令日志、报告或仓库。
- `planout` [交付计划结果](#acceptance-output)
  - 前置条件：本轮仅要求 Local plan。
  - 具体操作：交付目录、数据计划和写入边界，记录未连接服务。
  - 完成标准：计划与请求范围一致，可供后续审查。
  - 失败处理：需要补充条件时只保留对应缺口；不自动升级 profile。

- `blocked` [记录阻断与缺口](#acceptance-stop)
  - 前置条件：需要运行检查，环境门禁未满足。
  - 具体操作：保留计划和已读取的环境证据，记录缺少的条件与未执行动作。
  - 完成标准：受阻范围及解除条件明确，未执行项保留待核状态。
  - 失败处理：凭据、环境身份或授权仍待核验时暂停依赖路径，只完成能独立查证的工作。

- `ready` [进入对应验收专题](#acceptance-profiles)
  - 前置条件：所选档位所需的环境、批次和授权核对通过。
  - 具体操作：按档位进入本地批次检查或目标试用。只读已有发布与签收材料时直接走目标专题的证据分支。
  - 完成标准：后续动作仍在同一档位和范围内。
  - 失败处理：目标、权限或版本变化时暂停依赖动作并复核。

### 数据与本地验收 / local

按已选 profile 复用或准备同一批数据，先 readiness 再执行清单内页面、PDF 和人工检查。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  dataset{"选择<br/>批次"}
  apply["准备<br/>数据"]
  readback["同批<br/>读回"]
  checks["页面与<br/>纸面"]
  report["验收<br/>结果"]

  dataset -->|复用已有批次| readback
  dataset -->|确需且已授权准备| apply
  dataset -->|数据不足且无写入依据| report
  apply -->|准备完成| readback
  apply -->|准备受阻或结果不明| report
  readback -->|已就绪且本轮包含验收检查| checks
  readback -->|已就绪且本轮只核对就绪| report
  readback -->|阻断已定位且授权修数据| dataset
  readback -->|仍不就绪| report
  checks -->|清单已核对或仍有阻断| report
  checks -->|数据已获准恢复| readback
```

- `dataset` [选择批次处理](#acceptance-workflow)
  - 前置条件：环境门禁通过，需要模拟批次或已有批次检查。
  - 具体操作：已有批次直接进入同批读回。只有本轮确需且已获准准备时，才转入准备模拟数据分支。
  - 完成标准：本次批次及处理方式唯一，读已有批次时沿用其数据身份。
  - 失败处理：脚本不支持或只提供计划时停止该写入，不能用临时 SQL、泛用 RPC 或局部事实填空。

- `apply` [准备授权模拟数据](#acceptance-workflow)
  - 前置条件：确需写入，脚本支持所选阶段，环境、计划及精确确认词符合本轮授权。
  - 具体操作：通过正式脚本准备账号、任务、附件和需要的模拟事实，保留同一批次报告。
  - 完成标准：写入可定位到同一 dataset/version/run id，可以进入读回与 readiness。
  - 失败处理：部分成功或结果不明时先核对现有状态，记录受阻项并停止依赖动作。
- `readback` [核对同批读回](#acceptance-workflow)
  - 前置条件：批次已有数据，或本轮写入已结束。
  - 具体操作：用同一 dataset/version/run id 核对数量、关系、状态、权限、幂等和报告绑定，运行 readiness。
  - 完成标准：所需数据满足且没有 blocker，模拟与真实事实区分。
  - 失败处理：关键读回不一致或 readiness 阻断时先修批次原因，不进入后续检查伪造空报告。
- `checks` [执行页面与纸面检查](#acceptance-workflow)
  - 前置条件：readiness 满足本次清单，正式试用账号可用。
  - 具体操作：按清单登录并核对默认页图片、业务任务、异常恢复、纠正和必要 PDF；分别记录可达、数据、交互、纸面与人工判断。
  - 完成标准：每项实际结果与同批证据对应，未执行明确标记。
  - 失败处理：4xx/5xx、错图、权限或交互失败时停止受影响路径并记录前后证据，修复后定向复验。
- `report` [形成验收结果](#acceptance-output)
  - 前置条件：本轮所需的就绪核对或验收检查完成，或已明确阻断。
  - 具体操作：保留 catalog、plan/apply/readback、readiness、browser/PDF 等实际报告，说明失败、未验证与待人工确认项。
  - 完成标准：本地批次结论可回查，未扩写为目标发布或客户签收。
  - 失败处理：缺少人工结果或完整证据时保持未完成，不由自动化替业务负责人确认。

### 目标证据与退出 / target

目标试用、正式发布和客户签收分别取证；清理只处理允许的模拟对象。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 50, "padding": 6}}}%%
  route["选择<br/>动作"]
  target["试用<br/>准入"]
  evidence["核对<br/>证据"]
  plan["退出<br/>计划"]
  report["交付<br/>结果"]
  close["退出<br/>留证"]

  route -->|目标试用| target
  route -->|只读核验| evidence
  route -->|仅退出清理| plan
  target -->|准入通过| evidence
  target -->|缺准入条件| report
  evidence -->|需要清理| plan
  evidence -->|仅核验或验收| report
  plan -->|计划通过且已授权| close
  plan -->|仅计划或条件缺失| report
  close -->|退出已读回| report
  close -->|部分完成或待核| report
```

- `route` [选择验收动作](#acceptance-profiles)
  - 前置条件：本次目标与已选 profile 已明确。
  - 具体操作：区分进入目标试用、只读已有发布或签收证据、退出模拟批次；按实际目标选择分支，不要求无关环境访问。
  - 完成标准：需要的动作及写入分类清楚，只读证据检查不会被升级成目标操作。
  - 失败处理：无法确定 profile 或授权时先核对当前合同，只暂停对应执行，不读取无关凭据。
- `target` [核对目标试用准入](#acceptance-stop)
  - 前置条件：本次确需 Target trial/UAT，目标访问与动作已授权。
  - 具体操作：核对 target attestation、隧道、独立凭据、批次及允许操作；迁移、发布与恢复的实际步骤由运行治理负责。
  - 完成标准：目标身份与本轮范围一致，访问和写入分类清楚。
  - 失败处理：缺证明、身份漂移或需要绕过权限时停止相关动作，不把本地配置当目标授权。
- `evidence` [区分交付证据](#acceptance-profiles)
  - 前置条件：已有目标试用或正式交付材料。
  - 具体操作：目标报告绑定 attestation；正式发布另核对 commit/image、migration、health/ready、smoke、备份恢复与 rollback；签收读取真实业务负责人结果。
  - 完成标准：目标试用、发布、恢复和客户确认分别有依据。
  - 失败处理：只有本地或历史报告时保留目标未验证，不拼接成当前已交付。
- `plan` [审查退出计划](#acceptance-workflow)
  - 前置条件：本轮需要 retire/cleanup 且范围已授权。
  - 具体操作：先 dry-run，核对对象、引用、批次和生命周期；只取消、归档或停用允许的模拟源数据。
  - 完成标准：计划不会物理删除已过账事实、审计或其他批次。
  - 失败处理：目标、引用或归属不清时保留对象，不扩大清理或规避正式入口。
- `close` [退出并记录结果](#acceptance-output)
  - 前置条件：退出计划有效且仍符合授权。
  - 具体操作：通过正式入口执行适用退出并读回，保存报告路径、未清对象、后续负责人和各层实际 verdict。
  - 完成标准：退出结果可核对，敏感资料未进入报告，剩余事项明确。
  - 失败处理：部分成功或未知结果先读回再恢复；没有完成证据时不能宣称已清理或已签收。

- `report` [交付所选验收结果](#acceptance-output)
  - 前置条件：已取得适用证据，或明确了未执行与阻断状态。
  - 具体操作：按岗位、任务和同批证据列出试用、发布、恢复、人工确认或清理结果。缺口留在对应项旁。
  - 完成标准：证据对应目标与批次，交付结论与实际签收范围一致。
  - 失败处理：欠缺目标或真实人工证据时保留对应未确认状态。

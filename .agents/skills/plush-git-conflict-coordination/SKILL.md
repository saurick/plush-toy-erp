---
name: plush-git-conflict-coordination
description: 本地提交冲突协调（plush-toy-erp）。已授权本地提交遇到混合改动、跨会话依赖或入口冲突时，由当前提交会话核清、验证并串行提交。Use for local Git conflict resolution without messaging other chats.
---

<a id="plush-git-conflict-coordination"></a>

# 本地提交冲突协调 / Plush Git Conflict Coordination

**仅处理已获本地提交授权的冲突。** 在当前会话核对片段、验证候选并串行提交。无冲突直接走[本地提交入口](../../../scripts/README.md#git-commit-entry)。

<!-- dev-docs:overview -->

| 片段状态 | 继续做什么 | 保留什么 |
| --- | --- | --- |
| 已提交 | 读回 SHA | 不重复纳入 |
| 范围明确、依赖齐全 | 隔离验证候选 | 排除其他目标 |
| HOLD、归属未清或仍在写 | 只继续独立目标 | 原片段、暂存与受影响依赖 |
| 锁或索引异常 | 核对操作者与基线 | 原锁、索引和现场 |

<a id="host-capabilities"></a>

## 读取已有交接 / Handoff Evidence

归属或依赖仍有疑问，才只读已有交接并对照实际差异。缺工具时继续本地证据充分的部分。不联系、唤醒、等待或探查其他会话是否在线。

<a id="git-authority"></a>

## Trigger and Authority

混合片段、跨会话依赖或 `[commit-scope:coordination]` 只定位问题，不授权合并、提交或推送。按 `$git-closeout-coordination` 核验原生锁。共享 index 只由项目入口写入。

**暂缓按批次和片段生效。** 仅用户能明确解除。允许只读核对依赖，禁止修改、暂存或提交暂缓内容。验证通过、其他会话称已就绪均不解除。

<a id="git-contact"></a>

## 核对当前差异 / Inspect Changes

先等失败进程退出并释放互斥。只读核对 HEAD、分支、index、锁与实际差异。混合文件按“片段、归属依据、必要依赖、处理结果”对照。依赖不可分时指出被卡住的目标。无新证据不能只换 `--base` 重试。

<a id="git-validation"></a>

## Resolve and Validate

<!-- dev-docs:checks -->

- **完整** 实现、调用方、测试、文档和生成物一起核对。独立目标分批，紧密依赖不拆。
- **隔离** 固定 HEAD 加精确候选，在一次性独立副本修复和验证。混合生成物从候选重建并核对语义。
- **保全** 必要回写只用已审最小补丁，前后比对指纹。遇活动锁、未知写入、分支或索引变化先查操作者，不删锁、不清暂存、不 stash 或回退。

<a id="git-closeout"></a>

## Commit and Close

复读基线、index、锁、片段与授权。已提交先核 SHA，未提交的可分候选仅从仓库根走正式入口，保留 hooks。

```bash
python3 scripts/git-hooks/commit-scope.py --base <已审查完整SHA> --message '<中文提交说明>' --patch <精确补丁>
```

对照候选与实际提交树，报告 SHA、hooks、验证范围、剩余暂存和工作区差异。只在当前会话列待决定项和被动交接，不推送，不启动监控。

## 执行流程 / Execution Guide

### 授权与冲突核清 / coordinate

只处理已授权本地提交中的真实重叠或依赖；无冲突提交使用项目正式入口。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  authority["核对<br/>授权"]
  identity["查冲突"]
  handoff["只读<br/>交接"]
  candidate["划定<br/>候选"]
  hold(["保留<br/>现场"])

  authority -->|已授权| identity
  authority -->|未授权或本组暂缓| hold
  identity -->|本地证据足够且可分离| candidate
  identity -->|归属或依赖待核| handoff
  identity -->|活动锁或索引异常| hold
  handoff -->|能安全分离| candidate
  handoff -->|仍有不可分依赖| hold
```

- `authority` [核对提交授权](#git-authority)
  - 前置条件：本轮请求涉及本地提交或已触发项目冲突诊断。
  - 具体操作：核对当前目标的 commit 授权、精确批次和 HOLD；实现、验证绿色与交接都不产生提交或 push 授权。
  - 完成标准：允许与暂缓范围明确，无冲突目标可走正式提交入口。
  - 失败处理：未授权或暂缓内容保持原状；只有用户能补授权或解除 HOLD。
- `identity` [读取冲突现场](#git-contact)
  - 前置条件：本地提交已授权。
  - 具体操作：只读核对 HEAD、index、index.lock、精确 diff 和已有交接；先结束失败提交进程并释放互斥，再判断重叠与依赖。
  - 完成标准：已定位具体文件与片段，能判断哪些可以独立提交。
  - 失败处理：现场变化、活动锁或 index 异常时保留现场，按全局 Git 流程核验，不删锁或只改 base 重试。
- `handoff` [只读核对已有交接](#host-capabilities)
  - 前置条件：当前差异留下具体的归属或依赖疑问。
  - 具体操作：将已有交接中的路径、片段、授权和暂缓项与当前差异对照。
  - 完成标准：能说明哪些片段属于本组，哪些仍需保留。
  - 失败处理：缺少交接或证据矛盾时，保留受影响的片段，在当前会话说明原因。
- `candidate` [划定完整候选](#git-authority)
  - 前置条件：当前会话已核清候选的归属与授权。
  - 具体操作：按实现、调用方、测试、文档和必要生成物形成最小完整依赖，排除无关与暂缓 hunk，进入候选验证专题。
  - 完成标准：候选可解释、边界明确；作者 ready 不替代授权。
  - 失败处理：不能分离 HOLD 或归属不明的依赖时只暂停对应目标，不回退或暂存他人内容。

- `hold` [保留受影响现场](#git-authority)
  - 前置条件：授权未取得、暂缓未解除、写入冲突仍在，或存在不可分离的依赖。
  - 具体操作：保持受影响片段及共享 index 的状态，保存当前证据。只继续有授权且能独立验证的目标。
  - 完成标准：具体阻断原因、路径和保留范围可回查。
  - 失败处理：锁或索引状态仍未知时沿全局 Git 流程核验，保持相关提交暂停。

### 候选验证与提交 / commit

在固定基线验证精确候选，再由单一操作者通过 commit-scope 串行提交；本流程不推送。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 54, "nodeSpacing": 50, "padding": 6}}}%%
  isolate["验证<br/>候选"]
  review["复核<br/>现场"]
  commit["正式入口<br/>提交"]
  readback["回读<br/>提交"]
  receipt["本会话<br/>报告"]
  hold(["暂停<br/>本组"])

  isolate --> review
  review -->|授权有效且候选与现场一致| commit
  review -->|已提交| readback
  commit -->|提交成功| readback
  readback --> receipt
  review -->|已核清待复验| isolate
  review -->|漂移或暂缓| hold
  commit -->|失败或待核| hold
```

- `isolate` [验证精确候选](#git-validation)
  - 前置条件：授权、归属与完整依赖已核清。
  - 具体操作：使用一次性独立副本验证“当前基线加本组候选”，生成物从候选源码生成；核对最小充分检查与前后指纹。
  - 完成标准：候选独立验证通过，不依赖混合工作区或历史绿色。
  - 失败处理：在当前会话修正授权范围内的候选并复验，保留共享原件、index 与暂缓内容。
- `review` [复核最新现场](#git-closeout)
  - 前置条件：隔离候选与必要回写已验证。
  - 具体操作：重读 HEAD、index、锁、授权、HOLD 和 scoped diff，核对候选与已审基线；如内容已提交则回读 SHA。
  - 完成标准：待提交范围与现场仍一致，确认单一 index 操作者。
  - 失败处理：版本、分支或写入漂移时停止相关提交；没有新证据不原样重试。
- `commit` [走正式提交入口](#git-closeout)
  - 前置条件：最新现场、候选与基线均已审查且本地提交已授权。
  - 具体操作：使用 `python3 scripts/git-hooks/commit-scope.py --base <已审查完整SHA> --message <中文提交说明> --patch <精确补丁>`，由入口处理暂存、互斥和 hooks。
  - 完成标准：入口成功生成预期提交，hooks 有完整结果。
  - 失败处理：冲突、hook 或锁检查失败时保留现场并读取原因，不裸 stage/commit、跳过 hooks 或清空他人暂存。
- `readback` [回读实际提交](#git-closeout)
  - 前置条件：提交入口报告成功，或已定位纳入候选的提交。
  - 具体操作：核对实际 SHA、提交树、路径/hunk、hooks、剩余工作区和暂存，确认范围外内容未纳入。
  - 完成标准：实际提交与授权候选一致，保留项明确。
  - 失败处理：发现异常先保全并说明，不擅自 reset、rebase、强推或改写历史。
- `receipt` [在本会话报告结果](#git-closeout)
  - 前置条件：提交与剩余现场已核对。
  - 具体操作：在当前会话按片段对照已提交与保留项，列 SHA、验证结果和未推送状态。
  - 完成标准：用户能查到本次提交包含的改动，以及保留了哪些片段。
  - 失败处理：无法核清的部分记录具体路径和原因，不触发跨会话追问。
- `hold` [暂停受影响的提交](#git-closeout)
  - 前置条件：授权、现场或提交结果无法确认。
  - 具体操作：保留暂存与工作区，核对实际提交树、锁和入口诊断。
  - 完成标准：说明本组阻断原因，独立目标可继续。
  - 失败处理：缺少新证据时不重试，不以其他入口写入。

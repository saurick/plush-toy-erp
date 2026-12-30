# yoyoosun Evidence 说明 / Evidence Guide

本目录保存 yoyoosun 私有化部署的脱敏 evidence 模板和发布记录。Evidence 用于证明某次发布、migration、备份恢复或 smoke 的输入、输出和结果，而不是保存真实数据本体。

新发布证据使用唯一合同 `plush.release-evidence/v1`。既有目录未声明该字段时保留为 `legacy` 历史记录，不用当前门禁追补；重新发布应创建新日期目录。

<!-- dev-docs:overview -->

| profile | 用途 | 额外要求 |
| --- | --- | --- |
| `base-release` | 普通代码发布与客户配置激活前底线 | 运行身份、health / ready、镜像、迁移状态、当前备份、基础 smoke 和回滚方案；迁移或恢复流程变更时追加演练 |
| `customer-trial-acceptance` | 客户试用或交付前验收 | 恢复与回滚演练、客户签收、凭据轮换、岗位登录、SMS、PDF 和客户配置读回 |

生产 `production-133` 使用 `base-release`；客户岗位验收另绑定同一固定版本记录，不调用固定测试凭据轮换。`customer-trial-acceptance` 仅适用于 demo/test；生产提交该 profile 会在生成或读取凭据前被拒绝。

<a id="legacy-target-records"></a>

## 既有发布与恢复回执

以下记录绑定当时的执行范围。核对当前环境时，从[操作回执](../../../scripts/deploy/README.md#operation-真源)和[发布记录](/__dev/version-center?view=history)按目标与版本查找。

| 日期与事项 | 原始入口与证据范围 |
| --- | --- |
| 2026-06-08 业务事实 | 早期目标发布回执记录运行检查及迁移 `20260608134530`。该次记录缺明确的迁移前备份回执。 |
| 2026-06-09 岗位任务、行业模板与私有化客户包 | 三份分别绑定当日目标和制品的技术发布回执。岗位试用中的写入用模拟数据。 |
| 早期试用和业务事实验收步骤 | 模拟试用结果与当时的执行手册。客户签收须按固定版本另取受控回执。 |
| 2026-10-09 至 2026-11-04 固定版本发布与恢复 | 操作终态查正式 operation store。2026-10-17 的逐次发布与恢复记录保留在下方 Git 快照；2026-11-04 的 demo/test 发布绑定 `2026.11.04-1 / 060260219`，独立控制台的同轮部署只证明该版本。 |

在完整仓库可用以下命令读取早期客户记录索引、目标发布过程和原交接。

```bash
git show ceda561cc4349208665c8fd07f646e7045bb1e64:docs/archive/customer-evidence/yoyoosun/README.md
git show ceda561cc4349208665c8fd07f646e7045bb1e64:docs/archive/progress-2026-10-22-release-history.md
git show ceda561cc4349208665c8fd07f646e7045bb1e64:progress.md
```

第一条列出六份原路径。用同一提交和对应原路径读取正文。GitLab 平台升级与异机副本的历史恢复另见 [GitLab 运维](../../../server/deploy/gitlab/README.md#gitlab-maintenance-receipts)。

## 可以记录

- `releaseId`、完整 `productCommit`、image digest。
- production preflight 脱敏结果，不保存真实 `.env` 或 secret。
- migration before / after version。
- backup id、大小、hash、存储位置 alias。
- `customer-trial-acceptance` 的 `credential-rotation-report.json` 使用既有凭据回执合同；`base-release` 不要求该文件。
- 备份恢复演练状态、恢复目标 alias、命令摘要 alias、备份大小 / hash、migration status、pending files 和 smoke query 状态。
- smoke 项目、状态、时间、公网 endpoint alias、后端 endpoint alias、可复核 target、URL / path 检查的 HTTP status 和脱敏失败原因；如本次发布激活客户配置 revision，smoke report 还应包含 `jsonrpc:customer_config.get_effective_session` 检查，记录期望 revision、token 来源 env 名和 `responseBodyStored=false`，不保存 token 或响应正文；真实 smoke report 必须有非空 checks，且每条 check 都通过。
- rollback / forward-fix 演练步骤、post-check smoke report 路径、post-check smoke 数量、目标 release alias 和脱敏结论；若本次演练覆盖客户配置激活或回滚，还应记录 post-check `customer-config-effective-session` 读回验证。
- known limitations、acceptance checklist 和操作人角色。

## 禁止记录

- 真实 `.env`、密码、token、SSH key、证书私钥。
- 数据库 dump、备份文件、附件原件。
- 客户 raw Excel / PDF / JPG / PNG。
- 未脱敏截图、完整客户日志、客户敏感订单明细。
- 完整 DSN 或长期有效下载链接。

## 模板

- `releases/release-evidence-template.md`
- `releases/release-signoff-checklist-template.md`
- `releases/rollback-forward-fix-plan-template.md`
- `rollback-rehearsal-report.json` 由 `collect-evidence.sh` 保守生成占位；本轮需要演练时必须替换为真实结果，适用条件见 [发布记录](releases/README.md)。
- `migrations/migration-evidence-template.md`
- `backups/backup-evidence-template.md`
- `smoke/smoke-test-report.example.json`

真实发布记录建议放在 `evidence/releases/<YYYY-MM-DD>/`，提交前必须确认脱敏。

发布 evidence 草稿可用资料包脚本生成：

```bash
bash scripts/deploy/collect-evidence.sh \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --profile <base-release|customer-trial-acceptance> \
  --release-id <release-id> \
  --output deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>
```

草稿生成后可以先跑只读 status，判断目录是 `missing / legacy / unsupported-contract / incomplete / draft / attention / ready`，并查看缺失 artifact、gate 错误数量和下一步命令：

```bash
node scripts/deploy/release-evidence-status.mjs \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --profile <base-release|customer-trial-acceptance> \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>
```

status 不执行发布、不读取真实 `.env`、不恢复备份、不跑 migration、不调用后端、不做 smoke，也不执行 rollback / forward-fix；JSON 输出会带 `scope.evidenceOnly=true`、`readyMeaning` 和 `notProvenByThisHelper`，明确 `ready` 只表示该 evidence 目录通过 release evidence gate，不证明 status 脚本执行过真实目标环境发布、migration、smoke、恢复演练或回滚 / 前向修复演练。

最终是否可进入客户试用或交付仍以 `release-evidence-gate.mjs` 通过为准。

### 按发布类型判断必备证据

门禁按所选 profile 校验。两档都要求真实运行时 preflight、完整 40 位 `productCommit`、镜像 digest、当前备份、migration before/after、基础 smoke 和回滚方案。

普通发布无迁移且经复核 `recoveryProcedureChanged=false` 时，不要求重复恢复 / 回滚演练或客户签收；迁移、恢复流程变更及客户验收仍须完成演练。所有适用材料绑定同一 `releaseId`、environment 与 backup identity。

详细条件由 [发布记录](releases/README.md) 与 `release-evidence-gate.mjs` 维护。

### 跨迁移版本的恢复核对

恢复链跨越 `20260714055504` 时，还必须先在 restored DB 完成 populated upgrade read-only audit；`backup-evidence.md`、backup restore 的 restore / summary 和 `command-summary.txt` 必须同时记录 `populatedUpgradeAuditStatus=passed`，步骤必须包含 read-only audit。

release gate 会交叉核对这些字段，不能只靠迁移最终版本或人工备注补证。

恢复链跨越 `20260714055825` 时，还必须在 apply 前完成 customer config cutover read-only audit；上述四处必须同时记录 `customerConfigCutoverAuditStatus=passed`，步骤必须包含 customer config cutover read-only audit。发现遗留流程实例或任务配置 revision 锚点时必须停止并人工治理，恢复脚本不会自动清理生产数据。

```bash
bash scripts/deploy/production-preflight.sh \
  --profile <base-release|customer-trial-acceptance> \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --env-file server/deploy/compose/prod/.env \
  --out deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>/production-preflight-report.json
```

```bash
SOURCE_POSTGRES_DSN="$(cd server && make print_db_url)" \
  bash scripts/deploy/run-backup-restore-rehearsal.sh \
    --release-id <release-id> \
    --environment <environment> \
    --out output/customers/yoyoosun/backup-restore-rehearsal
```

```bash
node scripts/deploy/release-evidence-gate.mjs \
  --customer yoyoosun \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --profile <base-release|customer-trial-acceptance> \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>
```

需要给自动化或交接脚本读取 gate 结论时可追加 `--json`；输出会包含 `scope.evidenceOnly`、`readyMeaning` 和 `notProvenByThisGate`，明确 gate 只校验已脱敏证据目录，不执行目标环境发布、migration、smoke、恢复演练、回滚 / 前向修复或客户配置激活。

如果本次发布包含客户配置 revision 激活，还必须用已生成的 runtime manifest 叠加同一份 release evidence 做激活前门禁：

```bash
node scripts/deploy/customer-config-activation-gate.mjs \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>
```

该门禁只检查 manifest 与发布证据是否可进入激活，不会连接后端、不执行 `activate_customer_config`、不跑 migration、不恢复备份、不导入业务数据；目标发布及本轮适用的恢复演练仍必须独立完成。

release evidence 目录还必须包含 `customer-config-manifest-evidence.json`，其中 `manifestSha256` 要等于当前 runtime manifest 的 `sha256:<64-hex>`，`manifestPath` / `releaseReport` 只保存仓库相对路径，并声明 `reviewStatus=approved`、`containsSecrets=false`、`containsRawCustomerRows=false`、`containsRawCustomerFiles=false`。

这样激活门禁会证明“这份证据”绑定的是“这一份 manifest”，而不是复用一份泛化发布证据；草稿目录如果适用的 release evidence、smoke 或验收签收尚未通过，不应写成 `approved`。

生成该文件时使用：

```bash
node scripts/deploy/customer-config-manifest-evidence.mjs \
  --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \
  --release-report output/customers/yoyoosun/customer-config-release/customer-config-release-report.json \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD> \
  --review-status approved \
  --reviewer <reviewer-name>
```

`--release-report` 可省略；提供时会额外校验 report 里的 `manifestSha256` 与当前 manifest 一致。未传 `--review-status approved` 时脚本默认生成 `draft`，不能通过 activation gate。

## 客户配置发布就绪检查

发布前或发布后声明“客户配置发布包 ready”时，必须再跑聚合 readiness gate。发布前不带执行报告即可证明 manifest、manifest evidence、release evidence 和 activation gate 同时通过：

```bash
node scripts/deploy/customer-config-release-readiness.mjs \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>
```

生成执行器报告后，追加 `--release-report`；如果要声明已经执行 publish，再追加 `--require-executed`；如果要声明 active revision 已生效，再追加 `--require-activated`。

`--require-activated` 同时核对以下证据：

1. 执行器报告的 `effectiveSessionVerification.status=verified`：activate 后已读回 `get_effective_session`，active revision、非空页面投影和字段策略 surface 与 manifest 对齐。
2. 本目录 `smoke-test-report.json` 包含目标环境 `customer-config-effective-session` 检查，revision 与当前 manifest 匹配。
3. 执行器报告和目标 smoke report 的 `backendEndpointAlias` 一致，避免把本地执行报告拼接为目标环境证据。

```bash
node scripts/deploy/customer-config-release-readiness.mjs \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD> \
  --release-report output/customers/yoyoosun/customer-config-release/customer-config-release-report.json \
  --require-activated
```

readiness gate 只聚合脱敏证据和 report，不访问后端、不执行 migration、不恢复备份、不导入业务数据；`--require-executed` 会要求执行器报告写有脱敏 `backendEndpointAlias`，`--require-activated / --require-rollback` 还要求该 endpoint 与目标 smoke report 一致。

需要给自动化或交接脚本读取时可追加 `--json`，输出中的 `scope.evidenceOnly`、`readyMeaning` 和 `notProvenByThisGate` 会明确它没有执行目标发布、migration、恢复、smoke、回滚或 Workflow / Fact 写入。

目标 smoke 证据已经存在也仍不能替代目标环境真实发布、恢复演练、smoke 或回滚 / forward-fix 判断。

证据和计划确认后，可用客户配置发布执行器生成 report-only 计划或显式执行 JSON-RPC：

```bash
node scripts/deploy/customer-config-release-execute.mjs \
  --deployment-target <demo-133|customer-test-133|production-133> \
  --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \
  --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD> \
  --out output/customers/yoyoosun/customer-config-release
```

真实执行必须额外提供 `--execute`、`--backend-url`、`CUSTOMER_CONFIG_ADMIN_TOKEN` 或管理员账号密码，并设置 `CUSTOMER_CONFIG_CONFIRM=PUBLISH_YOYOOSUN_CONFIG` 或 `CUSTOMER_CONFIG_CONFIRM=ACTIVATE_YOYOOSUN_CONFIG`。

如果 publish 已成功，只补跑激活时使用 `--activate-only`，避免重复 publish。activate / rollback 执行成功后，执行器会用同一管理员身份调用 `get_effective_session` 并把投影验证写入 report。

执行器只走 `customer_config` JSON-RPC，不上传 raw 文件、不直写数据库、不导入业务数据、不替代 migration / smoke / rollback。

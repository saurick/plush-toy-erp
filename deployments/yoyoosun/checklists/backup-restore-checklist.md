# yoyoosun 备份恢复检查 / Backup Restore Checklist

一份可恢复的证据同时覆盖数据库与附件。完成备份、异地读回和恢复演练后，各自按清单保留结果。

<!-- dev-docs:overview -->

| 环节 | 应读回的证明 |
| --- | --- |
| 备份 | 同一窗口的 PG、附件和 manifest 绑定版本、校验值和恢复点 |
| 异地副本 | 确认独立挂载和校验值，读回计划任务及告警状态 |
| 恢复演练 | 在获准的目标恢复配套文件并通过审计，保存真实结论 |

## 备份

- [ ] 备份脚本或运维命令已确认。
- [ ] 备份目录存在。
- [ ] 数据库备份生成。
- [ ] 同一停写窗口的 S3 附件文件备份和 manifest 已生成，并与本次 PG dump、release / migration 身份绑定。
- [ ] 备份 hash 已记录。
- [ ] 备份大小已记录。
- [ ] 备份加密状态已记录。
- [ ] 备份存储位置只记录 alias，不记录真实 access key。
- [ ] 异地目录存在同名 dump 与 checksum，且 hash 复核一致。
- [ ] 异地目录固定挂载标记有效，且与本地备份目录不在同一文件系统；挂载缺失时任务会失败而不是回写本地盘。
- [ ] `latest-status.env` 为 `passed`，systemd failed unit / `BACKUP_FAILURE` 已接入宿主监控。
- [ ] 备份文件未提交到 Git。

## 恢复演练

- [ ] 恢复目标是隔离测试库或明确恢复窗口。
- [ ] 恢复前确认 backup id 和 hash。
- [ ] 已执行 `run-backup-restore-rehearsal.sh` 或等价真实恢复命令。
- [ ] 已在 restored DB 上依次执行 populated upgrade 与 customer config cutover read-only audit；任一审计失败时未执行 migration apply。
- [ ] 恢复后 migration status 正常。
- [ ] 每周恢复检查使用异地副本，报告为 `plush.scheduled-backup-restore-check/v2` 且 `status=passed`。
- [ ] 配套附件已恢复到新的 S3 bucket，逐对象 `verify` 通过；PG 定时恢复报告不代替文件恢复证据。
- [ ] 恢复后 smoke query 通过。
- [ ] 恢复后 web / server 健康检查通过。
- [ ] `command-summary.txt` 已生成，只记录脱敏命令摘要，不包含完整 DSN、secret、dump 内容或客户 raw rows。
- [ ] `backup-restore-report.json` 已生成，包含 `backupCreated=true`、`restoreCompleted=true`、`migrationStatus=ok`、`smokeQueryStatus=passed`。
- [ ] 跨越 `20260714055504` 时四处 `populatedUpgradeAuditStatus` 均为 `passed`；跨越 `20260714055825` 时四处 `customerConfigCutoverAuditStatus` 均为 `passed`，步骤含对应 read-only audit。
- [ ] `artifacts.backupEvidence`、`artifacts.preMigrationStatus`、`artifacts.migrationStatus`、`artifacts.commandSummary` 均指向当前 evidence 目录内真实存在的相对路径。

## 收口

- [ ] RPO / RTO 记录为实测或待演练，不虚假承诺。
- [ ] 失败项和后续修复项已记录。
- [ ] evidence 无 secret、dump 内容或客户敏感明细。

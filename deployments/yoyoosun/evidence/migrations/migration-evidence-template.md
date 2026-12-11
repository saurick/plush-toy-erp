# yoyoosun Migration Evidence / 迁移证据模板

把同一发布前后的迁移版本、审计及执行结果记在一份回执内。

<!-- dev-docs:overview -->

1. 登记本次目标、固定发布版本和迁移执行前身份。
2. 填写计划、预检与执行端实际读回的前后版本、结果及证据入口。
3. 异常保留失败点、是否发生写入及恢复条件，再按实际状态决定后续。

## 基本信息

| 字段 | 值 |
| --- | --- |
| releaseId |  |
| productCommit |  |
| environment |  |
| operatorRole |  |
| startedAt |  |
| finishedAt |  |

## 版本

| 项目 | 值 |
| --- | --- |
| migrationBefore |  |
| migrationAfter |  |
| currentVersion |  |
| pendingFiles |  |
| dirtyState |  |

## Release Gate 摘要

下面两行必须与本次 `release-evidence.md` 的 `migrationAfter` 对齐，并可复制为同批次 `migration-status.txt`：

```text
Current Version: 待填写，必须等于 release evidence 的 migrationAfter
Pending Files: 待填写，发布后必须为 0
```

## 命令摘要

```text
sh migrate_online.sh --status-only
sh migrate_online.sh --apply
```

不要记录完整 DSN、密码、migration SQL 全文、客户业务数据明细或 raw rows。

## 输出摘要

```text

```

## 失败与回滚

| 项目 | 值 |
| --- | --- |
| failed |  |
| errorSummary |  |
| rollbackRequired |  |
| backupId |  |
| rollbackEvidence |  |

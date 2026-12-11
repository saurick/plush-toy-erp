# yoyoosun Backup Evidence / 备份证据模板

把本次数据库、附件与可恢复副本绑定到唯一的备份和目标身份。

<!-- dev-docs:overview -->

1. 记录与目标、固定版本和停写窗口对应的备份身份。
2. 核对 PG 与附件为同一恢复点，登记配套 manifest、校验值、保管位置别名及恢复验证结果。
3. 校验失败或缺少附件证据时保留真实缺项，未取得恢复结果时保留待核对状态。

## 基本信息

| 字段 | 值 |
| --- | --- |
| backupId |  |
| backupTime |  |
| backupPurpose |  |
| environment |  |
| operatorRole |  |
| releaseId |  |
| migrationVersion |  |

## 备份摘要

| 项目 | 值 |
| --- | --- |
| databaseBackupSize |  |
| databaseBackupHash |  |
| attachmentSnapshot | included-in-database-backup |
| storageLocationAlias |  |
| encryptionEnabled |  |
| retentionPolicy |  |

只记录 alias、hash、大小和状态；不要记录真实下载链接、access key、dump 内容或附件原件。

## 恢复验证

| 项目 | 值 |
| --- | --- |
| restoreTestStatus |  |
| restoreTarget |  |
| restoreMigrationVersion |  |
| smokeQueryStatus |  |
| webSmokeStatus |  |
| verifiedAt |  |

## 结论

- [ ] 备份可用于本次发布 / migration 回滚。
- [ ] 备份存在缺陷，不得作为唯一回滚依据。

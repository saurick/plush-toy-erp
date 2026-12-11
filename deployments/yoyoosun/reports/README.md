# yoyoosun 运行报告 / Runtime Reports

这里登记可提交的脱敏运行报告或样例。发布、服务检查和恢复各看对应报告。

<!-- dev-docs:overview -->

| 核对事项 | 报告示例 |
| --- | --- |
| 发布前版本和目标条件 | `latest-preflight-report.json` |
| 服务与业务入口基本可用 | `latest-smoke-test-report.json` |
| 备份与恢复的结果 | `latest-backup-restore-report.json` |
| 常规运行巡检 | `latest-weekly-inspection-report.json` |

真实报告提交前必须确认：

- 不包含真实 secret、完整 DSN、token、cookie 或 Authorization header。
- 不包含客户 raw rows、未脱敏截图、完整日志或备份文件。
- 只保留版本、hash、状态、数量摘要和脱敏失败原因。

本目录不保存数据库 dump、附件原件、真实 `.env` 或客户原始文件。

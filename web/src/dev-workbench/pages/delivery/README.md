<a id="交付运行页面"></a>

# 交付运维页面

侧栏常驻交付核对、客户配置、版本与发布、安全与恢复。

候选资格将发布状态和准备条件放在同一张核对表，待核对筛选只改变可见行。安全核验在流程、状态、明细和恢复路径间切换，流程节点和核验对象独立保留。恢复证据随恢复路径查阅。版本操作记录等用户打开后再显示详情。

[交付概览](../DevWorkbenchAreaPage.jsx)按环境展示核对图和版本对照。点节点看说明及入口，切换到[明细表](/__dev/delivery?format=table)按状态筛选客户配置、固定版本与制品、数据结构与迁移、目标环境、备份与恢复、发布回执六项检查。[数据库迁移](../DevDatabaseMigrationPage.jsx)、[版本发布](../DevVersionCenterPage.jsx)和[安全与恢复](../DevDrillRecoveryPage.jsx)各自组织范围、当前操作与结果。客户配置沿用相邻的[客户配置模块](../customer-config/README.md)。

<!-- dev-docs:overview -->

| 模块                                             | 责任                                                         |
| ------------------------------------------------ | ------------------------------------------------------------ |
| `DeliveryWorkspace.jsx`                          | 按目标核对工作区和运行版本，汇总配置、制品、迁移和恢复证据 |
| `delivery-workflow.css` | 交付核对与环境证据的局部布局                   |
| `migration/`                                     | 状态读取与动作生命周期、升级路径、运行检查、记录、确认与详情 |
| `version/useVersionCenterRoute.jsx`              | URL 视图、历史筛选与前进后退                                 |
| `version/useVersionCenterState.jsx`              | 客户范围、只读快照、请求保护和详情读取               |
| `version/useOperationHistory.jsx`               | 全部留存操作的服务端分页、筛选、统计及过期请求保护           |
| `version/OperationEvidence.jsx`                 | 目标检查回执、迁移与恢复范围、版本身份与归档状态        |
| `version/buildVersionCenterModel.mjs`            | 复用正式合同计算制品、目标、发布资格与操作详情               |
| `version/` 其他模块                              | 版本与记录列表、当前任务、制品核对和操作详情       |
| `recovery/`                                      | 核验数据生命周期、安全清单、计划演练和只读详情     |

编号用于真实的办理顺序。数据库节点只展示已有证据给出的状态；普通导航和阅读不会产生完成证据。安全核验、恢复演练、备份记录常驻。

| 工具 | 视图和恢复 |
| --- | --- |
| [数据库迁移](/__dev/database-migration) | `view=migration\|runtime\|history` 恢复升级、运行检查和记录。步骤状态凭 operation 读回。迁移工具或后端故障仍可查只读结果。[六步升级](../../../../../server/docs/ent.md#shared-dev-upgrade) |
| [版本中心](/__dev/version-center) | `view=overview\|versions\|topology\|history` 与 `target` 恢复视图和环境。候选资格查准备条件，版本表按范围和版本号或 SHA 筛选，[部署拓扑](/__dev/version-center?view=topology)查节点读回。发布记录按目标或共享制品隔离，分布条使用筛选后的总计数，表格只提供查看详情。切换目标取消旧读取，结果不明先查操作记录。[Operation 真源](../../../../../scripts/deploy/README.md#operation-真源) |
| [发布指引](/__dev/version-center/guide) | [发布判断](/__dev/version-center/guide#dev-version-guide-conditions-title)可切换三个分支。推演不调用发布接口。Git 与发布各走既有批准入口。 |
| [安全与恢复](/__dev/drill-recovery) | 安全、演练和备份各有独立视图。结果凭当前证据，失败时上次记录只供查阅。[证据与时效](../../../../../docs/engineering/security/运维安全与勒索恢复.md#recovery-drill-evidence) |

交付核对的图和表、版本与发布的「发布检查」共用 `ReleaseDocumentNotice`。新发布前从[待复核文档](/__dev/docs?sync=review)核对来源，在仓库根执行 `node scripts/docs/check-document-sync.mjs --verify` 并刷新。检查失败或读取中不能沿用上次通过结论。见[发版条件](../../../../../docs/engineering/部署约定.md#release-document-check)。

各页保留当前目标、严重阻塞、未结束操作及刷新状态。版本页只读核对制品、目标和操作记录。发布、部署、重建和回滚走[正式运维入口](../../../../../scripts/deploy/README.md#operation-真源)。目标环境的迁移结果在「环境核验」查阅。本地「交付核对 → 数据库迁移」下设数据库升级、运行检查、操作记录，恢复模式直接进入迁移工具。隔离恢复回执可整理补证任务草稿。整理草稿不执行恢复或切回。

## 部署与恢复证据

交付概览从真实回执旁链接到设计推演和指引。环境核验先展示目标证据，再查拓扑。安全检查默认列对象、状态与下一步，核验明细补充要求和证明，与应用回滚、配置回退和成套恢复的适用范围分节。恢复演练与备份面板共用回执表。只有同一编号、目标、客户、环境和运行版本的有效证据才能标记已核验。版本列表按行展示制品保留与可用性。发布核验先呈现候选判断。迁移当前准备结果与确认步骤相邻，事务与恢复图直接显示在升级步骤下方。

客户配置在对照区核对基线、字段和来源。「整包校验」查工作区结构和已有样本报告。「影响分析」右栏可切换到候选配置影响图。发布交接按已选目标与批次查检查结果及执行器交接。日常迁移页只读，本机启动恢复模式下才提供准备、确认与重启。

演练清单在读取期间只显示核验进度和操作风险。当前建议与行标共用同一项有效判断，详情可查频率、触发条件和所需证据。判定见[演练证据与复核期限](../../../../../docs/engineering/security/运维安全与勒索恢复.md#recovery-drill-evidence)。

交付摘要按[证据用途与所选目标](../../../../../docs/engineering/部署约定.md#delivery-evidence-scope)展示告警。仓库身份缺失会阻止创建发布，交付核对也不能沿用上次提交匹配制品。恢复演练仍按目标、已发布制品和回执核对，备份记录按轮换结果与时效判断。

状态读取失败时保留可用的历史证据，并停用依赖新鲜证据的写操作；未读到版本或目标不能解释为不存在。安全检查缺少专门回执仍显示未核验，数据库恢复回执只证明自身范围。

## 验证

1. 运行 `devDelivery`、`devDatabaseMigration`、`devRecovery`、`devWorkspaceTools`、`devTimestamp` 和相关样式合同测试。静态合同通过 `web/scripts/test/pageSources.mjs` 读取实际页面模块，避免拆分后漏查。
2. 在 `web/` 运行 `dev-delivery-workspace-views-desktop` 核对四个菜单的首屏、子视图和窄屏布局。`dev-database-migration-history-desktop` 核对点击类型或双击记录查看回执、关闭后返回列表。准备证据、迁移准备与确认、版本计划、历史详情和恢复回执分别运行对应定向场景。
3. 对本目录和四个入口执行 ESLint、局部 CSS 检查及 workbench 构建。浏览器使用隔离夹具，不执行实际目标发布、迁移或恢复。

正式交互与执行边界见[研发控制台设计](../../../../../docs/engineering/模块实施治理.md#implementation-workbench-entrypoints)。

从顶栏 GitLab 查看流水线、作业和日志。控制台核对目标环境、固定版本、执行回执与归档状态。协议与恢复入口见 [部署登记](../../../../../scripts/deploy/README.md#gitlab-部署登记与回执归档)。

版本表、操作回执、迁移记录和备份保留记录沿用控制台完整列表的分页规则。版本表保留全部已读取历史版本，并区分制品保留、受保护与已清理；清理不删除 GitLab Release 和部署记录。恢复页的备份保留记录按 demo、test、erp、GitLab 分开显示，各来源及类型独立计数。数据来自服务端轮换账本，缺少或读取失败时显示待确认，不能把缺值当作已清理。

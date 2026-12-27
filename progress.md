# 当前进度与交接 / Active Handoff

本页保留需要继续的事项和证据缺口。按[当前真源](docs/当前真源与交接顺序.md)核对实现和目标环境。

<!-- dev-docs:overview -->

| 活跃事项或风险 | 接手时先查什么 |
| --- | --- |
| 控制台文档核对 | 决定 `87:1` 的[来源标签与核对规则](docs/engineering/文档阅读与维护规范.md#document-sync)已在本机验证。共享工作区在验证期间变化，[需求记录](web/dev-server/README.md#change-trace)未关联同版结果。工作区稳定后按 `output/qa/document-sync/20261226-87-v1/suites.txt` 重跑正式验证并回读记录。 |
| 手机“我的”与登录设备 | 决定 `14:3`。2026-12-26 共享开发库已应用[登录设备标签迁移](server/internal/data/model/migrate/20261226103658_migrate.sql)，升级回执 `d707b1c4-19e8-4349-bbf3-7892bb09df17` 记录恢复演练、实际升级、读回与后端切换。已用本机手机版读回本次登录。退出其他登录的隔离验证见[事务测试](server/internal/data/admin_login_sessions_test.go)，未撤销共享账号的其他登录。发布与客户验收另核。 |
| 采购用途与三单核对 | 决定 `73:1`、`75:1`、`76:2`。2026-12-24 22:29 共享开发库已应用[采购用途与核对记录迁移](server/internal/data/model/migrate/20261224110927_migrate.sql)，待迁移 0 项。后端切换、健康和就绪检查通过。[操作回执](/__dev/database-migration?view=history)编号 `b126439c-288a-4067-94a7-7c8fa6379650`，停写恢复点 `br-yoyoosun-20261224T222838+0800`。本地超级管理员已验证采购用途筛选、供应商类型选项及[三单核对](docs/business/finance/财务业务与核销.md#purchase-invoice-check)读取。共享库未写入测试发票，未实测付款。 |
| 需求变更附件的控制台升级 | 决定 `54:2`。本机专用库已应用 `20261222134000`，54 条记录摘要一致。隔离恢复后实测 9 件含单件 200 MiB 的保存、下载与回执重放。远端专用库、网关与服务未升级。后续升级独立控制台前按[专用库备份与迁移](server/deploy/workbench/README.md#workbench-change-database)核实目标库，使用同版页面与服务验证[附件](web/dev-server/README.md#change-files)。 |
| 生产分段检验调整 | 决定 `52:1`。2026-12-22 23:58 共享开发库已应用[质检约束迁移](server/internal/data/model/migrate/20261222071051_migrate.sql)，存量恢复演练、后端切换和读回通过，待迁移 0 项。[控制台操作记录](/__dev/database-migration?view=history)可按开始时间 23:41:44 核对。尚未用切换后的实际岗位页面验证成品检验直接转抽检。 |
| 共享图形查看器的独立验收 | 决定 `16:11` 的[按用途校验图例](docs/design/可视化表达规范.md#inline-connection-legend)已通过本地专项测试。项目会话接口拒绝访问，尚未外发。核实协作项目访问权限后，按同版回执及 `dev-approval-wire-selection`、`dev-document-wire-selection`、`dev-specialist-diagram-legends` 场景送验。 |
| 销售订单余量改期的客户岗位权限 | 客户环境启用时，核对生效配置的确认权限，并分别用业务和确认岗位账号验收申请与确认。[交付接口合同](server/docs/api.md#销售订单-sales_order) |
| 双端任务、工作台流程与返工复检 | 2026-12-12 已完成单张模拟生产单桌面七岗复验和独立业务链批次。查 `output/qa/production-cycle/20261212-085320/05/lifecycle.json` 和 `output/qa/business-chain-audit/project-business-e2e-e0755ce702b9/report.md`。两批均绑定当时的隔离源码，未替换共享后端。AI 方案与七岗试跑按[流程探索](docs/engineering/研发效能工作台设计.md#flow-explorer-canvas)回查。跨版本验收须重新比对源码与同单记录。2026-12-13 已确定 PMC 申请、生产经理批准后重算未投入余量，返工按生产登记、仓库实点、生产确认扣账办理。目标环境须核对迁移 `20261213050224`、`20261213050225`、三项权限及存量返工草稿的实点记录。[生产订单边界](docs/architecture/生产订单源单边界评审.md#production-material-preparation)。2026-12-02 有双端与链路定向回执，全交易事务复验、目标发布和客户验收须分别核对。原执行端线索见 `output/qa/erp-dual-task-handling.6ub0nsis/` 与 `output/qa/erp-backend-chain-contracts.aq6m815h/`。 |
| 实施工作台与客户流程候选 | 2026-12-01 的交接已完成本地候选与发布计划。真实客户启用前核对固定版本、目标实际配置、发布与验收条件。查[客户实施流程](docs/engineering/新增甲方客户实施流程.md)。 |
| 演示、客户测试与独立工作台交付 | 2026-12-20 清理旧工具缓存后，演示与客户测试的[目标预检](scripts/deploy/README.md#常用入口)均通过。升级涉及生产约束与角色权限，按目标核对新备份恢复、迁移版本和运行回执。本批不部署生产和独立工作台。开发验证涉及模拟及本地制品，客户 UAT 和签收仍待对应客户交付矩阵和受控记录。查[发布门禁](docs/engineering/发布门禁.md)和[操作回执](scripts/deploy/README.md#operation-真源)。 |
| 部分后续优化暂缓 | 合同候选、统一校验和财务候选全量查询的容量优化保留原暂缓状态。再次纳入实施时读原决策与当前消费者，并重验可见行为和权限。 |
| 历史运行交接需重新核实 | 岗位进度看板曾待共享后端切换，存量待检任务回补在原记录时未执行。继续该任务时先查实时后端与回补结果，确认范围后走受控操作。 |

## 业务交接记录 / Handoff Records

按日期查原有交接记录。验收以对应版本和批次回执为准。

| 关联键 | 最近执行记录 | 验收判断 | 下一步 | 接手角色 | 记录时间 | 候选版本 |
| --- | --- | --- | --- | --- | --- | --- |
| production-same-order | 批次 B d91ec14c6ec8 核对同单下达、齐套和计划 WIP。5e87410d0019 补验旧版本下达与无权读取。3270d9977771 补验重复下达 | 分批核验完成；同键重试返回首次结果，仍为一个在制批次、一条排程任务和一张下达回执。各批独立绑定原候选与合成单，批次 B 的拦截原档缺口保留 | 复核 M2 采购拒收，确认同批次同动作的证据入口 | 采购拒收独立复核 | 2026-12-16 | 三个受测快照分别见批次 B、拦截和重试回执 |
| purchase-rejection | 桌面和窄屏已走查新成员、实施、开发、测试四个入口。历史批次 purchase-e2e-739535ffcb18、purchase-e2e-8c2a38508be7 对应「按拒收质检创建处置」 | 拒收路径已核；同批次、同动作的读回和附件可直达，缺证有提示。历史报告仅覆盖原版本 | 查看来料质检交接，按行核对仓库和采购去向 | 来料质检实施与复核 | 2026-12-16 | 本地页面基线 01ad8dd7e 含未提交改动，历史业务报告基线 474d587df |
| incoming-quality | 批次 incoming-quality-handoff-b55e182b67b8，同一张模拟收货单。品质、仓库、采购从各自待办进入桌面办理，六次读回任务、质检和库存 | 三岗交接已核；合格 4 个由仓库入库，只有 1 笔入库流水。拒收 6 个由采购确认退厂，零流水。4 条任务均完成 | 查看三岗交接回执，范围止于部分入库和拒收退厂，未覆盖补换、财务或客户验收 | 品质、仓库、采购 | 2026-12-16 | a7f2e4147 含未提交改动，受测快照 eb0515e9d355 |

## 查已有回执

2026-12-13，共享开发库完成两条迁移和本机后端切换，`15200` 用两张模拟工单通过「月度成本」与「月末检查」实测。[迁移执行与实页验收回执](deployments/yoyoosun/evidence/migrations/2026-12-13-月度成本与月末检查开发验收.md)

发布及恢复看[部署证据](deployments/yoyoosun/evidence/README.md#legacy-target-records)和[GitLab 维护回执](server/deploy/gitlab/README.md#gitlab-maintenance-receipts)。逐次开发记录可用 `git log -- progress.md` 查询。整理前的完整交接用 `git show ceda561cc4349208665c8fd07f646e7045bb1e64:progress.md` 读取，其中原执行端的日志路径须从该端单独核验。

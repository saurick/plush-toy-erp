# 当前进度与交接 / Active Handoff

本页保留需要继续的事项和证据缺口。按[当前真源](docs/当前真源与交接顺序.md)核对实现和目标环境。

<!-- dev-docs:overview -->

| 活跃事项或风险 | 接手时先查什么 |
| --- | --- |
| 核心契约迁移 | 2026-12-31 本机受保护测试入口已恢复。文档同步、源码探针、图形几何与文档阅读实页分别通过，含采购入库两条办理路径、窄屏和返回定位。查 `output/qa/closeout-20261231-0223/` 的 `probes.log`、`diagram.log` 和 `readerfinal.log`。持续编辑中的工作区仍需核对最终提交的 CI 与发布证据。 |
| 共享开发服务与依赖升级 | 2026-12-30 本机 Orb 和 133 共享开发服务已切到 PostgreSQL 18.7、SeaweedFS 4.59、Jaeger 2.23.0。开发库与追踪见 [Orb 配置](server/deploy/compose/dev-orb/README.md)，133 见主机维护记录。工作区 [工具链](scripts/README.md#版本锁定) 已更新。开发库[操作记录](/__dev/database-migration?view=history) `a690d644-99b2-4446-ad24-5172d3217b95` 已完成升级。新版 Go 后端、ERP、控制台与专用库已就绪，ERP 登录、配置与业务读取通过。同一候选需核对 [Runner 工具链](server/deploy/gitlab/README.md)、CI 和目标回执。 |
| 采购明细与收货核对 | 按决定 `111:3`、`125:1`、`127:1` 区分列表数据来源、单号直达与选中后办理。[明细和收货核对](web/scripts/style-l1/purchaseFollowupScenarios.mjs)已实测从逾期第 27 行和拒收第 47 条查单后返回。按当前结果恢复选中行、上方操作、阅读位置和链接焦点。撤权、重试与原行消失另有断言。旧版日历、常驻来源条的回执只覆盖当时布局。 |
| 财务及生产成本核对 | 决定 `112:1`。[核对与汇交](docs/business/finance/财务业务与核销.md#finance-month-review)按业务月份反查缺项、逐笔留证、独立复核；2026-12-30 固定快照 `7b050dcaee03afa608b547effed6bd94f57199c2b36cec5543458ccd8cfdc7a1` 专项独立验收 13 项通过，范围不含并行成本分摊调整、客户验收及生产发布。[证据列迁移](server/internal/data/model/migrate/20261229163422_migrate.sql)已在共享开发库应用。隔离 PostgreSQL 已验证退回先行时旧汇交不落库，实际换批与跨月补领料、银行双向跨月及漏办汇交见[定向回归](server/internal/data/finance_month_review_test.go)。共享开发库前次操作 `51fcc440-6b55-43ea-a081-defd2875dac5` 因并行修改在恢复演练后中止，零写入。后续操作 `a690d644-99b2-4446-ad24-5172d3217b95` 已执行一次，195 项迁移全部应用，健康、就绪和业务读取通过。 |
| 月末往来核对与出纳交接 | 决定 `110:1`。[检查口径](docs/business/finance/财务业务与核销.md#finance-month-review)与[新表迁移](server/internal/data/model/migrate/20261229154801_migrate.sql)。2026-12-30 开发库[升级记录](/__dev/database-migration?view=history) `c10a5b71-557c-49c2-a462-f4625882f45f` 已执行一次，恢复演练、升级后审计、健康和就绪通过，待迁移 0。实页核对待办拦截、空月和期间对账带月。确认与退回用隔离数据验证，未代办或对外发布。 |
| 主数据审计与重点聚焦 | 决定 `109:1`。[主数据事务与分页](server/internal/data/masterdata_audit_test.go)、[查询白名单](server/internal/service/jsonrpc_master_audit_test.go)及指定 Go 测试通过。2026-12-31 前端审计、CSS、公共契约与消费者已通过。Chromium 在 390 和 820 像素下核对重点筛选、缺值对照和返回，见 `output/style-l1/tmp-anti-audit-recheck-1798665364-66780/scenario-results.json`。 |
| 列表导出与 PDF 审计 | 决定 `109:1`。核对[登记和拒绝](server/internal/service/jsonrpc_list_export_test.go)与[渲染后放行](server/internal/server/template_pdf_audit_test.go)。2026-12-31 列表导出、审计详情与 PDF 放行前的审计失败拦截已通过，见 `output/qa/anti-accept-01a2c869/` 的 `go-audit.log` 与 `table.log`。公共契约生成器和消费者复核通过，先前报告的调用依据差异在当前候选未复现。 |
| 账款冲正与安全审计 | [角色脚本](server/deploy/compose/prod/database_roles.sh)和[登录与越权审计](server/internal/service/jsonrpc_security_audit_test.go)已做本地检查。2026-12-31 隔离 PostgreSQL 以不可更新、不可删除红字单的非超级应用角色验证[并发冲正](server/internal/data/operational_fact_finance_payment_postgres_test.go)、生产收仓范围、51 单游标和收货事实，含子用例 6 项通过。原证见 `output/qa/anti-accept-01a2c869/lifecycle.log` 和 `go.jsonl`，隔离资源已释放。四组 Go 测试待在允许本地端口绑定的宿主复验 PDF 进程回收。 |
| ERP 交互与组件标注 | 25 组对照和浏览器复测见 `output/ui-review-01a2b8b6/implementation/proof/index.html`。组件目录 386 次定位通过，扩展检查的两种明细布局在浅色和深色下均有「明细补充区」高亮上边缺失。保留 `output/qa/ui-25-01a2b8fe/logs/final-variants.log`，待确认处理顺序后按原像素检查复验。专项结果与整批验收分开记录。 |
| 验收缺证与首屏可发现性 | 决定 `98:1`。[逐链验收](docs/engineering/testing/自动化测试策略.md#business-chain-acceptance-matrix)隔离批次 `project-business-e2e-142656866b66` 以 `debc33de` 和本轮取证改动核对 107 个环节。66 组步骤覆盖，仅原岗位返工重放有独立断言。共享工作区的生产成本表字典已通过生成器检查，逐链验收仍待复验。同类[布局检查](web/scripts/README.md#first-screen-checks)仍需核对建模工作台、状态流转、协作规则展示及独立制品的质量门禁默认页签。 |
| 工单实耗与成本 | 决定 `95:6`。2026-12-30 本地候选已验证跨月补差和退仓、漏耗与免耗、在制和分配、逐笔实发分位差、逐行完工进度、整单改版及权限拒绝后清理。证据见 `output/cost-acceptance-20261230/` 的 `candidate-c.sha256`、`screens.html` 和 [隔离库测试](server/internal/data/production_cost_postgres_test.go)。共享后端已加载新版并通过迁移预检，三个岗位的真实账号另行核实。客户菜单样例另有工作中心名称和排序差异。以下为决定 `95:2` 的原始环境记录。2026-12-28 共享开发库已应用[核对记录迁移](server/internal/data/model/migrate/20261227175743_migrate.sql)，待迁移 0 项。[操作回执](/__dev/database-migration?view=history) `d09de108-5b51-46d1-900e-7deff5570a34` 记录停写恢复点 `br-yoyoosun-20261228T114951+0800`、恢复演练和后端切换。本机配置 `yoyoosun-local-config.0458a8c22bdf9e18bc060ac9` 与财务角色第 3 版已补齐 `production.fact.read`、`finance.cost.confirm`，全仓范围不变，岗位审计 `3443`。财务演示账号已在[月度成本](/erp/production/monthly-cost)读取历史、试算实耗与毛利并核实保存按钮可用。保存与重复提交仅在隔离测试验证，未在共享库保存。见[归集规则](docs/business/finance/财务业务与核销.md#production-cost-reviews)和 `output/cost-review-20261228/`。 |
| 控制台文档核对 | 决定 `87:1` 的[来源标签与核对规则](docs/engineering/文档阅读与维护规范.md#document-sync)已在本机验证。2026-12-31 按 `output/qa/document-sync/20261226-87-v1/suites.txt` 复验 10 份测试，83 项通过。核对状态和[需求记录](web/dev-server/README.md#change-trace)的验证分别查当前来源指纹和决定版本，未绑定的正文不计作已核。 |
| 手机“我的”与登录设备 | 决定 `14:3`。2026-12-26 共享开发库已应用[登录设备标签迁移](server/internal/data/model/migrate/20261226103658_migrate.sql)，升级回执 `d707b1c4-19e8-4349-bbf3-7892bb09df17` 记录恢复演练、实际升级、读回与后端切换。已用本机手机版读回本次登录。退出其他登录的隔离验证见[事务测试](server/internal/data/admin_login_sessions_test.go)，未撤销共享账号的其他登录。发布与客户验收另核。 |
| 采购用途与三单核对 | 决定 `73:1`、`75:1`、`76:2`。2026-12-24 22:29 共享开发库已应用[采购用途与核对记录迁移](server/internal/data/model/migrate/20261224110927_migrate.sql)，待迁移 0 项。后端切换、健康和就绪检查通过。[操作回执](/__dev/database-migration?view=history)编号 `b126439c-288a-4067-94a7-7c8fa6379650`，停写恢复点 `br-yoyoosun-20261224T222838+0800`。本地超级管理员已验证采购用途筛选、供应商类型选项及[三单核对](docs/business/finance/财务业务与核销.md#purchase-invoice-check)读取。共享库未写入测试发票，未实测付款。 |
| 需求变更附件的控制台升级 | 决定 `54:2`。本机专用库已应用 `20261222134000`，54 条记录摘要一致。隔离恢复后实测 9 件含单件 200 MiB 的保存、下载与回执重放。远端专用库、网关与服务未升级。后续升级独立控制台前按[专用库备份与迁移](server/deploy/workbench/README.md#workbench-change-database)核实目标库，使用同版页面与服务验证[附件](web/dev-server/README.md#change-files)。 |
| 生产分段检验调整 | 决定 `52:1`。2026-12-22 23:58 共享开发库已应用[质检约束迁移](server/internal/data/model/migrate/20261222071051_migrate.sql)，存量恢复演练、后端切换和读回通过，待迁移 0 项。[控制台操作记录](/__dev/database-migration?view=history)可按开始时间 23:41:44 核对。尚未用切换后的实际岗位页面验证成品检验直接转抽检。 |
| 共享图形查看器的独立验收 | 决定 `16:11` 的[按用途校验图例](docs/design/可视化表达规范.md#inline-connection-legend)已通过本地专项测试。项目会话接口拒绝访问，尚未外发。核实协作项目访问权限后，按同版回执及 `dev-approval-wire-selection`、`dev-document-wire-selection`、`dev-specialist-diagram-legends` 场景送验。 |
| 销售订单余量改期的客户岗位权限 | 客户环境启用时，核对生效配置的确认权限，并分别用业务和确认岗位账号验收申请与确认。[交付接口合同](server/docs/api.md#销售订单-sales_order) |
| 双端任务、工作台流程与返工复检 | 2026-12-12 已完成单张模拟生产单桌面七岗复验和独立业务链批次。查 `output/qa/production-cycle/20261212-085320/05/lifecycle.json` 和 `output/qa/business-chain-audit/project-business-e2e-e0755ce702b9/report.md`。两批均绑定当时的隔离源码，未替换共享后端。AI 方案与七岗试跑按[流程探索](docs/engineering/模块实施治理.md#flow-explorer-canvas)回查。跨版本验收须重新比对源码与同单记录。2026-12-13 已确定 PMC 申请、生产经理批准后重算未投入余量，返工按生产登记、仓库实点、生产确认扣账办理。目标环境须核对迁移 `20261213050224`、`20261213050225`、三项权限及存量返工草稿的实点记录。[生产订单边界](docs/architecture/生产订单源单边界评审.md#production-material-preparation)。2026-12-02 有双端与链路定向回执，全交易事务复验、目标发布和客户验收须分别核对。原执行端线索见 `output/qa/erp-dual-task-handling.6ub0nsis/` 与 `output/qa/erp-backend-chain-contracts.aq6m815h/`。 |
| 实施工作台与客户流程候选 | 2026-12-01 的交接已完成本地候选与发布计划。真实客户启用前核对固定版本、目标实际配置、发布与验收条件。查[客户实施流程](docs/engineering/部署约定.md#customer-onboarding)。 |
| 演示、客户测试与独立工作台交付 | 2026-12-20 清理旧工具缓存后，演示与客户测试的[目标预检](scripts/deploy/README.md#常用入口)均通过。升级涉及生产约束与角色权限，按目标核对新备份恢复、迁移版本和运行回执。本批不部署生产和独立工作台。开发验证涉及模拟及本地制品，客户 UAT 和签收仍待对应版本的客户受控记录。查[发布门禁](docs/engineering/部署约定.md#分层门禁)和[操作回执](scripts/deploy/README.md#operation-真源)。 |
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

# 文档入口与治理 / docs Guide

[按岗位办事](manuals/业务使用手册.md) · [订单履约与交接](#erp-fulfillment-overview) · [图示索引](#可视化图索引--visual-diagram-index) · [找专题](#文档地图--documentation-map)

<a id="erp-fulfillment-overview"></a>

## ERP 履约总览 / ERP Fulfillment Overview

<!-- dev-docs:overview -->

```mermaid
flowchart TB
  accTitle: ERP 从销售接单到交付结算的业务交接
  sales["销售接单与工程齐套"] --> approval["用料审批"]
  approval --> supply["采购到料、质检与入库"]
  approval --> plan["生产发布与排程"]
  supply --> work["生产加工与分段检验<br/>按工序安排外发和回货"]
  plan --> work
  work --> finished["成品检验、入库与包装"]
  finished --> shipment["财务放行与实际出货"]
  shipment --> settlement["应收、对账与结算"]

  class sales diagramDomain_sales
  class supply diagramDomain_purchase
  class plan,work diagramDomain_production
  class finished diagramDomain_inventory
  class shipment diagramDomain_delivery
  class settlement diagramDomain_finance
```

| 容易混淆的环节 | 结果依据 |
| --- | --- |
| 排程与备料 | 各按自身条件推进，开工再核对所需物料和工序。 |
| 放行与出货 | 财务放行后由业务确认实际出货，财务据此核对应收来源。 |
| 结算时间 | 合格的采购或委外可先形成应付。订单首款也可先登记，经审批确认实际收付。 |

[控制台业务总图](/__dev/flow-explorer?chain=all) · [岗位和交接条件](business/页面来源生成入口规则.md#总图) · [业务使用手册](manuals/业务使用手册.md#handbook-fulfillment-overview)

<a id="先读哪几份--reader-paths"></a>
## 主要阅读入口 / Reader Paths

| 阅读任务 | 主要入口 | 关联依据 |
| --- | --- | --- |
| 能力与交付状态 | [当前真源](当前真源与交接顺序.md) | [固定版本、恢复与验收回执](#history-and-evidence) |
| 岗位操作与交接 | [业务使用手册](manuals/业务使用手册.md) | [岗位交接条件](business/页面来源生成入口规则.md#总图) |
| 调整人员或审批 | [管理员与实施手册](manuals/管理员与实施手册.md) | [生效权限](architecture/配置与权限策略.md#业务动作怎样判定) |
| 接手开发或排障 | [本地启动](../README.md#本地启动) | [部署和排障](manuals/技术维护与运维手册.md) |
| 改页面或查交互 | [组件选用](engineering/前端实现与交互约定.md) | [可交互设计](/__dev/ui-design?view=preview) |
| 修改业务能力 | [项目治理地图](engineering/模块实施治理.md#governance) | [业务节点](architecture/业务节点驱动规范.md) · [责任与验证](engineering/模块实施治理.md) |
| 维护文档 | [写法与验收](engineering/文档阅读与维护规范.md) | [图例和来源](#documentation-responsibilities) |

## 文档地图 / Documentation Map

按阅读任务选择专题。同一条规则在所属专题维护，跨类阅读走正文链接。

<!-- dev-docs:cards -->

- [产品能力核验依据](#capability-evidence) 内核、客户启用、部署与签收证据。
- [业务](business/页面来源生成入口规则.md) 业务节点、岗位、字段、状态与计算口径。
- [架构](architecture/README.md) 系统分层以及数据、事务和接口的归属。
- [设计](design/ui-design/交互设计说明.md) 桌面端、移动端、打印、图示与原型规范。
- [工程](engineering/模块实施治理.md) 开发、验证、发布、维护与恢复规范。
- [手册](manuals/业务使用手册.md) 按岗位连续阅读已实现的操作。
- [客户实施与交付流程](engineering/部署约定.md#customer-onboarding) 完整仓库的客户资料从 `docs/customers/README.md` 按授权查阅，公开源码包不含客户目录。

[文档清单](文档清单.md)提供完整文件路径。客户原件与签字版留在客户专属受控存储。

<a id="capability-evidence"></a>

## 产品能力核验依据

先固定对象、版本、目标和批次。岗位主流程、权限、异常恢复、测试、正式页面与帮助齐备才能说可试用。只有局部能力就说明可用部分和缺口。没有同版证据的一项单独标明未核实，冲突时列明版本差异。

| 要确认什么 | 去哪里核对 |
| --- | --- |
| 功能和测试 | [业务覆盖](/__dev/testing?view=coverage&coverage=business)对照[实现依据](当前真源与交接顺序.md)。分开核对任务和实际入账。查同一候选的环境、命令、执行数、跳过项及结果，零执行或缺摘要不能算通过。 |
| 客户已启用 | [客户配置](/__dev/customer-config)查模块、岗位、权限和目标实际生效的配置版本。 |
| 部署与恢复 | [发布记录](/__dev/version-center?view=history)对照目标提交或镜像、配置、迁移、健康检查、冒烟和读回。恢复另查同版[备份、演练和回滚点](#history-and-evidence)。 |
| 客户已签收 | [交付核对](/__dev/delivery)查缺口，按[实施流程](engineering/部署约定.md#customer-onboarding)核对同一固定版本的试用结果和负责人受控签收。部署成功、模拟演练或收到反馈都不能代替签收。 |

<a id="product-direction"></a>

## 长期方向

先处理数据、权限、追溯和恢复风险，再按已确认的岗位目标补齐主链。方向不代表排期、实施授权或验收等级。行业模板只吸收可复核的跨客户共性，配置无法承载时才评审专属扩展。扫码、设备、银行、税控、总账和多租户、许可、计费须有明确需求并单独评审数据、运维和合规边界，不为设想预建平台。

<a id="documentation-responsibilities"></a>
<a id="文档与图示怎么维护--documentation-responsibilities"></a>

## 文档与图示维护职责 / Documentation Responsibilities

| 任务 | 直接入口 |
| --- | --- |
| 写正文、整理阅读顺序、维护索引和历史 | [文档阅读与维护规范](engineering/文档阅读与维护规范.md) |
| 选择图表、方向、颜色与线条含义 | [可视化表达规范](design/可视化表达规范.md) |
| 接入 Markdown、分层与节点图、Mermaid 和同源数据 | [文档可视化渲染设计](design/可视化表达规范.md#rendering-sources) |
| 从全局业务地图下钻到流程、实例和验证 | [业务地图与流程探索](engineering/模块实施治理.md#业务地图与流程探索--business-map-and-flow-explorer) |
| 表达节点的输入、入口、规则、输出和关联对象 | [节点可视化设计](design/可视化表达规范.md#节点可视化设计--business-node-visualization) |

节点的身份、权限、执行、事务、事件与恢复规则统一见[业务节点驱动规范](architecture/业务节点驱动规范.md)。六层职责和技术入口见[架构边界](architecture/README.md#six-layers)。

## 可视化图索引 / Visual Diagram Index

<!-- dev-docs:paths -->

- **追一笔业务** 从[业务总图](/__dev/flow-explorer?chain=all)按[八种观察角度](engineering/模块实施治理.md#八种观察角度--observation-views)看节点、岗位、状态和证据。
- **查收货与库存** [采购入库的两条办理路径](architecture/业务节点驱动规范.md#node-input-execution-output) · [盘点与差异](business/warehouse/仓库与品质业务.md#盘点复核与完成记录)
- **核对权限** [账号授权判定](architecture/配置与权限策略.md#业务动作怎样判定) · [系统六层职责](/__dev/visualization?figure=erp-layers)
- **排查页面问题** [菜单与焦点](engineering/前端实现与交互约定.md#浮层输入与焦点) · [提交中断](engineering/前端实现与交互约定.md#提交与结果未知时的恢复)
- **确定分工** [甲方、负责人和 Codex](engineering/模块实施治理.md#1-当前开发模式) · [发布证据](engineering/部署约定.md#分层门禁)

[控制台图例](engineering/模块实施治理.md#visualization-standards) · [图形选用](design/可视化表达规范.md#visualization-choices) · [图解清单写法](design/可视化表达规范.md#reading-guides)

## 文档写法 / Writing Rules

阅读标准和章节写法见[文档阅读与维护规范](engineering/文档阅读与维护规范.md#reading-standard)。

## 索引同步 / Index Sync

增删、改名和职责调整按[文档维护规则](engineering/文档阅读与维护规范.md#index-sync)同步真实入口、锚点和消费者。

## 文件名与 metadata / Filenames And Metadata

文件名、锚点及机器元数据按[文档维护规则](engineering/文档阅读与维护规范.md#index-sync)维护。

<a id="history-and-evidence"></a>

## 历史与回执 / History And Evidence

现行交接查 [progress.md](../progress.md)，有长期价值的理由查[架构决策](architecture/架构决策.md)，固定版本的发布、备份恢复与验收查[部署证据](../deployments/yoyoosun/evidence/README.md)及同版受控签收记录。

需要还原已退出维护的文件时，用 `git log --all -- <原路径>` 定位含正文的提交，再运行 `git show <提交>:<原路径>`。

## 产品内入口边界 / Runtime Docs Boundary

员工在业务页看办理顺序、字段提示与处理结果。项目和开发维护人员从研发控制台的「项目文档」阅读三册，实施及培训可使用固定版本的离线包。[手册入口](manuals/业务使用手册.md)

项目文档从 `/__dev/docs` 阅读当前工作区 Markdown。文档阅读默认看「业务与交付」。产品方向和核验依据见本页，业务、架构、设计和工程专题见「核心文档」。三册手册和协议模板可在「全部资料」查阅，目录图默认提供全库结构。主动选择「目录范围」后，切换视图会保留该选择。搜索覆盖全部获准入口，已合并专题的旧地址和章节直达正式正文。

普通仓库专题保留在仓库与 DEV 查看器；不恢复旧 `/erp/docs/*`、`/erp/qa/*`、`/erp/source-readiness`、`/erp/mobile-workbenches`、`/erp/roles/*` 路由或前端 `docRegistry`。受控三册只开放固定书目与章节，不开放任意仓库文件读取。

## 在线与离线 / Reading And Export

[业务使用](manuals/业务使用手册.md) · [管理员与实施](manuals/管理员与实施手册.md) · [技术维护与运维](manuals/技术维护与运维手册.md)

从「全部资料」按岗位检索。离线培训使用同一固定版本的三册与来源清单，见[生成和导出](../scripts/docs/README.md)。

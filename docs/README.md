# 文档入口与治理 / docs Guide

ERP 从销售接单和工程准备，到备料、生产和按需委外、成品入库与包装，再到实际出货和财务结算。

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
  work --> finished["成品入库、检验与包装"]
  finished --> shipment["财务放行与实际出货"]
  shipment --> settlement["应收、对账与结算"]

  class sales diagramDomain_sales
  class supply diagramDomain_purchase
  class plan,work diagramDomain_production
  class finished diagramDomain_inventory
  class shipment diagramDomain_delivery
  class settlement diagramDomain_finance
```

排程和备料按各自条件推进，实际开工时核对所需物料与工序。财务放行后，由业务确认实际出货，财务再按实际出货核对应收来源。符合条件的采购或委外可先形成应付，订单首款也可先登记并经审批确认实际收付。

[工作台业务总图](/__dev/flow-explorer?chain=all) · [岗位和交接条件](business/workflow/业务与协同流程地图.md#总图) · [业务使用手册](manuals/业务使用手册.md#handbook-fulfillment-overview)

## 先读哪几份 / Reader Paths

| 你要做什么 | 从这里开始 |
| --- | --- |
| 判断当前能力与已有证据 | [当前真源与交接顺序](当前真源与交接顺序.md) |
| 按岗位学习业务操作、培训员工 | [业务使用手册](manuals/业务使用手册.md) |
| 按固定版本查发布、恢复或验收 | [历史与回执](#history-and-evidence) |
| 配置账号、岗位和客户环境 | [管理员与实施手册](manuals/管理员与实施手册.md) |
| 接手开发、部署或排查故障 | [技术维护与运维手册](manuals/技术维护与运维手册.md) |
| 启动本地项目 | [仓库 README](../README.md#本地启动) |
| 新增、修改业务节点或核对流程怎样交接 | [业务节点驱动规范](architecture/业务节点驱动规范.md) |
| 写、改、收录或验收项目文档 | [文档阅读与维护规范](engineering/文档阅读与维护规范.md) |
| 修改功能，查应同步的规则 | [项目治理地图](engineering/项目治理地图.md) |

## 文档地图 / Documentation Map

先按要回答的问题选一类。同一条规则在所属专题维护，跨类阅读走正文链接。

<!-- dev-docs:cards -->

- [产品](product/README.md) 做什么、现在可用什么、接下来做什么。
- [业务](business/README.md) 工厂怎样做事，查节点、岗位、字段、状态和计算口径。
- [架构](architecture/README.md) 系统怎样分层，谁拥有数据、事务和接口。
- [设计](design/README.md) 电脑、手机、打印、图示和可交互原型怎样呈现。
- [工程](engineering/README.md) 怎样开发、验证、发布、维护和恢复。
- [手册](manuals/README.md) 按岗位连续阅读已实现的操作。
- [客户](engineering/新增甲方客户实施流程.md) 怎样实施和交付。客户差异及验收记录按授权查阅。

[文档清单](文档清单.md)提供完整文件路径。客户原件与签字版留在客户专属受控存储。

<a id="documentation-responsibilities"></a>

## 文档与图示怎么维护 / Documentation Responsibilities

| 你要做什么 | 直接入口 |
| --- | --- |
| 写正文、整理阅读顺序、维护索引和历史 | [文档阅读与维护规范](engineering/文档阅读与维护规范.md) |
| 选择图表、方向、颜色与线条含义 | [可视化表达规范](design/可视化表达规范.md) |
| 接入 Markdown、分层与节点图、Mermaid 和同源数据 | [文档可视化渲染设计](engineering/文档可视化渲染设计.md) |
| 从全局业务地图下钻到流程、实例和验证 | [业务地图与流程探索](engineering/研发效能工作台设计.md#业务地图与流程探索--business-map-and-flow-explorer) |
| 表达节点的输入、入口、规则、输出和关联对象 | [节点可视化设计](design/可视化表达规范.md#节点可视化设计--business-node-visualization) |

节点的身份、权限、执行、事务、事件与恢复规则统一见[业务节点驱动规范](architecture/业务节点驱动规范.md)。六层职责和技术入口见[架构边界](architecture/README.md#six-layers)。

## 可视化图索引 / Visual Diagram Index

顺一笔业务查上下游，从[工作台业务总图](/__dev/flow-explorer?chain=all)进入正式链路。图中可以按[八种观察角度](engineering/研发效能工作台设计.md#八种观察角度--observation-views)查看节点、岗位、状态和证据。

按专题查完整图与选型。[工作台图例](engineering/研发效能工作台设计.md#visualization-standards) · [系统六层职责](/__dev/visualization?figure=erp-layers) · [图形选用](design/可视化表达规范.md#visualization-choices)

## 文档写法 / Writing Rules

阅读标准和章节写法见[文档阅读与维护规范](engineering/文档阅读与维护规范.md#reading-standard)。

## 索引同步 / Index Sync

增删、改名和职责调整按[文档维护规则](engineering/文档阅读与维护规范.md#index-sync)同步真实入口、锚点和消费者。

## 文件名与 metadata / Filenames And Metadata

文件名、锚点及机器元数据按[文档维护规则](engineering/文档阅读与维护规范.md#index-sync)维护。

<a id="history-and-evidence"></a>

## 历史与回执 / History And Evidence

现行交接查 [progress.md](../progress.md)，有长期价值的理由查[架构决策](architecture/架构决策.md)，固定版本的发布、备份恢复与验收查[部署证据](../deployments/yoyoosun/evidence/README.md)或对应客户交付矩阵。

需要还原已退出维护的文件时，用 `git log --all -- <原路径>` 定位含正文的提交，再运行 `git show <提交>:<原路径>`。

## 产品内入口边界 / Runtime Docs Boundary

员工在业务页看办理顺序、字段提示与处理结果。项目和开发维护人员从研发效能工作台的「项目文档」阅读三册，实施及培训可使用固定版本的离线包。[手册入口](manuals/README.md)

项目文档从 `/__dev/docs` 阅读当前工作区 Markdown。文档阅读默认显示六类核心专题，目录图默认提供全库结构。主动选择「目录范围」后，切换视图会保留该选择。搜索覆盖全部获准入口，已合并专题的旧地址和章节直达正式正文。

普通仓库专题保留在仓库与 DEV 查看器；不恢复旧 `/erp/docs/*`、`/erp/qa/*`、`/erp/source-readiness`、`/erp/mobile-workbenches`、`/erp/roles/*` 路由或前端 `docRegistry`。受控三册只开放固定书目与章节，不开放任意仓库文件读取。

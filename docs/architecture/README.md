# 架构边界 / Architecture Boundaries

[六层职责](#six-layers)管分工。核对一笔结果，按[系统接入](#system-integration)和[业务链](#responsibilities-across-business-chains)找单据、流水或回执。

<a id="six-layers"></a>

## 六层业务与系统职责 / Six Layers Of Responsibility

<!-- dev-docs:overview -->

```erp-diagram
{
  "kind": "architecture",
  "title": "ERP 的六层职责",
  "layers": [
    { "title": "交互", "summary": "电脑与手机提供办理入口，工作台供查规则和证据", "group": "interaction", "boundary": "后端授权、规则和正式写入归对应业务入口与所属领域。" },
    { "title": "岗位", "summary": "按职责和权限办理或审批", "group": "interaction", "boundary": "当前授权与岗位责任决定可办理范围。合作方按自身合同获得对应权限。" },
    { "title": "业务协同", "summary": "按已登记节点和结果交接，记录分支、阻塞和恢复", "group": "operation", "boundary": "流程依据 ERP 确认的正式结果交接。领域事实仍由所属用例记录。" },
    {
      "title": "业务能力",
      "summary": "领域用例核验办理条件，写入单据、库存或财务等正式记录",
      "boundary": "受控接口接入所属领域用例，ERP 后端负责核验条件和确认正式业务结果。",
      "emphasis": true,
      "group": "operation",
      "examples": ["使销售订单生效", "确认采购入库", "确认实际出货"]
    },
    { "title": "业务数据", "summary": "按主数据、源单与事实确定什么记录能读取或更新", "group": "data", "boundary": "外部执行报告与 ERP 正式业务记录各留可查依据，按所属领域核对真源。" },
    { "title": "持久化", "summary": "用约束和事务存放业务记录，并保留可回查的结果", "group": "data", "boundary": "正式变更由受控仓储接口保存，业务写入和回执按动作合同使用所属领域事务。" }
  ],
  "crosscutting": ["权限与配置", "事件与事务", "并发和幂等", "日志审计", "版本", "测试与异常恢复"],
  "integration": {
    "title": "系统接入边界",
    "paths": {
      "direct": {
        "title": "合同直连",
        "from": "合作方人员",
        "through": "遵守正式契约",
        "status": "已有只读合同",
        "state": "existing",
        "note": "只读获取授权范围内的数据。"
      },
      "adapter": {
        "title": "按需翻译",
        "from": "外部 QMS",
        "through": "字段与语义转换",
        "status": "设计示例 · QMS",
        "state": "example",
        "note": "外部检验回执先经 ERP 品质核验。"
      }
    },
    "entry": { "title": "ERP 受控接口", "summary": "身份 · 授权 · 对象范围" },
    "usecase": { "title": "ERP 领域用例", "summary": "核验 · 确认正式结果" },
    "targetLayer": "业务能力",
    "evidence": [
      { "title": "已有实现", "summary": "员工接口、合作方订单只读" },
      { "title": "模拟验证", "summary": "隔离库与真实 HTTP 回归用例" },
      { "title": "未来接入", "summary": "QMS、系统身份及外部执行待实施" }
    ]
  }
}
```

<!-- dev-docs:paths -->

- **谁来办理** [交互入口](../design/README.md) · [岗位权限](../business/roles/README.md) · [业务协同](业务节点驱动规范.md)
- **谁写结果** 领域用例核验并写入。[业务能力](../product/产品能力进度台账.md) · [数据归属](主数据源单据事实边界评审.md) · [数据库表](../../server/docs/database/README.md)
- **什么条件生效** [配置与权限](配置与权限策略.md) · [状态与事实边界](状态工作流事实边界.md)
- **怎样查证** [日志与审计](../engineering/observability/README.md) · [测试与恢复](../engineering/README.md)

<a id="system-integration"></a>

### 外部系统从哪里接入 / System Integration

系统接入边界从侧面连接外部系统和 ERP 的受控业务入口。调用方遵守正式接口合同并获得授权后可直接调用。存在协议、字段、编号或业务含义差异时，由接入边界转换。这部分转换也称为翻译层或防腐层，作用是让 ERP 的业务规则独立于外部系统。授权、结果确认和正式记录仍由 ERP 后端及所属领域负责。

当前可核对员工业务接口、受限的合作方订单只读入口及模拟消费者。具体方向、适用条件与证据见[系统接入合同](../engineering/跨层公共契约与生成规范.md#系统接入边界--integration-boundary)与[工作台接入核对](/__dev/integration?view=guide)。

<a id="responsibilities-across-business-chains"></a>
<a id="四条业务链怎样分工--responsibilities-across-business-chains"></a>

### 业务链怎样分工 / Responsibilities Across Business Chains

左列打开工作台的正式链路图。右列从每条链的实际记录查结果，可以直接打开对应规则章节。

| 业务链 | 岗位与交接 | 领域记录及读回 |
| --- | --- | --- |
| [订单受理与生产准备](/__dev/flow-explorer?chain=sales_to_production) | 销售提交订单，由当前配置指定的岗位审批。工程可并行准备产品资料与 BOM。 | 审批通过后由绑定命令使销售订单生效。工程资料和生产订单各有办理入口。查[订单受理与工程齐套](../business/workflow/业务与协同流程地图.md#订单受理与工程齐套)及[销售订单](订单采购边界评审.md#销售订单--sales-order)。 |
| [采购收货与入库](/__dev/flow-explorer?chain=purchase_to_inventory) | 仓库实点到货，品质逐行记录检验结果，获授权的仓库员确认采购入库。 | 逐行库存流水记录本次可办行的过账事实，库存余额汇总当前结存。查[人工入库与读回](#purchase-inbound-responsibility)、[整单命令条件](业务节点驱动规范.md#node-input-execution-output)或[采购应付条件](../business/finance/财务业务与核销.md#5-来源金额和唯一性)。 |
| [委外发料与回货](/__dev/flow-explorer?chain=outsourcing_to_inventory) | 生产提出加工需求，合同经办人确认合同。仓库核对发料和回货，品质按对应来源检验。 | 普通委外留发料、回货、库存和质检记录。工序委外按在制批次办理回货。查[加工合同与回货](../business/workflow/业务与协同流程地图.md#加工合同与回货)、[外发工序的办理边界](生产工艺路线与在制品边界评审.md#外发生产)或[委外应付来源](../business/finance/财务业务与核销.md#来源形成应收应付--source-facts)。 |
| [生产、在制品与成品](/__dev/flow-explorer?chain=production_to_inventory) | 生产按发布单冻结的路线办理工序，品质按批次完成关口检查，成品按条件交仓库。 | 工序执行、批次移交和检验分别有记录。仓库另行确认成品入库并登记库存。查[路线版本与订单快照](生产工艺路线与在制品边界评审.md#路线版本与订单快照)及[在制品流转](生产工艺路线与在制品边界评审.md#wip-与内外发语义)。 |
| [出货与应收](/__dev/flow-explorer?chain=delivery_to_settlement) | 财务审批通过后，本版本的出货门禁已放行，仍待发运。有权岗位在质检、预留和库存等条件满足后确认实际出货。 | 实际出货事务记录 `SHIPPED` 出货单和库存出库流水。财务从真实出货建立应收或发票草稿，再按财务规则过账。查[出货主链](状态工作流事实边界.md#出货主链)及[财务正式来源](../business/finance/财务业务与核销.md#4-对象与正式来源)。 |

<a id="purchase-inbound-responsibility"></a>

### 采购入库怎么跨职责办理 / Purchase Inbound Responsibilities

```erp-diagram
{
  "kind": "node",
  "title": "仓库人工办理路径",
  "input": ["采购收货单及各收货行的检验结果。"],
  "node": {
    "title": "领域用例校验与提交",
    "entries": [{ "type": "human", "title": "确认入库", "summary": "获授权的仓库员在采购入库页办理。" }],
    "rules": ["检查权限、仓库范围、检验结果和本次可办行。"],
    "actions": ["为尚未入库的可办行写库存流水，并在同一事务中更新库存余额。"]
  },
  "output": [
    "逐行库存流水记录本次实际入库。",
    "库存余额汇总同一仓库、物料、单位和批次的当前结存。"
  ],
  "related": ["每笔入库流水关联收货单和对应收货行。"]
}
```

核对单次入库时，用收货单号和行号查收货明细及对应入库流水。核对当前结存时，按仓库、物料、单位和批次查库存余额。整单处理见[登记命令的办理条件与回执](业务节点驱动规范.md#node-input-execution-output)。

在正式链路对照两次办理。[IQC 确认本行检验通过](/__dev/flow-explorer?chain=purchase_to_inventory&step=purchase_quality%3Aposts_fact%3Apurchase_accepted) · [仓库确认本次合格行入库](/__dev/flow-explorer?chain=purchase_to_inventory&step=purchase_accepted%3Aposts_fact%3Apurchase_lot)

## 按任务阅读

| 问题 | 入口 |
| --- | --- |
| 为什么按这些规则划分数据和事务 | [架构决策](架构决策.md) |
| 页面上的状态是什么意思 | [状态字典与生命周期索引](../business/状态字典与生命周期索引.md) |
| 任务、流程与事实如何分层 | [状态与事实边界](状态工作流事实边界.md)、[业务链与轨迹](业务链与运行轨迹边界.md) |
| 怎样定义节点的输入、办理、结果与交接 | [业务节点驱动规范](业务节点驱动规范.md) |
| 业务、审批、任务、异常流如何建模 | [流程建模边界](各类流程建模边界评审.md) |
| 主数据、源单、事实分别归谁 | [主数据、源单与事实边界](主数据源单据事实边界评审.md) |
| 客户、供应商与联系人如何维护 | [往来单位主数据合同](客户供应商主数据评审.md) |
| 销售、采购与生产源单如何衔接 | [订单与采购](订单采购边界评审.md)、[生产订单](生产订单源单边界评审.md) |
| 产品、SKU、BOM 与在制品如何衔接 | [产品与 BOM](产品款号物料清单边界评审.md)、[工艺路线与 WIP](生产工艺路线与在制品边界评审.md) |
| 如何约束客户配置、角色和生效版本 | [配置与权限策略](配置与权限策略.md) |
| 附件与现场证据如何保存 | [附件证据边界](业务附件证据边界评审.md) |

## 维护原则

记录稳定的领域归属与边界；相近对象先核对既有真源，避免别名、双写和重复状态机。Workflow 完成与 Fact 过账始终分开。

边界变化时同步相关实现、消费者和测试；文档同步统一见[索引规则](../README.md#索引同步--index-sync)。当前待办见项目交接，过往设计与实现演进由 Git 追溯，目标状态查对应部署回执。

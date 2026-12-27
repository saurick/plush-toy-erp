# 架构边界 / Architecture Boundaries

系统按[六层职责](#six-layers)划分业务和技术责任。[系统扩展机制](#system-extension)规定变更归属和写入边界，[外部系统接入架构](#system-integration)规定调用路径，[业务链职责分工](#responsibilities-across-business-chains)列明各领域的正式记录与核验依据。

<a id="six-layers"></a>

## 六层业务与系统职责 / Six Layers Of Responsibility

<!-- dev-docs:overview -->

```erp-diagram
{
  "kind": "architecture",
  "title": "ERP 的六层职责",
  "layers": [
    { "title": "交互", "extension": "办理入口、查询视图、录入方式", "summary": "电脑端和移动端提供办理入口，控制台展示规则和证据", "group": "interaction", "boundary": "后端授权、规则和正式写入归对应业务入口与所属领域。" },
    { "title": "岗位", "extension": "角色模板、授权范围、办理责任", "summary": "按职责和权限办理或审批", "group": "interaction", "boundary": "当前授权与岗位责任决定可办理范围。合作方按自身合同获得对应权限。" },
    { "title": "业务协同", "extension": "审批步骤、交接条件、异常分支", "summary": "按已登记节点和结果交接，记录分支、阻塞和恢复", "group": "operation", "boundary": "流程依据 ERP 确认的正式结果交接。领域事实仍由所属用例记录。" },
    {
      "title": "业务能力",
      "extension": "业务模块、领域动作、校验规则",
      "summary": "领域用例核验办理条件，写入单据、库存或财务等正式记录",
      "boundary": "受控接口接入所属领域用例，ERP 后端负责核验条件和确认正式业务结果。",
      "emphasis": true,
      "group": "operation",
      "examples": ["使销售订单生效", "确认采购入库", "确认实际出货"]
    },
    { "title": "业务数据", "extension": "业务对象、字段、关联关系", "summary": "按主数据、源单与事实划分记录归属和读写范围", "group": "data", "boundary": "外部执行报告与 ERP 正式业务记录各留可查依据，按所属领域核对真源。" },
    { "title": "持久化", "extension": "索引、数据约束、存储实现", "summary": "通过约束和事务保证业务记录的完整性与可追溯性", "group": "data", "boundary": "数据访问层按所属领域的事务约定保存业务记录和回执。" }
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
        "from": "外部系统",
        "through": "字段与语义转换",
        "status": "按需适配 · 未接入",
        "state": "example",
        "note": "仅转换协议与数据，业务规则由所属领域核验。"
      }
    },
    "client": { "direct": "直接调用 API", "sdk": "调用方 SDK", "status": "可选 · 按需提取" },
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

- **办理责任** [交互入口](../design/README.md) · [岗位权限](../business/roles/README.md) · [业务协同](业务节点驱动规范.md)
- **写入责任** 领域用例核验并写入。[业务能力](../product/产品能力进度台账.md) · [数据归属](主数据源单据事实边界评审.md) · [数据库表](../../server/docs/database/README.md)
- **生效条件** [配置与权限](配置与权限策略.md) · [状态与事实边界](状态工作流事实边界.md)
- **验证依据** [日志与审计](../engineering/observability/README.md) · [测试与恢复](../engineering/README.md)

<a id="system-extension"></a>

### 系统扩展机制 / System Extension

**扩展范围由变更对象决定。** 同一项变更可以涉及多层。各层维护本层职责，跨层调用沿用已登记的接口和命令。图中分支表示职责归属，不表示执行顺序。

```mermaid
---
config:
  flowchart:
    nodeSpacing: 16
    rankSpacing: 40
    padding: 8
---
flowchart LR
  accTitle: 分层扩展职责与边界
  change["变更对象"] -->|页面与输入| ui["L1 交互<br/>复用受控业务入口"]
  change -->|角色与责任| role["L2 岗位<br/>限定权限与对象范围"]
  change -->|任务与审批| flow["L3 业务协同<br/>编排已登记节点"]
  change -->|规则与动作| rule["L4 业务能力<br/>所属领域核验并提交"]
  change -->|对象与字段| data["L5 业务数据<br/>明确唯一来源与归属"]
  change -->|结构与索引| storage["L6 持久化<br/>维护约束与版本化迁移"]

  class change diagramSource
  class ui,role,flow diagramProcess
  class rule diagramFocus
  class data,storage diagramRecord
```

**业务写入边界。** 页面和外部系统不得直接写入核心表。流程引擎只能通过已登记的处理器调用领域命令。任务完成仅确认协同结果，正式业务结果以所属领域的记录和回执为准。

```mermaid
---
config:
  flowchart:
    nodeSpacing: 18
    rankSpacing: 24
    padding: 8
---
flowchart TB
  accTitle: 领域写入与事务边界
  client["业务客户端"] --> api["受控 API"]
  workflow["L3 业务协同<br/>流程运行时"] --> command["已登记的领域命令"]
  api --> domain["L4 领域用例<br/>核验权限、范围与业务条件"]
  command --> domain
  domain -->|校验失败| denied(["拒绝办理<br/>不写入业务结果"])
  domain -->|校验通过| repo["数据访问层<br/>按领域事务写入"]
  repo -->|事务失败| rollback(["回滚本次写入"])
  repo -->|提交成功| result["正式业务记录<br/>按契约读回结果"]

  class client,workflow diagramSource
  class domain diagramFocus
  class denied,rollback diagramBranchTerminal
  class result diagramSuccess
```

<!-- dev-docs:paths -->

- **领域规则**　[业务节点契约](业务节点驱动规范.md#node-paradigm-and-formula)规定命令、校验和提交责任。[协同与事实边界](状态工作流事实边界.md)规定任务状态与领域记录的关系。
- **数据结构**　[数据归属](主数据源单据事实边界评审.md)决定字段来源、快照和历史缺值的处理。存储变更须验证迁移、约束及存量数据读回。
- **扩展方式**　[分层扩展原则](架构决策.md#layered-extension)规定接口复用、配置变更和领域扩展的适用条件。[扩展验证规范](架构决策.md#extension-verification)规定回归范围。

<a id="system-integration"></a>

### 外部系统接入架构 / System Integration

**外部系统通过 ERP 受控 API 接入 L4 业务能力层。** 适配器负责协议和语义转换，SDK 位于调用方，封装请求、超时及错误处理。两者均不得绕过身份、权限和对象范围校验。

```mermaid
---
config:
  flowchart:
    nodeSpacing: 20
    rankSpacing: 24
    padding: 8
---
flowchart TB
  accTitle: 外部系统接入路径与授权边界
  external["外部系统"] -->|符合接口契约| request["按 ERP 契约发起请求"]
  external -->|协议或语义不同| adapter["适配器<br/>转换协议、字段和编号"]
  adapter --> request
  request -->|直接调用| api["ERP 受控 API<br/>校验身份、权限和对象范围"]
  request -->|可选，按需提取| sdk["调用方 SDK<br/>封装请求、超时和错误处理"]
  sdk --> api
  api -->|未获授权| denied(["拒绝访问"])
  api -->|授权通过| domain["L4 业务能力<br/>由所属领域用例核验和办理"]

  class external diagramSource
  class adapter,sdk diagramProcess
  class api,domain diagramFocus
  class denied diagramBranchTerminal
```

协议、字段、编号或业务语义存在差异时，接入边界通过适配器隔离差异。该职责也称为翻译层或防腐层。当前 Web 端复用公共 API 客户端。通用 SDK 尚未独立交付，须经第二个实际调用方验证稳定契约后再[按需提取](业务节点驱动规范.md#workbench-model-contract)。

现有实现包括员工业务接口和受授权范围限制的合作方订单只读入口。模拟消费者的回归结果仅覆盖受测场景，不能证明第三方系统已经接入。详见[系统接入合同](../engineering/跨层公共契约与生成规范.md#系统接入边界--integration-boundary)、[接入指引](/__dev/integration?view=guide)与[接入验证](/__dev/integration?view=evidence)。

<a id="responsibilities-across-business-chains"></a>
<a id="四条业务链怎样分工--responsibilities-across-business-chains"></a>

### 业务链职责分工 / Responsibilities Across Business Chains

各业务链的岗位交接以已登记流程为准，业务结果以来源单据、领域流水或正式回执为准。

| 业务链 | 岗位与交接 | 领域记录及读回 |
| --- | --- | --- |
| [订单受理与生产准备](/__dev/flow-explorer?chain=sales_to_production) | 销售提交订单，由当前配置指定的岗位审批。工程可并行准备产品资料与 BOM。 | 审批通过后由绑定命令使销售订单生效。工程资料和生产订单各有办理入口。查[订单受理与工程齐套](../business/workflow/业务与协同流程地图.md#订单受理与工程齐套)及[销售订单](订单采购边界评审.md#销售订单--sales-order)。 |
| [采购收货与入库](/__dev/flow-explorer?chain=purchase_to_inventory) | 仓库实点到货，品质逐行记录检验结果，获授权的仓库员确认采购入库。 | 逐行库存流水记录本次可办行的过账事实，库存余额汇总当前结存。查[人工入库与读回](#purchase-inbound-responsibility)、[整单命令条件](业务节点驱动规范.md#node-input-execution-output)或[采购应付条件](../business/finance/财务业务与核销.md#5-来源金额和唯一性)。 |
| [委外发料与回货](/__dev/flow-explorer?chain=outsourcing_to_inventory) | 生产提出加工需求，合同经办人确认合同。仓库核对发料和回货，品质按对应来源检验。 | 普通委外留发料、回货、库存和质检记录。工序委外按在制批次办理回货。查[加工合同与回货](../business/workflow/业务与协同流程地图.md#加工合同与回货)、[外发工序的办理边界](生产工艺路线与在制品边界评审.md#外发生产)或[委外应付来源](../business/finance/财务业务与核销.md#来源形成应收应付--source-facts)。 |
| [生产、在制品与成品](/__dev/flow-explorer?chain=production_to_inventory) | 生产按发布单冻结的路线办理工序，品质按批次完成关口检查，成品按条件交仓库。 | 工序执行、批次移交和检验分别有记录。仓库另行确认成品入库并登记库存。查[路线版本与订单快照](生产工艺路线与在制品边界评审.md#路线版本与订单快照)及[在制品流转](生产工艺路线与在制品边界评审.md#wip-与内外发语义)。 |
| [出货与应收](/__dev/flow-explorer?chain=delivery_to_settlement) | 财务审批通过后，本版本的出货门禁已放行，仍待发运。有权岗位在质检、预留和库存等条件满足后确认实际出货。 | 实际出货事务记录 `SHIPPED` 出货单和库存出库流水。财务从真实出货建立应收或发票草稿，再按财务规则过账。查[出货主链](状态工作流事实边界.md#出货主链)及[财务正式来源](../business/finance/财务业务与核销.md#4-对象与正式来源)。 |

<a id="purchase-inbound-responsibility"></a>

### 采购入库职责与事务边界 / Purchase Inbound Responsibilities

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

品质检验与仓库入库分别对应两个独立动作。[IQC 确认本行检验通过](/__dev/flow-explorer?library=all&node=step%3Apurchase_quality%3Aposts_fact%3Apurchase_accepted) · [仓库确认本次合格行入库](/__dev/flow-explorer?library=all&node=step%3Apurchase_accepted%3Aposts_fact%3Apurchase_lot)

## 按任务阅读

| 专题 | 依据 |
| --- | --- |
| 数据与事务边界 | [架构决策](架构决策.md) |
| 状态定义与生命周期 | [状态字典与生命周期索引](../business/状态字典与生命周期索引.md) |
| 任务、流程与事实分层 | [状态与事实边界](状态工作流事实边界.md)、[业务链与轨迹](业务链与运行轨迹边界.md) |
| 节点输入、执行、结果与交接 | [业务节点驱动规范](业务节点驱动规范.md) |
| 业务、审批、任务与异常流程建模 | [流程建模边界](各类流程建模边界评审.md) |
| 主数据、源单与事实归属 | [主数据、源单与事实边界](主数据源单据事实边界评审.md) |
| 客户、供应商与联系人维护 | [往来单位主数据合同](客户供应商主数据评审.md) |
| 销售、采购与生产源单衔接 | [订单与采购](订单采购边界评审.md)、[生产订单](生产订单源单边界评审.md) |
| 产品、SKU、BOM 与在制品关系 | [产品与 BOM](产品款号物料清单边界评审.md)、[工艺路线与 WIP](生产工艺路线与在制品边界评审.md) |
| 客户配置、角色与生效版本 | [配置与权限策略](配置与权限策略.md) |
| 附件与现场证据留存 | [附件证据边界](业务附件证据边界评审.md) |

## 维护原则

记录稳定的领域归属与边界；相近对象先核对既有真源，避免别名、双写和重复状态机。Workflow 完成与 Fact 过账始终分开。

边界变化时同步相关实现、消费者和测试；文档同步统一见[索引规则](../README.md#索引同步--index-sync)。当前待办见项目交接，过往设计与实现演进由 Git 追溯，目标状态查对应部署回执。

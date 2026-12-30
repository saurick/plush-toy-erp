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
    {
      "title": "交互",
      "extension": "办理入口、查询视图、录入方式",
      "summary": "电脑与手机办理，控制台查证",
      "group": "interaction",
      "boundary": "仅调用受控入口"
    },
    {
      "title": "岗位",
      "extension": "角色模板、授权范围、办理责任",
      "summary": "确定谁能办理哪条记录",
      "group": "interaction",
      "boundary": "模板不授予额外权限"
    },
    {
      "title": "业务协同",
      "extension": "审批步骤、交接条件、异常分支",
      "summary": "按冻结实例推进任务与分支",
      "group": "operation",
      "boundary": "任务办结不能证明过账"
    },
    {
      "title": "业务能力",
      "extension": "业务模块、领域动作、校验规则",
      "summary": "领域用例核验办理条件，写入单据、库存或财务等正式记录",
      "boundary": "领域事务校验版本并防重",
      "emphasis": true,
      "group": "operation",
      "examples": [
        "使销售订单生效",
        "确认采购入库",
        "确认实际出货"
      ]
    },
    {
      "title": "业务数据",
      "extension": "业务对象、字段、关联关系",
      "summary": "主数据、源单、事实各有归属",
      "group": "data",
      "boundary": "快照保留历史口径"
    },
    {
      "title": "持久化",
      "extension": "索引、数据约束、存储实现",
      "summary": "Ent 约束、事务与迁移",
      "group": "data",
      "boundary": "禁止外部直写核心表"
    }
  ],
  "crosscutting": [
    "权限与配置",
    "事件与事务",
    "并发和幂等",
    "日志审计",
    "版本",
    "测试与异常恢复"
  ],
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
        "note": "薄 ACL 只翻译协议、字段与语义。"
      }
    },
    "client": {
      "direct": "直接调用 API",
      "sdk": "调用方 SDK",
      "status": "可选 · 按需提取"
    },
    "entry": {
      "title": "ERP 受控接口",
      "summary": "身份 · 授权 · 对象范围"
    },
    "usecase": {
      "title": "ERP 领域用例",
      "summary": "核验 · 确认正式结果"
    },
    "targetLayer": "业务能力",
    "evidence": [
      {
        "title": "已有实现",
        "summary": "员工接口、合作方订单只读"
      },
      {
        "title": "模拟验证",
        "summary": "隔离库与真实 HTTP 回归用例"
      },
      {
        "title": "未来接入",
        "summary": "节点互斥接管与外部执行待实施"
      }
    ]
  }
}
```

<!-- dev-docs:paths -->

- **办理责任** [交互入口](../design/ui-design/交互设计说明.md) · [岗位权限](../business/roles/角色权限矩阵.md) · [业务协同](业务节点驱动规范.md)
- **写入责任** 领域用例核验并写入。[业务能力](../README.md#capability-evidence) · [数据归属](主数据源单据事实边界评审.md) · [数据库表](../../server/docs/database/README.md)
- **生效条件** [配置与权限](配置与权限策略.md) · [状态与事实边界](状态工作流事实边界.md)
- **验证依据** [日志与审计](../engineering/observability/日志链路追踪与审计.md) · [测试与恢复](../engineering/模块实施治理.md)

<a id="system-extension"></a>

### 系统扩展机制 / System Extension

**对内扩展**依次检查适用范围，命中即在该层维护。每个客户独立部署，客户键只选配置和部署，禁止引入 `tenant_id`。

```mermaid
flowchart TB
  accTitle: 四级配置选择与六层写入责任
  cfg["Customer Config"] -->|现有配置不足| tpl["Industry Template"]
  tpl -->|行业模板不足| ext["受控 Variant / Adapter"]
  ext -->|共性缺口经评审| core["Product Core"]
  cfg -->|限制入口| role["L2 岗位与范围"]
  ui["L1 交互"] --> role
  role -->|协同| task["L3 协同与实例"]
  role -->|领域动作| biz["L4 领域事务"]
  task -->|登记命令| biz
  ext -->|复用受控入口| biz
  core -->|统一规则| biz
  biz --> data["L5 业务数据"]
  data --> store["L6 持久化"]
  class biz diagramFocus
```

<a id="system-integration"></a>

### 外部系统接入架构 / System Integration

```mermaid
flowchart TB
  accTitle: 对外接入按契约差异和执行权分档
  outside["外部调用方"] -->|同契约| rpc["RPC 直连"]
  outside -->|语义差异| acl["薄 ACL 翻译"]
  outside -->|执行权变更| choose{"节点互斥接管"}
  choose -->|ERP 执行| local["本地办理"]
  choose -->|外部执行| report["核对外部回执"]
  rpc --> api["受控 API"]
  acl --> api
  local --> api
  report --> api
  api -->|身份或范围不符| deny["拒绝并留痕"]
  api -->|核验通过| biz["L4 用例裁定结果"]
  biz -->|事务提交| store["L6 持久化"]
  class biz diagramFocus
```

接管只改变某一节点的执行方，须冻结版本、核对身份和幂等键。结果未知先读回，禁止双执行或越过 L4 直写 L6。

协议、字段、编号或业务语义存在差异时，接入边界通过适配器隔离差异。该职责也称为翻译层或防腐层。当前 Web 端复用公共 API 客户端。通用 SDK 尚未独立交付，须经第二个实际调用方验证稳定契约后再[按需提取](业务节点驱动规范.md#workbench-model-contract)。

现有实现包括员工业务接口和受授权范围限制的合作方订单只读入口。模拟消费者的回归结果仅覆盖受测场景，不能证明第三方系统已经接入。详见[系统接入合同](../engineering/跨层公共契约与生成规范.md#系统接入边界--integration-boundary)、[接入指引](/__dev/integration?view=guide)与[接入验证](/__dev/integration?view=evidence)。

### 同源双界面 / Read-only Projections

```mermaid
flowchart LR
  accTitle: 同一版本的真源单向投影给工具和人
  code["代码、契约与登记定义"] --> source["同版 SSOT"]
  receipt["运行回执与审计"] --> source
  source -->|结构化核验| cli["CLI Harness"]
  source -->|图、表与原证| console["活文档控制台"]
  cli --> ai["AI 辅助核对"]
  console --> reader["人判断与追溯"]
```

两个入口均按权限脱敏。登记定义说明允许怎样办，运行回执证明实际发生过什么。

<a id="responsibilities-across-business-chains"></a>
<a id="四条业务链怎样分工--responsibilities-across-business-chains"></a>

### 业务链职责分工 / Responsibilities Across Business Chains

各业务链的岗位交接以已登记流程为准，业务结果以来源单据、领域流水或正式回执为准。

| 业务链 | 岗位与交接 | 领域记录及读回 |
| --- | --- | --- |
| [订单受理与生产准备](/__dev/flow-explorer?chain=sales_to_production) | 销售提交订单，由当前配置指定的岗位审批。工程可并行准备产品资料与 BOM。 | 审批通过后由绑定命令使销售订单生效。工程资料和生产订单各有办理入口。查[订单受理与工程齐套](../business/页面来源生成入口规则.md#订单受理与工程齐套)及[销售订单](生产订单源单边界评审.md#销售订单--sales-order)。 |
| [采购收货与入库](/__dev/flow-explorer?chain=purchase_to_inventory) | 仓库实点到货，品质逐行记录检验结果，获授权的仓库员确认采购入库。 | 逐行库存流水记录本次可办行的过账事实，库存余额汇总当前结存。查[人工入库与读回](#purchase-inbound-responsibility)、[整单命令条件](业务节点驱动规范.md#node-input-execution-output)或[采购应付条件](../business/finance/财务业务与核销.md#5-来源金额和唯一性)。 |
| [委外发料与回货](/__dev/flow-explorer?chain=outsourcing_to_inventory) | 生产提出加工需求，合同经办人确认合同。仓库核对发料和回货，品质按对应来源检验。 | 普通委外留发料、回货、库存和质检记录。工序委外按在制批次办理回货。查[加工合同与回货](../business/页面来源生成入口规则.md#加工合同与回货)、[外发工序的办理边界](生产订单源单边界评审.md#外发生产)或[委外应付来源](../business/finance/财务业务与核销.md#来源形成应收应付--source-facts)。 |
| [生产、在制品与成品](/__dev/flow-explorer?chain=production_to_inventory) | 生产按发布单冻结的路线办理工序，品质按批次完成关口检查，成品按条件交仓库。 | 工序执行、批次移交和检验分别有记录。仓库另行确认成品入库并登记库存。查[路线版本与订单快照](生产订单源单边界评审.md#路线版本与订单快照)及[在制品流转](生产订单源单边界评审.md#wip-与内外发语义)。 |
| [出货与应收](/__dev/flow-explorer?chain=delivery_to_settlement) | 财务审批通过后，本版本的出货门禁已放行，仍待发运。有权岗位在质检、预留和库存等条件满足后确认实际出货。 | 实际出货事务记录 `SHIPPED` 出货单和库存出库流水。财务从真实出货建立应收或发票草稿，再按财务规则过账。查[出货主链](状态工作流事实边界.md#出货主链)及[财务正式来源](../business/finance/财务业务与核销.md#4-对象与正式来源)。 |

<a id="purchase-inbound-responsibility"></a>

### 采购入库职责与事务边界 / Purchase Inbound Responsibilities

[采购入库的两条办理路径](业务节点驱动规范.md#node-input-execution-output)共用收货行依据。逐行查库存流水，整单交接另查命令回执。

---
name: plush-docs-governance
description: 项目文档治理（plush-toy-erp）。维护或评审 Markdown、README、文档清单、AGENTS 与进度记录。按读者问题选图、表、步骤或短答，验证控制台呈现与实际入口。
---

<a id="plush-docs-governance"></a>

# 项目文档治理 / Plush Docs Governance

**让读者从目录进入或直接跳到小节，都能找到答案和下一步。** 首屏放结论与最有用的图、表或操作入口。

<!-- dev-docs:overview -->

<!-- dev-docs:cards -->

- [内容形式](#docs-writing) 按读者问题选图、表或短答。
- [同步范围](#docs-sync) 找到受影响的目录和消费者。
- [验证要求](#docs-validation) 从真实问题走到原文再返回。

<a id="docs-scope"></a>
<a id="事实写在哪里--scope-and-truth"></a>

## 文档职责与正式依据 / Scope and Truth

| 查阅事项 | 正式位置 |
| --- | --- |
| 入口、长期规则、具体做法 | README 导航，AGENTS 管项目特例，Skill 管操作，QA 管机械检查 |
| 业务合同与实现 | 专题写规则，代码、Ent、Atlas 和测试查实现 |
| 进展、历史、交付 | `progress.md` 查待办，Git 查历史，发布、恢复和验收各查对应回执 |

涉及业务时，从[文档阅读](/__dev/docs)查手册和专题，按[真源与展示](../../../docs/engineering/文档阅读与维护规范.md#source-and-presentation)核对版本和权限。

范围不明查 `docs/当前真源与交接顺序.md`。客户原件与私密清单留受控存储，外部原文不入仓。普通维护不改 AGENTS。明确授权调整规则时说明影响，保留事实、权限、隐私、迁移、Git 和恢复边界。涉及行为时继续对应专项的已授权工作。

<a id="docs-writing"></a>

## 把长段改成判断 / Writing and Organization

| 任务 | 形式 | 保留内容 |
| --- | --- | --- |
| 选路径 | 条件分支图 | 正常、拒绝、失败和恢复去向 |
| 核对差异 | 同一基准的对照表 | 单位、原值、变化与未知 |
| 找责任、依赖 | 分层图或关系图 | 归属、方向、交接边界 |
| 完成操作 | 有序步骤或标注图 | 动作、成功信号和异常出口 |
| 查一件事实 | 一句话或一个链接 | 适用范围与出处 |

正式文档用陈述式标题、图名和条件，规则独立成立，必要实例须有实现依据。手册、问答和演练保留各自用途。按[写作规范](../../../docs/engineering/文档阅读与维护规范.md)和[选图规则](../../../docs/design/可视化表达规范.md#visualization-choices)删掉图旁复述。并列入口、条件和自查复用[控制台阅读组件](../../../docs/engineering/文档可视化渲染设计.md#reading-guides)。命令给工作目录，风险和权限紧跟动作。

长期文档用中文名、岗位用语及英文锚点，保留固定名和生成路径。机器键留给验证。只有真实消费者需要时才加元数据。

<a id="docs-sync"></a>

## 按变化同步 / Conditional Sync

<!-- dev-docs:paths -->

- **仅改正文** 查本节依据、链接与实际读取方。行为、配置、接口或用法改变时更新所属专题。
- **增删改名或改职责** 查标题、分类、`docs/文档清单.md`、最近 README、锚点和[控制台收录](../../../docs/engineering/文档阅读与维护规范.md#workbench-document-admission)。目录或主路径变化才调结构导航及真源索引。
- **能力与交付** 能力边界、状态或关键阻塞影响台账。启用、发布或验收影响客户矩阵。过程记录遵循 AGENTS，保留活跃风险、下一步及证据，长期理由归架构决策。

<a id="docs-validation"></a>

## 验证阅读路径 / Validation and Output

<!-- dev-docs:checks -->

- **能找到** 查本轮差异、路径、锚点、旧术语和搜索直达。改项目 Skill 按[维护与验证](../README.md#skill-validation)检查。
- **能读懂** 只看标题、图和必要标签，能说出条件、例外和下一步。查 Mermaid 解析和实图，窄栏不能挤掉标签。
- **能回查** 经项目门禁检查清单、链接和实际消费者。打开来源再返回，核对原章节与焦点。

按需给出“原问题 → 新入口 → 验证结果”，只补必要同步、AGENTS 变动和缺口。纯文档不跑迁移或无关全量检查。

## 执行流程 / Execution Guide

### 真源与同步 / maintain

按文档职责和核验目标选择图、表或短答。核对同步范围后，进入「消费者与验证」。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  scope["核对<br/>职责"]
  edit["修订<br/>正文"]
  sync{"入口同步条件"}
  progress["记录<br/>进展"]
  validation["进入<br/>验证"]

  scope --> edit
  edit --> sync
  sync -->|触发过程记录| progress
  sync -->|无需过程记录| validation
  progress --> validation
```

- `scope` [核对职责](#docs-scope)
  - 前置条件：有待解决的文档问题。
  - 具体操作：区分导航、规则、待办与历史。查正式依据和实际使用者。
  - 完成标准：能指出该改的文档和实际读者。
  - 失败处理：先核对实现，外部原文不入仓。
- `edit` [修订正文](#docs-writing)
  - 前置条件：正式依据可查。
  - 具体操作：按问题选图、表或短答。删掉重复结论，让风险紧跟操作。
  - 完成标准：扫标题和主图就能找到分支、例外与出处。
  - 失败处理：仍需读整段才能判断时，重排主次和关系。
- `sync` [同步入口](#docs-sync)
  - 前置条件：正文、目录或合同有变。
  - 具体操作：按变化核对清单、README、引用和读取方。
  - 完成标准：旧链接有效，新增入口可查。
  - 失败处理：修正失效来源，不扩大无关同步。
- `progress` [判断过程记录](#docs-sync)
  - 前置条件：满足项目进展记录条件。
  - 具体操作：仅保留活跃风险、下一步和可回查证据。
  - 完成标准：现状查专题，历史查 Git 或回执。
  - 失败处理：缺证据时标明待核项。

- `validation` [进入消费者与验证专题](#docs-validation)
  - 前置条件：正文、引用和受影响的入口或记录已更新。
  - 具体操作：纯文本查引用与差异，有程序读取时核对实际展示。
  - 完成标准：链接可达，图形或生成内容与原文一致。
  - 失败处理：发现漂移时回到受影响来源修正后复验。

### 消费者与验证 / validate

从问题找到答案，再从出处返回。控制台、帮助页与生成器按实际影响核对。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 24, "nodeSpacing": 32, "padding": 6}}}%%
  links["检查<br/>引用"]
  consumer["识别<br/>读取方"]
  runtime["验证<br/>展示"]
  finish["交付<br/>变更"]

  links --> consumer
  consumer -->|被程序读取| runtime
  consumer -->|纯文本| finish
  runtime -->|已核对或已记缺口| finish
  runtime -->|源有误| links
```

- `links` [检查引用](#docs-validation)
  - 前置条件：已有修订稿。
  - 具体操作：查本轮差异、失效链接和旧术语。Skill 走项目 validator。
  - 完成标准：路径、锚点和元数据有效。
  - 失败处理：修正失效来源，保留有效规则。
- `consumer` [识别读取方](#docs-sync)
  - 前置条件：已定位变更处的引用。
  - 具体操作：追到目录、解析器和实际展示入口。
  - 完成标准：区分纯文本与机器读取内容。
  - 失败处理：继续查正式调用方，不建平行索引。
- `runtime` [验证展示](#docs-validation)
  - 前置条件：变更影响展示或生成。
  - 具体操作：运行对应检查，实看图和标签，试搜索、跳转与返回。
  - 完成标准：正文与展示一致，入口可达。
  - 失败处理：修正源或唯一读取方，按原场景复验。
- `finish` [交付变更](#docs-validation)
  - 前置条件：适用检查已有结果。
  - 具体操作：对照读者查找路径，列实测与未验项，标明 AGENTS 是否变化，按需留 Git 交接。
  - 完成标准：每项结论有对应检查，未计入范围外改动。
  - 失败处理：说明失败原因和影响，其他检查通过不抵消失败。

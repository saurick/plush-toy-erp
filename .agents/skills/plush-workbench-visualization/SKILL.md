---
name: plush-workbench-visualization
description: 效能工作台可视化（plush-toy-erp）。设计、评估、实现或验收研发效能工作台（/__dev、dev-workbench）的页面、图表、抽屉、阅读器和证据展示。新增视图或收到截图反馈时主动检查难读、重复、误导和同类入口。ERP 业务页与共享控件本身走页面治理，单纯运行检查或发布走各自专项。
---

<a id="plush-workbench-visualization"></a>

# 效能工作台可视化 / Plush Workbench Visualization

**从最容易做错的判断入手。** 让当前对象、关键差异或阻断一眼可见，查完依据能回原处继续。

<!-- dev-docs:overview -->

| 读者的问题 | 先看什么 | 换一个条件试读 |
| --- | --- | --- |
| 这笔采购入库了吗 | 规则、任务进度、库存流水分别查 | 任务已办，缺库存回执。能看出仍待核对吗？ |
| 哪个岗位受影响 | 基线与候选并排，标出交接变化 | 同名岗位换了目标。候选会被当成已生效吗？ |
| 这次 CI 慢在哪 | 同次流水线的等待、执行和依赖 | 作业并行，是否误加耗时？依赖不全，是否误标关键路径？ |
| 哪些场景还没测 | 矩阵分开失败、缺失与不适用 | 换到无回执批次，旧结果还显示通过吗？ |

<a id="reading-task"></a>

## 找出容易误判的地方 / Reading Task

从[业务交接图](/__dev/product-engineering)核对来源和去向，删掉图旁复述。按[同版原文](../../../docs/engineering/文档阅读与维护规范.md#source-and-presentation)核实动作与证据。

从[实际入口](../../../docs/engineering/研发效能工作台设计.md#implementation-workbench-entrypoints)查画面、容器和数据。每个视图问一个可核实的问题。标出需要跨段、切页或心算的地方，分清证据缺失、关系不清和布局遮挡。

按[同类检查](../plush-page-design-governance/SKILL.md#visual-review)追查同级页签、抽屉、目录和图上入口，再查共用投影、组件与独立实现。遵守局部限定，逐项记修正、保留理由或缺口。

<a id="visual-composition"></a>

## 让关系直接可见 / Visual Composition

凡要判断业务关系、流程、审批、依赖或状态转换，先选关系图、流程图、泳道图或状态图，在读者作判断的视图直接呈现。按[关系图验收](../../../docs/design/可视化表达规范.md#workbench-relation-proof)检查同类入口。数据比较和趋势优先图表，字段、权限矩阵与逐条核对沿用表格，文字补充依据与限制。

对照[同类实图](../../../docs/design/可视化表达规范.md#workbench-visualization-entries)、[选图规则](../../../docs/design/可视化表达规范.md#visualization-choices)和[页面组合](../../../docs/design/ui-design/交互设计说明.md#workbench-patterns)。讨论也用同例图示，分清现状和建议。

| 阅读障碍 | 改进 | 复核 |
| --- | --- | --- |
| 从段落推演去向 | 条件贴着分支，异常画到回接或终止 | 走成功和拒绝两条路，指出谁接手 |
| 切页比数 | 同屏对齐字段、单位和尺度 | 从变化项定位同口径明细 |
| 从文字猜操作效果 | 能演示的交互优先用[可操作示例](../../../docs/design/可视化表达规范.md#visual-interaction)，复用正式图形和数据来源 | 点选、切换和返回，验证反馈及焦点恢复，示例不执行业务 |
| 猜箭头含义 | 标依赖、引用或交接，选中突出上下游 | 去色仍可正向追踪、反查来源 |
| 心算占比或趋势 | 共用量尺，标明分母、时间和缺测区间 | 核对峰值，分清零与未采集 |
| 翻日志找失败 | 范围、首个失败、影响与动作就近放 | 更换批次后结果和动作同步 |

每条关键关系回到定义、配置、实例或回执。标明范围与时间。预览只解释规则，未知给缺口与查证入口。拿掉一张图不影响判断，就合并重复表达。精确值用表，单一事实短答。按[内容组织](../../../docs/design/ui-design/交互设计说明.md#workbench-content-views)保留关键条件和原有操作，不靠缩字或嵌套隐藏。

<a id="workbench-implementation"></a>

## 接入已有页面 / Implementation

**实现代码、仓库文件及提交补丁在编辑器查阅。** 效能工作台的页面、搜索、图表、抽屉和导出均禁止提供源码预览、文件查看、补丁跳转和代码归档下载。图形失败时给出查阅提示。直接展示当前判断需要的条件、结论和下一步，证据以具名链接直达正文、规则或回执。核验范围用数量和状态，文件关联留给工具核验，诊断记录保留具体失败位置。

- [共享组合和调用方](../plush-page-design-governance/references/page-implementation.md#workbench-patterns)共用选择与数据。写入沿正式权限、确认与读回。演示和验收不授权实际执行。
- [初始取景](../../../docs/design/可视化表达规范.md#diagram-direction) · [交互提示](../../../docs/design/可视化表达规范.md#chart-inspection) · [流程走线](../plush-page-design-governance/references/page-implementation.md#flow-explorer-routing-review)。宽屏优先横向展开，按实际画布核对同级分列、窄窗字号和箭头落点。动态生成图纳入图源清单，实测适应全图的结果，不能只查方向声明。主线仍难读就拆图。
- 图名、入口或读法变化维护[图形目录来源](../../../docs/design/可视化表达规范.md#workbench-visualization-entries)，核对 `devVisualization.mjs` 的解析、搜索与跳转。布局、控件、导航和操作按[设计同步](../plush-page-design-governance/references/page-semantics.md#design-sync)核对。共享控件本身和 ERP 业务页用 `$plush-page-design-governance`。

<a id="visual-proof"></a>

## 读图与操作验收 / Visual Proof

<!-- dev-docs:checks -->

- **遮住说明** 同数据、视口和缩放对照改前与改后。只凭标签、图例与画面能指出对象、差异、例外和下一步。
- **验证连线** 对照正式登记逐项核对端点、方向、出口条件和回接。修改建模连线时，运行 `devBusinessConnectionRules.test.mjs` 与 `dev-visualization-standards-desktop`、`dev-visualization-interactions`、`dev-business-modeling`、`dev-flow-explorer-single-chain-layer-focus`，实看图例、读图说明、点线详情和原文定位。其他视图按对应场景覆盖关系与交互。
- **只换一个条件** 用已有数据或隔离样例跑[反例](#plush-workbench-visualization)。对照应变和不应变的内容。图、明细和动作一致。
- **检查文件引用** 展开同类折叠区、表格、图和弹窗，核对链接文字、悬停提示、导出指引及复制内容。单纯罗列文件同样不通过。
- **查证再返回** 从各受影响入口[下钻并返回](../../../docs/design/ui-design/交互设计说明.md#workbench-source-references)。核对筛选、选中项、缩放、位置与焦点。刷新失败标明旧结果，换对象丢弃旧响应。

按 `$plush-test-governance` 跑定向桌面场景，实看遮挡、溢出和落点。误读或操作失败回修。交付同条件对照与查证入口，分列已看、已操作和未验范围。评估只给诊断与方案，缺关键证据不报通过。

## 执行流程 / Execution Guide

### 工作台视图设计与验收 / visual-review

先明确要判断什么，再用同一案例比较。仅评估时交付方案，实施后分别验证读图和操作。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 22, "nodeSpacing": 32, "padding": 6}}}%%
  locate["定位<br/>误读"]
  compose["选择<br/>表达"]
  advice["给出<br/>建议"]
  change["改进<br/>视图"]
  verify{"验收<br/>结果"}
  finish["交付<br/>对照"]
  gap(["记录<br/>缺口"])

  locate --> compose
  compose -->|仅评估或设计| advice
  compose -->|已获实施授权| change
  change --> verify
  verify -->|误读或故障| compose
  verify -->|通过| finish
  verify -->|缺证据| gap
```

- `locate` [定位误读](#reading-task)
  - 前置条件：已知工作台任务、入口或截图。
  - 具体操作：还原读者要作的决定，查实页、同类入口和证据来源。
  - 完成标准：指出哪两种状态容易混淆，哪些入口受影响。
  - 失败处理：缺现成页面时用正式定义说明预期，标明未实测项。
- `compose` [选择表达](#visual-composition)
  - 前置条件：已确定问题和证据边界。
  - 具体操作：把关键差异放在一起，给出能辨明关系的最简图示或对照。
  - 完成标准：能指出读者省去了哪一步查找、记忆或推断。
  - 失败处理：仍要从段落拼出关系时，调整分组、视角或分支。
- `advice` [给出建议](#visual-composition)
  - 前置条件：本轮只读评估或设计。
  - 具体操作：用同一案例说明现状、误读后果、建议和验证办法。
  - 完成标准：建议与已验证行为分开，保留已有有效能力。
  - 失败处理：证据不足时限定结论，不改产品实现。
- `change` [改进视图](#workbench-implementation)
  - 前置条件：本轮已授权实施。
  - 具体操作：从共用来源修正，核对独立实现、图形目录和受影响设计。
  - 完成标准：图、表、原证与操作对应同一对象和范围。
  - 失败处理：来源不支持该结论时显示缺口，不能在前端补造事实。
- `verify` [验收结果](#visual-proof)
  - 前置条件：改动已落到实际入口，准备核验读图效果与操作。
  - 具体操作：遮住说明，换一个条件，打开原证再返回。检查同类入口。
  - 完成标准：关键差异可辨，操作和恢复正确，定向回归通过。
  - 失败处理：能修的回到对应环节复验，无法取得的证据单列。
- `finish` [交付对照](#visual-proof)
  - 前置条件：已通过受影响范围的读图和操作验收。
  - 具体操作：交付同条件对照、同类处理结论与查证入口。
  - 完成标准：读者能复核改进和证据适用范围。
  - 失败处理：发现漏项时补查，收窄尚无证据的结论。
- `gap` [记录缺口](#visual-proof)
  - 前置条件：必要画面、数据或操作条件仍不可得。
  - 具体操作：说明已核验部分、受阻入口、原因和复验条件。
  - 完成标准：缺口可定位，没有把样例或静态检查当成实测。
  - 失败处理：条件恢复后用原场景补验。

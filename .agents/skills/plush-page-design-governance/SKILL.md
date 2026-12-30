---
name: plush-page-design-governance
description: 项目页面治理（plush-toy-erp）。ERP 页面和共享控件的高保真设计、评估、截图反馈、按稿实现与验收。主动把复杂关系画清、缩短办理路径并查同类入口。研发控制台视图用 plush-workbench-visualization，纸面与 PDF 保真用打印治理。
---

<a id="plush-page-design-governance"></a>

# 页面设计治理 / Plush Page Design Governance

**让岗位人员扫一眼就知道轮到谁、现在能做什么、做完去哪里查。** 新建、修改、评估都先走一遍实际任务。

<!-- dev-docs:overview -->

| 阅读障碍 | 页面反馈 | 验证方式 |
| --- | --- | --- |
| 找不到待办 | 对象、责任、期限与主动作放一起 | 同名异单，能否选对 |
| 不知为什么不能办 | 按钮旁显示缺项和恢复入口 | 补齐后可继续，无权时无越权入口 |
| 需要反复切页比对 | 同屏对齐原值、现值、单位，标出差异 | 清空、零值和未提供能否分清 |
| 不知是否办成 | 分开任务结果与业务回执，异常标去向 | 任务已办、尚无过账证据 |

<a id="visual-review"></a>

## 极致可视化与同类检查 / Visual Design and Coverage

每个视图回答一个问题。按[选图规则](../../../docs/design/可视化表达规范.md#visualization-choices)用位置、对齐、分组与连线表达关系。条件贴着分支，动作贴着对象。关联不暗示先后，预览不暗示执行。

<!-- dev-docs:paths -->

- **看去向** 画主线、拦截、异常和回接，标出谁接手。状态图只画合法转换。
- **看差异** 逐项核对用表，趋势用同口径图和明细，单一事实用短句。
- **看操作** 布局或流程有实质取舍时，用同一案例、数据和尺度做可切换原型，试办、失败、返回都要走。

截图只定位首例。查完同页、抽屉的同级页签、弹层、状态与各入口，再追共享组件、投影和独立实现，含图上与目录、窄栏与两端。记录每处修正、保留理由或缺口。按明确范围先修共用源，再处理授权内同类。评估只读，范围外单列。

<a id="visual-acceptance"></a>

### 视觉验收 / Visual Acceptance

**按稿实现。** 沿用用户级 `$page-design-governance` 的「按稿实现 / Design Implementation」，按[项目约定](../../../docs/engineering/前端实现与交互约定.md#prototype-to-implementation)核对组件、权限与业务结果。局部调整只替换冲突处，保留选定稿其余内容、布局和交互。

**原型交付。** ERP 和控制台按[交付入口](references/prototype-delivery.md)用 [deliver.mjs](scripts/deliver.mjs) 从同源生成双入口，区分复用、独立实现与模拟。发出前复核同版回执，工具栏、画布和图内内容分别取证。缺回执或任一层未核对仅报草稿。自动检查、宿主点验和用户验收分别报告。

重要交互取舍按[项目预授权](../plush-chat-collaboration/SKILL.md#chat-preauthorization)请 Chat 独立比较。网页评审按[现页取证](../plush-chat-collaboration/SKILL.md#chat-existing-page-baseline)核对原图和差异，缺画面时记为证据不足。

<!-- dev-docs:checks -->

- **读得懂** 真实容器、常用缩放下遮住说明、去掉颜色。仅凭标签、图例和画面能辨对象、责任、分支与下一步。互换页签标题仍看不出用途时重分内容。
- **办得快** 同数据、视口与状态比较前后。数一遍找值、切页、重复录入和往返，说明省了哪一步。保留必填、权限、风险确认和已有快捷操作。
- **能恢复** 从每个不同入口、页签下钻再返回，核对焦点、滚动、残值、白屏与运行错误。相同变体抽代表，传参、权限或布局不同分别验证。

按稿时用同一案例、状态和可用宽度逐项对照选定稿与实页，修正遗漏后复验。实页不可达就标明缺口。组件复用和测试通过都不能代替看图与实际操作。

<a id="page-gates"></a>

## 页面取舍 / Project Page Gates

研发控制台执行[页面布局硬约束](../../../docs/design/ui-design/交互设计说明.md#workbench-patterns)。逐视图核对唯一页头、整页操作归位和单一主内容，不能靠外层容器数量判定通过。

按[内容组合](../../../docs/design/可视化表达规范.md#content-composition)区分常显对照、点选详情、主动打开独立页面。核对未打开、聚焦、确认、换项、关闭和窄宽往返，别把目录默认项当成记录预览。

按[首屏可发现性](../../../docs/design/可视化表达规范.md#first-screen-discovery)核对页面、弹窗、抽屉和各页签。用真实长数据先找判断范围、阻断、主操作和同级入口，再滚动明细。检查直达、窄屏、显式定位及关闭后的焦点，复用[共用测量](../../../web/scripts/README.md#first-screen-checks)。

先按[任务连续性原则](../../../docs/design/可视化表达规范.md#页内理解与上下文--in-context-reading)判断是否需要切换工作区。逐一说明离开当前对象要完成什么，去掉只为展示关联的跳转。必要入口放在所属页面、记录或选中对象的操作区，核对手机端办理边界。

再按[信息密度与减法](references/page-semantics.md#density-and-subtraction)删重复标题、说明和空壳。保留常用事实、操作、阻断和结果。正文、图表、说明、历史与证据不用折叠面板，单层也不例外。表内分组和行资料默认展开，可手动收放，校验时展示错误字段。导航目录、分栏和画布探索按[正文查阅](../../../docs/engineering/前端实现与交互约定.md#content-visibility)处理，不靠缩字或套卡片。用 `web/src/common/components/contentVisibility.test.mjs` 检查正文，再实测表内开合与定位。

| 命中场景 | 查证与实现 |
| --- | --- |
| 字段与动作 | [页面语义](references/page-semantics.md) · [复制与身份](../../../docs/engineering/前端实现与交互约定.md#business-field-copy)。单项就近复制，常用资料整组复制，批量导出。查新旧入口、位置和缺值 |
| 任务、异常、手机 | [两端一致](references/page-semantics.md#task-focus-and-cross-device-parity) · [页内返回](../../../docs/design/可视化表达规范.md#页内理解与上下文--in-context-reading)。同权限核对同一任务，手机不跳来源单 |
| 图、数据血缘、ERD | [首屏方向](../../../docs/design/可视化表达规范.md#diagram-direction) · [画布](../../../docs/design/可视化表达规范.md#控制台画布与工具栏)。显式方向，宽屏先比横排，按实际取景选方向，保留已有横竖切换。订单阶段、手机帮助与打印按各自合同 |
| 图例与交互 | [节点配色](../../../docs/design/可视化表达规范.md#mermaid-node-colors) · [关键信息](../../../docs/design/可视化表达规范.md#chart-inspection)。看实际底色、状态和线端。悬停、聚焦、点按同等查值、单位与口径，验证权限、关闭和下钻 |

## 按需读取 / Select the Relevant Detail

- [布局与控件](references/page-implementation.md) · [视觉完成度](references/page-implementation.md#visual-finish) · [功能增长](references/page-semantics.md#page-growth)。ERP 详情页签用 `PageViewTabs`，与页签并列的正文用 `PageTabContent` 传递层级。页签条持续挂载，只换正文。
- [设计同步](references/page-semantics.md#design-sync)核对四项内容与组件样例搜索。研发控制台视图用[控制台可视化](../plush-workbench-visualization/SKILL.md)。纸面和 PDF 保真用 `$plush-print-template-source-governance`。
- 入口不明查 `docs/当前真源与交接顺序.md`、`web/README.md`。涉及交互设计再读 `docs/design/ui-design/交互设计说明.md#预览入口--previews`。纯文档或 Skill 改动检查正文、元数据、引用和实际消费者。

<a id="page-workflow"></a>

## 实现与复验 / Workflow

1. 从仓库根核对实际页面、菜单、RBAC、Workflow 与 Fact。按[同类范围](#visual-review)查[共享组件及调用方](../../../docs/engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)。业务页优先使用匹配场景的业务组件。已有封装时禁止退到底层控件重拼同一功能、自定外观或改写交互。能力不足先查能否扩展共享实现，确需独立实现时说明边界和验证依据。
2. 只改责任层。清掉竞争样式，核对模块和 portal 作用域。API、权限、schema 或事实变化转领域治理继续已授权工作，前端不补造事实。
3. 按 `$plush-test-governance` 与 affected 选测。在真实浏览器看 DOM、计算样式与盒模型，验证相邻区、覆盖与清空、请求和恢复。按影响查主题、设备和消费者，另做[视觉验收](#visual-acceptance)。

<a id="page-output"></a>

## 交付 / Deliverable Standard

先展示同尺度对照，再短答改善、保留能力和未验范围。区分设计、实现与实测。截图按需。获准协作时按[可视化讨论](../plush-chat-collaboration/SKILL.md#chat-visual-answer)约定图示，核对回图。

## 执行流程 / Execution Guide

### 任务与方案 / understand

先看岗位如何判断与办理。用同例比较方案，仅在方向明确且已获授权时实施。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 22, "nodeSpacing": 56, "padding": 5}}}%%
  task["明确<br/>任务"]
  runtime["核对<br/>实页"]
  design["选择<br/>表达"]
  prototype["试用<br/>原型"]
  review["交付<br/>方案"]
  implement["进入<br/>实施"]

  task -->|已有页面| runtime
  task -->|新方案| design
  runtime --> design
  design -->|需比较或原型| prototype
  design -->|仅评估且明确| review
  design -->|获准修改| implement
  prototype -->|需调整| design
  prototype -->|评审或交稿| review
  prototype -->|获准实施| implement
```

- `task` [明确页面任务](#page-gates)
  - 前置条件：有页面目标、痛点或截图。
  - 具体操作：说清谁在做什么、依靠什么判断、期待什么结果。
  - 完成标准：能指出判断依据、主动作、反馈和现有权限。
  - 失败处理：先查上下文，只询问关键取舍。
- `runtime` [核对实页与同类入口](#visual-review)
  - 前置条件：涉及现有页面。
  - 具体操作：实看画面与 DOM，追查同级页签、状态、共享与独立入口。
  - 完成标准：同类入口逐项有结论或缺口，范围外单列。
  - 失败处理：入口不可达，保留未验项，不凭截图叠补丁。
- `design` [按任务选择表达](#visual-review)
  - 前置条件：已知读者任务和约束。
  - 具体操作：用同例画分支或并排差异，删去重复查找和录入。
  - 完成标准：关键条件可见，方案明确且获准后才修改。
  - 失败处理：共享能力不足时定位缺口，扩展责任层。
- `prototype` [验证方案取舍](#page-gates)
  - 前置条件：有实质取舍或用户明确要求原型。
  - 具体操作：按[交付流程](references/prototype-delivery.md)逐层核对来源和实页，试主动作、失败与返回。
  - 完成标准：同版回执通过，按用户级 `$page-design-governance` 点验双入口。注明复用、独立实现、模拟、组件或规范问题与未验处。
  - 失败处理：修正后生成新版本复核；同类门禁或报错连续 2–3 轮无收敛、或目标规模与静态上限冲突时，立刻停下保留现场并给取舍方案由用户拍板。无法核对时保留草稿并标明缺口，不沿用旧回执。

- `review` [交付评估或定稿](#page-output)
  - 前置条件：仅评估、出稿或定方向。
  - 具体操作：交付同例对照、建议和必要原型，列出要决定的取舍。
  - 完成标准：建议可追溯到具体场景和依据。
  - 失败处理：保留可用入口，说明缺少的画面或交互。
- `implement` [进入实施与浏览器验收](#page-workflow)
  - 前置条件：方案已定且获准实施。
  - 具体操作：进入「实现与浏览器验收」，改正式入口及调用方。
  - 完成标准：行为和浏览器证据与方案一致。
  - 失败处理：查清依赖，继续独立的已授权工作。

### 实现与浏览器验收 / implement

用同一任务比较改前改后，检查读图、操作和返回。

```mermaid
flowchart LR
  %%{init: {"flowchart": {"rankSpacing": 22, "nodeSpacing": 56, "padding": 5}}}%%
  reuse["确认<br/>边界"]
  change["修改<br/>主路径"]
  verify["实测<br/>交互"]
  visual["复查<br/>画面"]
  finish["同步<br/>交付"]
  missing(["列出<br/>缺口"])

  reuse --> change
  change --> verify
  verify -->|交互通过| visual
  verify -->|缺陷| change
  verify -->|缺入口| missing
  visual -->|可读且查全| finish
  visual -->|误读或遗漏| change
  visual -->|缺证据| missing
```

- `reuse` [核对实现边界](#page-workflow)
  - 前置条件：已划定实施范围。
  - 具体操作：按稿时核对选定版本和后续调整。按场景查组件清单与同类页面，确认业务组件、基础控件各自负责的数据、交互和样式。跨领域或打印按专项办理。
  - 完成标准：规则只在责任层维护，页面结果有据可查。
  - 失败处理：修正式入口，不由前端补事实或权限。
- `change` [修改主路径](#page-workflow)
  - 前置条件：已定位责任层和使用页。
  - 具体操作：复用共享组件，清掉竞争样式，导航常驻，错误与空态走统一入口。
  - 完成标准：覆盖正常、清空、换来源和失败恢复。
  - 失败处理：回查写入位置，不提权、不加隐藏实例。
- `verify` [验证真实交互](#page-workflow)
  - 前置条件：实页可访问。
  - 具体操作：走默认、交互、恢复、长文本和异常媒体。共用改动查样板和使用页。
  - 完成标准：相邻布局、焦点、权限和结果正确。
  - 失败处理：定位后复验受影响范围，缺环境标明未验。
- `visual` [复看画面与同类覆盖](#visual-acceptance)
  - 前置条件：已实测关键交互，可检查画面。
  - 具体操作：按稿时对照原稿与实页，其他改动比较前后。用反例查误判，实走操作与回程。
  - 完成标准：内容、布局和操作符合已确认方案，关键状态与恢复路径可用。
  - 失败处理：可修正的误读或遗漏回到主路径，原场景复验。证据缺失标明未验范围。
- `missing` [保留未验范围](#visual-acceptance)
  - 前置条件：授权内无法取得必要入口或画面。
  - 具体操作：完成独立可做的检查，记录未验入口、原因和恢复条件。
  - 完成标准：分列已验和未验，整体不报通过。
  - 失败处理：条件恢复后补验原场景。
- `finish` [同步与交付](#page-output)
  - 前置条件：交互与视觉验收均通过。
  - 具体操作：交付同尺度对照、操作变化、实测与盲区。同步设计和测试，保留精确 Git 交接。
  - 完成标准：设计、实现与运行结果一致，不推定发布或客户验收。
  - 失败处理：仍有未解风险时说明位置、影响及下一步，不用截图数量代替任务完成。

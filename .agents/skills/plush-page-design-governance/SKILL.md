---
name: plush-page-design-governance
description: 项目页面治理（plush-toy-erp）。ERP 页面和共享控件的高保真设计、评估、截图反馈、按稿实现与验收。主动把复杂关系画清、缩短办理路径并查同类入口。效能工作台视图用 plush-workbench-visualization，纸面与 PDF 保真用打印治理。
---

<a id="plush-page-design-governance"></a>

# 页面设计治理 / Plush Page Design Governance

**让岗位人员扫一眼就知道轮到谁、现在能做什么、做完去哪里查。** 新建、修改、评估都先走一遍实际任务。

<!-- dev-docs:overview -->

| 读者卡在哪里 | 页面直接给什么 | 用什么验证 |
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

高保真和按稿实现都按[组件适用性](../../../docs/engineering/前端实现与交互约定.md#prototype-to-implementation)选型。适合时挂载正式组件，遵循它的接口、外观和交互约定。不适合时可以独立实现，按项目设计规范验收。用同一视口和案例对照实页，区分复用、独立实现和模拟。发现组件或设计规范本身有问题，或两者冲突，随稿指出依据、影响和改进建议。原型获认可不自动改变规范或豁免 CI。

ERP 和工作台高保真统一走[原型交付入口](references/prototype-delivery.md)。制作前核选型，交付前用 [deliver.mjs](scripts/deliver.mjs) 从同一入口生成两版并对照实页，发出前按回执复核版本。工具栏、画布和图内内容分别取证。无回执或任一层未核对只能标为草稿，不能把自动检查、宿主点验和用户验收合并报告。

重要交互取舍按[项目预授权](../plush-chat-collaboration/SKILL.md#chat-preauthorization)请 Chat 独立比较。对照原需求列出应保留的字段、按钮、快捷键和权限，实走提交、失败恢复、换单及返回。网页评审按[现页取证](../plush-chat-collaboration/SKILL.md#chat-existing-page-baseline)核实原图和差异，缺画面时记为证据不足。

<!-- dev-docs:checks -->

- **读得懂** 真实容器、常用缩放下遮住说明、去掉颜色。仅凭标签、图例和画面能辨对象、责任、分支与下一步。互换页签标题仍看不出用途时重分内容。
- **办得快** 同数据、视口与状态比较前后。数一遍找值、切页、重复录入和往返，说明省了哪一步。保留必填、权限、风险确认和已有快捷操作。
- **能恢复** 从每个不同入口、页签下钻再返回，核对焦点、滚动、残值、白屏与运行错误。相同变体抽代表，传参、权限或布局不同分别验证。

看不懂、办不完、同类遗漏时按原场景回修复验。实页不可达就标出缺口。自动化和几何检查不能代替看图。

<a id="page-gates"></a>

## 页面取舍 / Project Page Gates

先按[信息密度与减法](references/page-semantics.md#density-and-subtraction)删重复标题、说明和空壳。保留常用事实、操作、阻断和结果。长记录按[正文查阅](../../../docs/engineering/前端实现与交互约定.md#content-visibility)处理，不靠缩字、层层折叠或套卡片。

| 命中场景 | 查证与实现 |
| --- | --- |
| 字段与动作 | [页面语义](references/page-semantics.md) · [复制与身份](../../../docs/engineering/前端实现与交互约定.md#business-field-copy)。单项就近复制，常用资料整组复制，批量导出。查新旧入口、位置和缺值 |
| 任务、异常、手机 | [两端一致](references/page-semantics.md#task-focus-and-cross-device-parity) · [页内返回](../../../docs/design/可视化表达规范.md#页内理解与上下文--in-context-reading)。同权限核对同一任务，手机不跳来源单 |
| 图、数据血缘、ERD | [首屏方向](../../../docs/design/可视化表达规范.md#diagram-direction) · [画布](../../../docs/design/可视化表达规范.md#工作台画布与工具栏)。显式方向，宽屏先比横排，按实际取景选方向，保留已有横竖切换。订单阶段、手机帮助与打印按各自合同 |
| 图例与交互 | [节点配色](../../../docs/design/可视化表达规范.md#mermaid-node-colors) · [关键信息](../../../docs/design/可视化表达规范.md#chart-inspection)。看实际底色、状态和线端。悬停、聚焦、点按同等查值、单位与口径，验证权限、关闭和下钻 |

## 按需读取 / Select the Relevant Detail

- [布局与控件](references/page-implementation.md) · [视觉完成度](references/page-implementation.md#visual-finish) · [功能增长](references/page-semantics.md#page-growth)。共享页签条持续挂载，只换正文。
- [设计同步](references/page-semantics.md#design-sync)核对四页签与组件样例搜索。效能工作台视图用[工作台可视化](../plush-workbench-visualization/SKILL.md)。纸面和 PDF 保真用 `$plush-print-template-source-governance`。
- 入口不明查 `docs/当前真源与交接顺序.md`、`web/README.md`。涉及交互设计再读 `docs/design/ui-design/README.md`。纯文档或 Skill 改动检查正文、元数据、引用和实际消费者。

<a id="page-workflow"></a>

## 实现与复验 / Workflow

1. 从仓库根核对实际页面、菜单、RBAC、Workflow 与 Fact。按[同类范围](#visual-review)查[共享组件及调用方](../../../docs/engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)。优先复用或扩展，独立实现需说明理由。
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
  - 前置条件：已知目标、痛点或截图。
  - 具体操作：说清谁在做什么、依靠什么判断、期待什么结果。
  - 完成标准：判断、主动作和反馈可见，已有能力与权限明确。
  - 失败处理：先查上下文，只询问关键取舍。
- `runtime` [核对实页与同类入口](#visual-review)
  - 前置条件：涉及现有页面。
  - 具体操作：实看画面与 DOM，追查同级页签、状态、共享与独立入口。
  - 完成标准：每处有结论或缺口，分清本轮范围。
  - 失败处理：入口不可达，保留未验项，不凭截图叠补丁。
- `design` [按任务选择表达](#visual-review)
  - 前置条件：读者任务与已有约束明确。
  - 具体操作：用同例画分支或并排差异，删去重复查找和录入。
  - 完成标准：关键条件可见，方案明确且获准实施才能进入修改。
  - 失败处理：共享能力不足时定位缺口，扩展责任层。
- `prototype` [验证方案取舍](#page-gates)
  - 前置条件：有实质取舍或用户明确要原型。
  - 具体操作：按[交付流程](references/prototype-delivery.md)逐层核对来源和实页，试主动作、失败与返回。
  - 完成标准：同版回执通过，按用户级 `$page-design-governance` 点验两个入口。随稿说明复用、独立实现、模拟、组件或规范问题和未验范围。
  - 失败处理：修正后生成新版本复核。无法核对时保留草稿并标明缺口，不沿用旧回执。

- `review` [交付评估或定稿](#page-output)
  - 前置条件：只需评估、出稿或定方向。
  - 具体操作：交付同例对照、建议和必要原型，列出要决定的取舍。
  - 完成标准：判断有来源，适用范围明确。
  - 失败处理：保留可用入口，说明缺少的画面或交互。
- `implement` [进入实施与浏览器验收](#page-workflow)
  - 前置条件：方案明确，实施已获授权。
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
  - 前置条件：实施范围明确。
  - 具体操作：查组件调用、数据与样式归属。跨领域或打印按专项办理。
  - 完成标准：一处维护，页面只呈现有依据的结果。
  - 失败处理：修正式入口，不由前端补事实或权限。
- `change` [修改主路径](#page-workflow)
  - 前置条件：已定位责任层及使用页面。
  - 具体操作：复用共享组件，清掉竞争样式，导航常驻，错误与空态走统一入口。
  - 完成标准：覆盖正常、清空、换来源和失败恢复。
  - 失败处理：回查写入位置，不提权、不加隐藏实例。
- `verify` [验证真实交互](#page-workflow)
  - 前置条件：可进入实际页面。
  - 具体操作：走默认、交互、恢复、长文本和异常媒体。共用改动查样板和使用页。
  - 完成标准：相邻布局、焦点、权限和结果正确。
  - 失败处理：定位后复验受影响范围，缺环境标明未验。
- `visual` [复看画面与同类覆盖](#visual-acceptance)
  - 前置条件：可查看实际渲染，关键交互已核验。
  - 具体操作：遮住说明读图，用反例查误判，比较前后操作步骤和回程。
  - 完成标准：能辨明去向，常用操作省力，确认与恢复完整。
  - 失败处理：可修正的误读或遗漏回到主路径，原场景复验。证据缺失标明未验范围。
- `missing` [保留未验范围](#visual-acceptance)
  - 前置条件：必要入口或画面在授权内无法取得。
  - 具体操作：完成独立可做的检查，记录未验入口、原因和恢复条件。
  - 完成标准：已验与未验分清，整体不报通过。
  - 失败处理：条件恢复后补验原场景。
- `finish` [同步与交付](#page-output)
  - 前置条件：页面交互和视觉验收均已通过。
  - 具体操作：交付同尺度对照、操作变化、实测与盲区。同步设计和测试，保留精确 Git 交接。
  - 完成标准：设计、实现与运行结果一致，未宣称客户或发布验收。
  - 失败处理：仍有未解风险时说明位置、影响及下一步，不用截图数量代替任务完成。

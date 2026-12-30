# Page Semantics / 页面语义与交互设计

页面任务、字段、动作、状态、信息层级或交互设计变化时读取。仓库内引用相对当前任务仓库根解析。

<!-- dev-docs:overview -->

1. 定位用户当前的对象、任务和可用动作，核对现行页面语义。
2. 从共享实现查数据、设备差异、权限和变化面，按下面四个设计页签核对。
3. 用本次受影响的真入口确认动作、失败、返回和结果。

<a id="design-sync"></a>

## 设计与实现同步 / Design Sync

新增、替换或调整共享组件，或改变页面布局、导航、操作与反馈时，从真实页面和组件调用找到对应设计入口。在「设计与组件」的三个一级页签核对下列四项，按实际影响更新。设计说明与设计依据同属「设计规范」。入口见 `docs/design/ui-design/交互设计说明.md#预览入口--previews`。

统一视觉语言、控件语义和同类操作，保留不同岗位与业务任务所需的布局。风格改动优先使用共享主题、组件和样式。控制台读取设计说明和设计依据，组件样例复用共享组件，完整任务在同源预览或实际入口核对。

按[从高保真到正式实现](../../../../docs/engineering/前端实现与交互约定.md#prototype-to-implementation)判定差异。内容缺漏先查数据与页面映射，布局偏差先查容器和组件组合。仅实页异常时查传参和样式覆盖，仅原型异常时查模拟与宿主限制，组件样例与调用方都异常时核对共享实现和规范。共同行为复用浏览器断言，不凭文案或属性同名推断组件归属。

以下同步用于已授权的实现改动；仅评估或设计提案不自动扩大为系统修改。

| 核对项 | 同轮核对与更新 |
| --- | --- |
| 可交互设计 | 在 `/__dev/ui-design` 的正式 ERP 桌面、手机版或登录入口核对任务、关键状态和返回恢复。页面通用状态使用组件样例 |
| 组件样例 | 同步共享组件登记、指南搜索、实际组件样例及用法入口。同一组件的可选形态留在同一入口。依赖真实数据、权限或页面装配的用法，在指南给出实际页面和核对步骤。 |
| 设计说明 | 在 `docs/design/ui-design/交互设计说明.md` 更新受影响的适用场景、布局与操作规则，覆盖相关默认、选中、失败与恢复状态。 |
| 设计依据 | 设计取舍或适用范围变化时，更新 `docs/design/ui-design/交互设计说明.md#design-rationale` 的理由和边界。 |

- 每轮只修改受影响的内容。修复现有设计的实现差异或内部重构时，核对设计表达仍准确并验证实际页面。
- 设计说明与图解表达通用结构和关键路径，完整操作沿用正式页面。方案历史从 Git 查阅。
- 新增、提取、移动或改名共享 UI 组件时，从本轮代码差异列出每个受影响的完整组件名。在真实浏览器的“交互设计 → 组件样例”逐个搜索并点击命中结果，核对打开的是对应的正式组件样例，或能从指南对应条目到达实际使用页，再核对关键操作或状态。搜索入口有变化时，在相关浏览器回归中断言按名搜索和打开结果。
- 新增或改动样例入口时，从实际页签、分类或搜索打开样例及用法，按受影响状态核对操作和真实使用页；用对应回归守住入口与行为。
- 实施设计意图前核对 API、RBAC、路由及 Workflow / Fact 合同；虚构样例与模拟动作留在 dev-only 设计查看器，不进入业务真源。
- 统一评审使用同一份代码与设计快照，按影响提供相关规则、设计片段、代码差异及必要浏览器证据。只读设计时结论限于设计；实现、目标运行、发布与验收分别核对，设计稿不替代运行证据。

<a id="task-focus-and-cross-device-parity"></a>

## 任务聚焦与两端一致 / Task Focus and Cross-Device Parity

涉及 ERP 页面信息层级或两端体验时，落实项目 AGENTS 的简洁实用与一致性要求；任务详情、流程跟踪和异常追踪按以下步骤核对。这是设计与验收方法，不代表当前实现已经达标。任务三步的内容归属及底栏布局按[三步职责与操作栏](../../../../docs/design/ui-design/交互设计说明.md#task-step-responsibilities)核对，覆盖只读、终态及未打开编辑器，不能以局部截图或按钮可点代替职责边界验证。

1. 明确当前查看对象和主要动作。任务详情优先回答“发生了什么、处于哪个环节、轮到谁、现在做什么”，展示必要的单据/批次、原因、状态、实际办理人和操作。主要动作、阻塞原因和必要限制直接可见；清晰的岗位文案与相关入口应让使用者快速找到任务和办理人。
2. 控制链路范围。默认展示本任务或本次异常的真实处理进度，突出当前节点及下一步条件；核对真实关联，不能把同订单的并列任务拼成前后依赖。完整订单链提供直接查看入口，总览保留主链骨架、当前位置和异常标记；长历史和大量节点明细使用分页或具名记录详情。避免把整单所有任务堆入单项详情，或用层层折叠迫使使用者寻找当前任务。无法识别所属环节时明确缺口，不编造阶段或完成状态。
3. 核对两端入口与内容。以同一账号、权限、业务对象及筛选条件比较下表；任务详情、流程跟踪、业务页关联入口应能到达同一对象的对应追踪内容。复用已有查询、状态和权限真源，不能因只接入某个组件就认定所有入口已一致。

| 核对项 | 一致性标准 | 设备适配 |
| --- | --- | --- |
| 查找与上下文 | 关键筛选含义、业务对象、所属环节、办理人和匹配结果一致 | 电脑可展开常用条件，手机可用紧凑筛选；已选条件可见、可清除 |
| 主链与异常 | 当前环节、异常原因、关联关系、处理状态及已记录结果一致，相关入口可发现 | 电脑可横向或分栏，手机可纵向；不能以屏幕小为由省略核心追踪 |
| 业务动作 | 同权限和状态下，可办理动作、校验、提交结果及任务/业务事实边界一致 | 电脑可用抽屉，手机可用整页；主动作易发现、便于触达 |
| 反馈与恢复 | 加载、失败、无数据、无权限明确区分；返回后保留必要筛选和对象定位 | 文案适应空间；不以空白、静默隐藏或要求换端代替缺失能力 |

4. 用真实浏览器验证受影响的桌面与手机入口：查看同一任务/异常、定位当前环节、进入相同业务动作、返回并核对结果；按影响补充权限、失败、空数据和长链场景。只读评估明确尚未实测项；实施验收不能用电脑端通过、共享组件存在或原型可点击代替手机实测。业务行为或设计取舍变化时，沿用上方 Design Sync 同步研发控制台所用设计源与说明。

## Define the page's single primary job.
   - State who uses the page and what they should finish there.
   - Every visible module must answer at least one useful question: why the user needs it, what decision or action it supports, and what changes after the user acts.
   - Classify each visible element as decision information, action entry, operational feedback/status, navigation/context, or auxiliary explanation.

### 工作中心入口去重 / Work center ownership

改业务汇总、任务管理（含流程与异常跟踪）或交付进度，先查[工作中心职责与复用](../../../../docs/design/ui-design/交互设计说明.md#work-center-ownership)。按岗位、对象、范围、动作核对已有清单、请求和详情。相同工作复用主入口，其他页面只给摘要与带对象身份的入口。筛选项留在操作区。新增职责须同时说明为何不能复用、如何限制读取和怎样返回原记录。

核对直达、受限账号、返回和手机入口。通过项目 Node 门禁跑 [职责反例](../../../../web/src/erp/utils/workCenterOwnership.test.mjs)、[查询归属](../../../../web/src/erp/utils/workflowTrackingFilters.test.mjs)和[订单详情](../../../../web/src/erp/components/business-visualizations/BusinessProgressDrawer.test.mjs)。命中重复入口先合并到原实现，不能只把新页面加入允许列表。

## Evaluate feature and detail semantics before visual simplification.
   - For each feature, button, field, filter, status, tab, card, table column, empty state, error state, and shortcut, state which role uses it and which business action, decision, or feedback it supports.
   - Verify that the user action has a real outcome: data changes, task state changes, navigation changes, validation feedback, exported output, or a clear next step. If nothing meaningful changes, delete, rename, merge, or downgrade the control.
   - Check whether the feature already exists elsewhere. Keep duplicates only when role, context, frequency, or selected-record workflow justifies the second entry.
   - Check whether the visible UI implies a backend/API/RBAC/menu/Workflow/Fact capability that is not actually complete. If so, fix the wording or scope instead of letting the UI pretend the capability exists.
   - 列表排序先从真实请求与查询确认范围。仅在当前页排序时，在界面说明范围。服务端分页的列表若承诺跨页排序，须在权限与筛选限定的结果内先排序再分页，使用合同允许的字段；排序改变时重置页码或游标。用至少两页数据验证排序方向、同值顺序稳定和恢复默认。数量、金额等按业务口径判断能否比较，不要求每列可排。
   - Cover functional edge states before styling: no data, long text, many tags, large numbers, no permission, disabled user, loading, failed request, validation error, already done, posted/settled, cancelled/reversed, and stale selected records where relevant.
   - Treat page navigation and tab switching as request-lifecycle events. When a current page issues list/dictionary/reference reads that can overlap with a later route, menu, tab, filter, or refresh action, the older request must be cancelled or guarded by a latest-request check; aborted or stale requests must not show user-facing network errors, overwrite current state, or re-enable loading indicators incorrectly.
   - Re-clicking the already active desktop menu entry is not a refresh gesture. It may close mobile navigation, but it must not re-request page data; use the page-level refresh button for explicit reloads.
   - Prefer selecting or deriving business fields from existing truth sources over manually inventing page-local values. Do not let frontend display logic become a hidden business fact source.
   - Do not expose engineering fields to business users. Fields such as `idempotency_key`, 幂等键, 内部主键, 内部引用, trace / request IDs, raw database IDs, source IDs, or source line IDs must not be visible form labels, table columns, filter placeholders, modal fields, or export headers. Keep them hidden in form state or backend contracts when needed, and show readable business references such as 单号、来源单据、来源行、状态、余额、已关联 or 不可生成原因.
   - Business object controls are allowed only when they read as business controls: labels, option text, selected summaries, empty states, and validation messages must use names, codes, order numbers, line numbers, status, quantity, or "已关联" feedback. Do not show raw `#123` fallbacks, `id` / `*_id` fields, source ID inputs, source line ID inputs, or "选择器" copy that asks non-technical users to understand implementation mechanics.
   - For business fields, identify the source-of-truth field before changing labels, mappings, defaults, imports, table columns, details, printing, export, or search. Check both stale values and missing values across create defaults, edit overwrite, source switch, source clear/delete, list/detail/print/export/search display, and historical-data fallback.
   - If the page repeats the same field mapping in form defaults, save transforms, table mapping, print/export mapping, or import logic, prefer a shared mapper/helper over adding another local conditional.

<a id="density-and-subtraction"></a>

## 信息密度与减法 / Density and Subtraction

流程与异常页面先按[可视化表达规范](../../../../docs/design/可视化表达规范.md)核对图、分支和导航：选择后直接见图，只解释选中节点；不以长文或步骤列表替换关系。验收须点通真实分支、拒绝、回接与终止，并确认一般受阻说明不会自动变成异常入口。

先降低岗位理解、定位和办理成本，再考虑新增内容；以实际阅读、定位和办理路径判断密度。没有明确收益时保留好用的布局、顺序和交互。优先用分组、对齐、间距和视觉层级表达内容关系；布局与现有文案已清楚表达的信息，不再追加重复的辅助标签或说明。新增说明、标签、卡片、入口或确认步骤前，说明它提供了什么已有内容无法提供的判断、动作或反馈，优先复用、替换或合并。

| 信息性质 | 处理方式 |
| --- | --- |
| 标题、标签、正文、操作说明、占位提示和按钮重复表达同一意思 | 保留最直接的一处，删除重复教程；不能仅因文字相近就合并不同业务含义 |
| 同一对象的零散身份、状态或时间 | 合并展示，保留实际办理人、责任岗位、状态与截止风险的区别 |
| 低频背景、仅作背景的完整分类路径、补充帮助和版本等次要审计信息 | 放到清晰、可发现的按需入口；保留分类和历史，使用分节、分页或单条详情 |
| 当前判断与操作所需的产品身份、来源类型及单号、责任、期限、阻塞原因、处理意见和可信结果 | 直接可见；单位、金额口径、必填、冻结条件及明细变化后的重新确认不能作为普通赘述隐藏 |
| 失败、无权限、结果不确定、未保存离开或取消/冲销/撤回后果 | 在相关状态或操作发生时明确显示，保留校验、确认和恢复入口 |
| 已经好用的三步导引、信息卡骨架、复制、历史排序与分页、步骤详情和按需计算依据 | 优先保留；只有证明能缩短理解或办理路径时才改变 |

分别核对默认、打开弹窗、展开帮助和错误状态，用相同内容、视口与状态比较；不能把互斥状态的说明相加，当成默认页面同时显示的问题。已经按需提供的进度、用料计算或采购依据不重复搬到默认画面。

说明与追踪先核对常驻分节、相邻详情和现有图形组件。按[页面正文与记录查阅](../../../../docs/engineering/前端实现与交互约定.md#content-visibility)保留可见性。涉及弹窗、抽屉或手机详情时，按[弹窗与抽屉内导航](../../../../docs/engineering/前端实现与交互约定.md#dialog-navigation)核对入口是否重复、当前对象与落点是否清楚、返回能否恢复来源。共享入口同时核对调用页面、多个关联流程、空结果、失败重试、权限变化和窄屏，不能把单条模拟数据当成所有来源都适用。

减法不删除搜索、筛选、追踪或必要阶段，不靠缩小字号、压缩触区、截断关键内容或隐藏异常换取整齐；手机主要触控区至少 44px。类别和模拟性质只认正式字段或标记，不按名称猜测，也不把办理人当作冗余说明。保留岗位需要的少量清晰分组、紧凑筛选、可扫读表格、明显主动作和当前记录操作，不为统一形式增加卡片或折叠状态。

醒目 `Alert` 和警告图标用于需要停下、修正、重试、确认风险或解决权限的状态。常规教程、成功计算、读取提示、DEV/QA/模拟标记和证据边界使用短行说明、字段帮助或按需入口；每个页面或弹窗区块默认至多保留一条被动说明，不以此限额隐藏必要条件或错误。

交付时按本次影响简述删了什么、合并了什么、移到哪里、保留了什么及原因；在真实页面或原型检查默认阅读、信息找回、操作和返回恢复。原型可用不替代两端实现验证，必要时明确未实测范围。

<a id="page-growth"></a>

## 功能与数据增长 / Page Growth

按[组合选择表](../../../../docs/design/可视化表达规范.md#content-composition)查两份内容能否独立增长、是否同一范围、何时允许显示第二栏。用[内容组合样例](/__dev/ui-design?page=controls&control=workbench-layout&example=composition)演练分页、失败重试和窄栏返回。静态检查只判断明确的结构，实际入口还需验证长数据、键盘、深链、无权限和过期选择。

涉及动作、筛选、页签、关联项或列表数据增长时，区分功能可扩展性与数据规模；用当前岗位、真实状态和有依据的增长场景判断，未知规模注明假设。普通文案或间距调整沿用已有边界，不另起容量评估。

| 触达面 | 设计与验证重点 |
| --- | --- |
| 新增或调整记录操作 | 按[记录动作图标约定](../../../../docs/engineering/前端实现与交互约定.md#record-action-icons)引用共享语义图标。实看主栏、更多菜单和置灰原因，核对切换记录及窄屏收纳后图文一致 |
| 动作与导航增多 | 复用共享动作目录、业务分类与优先级，保持主要动作可发现、组内顺序稳定；按实际文字和可用宽度收纳，菜单保留分类且空组隐藏。覆盖未选、选中、清空、权限、窄屏及菜单或弹窗打开时的布局稳定；不按固定按钮数切换整套布局 |
| 数据与关联项增多 | 核对服务端分页、搜索、汇总与返回范围，避免全量载入或把当前页当作全部结果；长列表、长链和大量选项按实际读取成本与浏览器表现选择分批、按需加载或虚拟化，保留定位、完整结果与恢复能力 |

仅为本次受影响的增长场景补充验证；查询、统计、导出或批处理成本需要改变后端合同时，按领域 Skill 的[数据规模与并发](../../plush-domain-boundary-governance/SKILL.md#data-scale-and-concurrency)继续同一授权目标。交付说明采用的增长假设、现有方案的适用边界及需要升级的触发条件，示意数据不作为容量证明。

## Preserve project boundaries.
   - Do not change schema, migration, RBAC permissions, menu truth, route truth, WorkflowUsecase, or Fact usecases as a side effect of visual cleanup.
   - Do not hardcode the current customer into product-core UI.
   - Do not turn prototype static numbers, fake records, or dev-only samples into runtime facts.
   - Do not make workflow task done mean inventory, shipment, finance, invoice, receivable, or payment fact posted.
   - For official menu changes, verify the menu/product contract and current authorization. Continue the authorized scope; pause only a material scope expansion that needs a user decision.

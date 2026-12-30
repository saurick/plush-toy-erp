# Page Implementation / 页面实现与浏览器验证

布局、主题、表单、键盘行为或运行交互变化时读取。代码块以当前任务仓库根为工作目录；仅选择受影响场景。

<!-- dev-docs:overview -->

| 改动 | 应看到的结果 |
| --- | --- |
| 布局、主题与密度 | 关键内容清楚可见，长文本或窄窗口不越界 |
| 表单、选择与导航 | 操作、焦点、切换和返回保持同一任务上下文 |
| 验收交互和边界 | 在实际受影响入口读回成功、失败及恢复 |

研发控制台沿用 `docs/engineering/testing/自动化测试策略.md` 的浅色桌面 smoke：核对受影响页面的渲染、关键交互和页面级横向溢出；不增加暗色、移动端、通用键盘流程或每次成功截图门禁。业务岗位移动端的既有合同保持有效。

双栏先按[分栏接入规则](../../../../docs/engineering/前端实现与交互约定.md#split-divider)核对任务和已有消费者。目录、详情与双工作区优先复用相应组件，普通双栏用 `SplitLayout`。确需分配阅读空间才启用拖动。[画布图例](../../../../docs/design/可视化表达规范.md#inline-connection-legend)复用图形查看器内的分栏，核对拖动、图例收起与高亮保留。另查 `DiagramViewer` 外的目录、节点说明和步骤详情，按各自阅读任务接入分栏。逐一拖动，确认各自复位、窄屏恢复且保留选中项和缩放。字段和卡片内排版不加手柄。实测拖动中内容跟随、取消与复位、窄栏恢复及切换后选择保留。同步[组件样例](/__dev/ui-design?page=controls&control=split-divider)。

<a id="workbench-patterns"></a>

## 控制台页面组合 / Workbench Patterns

1. 写出本页的使用任务、判断和下一步，按[控制台页面组合](../../../../docs/design/ui-design/交互设计说明.md#workbench-patterns)选择目录与检索、执行与诊断、结果与核验或阅读与关系。打开对应的真实示例，核对受影响页面和既有有效能力。
2. 查看 `web/src/dev-workbench/components/WorkbenchPattern.jsx` 和该类型已有消费者，复用组合并连接当前页面数据及动作。独立任务在所属栏使用 `WorkbenchReadingViews` 或在操作区使用 `ReadingSwitch`，实测切换后只出现所选正文。通用能力不足时扩展共享组合，领域逻辑留在原页。不创建平行主题、第二套状态判定或以继续叠 CSS 代替父子布局修复。
3. 核对默认范围、结果 / 阻断、下一步是否容易找到，删除重复说明和空壳，再处理间距。详细尺度与状态规则只在正式设计维护，不复制到 Skill。
4. 按改动运行实际使用页面的浏览器场景，新消费者同步 `scripts/qa/affected.mjs` 的定向映射。完成实际任务路径，并按正式设计核对延迟、刷新失败保留、范围切换、历史恢复、长文本与桌面收缩。涉及独立模式时按[制品浏览器验收](../../../../server/deploy/workbench/README.md#artifact-browser-acceptance)验证实际构建产物。静态检查和布局测量作为辅助证据，交付说明实际验证范围。

<a id="flow-explorer-routing-review"></a>

## 流程探索走线核对 / Flow Explorer Routing

1. 打开实际流程探索，按[画布与恢复规则](../../../../docs/engineering/模块实施治理.md#business-chain-design-draft)核对生效的目录、默认显示层和已保存偏好。链路级交接核对登记的两端与条件，步骤级走线核对原始路径。
2. 按[走线与标注规范](../../../../docs/design/可视化表达规范.md#flow-explorer-routing)比较同一范围、粒度、布局和方向的原始路径及交叉。原始走线零交叉、零重合，禁止在交叉处断开笔画。核对成对接续、走线长度、箭头、短条件和人工坐标。检查同侧接线时，分别核对两条原始路径的末段、箭头落点和交叉。
3. 在全图和受影响的单链实测按需展开、一键显示全部、节点直接关系、返回与导出。回归复用 `dev-flow-explorer-*` 场景，按实际影响覆盖另一方向、紧凑视口、主题及编辑草稿。

## Implement with the existing design system.
   - 样式修改先按[共享控件样式边界](../../../../docs/engineering/前端实现与交互约定.md#共享控件样式边界--shared-control-style-boundary)定位全局基线、属性维护文件、模块布局和 portal 根。按属性检索所有写入位置，核对实际命中规则；删除竞争声明后修改唯一维护位置，不把“新增覆盖且截图正常”当作治理完成。
   - 修改共用控件时区分外框、真实输入、选中值、浮层选项与多行组件。只读/禁用、表格位置和导入长值属于状态组合，不能成为跳过高度/溢出断言的理由；模块尺寸差异使用已有组件规格或共享层消费的变量。全局治理才扩大到全仓扫描，普通修复按影响面处理。
   - 下拉已选值或多列明细显示不全时，按[长值与多列合同](../../../../docs/design/ui-design/交互设计说明.md#select-overflow)区分名称与必要业务编号，复用 `AppSelect` 的结构化名称展示和共享明细滚动。选中后以名称为主，详细识别信息保留在候选项，不另加编码行、页内 tooltip 或复制表单。核对普通字段、筛选与多选、可编辑及锁定长值、清空／替换残值、窄区域和列增长；控制台 `control=select-overflow` 与 `selectOverflowScenarios.mjs` 是当前演示与回归入口。
   - Reuse current page shells, shared business-page components, theme tokens, CSS variables, and existing interaction patterns before adding new abstractions.
   - Keep the themes actually supported by the changed page readable. Printing/PDF previews remain fixed light unless a separate design explicitly changes screen preview behavior.
   - 新增或调整页面、表格及自定义组件时，按[全局外观合同](../../../../docs/engineering/前端实现与交互约定.md#主题模式--theme-mode)核对本次涉及的主题、密度、表格线条等偏好在组件及实际调用页面生效；专用版式的例外沿用正式合同，并按影响验证切换、恢复和响应式行为。
   - 菜单主列表的新增 / 编辑（含客户、供应商、材料、产品、产品规格、加工环节、BOM、业务单据、事实草稿与员工资料）使用 `BusinessFormPage` 在模块主内容区整页编辑，底部固定返回列表和保存；新建、编辑与已支持的只读查看复用同一骨架。返回保留列表筛选、选择与滚动位置，未保存内容离开前提示；保存中阻止离开和重复提交。Drawer 继续用于任务、导航和上下文侧栏。
   - 编辑中的快捷新建、局部确认、来源选择、附件预览与审批、核销、冲销等专项动作继续使用适当宽度的 Modal；展示容器由入口任务决定，不按是否带 items 决定。不新增后端未支持的新建 / 编辑动作。完整单据明细留在同一编辑页，横向滚动收口到明细容器。BOM 共用一块表头，同物料和单位合并身份栏，部位支持行内添加、复制与粘贴。
   - Preserve accessibility and keyboard behavior for interactive surfaces: opening focus, logical Tab order, Escape/close behavior, disabled/loading states, aria labels for icon-only controls, focus return after modal close, and keyboard access for draggable/resizable or overflow controls.
   - Prefer scoped component styles. Do not add `!important` unless the source cannot be controlled and the reason is documented in the final response.
   - Use real controls for real actions: buttons for commands, tabs for views, menus for option sets, checkboxes/toggles for binary settings, and tables for scan/compare workflows.
   - Tab / button recognizability is part of the shared component contract, not just motion. Read `docs/engineering/模块实施治理.md#interaction-controls` and use the live workbench sample at `/__dev/ui-design?page=controls`; result filters use `FilterChip`. Page CSS owns geometry while `control-affordance.css` owns appearance. Verify visible boundaries, selected markers and focus in the actual page rather than accepting animation alone.
   - Mobile list filtering follows the same interaction-controls contract. Keep high-frequency chips visible; when there are only 2–4 shallow filter groups, use a viewport-bounded popover anchored below the filter trigger and apply selections immediately. Center filter headings, segmented option labels, and the reset action on one alignment system. Scope search and filters to their peer tab: switching restores that tab's own values, the popover reset restores only the current tab's direct-select filters, and the search clear action handles that tab's keyword. Neither action changes a peer tab. Reserve full-screen layers or bottom drawers for deep or numerous options. Do not copy paired desktop date inputs into mobile list filters; prefer fixed time presets, and add a dedicated mobile calendar flow only when exact dates are a proven frequent need.
   - Keep one free-text search per mobile list. Put order numbers, customers, products, responsible people, and other searchable identities into that primary search contract; the filter popover contains direct-select conditions and must not ask the user to search again.
   - For a continuous mobile result list, follow the [mobile long-list contract](../../../../docs/design/ui-design/交互设计说明.md#mobile-long-lists). The page owns its controls and cards. Use the shared 「再显示」 footer and register the real entry in the commit-time browser scenarios.
   - 先按[组件使用入口](../../../../docs/engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)从业务场景选组件，再核对同类调用。业务列表搜索、筛选、主表和分页沿用列表组件的组合。局部操作用业务弹窗，需要同时对照来源时用详情分栏。核对默认值、清空、切换、失败和返回，不能只检查是否导入了共享控件。
   - [ERP 页签层级](../../../../docs/engineering/前端实现与交互约定.md#search-filter-toolbar)由共享组件计算。模块视图用 `BusinessModuleViewTabs`，结果视图用 `BusinessViewSwitch`，表图切换优先复用 `BusinessViewSurface`。详情用 `PageViewTabs`，正文与页签并列时用 `PageTabContent` 传递实际层级。面板独立计数，不能根据设备或来源页写死 `boxed`、拼外观类或追加底线。核对[详情页签样例](/__dev/ui-design?page=controls&control=tab-list&example=erp-detail)。
   - 基础页签实现按需用 `SlidingTabs` 或 `SlidingTabList`，紧凑展示切换用 `SlidingSegmented`。切换条与指示器保持挂载，正文在下方切换，不放入互斥分支或按当前项改 React `key`。动效由 `tabs-motion.css` 维护，仅随 `prefers-reduced-motion` 关闭。

## Visual Finish

简洁是减少不必要的信息和操作，仍需完成对齐、文字层级、留白节奏、状态区分与主题适配。不要用增加装饰或套更多卡片代替这些检查。

日期、标签和紧凑选择器含可选数量或说明时，主标签与选中标记的对齐须在空值、单项和多项下保持稳定；辅助内容不能靠空白占位把主标签挤偏。居中标题以整栏为基准，不能被两侧不等宽的操作推偏。

已确认的视觉缺陷应补到现有浏览器回归中：根据该组件的设计，测量主标签与选中标记中心、标题与整栏中心、重复列的对齐及溢出；居中允许约 1 CSS px 的舍入差异。截图同时核对整体层次与密度，不能只证明按钮能点击或 CSS 写了 `center`。测试范围仍按实际触达的状态、主题与设备选择。

## Validate as regression, not just screenshot review.
   - 先运行 `pnpm --dir web css`，同时核对单文件边界和跨文件声明归属；更改规则时，通过项目 Node 门禁运行 `web/scripts/stylelint/styleBoundaries.test.mjs` 与 `styleDeclarationOwnership.test.mjs`，验证错误声明确实被拒绝，合法布局、主题和断点仍可通过。共享样式补相关长文本、已选态与不刷新路由往返，复用 `singleSelectAssertions.mjs`、`styleIsolationAssertions.mjs`，不可用静态通过代替真实几何和隔离证据。
   - Cover default, interaction, recovery, and adjacent-area states.
   - For visible layout or interaction changes, verify the exact changed state and relevant boundaries in the real browser. Use named screenshots or Playwright artifacts for visual review or failure diagnosis; fix and recheck affected states when they expose a product defect.
   - Select visual evidence by state and risk rather than screenshot count. Cover default, changed interaction, recovery, relevant boundary and affected adjacent geometry; add print/PDF, mobile/dark or editor states only when touched. Reuse unchanged evidence for the same candidate.
   - Check DOM/box metrics for layout-sensitive changes: bounding boxes, overflow, scrollWidth/clientWidth, offsetHeight/clientHeight/scrollHeight, wrapping, and neighboring overlap.
   - 变更组件样例的[检查项标注](../../../../docs/design/ui-design/交互设计说明.md#sample-usage-annotation)时，同时核对裁剪祖先、相邻元素与浮层的实际绘制。用稳定画面的像素或仅隐藏标注笔画的截图差分证明各边可见，保留正常键盘焦点。长目标从可滚动的两端核对。至少保留一条 computed style 正常、实际笔画被裁或被盖时仍会失败的浏览器回归。
   - Include long text, many tags, and wide numbers when the changed area can receive variable data. Add mobile or dark cases only when the page supports them and the change affects them.
   - Treat anti-aliasing, subpixel, font-rendering, or screenshot compression differences as rendering noise unless readability, geometry, interaction, or print output changes. Treat overlap, clipping, wrong focus, wrong row/cell selection, stale artifacts, missing text, or misleading business UI as product defects.
   - For field chain changes, validate relevant stale/missing value paths: new value replaces old value, source switching clears or replaces old values, missing truth is not fabricated, snapshot gaps fall back only by documented rules, and historical records do not display incorrect values.
   - For interactive controls, validate focus, keyboard, disabled/loading, and accessible-name behavior in the changed surface.
   - 改动涉及固定底栏、吸顶区域或表单滚动时，在受影响的窄视口用 `Tab` 和 `Shift+Tab` 实测，确认当前控件及焦点标记在滚动后仍清楚可见。
   - 下拉浮层位置或宽度变化时，按[候选宽度与展开合同](../../../../docs/design/ui-design/交互设计说明.md#select-overflow)选测。记录打开前的触发框和邻区，从浮层首个可见帧到稳定逐帧核对位置、尺寸和展开方向；即使最终归位也要捕捉中途跳动。涉及异步候选时，核对慢响应、取消后不再展开、失败后重试。通过 affected 查当前相关浏览器场景。
   - 默认列或列配置变化时，按[列设置合同](../../../../docs/design/ui-design/交互设计说明.md#3-列设置选择保存恢复)同时核对新默认、旧配置缺列、已保存的列序和显隐。字段权限优先；按影响检查详情、导出与列表个人偏好的边界。
   - For changed tabs or view switches, verify at least one real intermediate indicator position, stable tab-strip box metrics before/after switching, the final active state, and zero-duration behavior under reduced motion. A computed transition declaration alone is not evidence because a remounted indicator can still jump directly to its destination.
   - 页签、分段和筛选切换的稳定性须在实际调用页面逐帧核对。同一视口且可见内容相同时，导航、搜索和相邻操作的节点、位置及尺寸保持稳定（允许 1 CSS px 舍入差异），选中状态不得回跳。覆盖全部到少量结果、空结果、清除及往返切换，核对数量、重置按钮、选中字重、滚动条与换行的影响。稳定占位或现有组件能解决时不增加延迟、局部动效参数或整页最小高度。结果内容可自然增减，目录列宽保持稳定。反复出现的抖动补到对应页面浏览器回归，以实际切换过程检验节点和几何。
   - 筛选内容宽度变化时，按[工具栏布局合同](../../../../docs/engineering/前端实现与交互约定.md#search-filter-toolbar)核对自然伸缩。选实际可达的多位数字和长标签，分别测宽区、刚好能同排及需要换行的容器。同排量最后一个可见按钮到搜索框外缘，并核对搜索框右缘及固定操作位置。换行核对实际占宽和裁切，恢复后复量相邻间距。
   - For navigation-sensitive pages, validate fast route/menu/tab switching. Confirm that stale requests are cancelled or ignored, no stale request produces a toast on the next page, and repeated clicks on the active menu entry do not trigger duplicate reads.
   - If prototype assets, prototype registry, or prototype tests changed, run the relevant prototype inventory and frontend regression checks named by the repo.
   - Use `$plush-test-governance` and the affected plan to choose the checks below; they are entry points, not a mandatory full run:
     ```bash
     (cd web && pnpm lint && pnpm css && pnpm test)
     (cd web && STYLE_L1_SCENARIOS=... pnpm style:l1)
     ```
   - 小范围页面改动从当前场景 registry 选择 `STYLE_L1_SCENARIOS`，说明覆盖与盲区。当前目标必要的验证沿用实施授权；全量 Style L1 或更广验收按 `$plush-test-governance` 的目标、风险与资源预算判断，显著超出任务范围或预算时才说明新增范围、开销与停止条件并确认。

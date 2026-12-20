<a id="ui-交互设计--ui-interaction-design"></a>

# 交互设计 / UI Interaction Design

本目录维护 ERP 与效能工作台的界面结构、视觉与操作合同。可交互预览加载正式 ERP 应用并使用隔离数据，工作台页面组合到实际页面核对。读正式规则或判断目标环境是否通过时，分别查看交互合同和对应环境的接口、浏览器证据。[交互设计说明](交互设计说明.md) · [如何维护](#如何维护--maintenance)

修订由 Git 追踪，Figma 用于设计参考。[设计资产维护](设计依据.md#设计资产维护--design-maintenance)

<!-- dev-docs:overview -->

<!-- dev-docs:cards -->

- [可交互设计](/__dev/ui-design) 打开桌面、岗位手机或登录入口，实际操作关键步骤和返回。
- [组件样例](/__dev/ui-design?page=controls) 按用途查找，也可以直接查看[电脑版](/__dev/ui-design?page=controls&controlDevice=desktop)或[手机版](/__dev/ui-design?page=controls&controlDevice=mobile)，两端都包含通用样例。
- [交互设计说明](交互设计说明.md) 查任务、页面结构、动作和数据的正式交互合同。
- [设计依据](设计依据.md) 比较布局、密度、可访问性与操作范围的取舍。

## 常用核对入口

| 要核对什么 | 入口 |
| --- | --- |
| 页签、查询、动作、图表和说明放在哪里 | [页面骨架 · 采购订单整页位置图](/__dev/ui-design?view=specification&topic=layout)。点对应区域查看理由，再打开实际样例或正式规范。 |
| 操作当前 ERP 的桌面、手机版和登录页 | [工作台可交互设计](/__dev/ui-design) |
| 对照页面加载、刷新和异常恢复 | [页面状态样例](/__dev/ui-design?page=controls&control=empty) |
| 页面职责、状态、数据及验收行为 | [交互设计说明](交互设计说明.md) |
| 工具栏哪些统一、哪些由业务决定 | [业务工具栏的组合与差异](交互设计说明.md#business-toolbar-composition)；工作台“组件设计 → 业务工具栏组合”（`control=business-toolbar`）直接操作真实组件，保留四业务切换、职责标注和两类增长场景 |
| 页签放标题区还是查询区，分段和筛选怎么区分 | [页签分层与区域间距](交互设计说明.md#business-toolbar-composition)维护唯一规则；[页签与视图](/__dev/ui-design?page=controls&control=navigation)同屏操作下划线页签、圆角底轨和带数量的筛选按钮；“业务工具栏组合”对照采购查询与生产办理 |
| 手机长列表的操作区、卡片与「再显示」 | [手机长列表续读样例](/__dev/ui-design?page=controls&control=mobile-list-continuation)可直接操作追加与重试。[手机工作台预览](/__dev/ui-design?page=mobile-tasks&role=warehouse)使用正式页面。 |
| 为什么这样安排布局和动作 | [设计依据](设计依据.md) |
| 共享组件与组合用法 | 工作台“交互设计 → 组件样例” |
| 效能工作台页面组合与任务验收 | [工作台页面组合](交互设计说明.md#workbench-patterns)，可在[设计说明](/__dev/ui-design?view=specification&read=reference#workbench-patterns)打开各类型的实际页面 |
| 查看工程任务的流程图、分支和步骤依据 | [项目 Skill 实际页面](/__dev/project-skills) · [图形与步骤查阅](交互设计说明.md#workbench-project-skill-guidance) |
| 查登记样本和数据准备结果 | [样本覆盖](/__dev/testing?view=data-coverage) · [数据准备记录](/__dev/testing?view=data-records) |
| 按环境核对交付结果 | [交付概览](/__dev/delivery) · [环境核验](/__dev/testing?view=server&section=targets) · [发布记录](/__dev/version-center?view=history) |
| 实际接口架构图与来源查阅 | [系统架构](/__dev/integration?view=architecture&architectureTab=system) · [业务链路](/__dev/integration?view=architecture) · [采购入库请求时序](/__dev/integration?view=architecture&architecture=sequence&chain=purchase_to_inventory) |
| 两端界面值的含义、条件变化与布局原因 | [工作中心](/__dev/ui-design?view=specification&topic=task-cards)的八个问题 |

核对反馈时可在[操作反馈样例](/__dev/ui-design?page=controls&control=feedback)比较普通成功与可关闭的复制提示，在[反馈图解](/__dev/ui-design?view=rationale&topic=feedback)连续点选 Toast 查看叠放。弹窗的尺寸和留白见[弹窗图解](/__dev/ui-design?view=specification&topic=dialogs)和[结构与留白的取舍](/__dev/ui-design?view=rationale&topic=dialogs)。

组件样例使用共享组件和隔离数据。可在相关场景核对成功、失败、重试和重置。

“补充说明”（`/__dev/ui-design?page=controls&control=help`）直接操作共享 `SupplementalHelp`、业务短说明、生产路线步骤、库存口径、外观对比和完整页面帮助，核对悬停、键盘、点按固定、单个展开及弹窗内 Esc；输入草稿与警告保持可见，样例不写业务数据或账号偏好。

在[采购收货单的可交互设计](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fwarehouse%2Finbound)通过「ⓘ → 这页怎么用」核对采购收货帮助和共用步骤图。点动作名查看输入、办理岗位和结果。

在[电脑版任务管理](/__dev/ui-design?page=desktop&erp=%2Ferp%2Ftask-board)或[手机版岗位任务](/__dev/ui-design?page=mobile-tasks&role=warehouse)打开一项任务，核对当前责任与待办。点「任务资料」查单据字段，返回后展开相关工作，切换分类并就地核对环节与责任。

## 怎样阅读 / Reading

[设计规范](/__dev/ui-design?view=specification)默认打开「间距与密度」。从左栏选主题，在正文标题旁切换「设计说明」和「设计依据」。「查阅规则」定位对应小节。[状态筛选](/__dev/ui-design?view=specification&topic=filters)、[单据明细](/__dev/ui-design?view=specification&topic=lines)和[工作台布局](/__dev/ui-design?view=specification&topic=workbench)可直接操作，点「组件用法」查完整样例。

| 分类 | 查阅入口 |
| --- | --- |
| 基础视觉 | [间距与密度](/__dev/ui-design?view=specification&topic=spacing)、平面与层次、文字与对齐 |
| 页面布局 | 页面骨架、容器选择、[弹窗结构与尺寸](/__dev/ui-design?view=specification&topic=dialogs) |
| 数据展示 | [数据与可视化](/__dev/ui-design?view=specification&topic=data)、查找与返回、状态筛选与数量 |
| 交互与反馈 | 提示方式、[提交与恢复](/__dev/ui-design?view=specification&topic=submission)、关闭与焦点、读取失败 |
| 多端适配 | [窄屏与动效](/__dev/ui-design?view=specification&topic=responsive) |
| 业务场景 | [工作中心](/__dev/ui-design?view=specification&topic=task-cards)、[全端任务与成品入库](/__dev/ui-design?view=specification&topic=fulfillment)、单据明细编辑、效能工作台 |

- **按问题看**。[流程跟踪](/__dev/ui-design?view=specification&topic=work-tracking&point=footer)可切换电脑和手机，比较从列表、任务进入时的返回去向与底栏操作。全端任务与成品入库可试用清空筛选、日历日期和截止条件冲突，示例仅改变阅读页内的数据。
- **按原文查**。点「完整章节」换到当前文档的目录，点「主题目录」切回。可选小节或「查看整章正文」，「正式原文」在文档页定位对应段落。
- **按关键词找**。搜「分栏」先看容器选择，也可选「流程跟踪」。点「原文」查说明与依据的全部命中，点「看图解」切回。只命中原文时直接列出小节。后退回到结果，清空恢复原位置。窄屏搜索自动展开目录。

可从[查找、下钻与返回](/__dev/ui-design?view=specification&topic=navigation)试一次查询与返回；按[详情查看与办理方式选择规范](交互设计说明.md#2-根据任务选择容器)决定是否保留“查看详情”，在[五种交互样例](/__dev/ui-design?view=specification&topic=forms)对照换行联动与双页独立查询；从[状态与异常恢复](/__dev/ui-design?view=specification&topic=states)对照首次读取、同条件刷新与失败重试。编号、流程和对照的选用见[图解阅读](交互设计说明.md#图解阅读--illustrated-reading)。

## 预览入口 / Previews

“可交互设计”直接加载当前 ERP 应用、路由、组件和样式。桌面从工作台进入完整业务菜单，手机版从正式岗位任务入口切换岗位、查找任务和查看办理结果，登录页使用正式登录表单、验证反馈和法律页面。切到其他页签再回来时，原预览继续保留。路由可用链接打开，演示会话和操作只保存在当前画布内，重置或重新加载时恢复初始数据。

| 要操作什么 | 入口 | 重点内容 |
| --- | --- | --- |
| 桌面 ERP | [桌面 ERP](/__dev/ui-design?page=desktop) | 工作台和完整业务菜单，当前业务路径随链接恢复 |
| 手机岗位 | [手机版](/__dev/ui-design?page=mobile-tasks&role=warehouse) | 仓库任务、实点到货和送检回执。通过「预览岗位」切换岗位 |
| 登录 | [登录页](/__dev/ui-design?page=login) | 电脑与手机工作方式、密码与模拟短信、条款返回和退出 |
| 生产 | [生产订单](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fproduction%2Forders) | 从生产菜单查看执行入口、生产记录和异常处理 |
| 任务 | [任务管理](/__dev/ui-design?page=desktop&erp=%2Ferp%2Ftask-board) | 待办、审批、风险、任务查找与单据汇总 |
| 打印 | [模板打印中心](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fprint-center) | 查看模板目录与分区说明。打印或编辑在正式 ERP 进行 |
| 研发效能 | [效能工作台](/__dev) | 查看工具目录、业务梳理与验证证据 |
| 页面状态 | [页面状态样例](/__dev/ui-design?page=controls&control=empty) | 操作加载、刷新、筛选无结果、失败重试及选中项恢复 |

手机版宽屏居中显示，窄屏铺满可用画布。可在「演示设置」模拟任务读取或到货提交失败。登录页的「演示账号」提供合成凭据及短信开关。点「重置演示」重新开始。

### 组件设计看什么

1. 打开“组件样例”或进入 `/__dev/ui-design?page=controls`。同一个目录可浏览七组组件，也可直接搜索。点选样例后在正文操作，在“用法要求”查看选用条件。点目录的“组件使用指南”或从样例后退，可回到来源。
2. 在“组件使用指南”可查日期对照、操作样例与真实页面、正式组件选用说明。从表内打开样例或用法后，浏览器后退可恢复关键词、滚动位置和原链接焦点。
3. 可搜中文任务词、组件名、真实使用页、用法或变体。“列设置”直达采购订单演示的列设置弹窗，按 Esc 后回到表格工具。“单选供应商”打开来源选择的对应变体，“维护仓库”定位正式用法。无结果时清除搜索可恢复完整目录并继续输入。
4. 样例、变体和关键词可随链接打开。切去阅读规则再返回会保留样例输入。点目录切换样例时，未保存的编辑须先确认。“重置演示”清空当前样例。

一级和分级目录共用 [directory.css](../../../web/src/common/components/navigation/directory.css)。核对工作台目录和手册导出时使用各自正式入口。

#### 从用途找到组件

“组件使用指南”（`/__dev/ui-design?page=controls&control=components`）直接读取[正式组件入口](../../engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)，覆盖通用、业务组合和打印专用组件；打印组件的复用边界随表展示，完整打印专题由文档目录查阅。

有独立外观、状态或操作规则的通用入口提供组件样例。表单分区、明细行、选择栏和工具栏挂载点随完整任务展示。附件、流程进度和打印组件从选用表追溯到实际页面及专题，因为它们依赖单据和权限。Markdown 内容、其他图形和工作台页面样板沿用设计说明、可视化规范和实际工作台页面。

从「组件样例」可以查看「数据表格」与「页签与视图」的共用控件。就近展开和查阅状态在[需求变更](/__dev/product-core)核对。从变更行打开影响范围，在该记录内查决定版本并返回原影响。[标准节点库](/__dev/flow-explorer?library=all)可验证范围、搜索、分页以及图中定位的返回。流程和规则的图表组合可在[销售链动作合同](/__dev/flow-explorer?chain=sales_to_production)和[出货财务放行](/__dev/business-rules?flow=fact.shipment_finance_release)操作。

[门禁目录](/__dev/quality-gates?view=governance)可核对适用范围与证据，[改动缺口](/__dev/quality-gates?view=gaps)可从矩阵定位风险。质量验证的页签层级和筛选返回可在[链路实测](/__dev/business-chain-audit)核对，表格与依据详情在[质量概览](/__dev/quality)和[业务用例](/__dev/testing?view=coverage&coverage=rules)操作，场景联动在[链路用例](/__dev/testing?view=source-cases)核对。

| 要核对什么 | 样例 |
| --- | --- |
| 单行输入、多行备注、搜索及筛选 | “录入与选值”里的“单行输入”“多行文本”，以及“搜索与筛选”里的“搜索框”“筛选下拉”。“组合样例”里的“筛选与搜索”可操作 `BusinessSearchInput`，“筛选浮层组合”可核对筛选按钮及条件面板 |
| 表格排序、选行与翻页 | “数据表格”操作 `AppTable`。“分页”核对表格内分页、独立分页和仅上下页。 |
| 产品图片预览 | 在“弹窗与抽屉 → 图片预览”操作 `BusinessImagePreview`，核对左右翻图、选款、缩放及关闭后焦点。支持按中文名或组件名搜索，可[直达样例](/__dev/ui-design?page=controls&control=product-image-preview) |
| 订单详情同窗办理 | 在[电脑版销售订单](/erp/sales/project-orders/sales-orders)选择有待交明细的生效订单，验证 `BusinessDetailsModal` 内的申请、确认与返回。返回详情后核对分区、页码、滚动位置和焦点。 |
| 单据分区导航 | 在[采购订单预览](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fpurchase%2Faccessories)的「外观与密度」切换目录与页签，再打开编辑、登记到货和查看详情。核对宽窄窗口、长弹窗与单物料到货的差异，以及详情底部「状态记录」的返回。 |
| 产品附件缩略图与图片占位 | 搜 `ProductAttachmentThumbnail` 打开[产品附件缩略图](/__dev/ui-design?page=controls&control=product-attachment-thumbnail)，点击缩略图查看大图。搜 `BusinessImagePlaceholder` 打开[图片占位](/__dev/ui-design?page=controls&control=business-image-placeholder)，核对四种图片状态 |
| 任务范围与单据汇总 | 在[任务管理](/erp/task-board)切换四个范围，核对快捷筛选的数量、清空和返回。在「任务查询」选「进行中」，打开「按单据汇总」并点单号。返回后核对原搜索、快捷条件和位置。正式入口复用内容页签、快捷筛选、任务搜索及 `AppPagination` |
| 在任务详情核对资料和进度 | 在“可交互设计”的任务管理或手机版打开任务。核对待办、已处理及受阻清单。展开相关行，核对分工与来源，确认仍在原任务。实际入口为[任务管理](/erp/task-board)和[手机岗位任务](/m/engineering/tasks) |
| 目录定位与层级 | 在“导航与视图 → 目录导航”切换分级与一级目录，在“设计规范”核对主题与完整章节切换。对照[应收](/erp/finance/receivables)的单分区正文和[质检](/erp/production/quality-inspections)的多分区目录，核对跳转、窄栏和返回 |
| 项目文档的章节和长表 | 打开[菜单与正式入口合同](../菜单与正式入口合同.md)。窄窗中用章节目录定位运行时真源，返回后核对阅读位置。键盘进入宽表后用方向键横向读完整行 |
| 项目文档的结构化图 | 打开[系统六层职责](/__dev/visualization?figure=erp-layers)和[采购入库节点](/__dev/visualization?figure=purchase-inbound)，核对分组、入口、结果标签和不同主题下的可读性，从原文展开完整图并返回 |
| 核心文档与其它资料 | 在[项目文档](/__dev/docs)从核心文档切换全部资料，再查一个后端专题。清除搜索后继续读同篇，旧书签打开对应的正式章节 |
| 从规则找到接口方法 | 打开[JSON-RPC API 说明](../../../server/docs/api.md)，输入 `post_purchase_receipt`，读所选方法的请求、返回及业务域规则。回到原方法，再下载完整原文 |
| 查看与导出流程图 | 在“导航与视图 → 图形查看器”操作共享查看器，核对默认适应全图、横纵向切换、缩放、全屏返回和导出 SVG。支持按 DiagramViewer、Mermaid 或图表用途搜索，也可[直达样例](/__dev/ui-design?page=controls&control=diagram-viewer) |
| 按问题选图与读图 | 在[图形目录](/__dev/visualization)选「数据与架构」并搜「实体关系」，点击图名打开正式实体关系图，返回后核对筛选和焦点。再打开「规范」查证，关闭后回到触发按钮。也可从目录打开 ERP 六层职责图和采购入库节点图 |
| 弹窗、抽屉与提示 | “业务编辑弹窗”“通用弹窗”“业务弹窗”“详情抽屉”“会话提示”各用正式组件。“抽屉内查看附件”核对逐层返回，“危险操作确认”核对动作前的后果、取消和确认，“操作反馈”核对动作后的消息和恢复 |
| 切换、空提示和提醒 | “导航与视图”展示内容页签、受控页签条和分段选择，“搜索与筛选”展示筛选按钮及按钮组，“操作与反馈”展示空提示和数字提醒。“页签与视图”和“页面状态”用于组合核对。进度视图和二级内容在“受控页签条”操作 |

“业务工具栏组合”（`/__dev/ui-design?page=controls&control=business-toolbar`）按需加载库存查询、采购订单、任务管理待办和历史记录，复用真实工具栏、表格、查询、筛选、详情与列设置。已访问业务保持挂载，往返保留本地搜索草稿、筛选、分页和选择；“恢复示例”回到初始状态。职责标注可关闭，分类增长与 30 项数据名单分开演示；假设分类不进入产品导航。查询、列设置与导出仅处理本地虚构数据，不读取业务记录、不保存账号偏好。

[多列明细](/__dev/ui-design?page=controls&control=business-form&example=wide-lines)直接使用 `AppSelect` 和 `BusinessLineItemsTable`，可切换长短名称、420px 窄区域和十列明细，默认核对两行名称和独立编码，再操作锁定值阅读、仓库搜索与清空；行为规则见[完整值读取](交互设计说明.md#select-overflow)。

[业务表单与明细](/__dev/ui-design?page=controls&control=business-form)打开即能填写演示采购草稿。草稿顶部切换普通明细、紧凑字段明细和联系人，切回会保留输入。底部先选「模拟保存结果」，再点「保存」。保存成功后可以继续编辑。用法要求和操作核对位于样例下方，页面上方可切换到多列明细。

搜索「明细补充区」可进入[字段宽度样例](/__dev/ui-design?page=controls&control=business-form&example=adaptive-details)，填写编码、长名称、颜色和备注，再缩窄窗口核对换行。清空主行材料名称后保存，可核对错误定位。

“来源选择”（`control=source-picker`）操作正式来源选择弹窗，覆盖搜索、跨页选择、停用限制、取消与重开、加载、空列表和失败恢复。两类按需加载，只操作本地虚构记录。组件使用指南和各分类同源展示真实消费者名称与核对任务；设计页不附加业务快捷跳转，实际业务从正式入口独立核对并沿用业务权限。

#### 日期、搜索与分组选择

日期输入、日期时间、日期范围筛选和整单与行交期的“用法要求”旁直接显示“日期控件选用”，与[组件使用指南](/__dev/ui-design?page=controls&control=components)使用同一份对照表。点各行链接可操作相应样例，核对即时选值、清空、快捷截止、倒置范围或恢复沿用整单。

[数据表格的复制样例](/__dev/ui-design?page=controls&control=table&example=copy)核对出货单的单项物流单号和整组收货资料。复制另一行后，当前选中行仍可继续办理。

[筛选下拉](/__dev/ui-design?page=controls&control=filter-select)以任务管理的“办理人”为例。输入姓名缩小候选，选中后核对任务数，清空后恢复不限。规则见[下拉选择与清空](交互设计说明.md#select-controls)。

[下拉选择](/__dev/ui-design?page=controls&control=select)右侧提供基础选择、分组下拉和长名称。[分组下拉](/__dev/ui-design?page=controls&control=select&example=grouped)直接使用 `AppSelect` 和历史来源分组构造器，比较分类标题、缩进选项和勾选，操作单选、多选、清空与禁用状态；统一规则和当前使用入口见[分组选项](交互设计说明.md#grouped-select-options)。

[筛选与搜索](/__dev/ui-design?page=controls&control=filters)演示关键词、快捷条件和总筛选如何改变列表结果。电脑样例可连续调整记录范围和负责人，在右上角清空筛选，完成后手动收起。手机样例从右上角放大镜进入顶栏。快捷筛选与漏斗同排，快捷项保持至少 44px 点击区，窄屏自动露出选中项，也可横滑。提交后显示结果和命中词，点「取消」或用浏览器返回恢复浏览。位置与生效方式见[电脑版筛选气泡](交互设计说明.md#desktop-filter-popovers)。

[流程范围与岗位高亮](/__dev/ui-design?page=controls&control=chain-view-picker)复用流程探索的 `BusinessChainDesignPicker`。面板标明选择方式，尖角对准露在面板外的按钮。流程范围点选后收起，岗位高亮可连续勾选，示例步骤显示各自和共同参与的岗位，「全链路视角」清除全部高亮。

### 业务页说明与手册

在[库存台账预览](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fwarehouse%2Finventory)点标题旁的 ⓘ 查看用途，再打开「这页怎么用」，确认办理、完成和交接仍在当前页；点「未预留数量」旁的 ⓘ 核对公式、来源和例子。也可在[组件样例](/__dev/ui-design?page=controls&control=help)核对键盘关闭、焦点恢复和草稿保留。[项目手册](../../manuals/README.md)从研发效能工作台阅读，实施交接使用离线包。

### 工作台与统计看什么

| 预览 | 核对重点 | 事实边界 |
| --- | --- | --- |
| 效能工作台 | 先选目录、诊断、核验或阅读样板，再按“真实页面核对”中的任务独立验证导航与跨页操作 | 工作台页面使用共享组件。测试、部署和验收分别按对应证据核对 |
| 电脑版 → 进度看板 → 经营统计 | 交付、客户 / 产品维度、交期与币种、图表 / 表格、来源与返回、应收账龄 | 正式页面由服务端完整汇总，复用销售与财务字段权限 |

## 如何维护 / Maintenance

1. **沿用正式实现**。完整操作从同源 ERP 预览或正式工作台页面核对，共享组件状态从组件样例核对。
2. **保留阅读路径**。操作、状态或返回发生变化时，同步设计说明和设计依据涉及的内容，并通过实际入口复验。
3. **按证据判断**。预览使用隔离数据，运行与验收以对应环境、接口和浏览器证据为准。

<a id="task-fulfillment"></a>

## 全端任务与成品入库 / Task Fulfillment

| 阅读任务 | 维护入口 |
| --- | --- |
| 任务信息分区 | 在 [电脑版任务管理](/__dev/ui-design?page=desktop&erp=%2Ferp%2Ftask-board) 或 [手机版任务管理](/__dev/ui-design?page=mobile-tasks&role=engineering) 打开工程资料任务。有本次流程时核对「任务进度」的摘要和展开明细。展开「相关工作」，切换清单分类。任务概况与「任务资料」提供产品图、来源单号和字段内容 |
| 独立任务与手机采购到货 | [三步职责与操作栏](交互设计说明.md#task-step-responsibilities)说明「任务资料」中的未关联说明，以及「登记采购到货」在手机任务内的逐项录入 |
| 任务办理、关联进度、异常分支与返回 | [交互合同](交互设计说明.md#全端任务与成品入库--task-fulfillment) |
| 当前优先与纵向流程的选择原因 | [设计依据](设计依据.md#全端任务与成品入库--task-fulfillment) |
| 正式入库、质检、包装与发货条件 | [生产路线与 WIP 边界](../../architecture/生产工艺路线与在制品边界评审.md)及对应领域实现 |

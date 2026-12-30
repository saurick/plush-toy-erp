<a id="ui-交互设计--ui-interaction-design"></a>

# 交互设计 / UI Interaction Design

本目录维护 ERP 与研发控制台的界面结构、视觉与操作合同。可交互预览加载正式 ERP 应用并使用隔离数据，控制台页面组合到实际页面核对。读正式规则或判断目标环境是否通过时，分别查看交互合同和对应环境的接口、浏览器证据。[交互设计说明](交互设计说明.md) · [维护规范](#如何维护--maintenance)

修订由 Git 追踪，Figma 用于设计参考。[设计资产维护](设计依据.md#设计资产维护--design-maintenance)

<!-- dev-docs:overview -->

<!-- dev-docs:cards -->

- [组件样例](/__dev/ui-design?page=controls) 按用途查找。[电脑版](/__dev/ui-design?page=controls&controlDevice=desktop)和[手机版](/__dev/ui-design?page=controls&controlDevice=mobile)都包含通用样例。也可只看[两端通用](/__dev/ui-design?page=controls&controlScope=shared)、[电脑专用](/__dev/ui-design?page=controls&controlDevice=desktop&controlScope=single)或[手机专用](/__dev/ui-design?page=controls&controlDevice=mobile&controlScope=single)。
- [交互设计说明](交互设计说明.md) 查任务、页面结构、动作和数据的正式交互合同。
- [设计依据](设计依据.md) 比较布局、密度、可访问性与操作范围的取舍。
- [可交互设计](/__dev/ui-design?view=preview) 打开桌面、岗位手机或登录入口，实际操作关键步骤和返回。

## 常用核对入口

| 核对事项 | 入口 |
| --- | --- |
| 页签、查询、动作、图表与说明的布局 | [页面骨架 · 采购订单整页位置图](/__dev/ui-design?view=specification&topic=layout)。点对应区域查看理由，再打开实际样例或正式规范。 |
| 内置样图选择与标识 | [模拟图片与参考图规范](交互设计说明.md#reference-images) · [查看参考图](/__dev/ui-design?control=attachment-upload) |
| 操作当前 ERP 的桌面、手机版和登录页 | [控制台可交互设计](/__dev/ui-design?view=preview) |
| 对照页面加载、刷新和异常恢复 | [页面状态样例](/__dev/ui-design?page=controls&control=empty) |
| 页面职责、状态、数据及验收行为 | [交互设计说明](交互设计说明.md) |
| 工具栏通用规则与业务职责 | [业务工具栏的组合与差异](交互设计说明.md#business-toolbar-composition)；控制台“组件样例 → 页面布局与组合 → 业务工具栏”（`control=business-toolbar`）直接操作真实组件，保留四业务切换、职责标注和两类增长场景 |
| 页签归属、分段与筛选边界 | [页签分层与区域间距](交互设计说明.md#business-toolbar-composition)维护唯一规则；[页签与视图](/__dev/ui-design?page=controls&control=navigation)同屏操作下划线页签、圆角底轨和带数量的筛选按钮；“业务工具栏”对照采购查询与生产办理 |
| 任务、进度与流程跟踪的卡片复用 | [业务卡片样例](/__dev/ui-design?page=controls&control=business-card)可点选、查看关联清单。搜索 `BusinessCard`、手机卡片、任务卡片、进度卡片或流程跟踪卡片。 |
| 手机长列表的操作区、卡片与「再显示」 | [手机长列表续读样例](/__dev/ui-design?page=controls&control=mobile-list-continuation)可直接操作追加与重试。[手机工作概览预览](/__dev/ui-design?page=mobile-tasks&role=warehouse)使用正式页面。 |
| 布局与操作依据 | [设计依据](设计依据.md) |
| 共享组件与组合用法 | 控制台“设计与组件 → 组件样例” |
| 控制台操作区分组、对齐与换行 | [设计说明](/__dev/ui-design?view=specification&read=reference#workbench-operation-groups) · [设计依据](/__dev/ui-design?view=rationale&read=reference#workbench-operation-rationale) · [操作样例](/__dev/ui-design?page=controls&control=workbench-layout) |
| 研发控制台页面组合与任务验收 | [控制台页面组合](交互设计说明.md#workbench-patterns)，可在[设计说明](/__dev/ui-design?view=specification&read=reference#workbench-patterns)打开各类型的实际页面 |
| 查看工程任务的流程图、分支和步骤依据 | [项目 Skill 实际页面](/__dev/project-skills) · [图形与步骤查阅](交互设计说明.md#workbench-project-skill-guidance) |
| 查登记样本和数据准备结果 | [样本覆盖](/__dev/testing?view=data-coverage) · [数据准备记录](/__dev/testing?view=data-records) |
| 按环境核对交付结果 | [交付概览](/__dev/delivery) · [环境核验](/__dev/testing?view=server&section=targets) · [发布记录](/__dev/version-center?view=history) |
| 实际接口架构图与来源查阅 | [系统架构](/__dev/integration?view=architecture&architectureTab=system) · [业务链路](/__dev/integration?view=architecture) · [接口调用与权限](/__dev/integration?view=inventory&rpc=purchase.post_purchase_receipt&detail=governance) · [采购入库请求时序](/__dev/integration?view=architecture&architecture=sequence&chain=purchase_to_inventory) |
| 两端界面值的含义、条件变化与布局原因 | [工作中心](/__dev/ui-design?view=specification&topic=task-cards)的八个问题 |

核对反馈时可在[操作反馈样例](/__dev/ui-design?page=controls&control=feedback)比较普通成功与可关闭的复制提示，在[反馈图解](/__dev/ui-design?view=rationale&topic=feedback)连续点选 Toast 查看叠放。弹窗的尺寸和留白见[弹窗图解](/__dev/ui-design?view=specification&topic=dialogs)和[结构与留白的取舍](/__dev/ui-design?view=rationale&topic=dialogs)。

组件样例使用共享组件和隔离数据。可在相关场景核对成功、失败、重试和重置。

“补充说明”（`/__dev/ui-design?page=controls&control=help`）直接操作共享 `SupplementalHelp`、业务短说明、生产路线步骤、库存口径、外观对比、一步直达的页面帮助、操作卡数据来源条、上下游迷你节点流与派生页空状态溯源引导，核对悬停、键盘、点按固定、单个展开及弹窗内 Esc；输入草稿与警告保持可见，样例不写业务数据或账号偏好。

在[采购收货单的可交互设计](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fwarehouse%2Finbound)点标题旁的 ⓘ核对采购收货帮助和共用步骤图。点动作名查看输入、办理岗位和结果。

在[电脑版任务管理](/__dev/ui-design?page=desktop&erp=%2Ferp%2Ftask-board)或[手机版岗位任务](/__dev/ui-design?page=mobile-tasks&role=warehouse)打开一项任务，核对当前责任与待办。点「任务资料」查单据字段，返回后展开相关工作，切换分类并就地核对环节与责任。

<a id="怎样阅读--reading"></a>
## 阅读顺序 / Reading

[设计规范](/__dev/ui-design?view=specification)默认打开「间距与密度」。从左栏选主题，在顶部操作区切换「设计说明」和「设计依据」。「查阅规则」定位对应小节。[状态筛选](/__dev/ui-design?view=specification&topic=filters)、[单据明细](/__dev/ui-design?view=specification&topic=lines)和[控制台布局](/__dev/ui-design?view=specification&topic=workbench)可直接操作，点「组件用法」查完整样例。

选「通用原则」「ERP 业务」或「控制台专用」可缩小主题目录，再搜索页面或核对项。清空搜索保留范围，选「全部」保留关键词。范围旁的数字按左栏条目计算，浏览时「工作中心」算一个入口，搜索时分别计入命中的图解和原文。

例如，选「ERP 业务」并搜索「进度看板 明细交齐」。从[进度数字](/__dev/ui-design?view=specification&topic=work-progress)切换设备，用「预览进度看板」或「预览手机岗位」对照正式界面。图解与实际入口的区别见[图解阅读](交互设计说明.md#图解阅读--illustrated-reading)。

| 分类 | 查阅入口 |
| --- | --- |
| 基础视觉 | [间距与密度](/__dev/ui-design?view=specification&topic=spacing)及[页面、表格与分页尺寸](交互设计说明.md#page-shell-dimensions)、平面与层次、文字与对齐 |
| 页面布局 | 页面骨架、容器选择、[弹窗结构与尺寸](/__dev/ui-design?view=specification&topic=dialogs) |
| 数据展示 | [数据与可视化](/__dev/ui-design?view=specification&topic=data)、查找与返回、状态筛选与数量 |
| 交互与反馈 | 提示方式、[提交与恢复](/__dev/ui-design?view=specification&topic=submission)、关闭与焦点、读取失败 |
| 多端适配 | [窄屏与动效](/__dev/ui-design?view=specification&topic=responsive) |
| 业务场景 | [工作中心](/__dev/ui-design?view=specification&topic=task-cards)、[全端任务与成品入库](/__dev/ui-design?view=specification&topic=fulfillment)、单据明细编辑、研发控制台 |

- **按问题看**。[流程跟踪](/__dev/ui-design?view=specification&topic=work-tracking&point=footer)可切换电脑和手机，比较从列表、任务进入时的返回去向与底栏操作。全端任务与成品入库可试用清空筛选、日历日期和截止条件冲突，示例仅改变阅读页内的数据。
- **按原文查**。点「完整章节」换到当前文档的目录，点「主题目录」切回。可选小节或「查看整章正文」，「正式原文」在文档页定位对应段落。
- **按关键词找**。搜[图片](/__dev/ui-design?view=specification&q=图片&read=results)可直接查阅「模拟图片与参考图规范」。搜「分栏」先看容器选择，也可选「流程跟踪」。图解和两份原文在同一目录列出，标题匹配在前，自动打开首项，关键词高亮。后退回到结果，清空恢复原位置。窄屏搜索自动展开目录。

可从[查找、下钻与返回](/__dev/ui-design?view=specification&topic=navigation)试一次查询与返回；按[详情查看与办理方式选择规范](交互设计说明.md#2-根据任务选择容器)决定是否保留“查看详情”，在[五种交互样例](/__dev/ui-design?view=specification&topic=forms)对照换行联动与双页独立查询；从[状态与异常恢复](/__dev/ui-design?view=specification&topic=states)对照首次读取、同条件刷新与失败重试。编号、流程和对照的选用见[图解阅读](交互设计说明.md#图解阅读--illustrated-reading)。

## 预览入口 / Previews

“可交互设计”直接加载当前 ERP 应用、路由、组件和样式。桌面从工作概览进入完整业务菜单，手机版从正式岗位任务入口切换岗位、查找任务和查看办理结果，登录页使用正式登录表单、验证反馈和法律页面。切到其他页签再回来时，原预览继续保留。路由可用链接打开，演示会话和操作只保存在当前画布内，重置或重新加载时恢复初始数据。

| 操作对象 | 入口 | 重点内容 |
| --- | --- | --- |
| 桌面 ERP | [桌面 ERP](/__dev/ui-design?page=desktop) | 工作概览和完整业务菜单，当前业务路径随链接恢复 |
| 手机岗位 | [手机版](/__dev/ui-design?page=mobile-tasks&role=warehouse) | 仓库任务、实点到货和送检回执。通过「预览岗位」切换岗位 |
| 登录 | [登录页](/__dev/ui-design?page=login) | 电脑与手机工作方式、密码与模拟短信、条款返回和退出 |
| 生产 | [生产订单](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fproduction%2Forders) | 从生产菜单查看执行入口、生产记录和异常处理 |
| 任务 | [任务管理](/__dev/ui-design?page=desktop&erp=%2Ferp%2Ftask-board) | 待办、审批、风险、任务查找与单据汇总 |
| 打印 | [模板打印中心](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fprint-center) | 查看模板目录与分区说明。打印或编辑在正式 ERP 进行 |
| 研发效能 | [研发控制台](/__dev) | 查看工具目录、业务梳理与验证证据 |
| 页面状态 | [页面状态样例](/__dev/ui-design?page=controls&control=empty) | 操作加载、刷新、筛选无结果、失败重试及选中项恢复 |

手机版宽屏居中显示，窄屏铺满可用画布。可在「演示设置」模拟任务读取或到货提交失败。登录页的「演示账号」提供合成凭据及短信开关。点「重置演示」重新开始。

<a id="组件设计看什么"></a>
### 组件设计与验证依据

1. 打开“组件样例”或进入 `/__dev/ui-design?page=controls`。七组目录按用途排列，标题旁显示当前范围的样例数。可在“组件目录”右侧全部收起或展开，也可点组名单独切换。可搜索组名查看整组。点选样例后在正文操作，在“用法要求”查看选用条件。点目录的“组件使用指南”或从样例后退，可回到来源。
2. 在“组件使用指南”可查日期对照、操作样例与真实页面、正式组件选用说明。从表内打开样例或用法后，浏览器后退可恢复关键词、滚动位置和原链接焦点。
3. 可搜中文任务词、组件名、按钮和字段文字、真实使用页、用法或变体。搜「上传附件」「附件上传」「上传文件」或 `Upload` 都能找到上传样例。空格分隔的多个词需同时命中。“列设置”直达采购订单演示的列设置弹窗，按 Esc 后回到表格工具。“单选供应商”打开来源选择的对应变体，“维护仓库”定位正式用法。无结果时清除搜索可恢复完整目录并继续输入。
4. 样例、变体和关键词可随链接打开。切去阅读规则再返回会保留样例输入。点目录切换样例时，未保存的编辑须先确认。“重置演示”清空当前样例。

一级和分级目录共用 [Directory](../../../web/src/common/components/navigation/Directory.jsx) 和[目录样式](../../../web/src/common/components/navigation/directory.css)。在[目录导航样例](/__dev/ui-design?page=controls&control=directory)切换分级与一级目录，核对开合入口、键盘定位和阅读位置。核对控制台目录和手册导出时使用各自正式入口。

#### 从用途找到组件

单个控件和联动演示放在同一用途下。“真实页面核对”列出可复现的入口和必要条件。仅供对照的变体会在样例中注明。找不到原入口时，可搜索“组合样例”或“基础输入”。

点「引用检查」按引用状态筛选，例如[控制台专用](/__dev/ui-design?page=controls&controlUse=workbench)、[仅演示](/__dev/ui-design?page=controls&controlUse=demo)或[未引用](/__dev/ui-design?page=controls&controlUse=unused)。点样例标题旁的「查看引用」可按所在文件或控件名查找位置。未登记样例的闲置组件单列在「未引用组件」。清理前要核对动态加载和正式入口。

| 要核对的场景 | 目录位置 |
| --- | --- |
| 名称、类别和备注一起录入 | 录入与选值 → 单行输入 → [多字段录入](/__dev/ui-design?page=controls&control=input&example=fields)。多行文本和下拉选择可单独查阅 |
| 切换页签、分段或筛选 | 导航与视图 → 页签与视图 |
| 选择文件、排队、上传进度和失败重试 | 录入与选值 → [附件上传](/__dev/ui-design?page=controls&control=attachment-upload)。基础样例可预览和下载工艺、产品与物料参考图，图内标明「参考图」。试传文件保持原样，重置后只保留内置样图。[状态模拟](/__dev/ui-design?control=attachment-upload&controlSection=states)可从无附件开始试传两份示例文件 |
| 查看附件后回到原记录 | 弹窗与详情分栏 → [详情分栏](/__dev/ui-design?page=controls&control=drawer) → 附件预览、逐层返回 |
| 操作结果、风险与恢复 | 操作与反馈 → 操作反馈、危险操作确认、页面状态 |
| 整页布局 | 页面布局与组合 → 业务表单与明细、控制台页面布局、业务工具栏 |

“组件使用指南”（`/__dev/ui-design?page=controls&control=components`）直接读取[正式组件入口](../../engineering/前端实现与交互约定.md#组件复用与使用入口--shared-component-entrypoints)，覆盖通用、业务组合和打印专用组件；打印组件的复用边界随表展示，完整打印专题由文档目录查阅。

有独立外观、状态或操作规则的通用入口提供组件样例。表单分区、明细行、选择栏和工具栏挂载点随完整任务展示。实际附件读写、流程进度和打印从选用表追溯到实际页面及专题，因为它们依赖单据和权限。Markdown 内容、其他图形和控制台页面样板沿用设计说明、可视化规范和实际控制台页面。

从「组件样例」可以查看「数据表格」与「页签与视图」的共用控件。就近展开和查阅状态在[需求变更](/__dev/product-core)核对。从变更行打开影响范围，在该记录内查决定版本并返回原影响。[建模目录](/__dev/flow-explorer?library=all)可验证范围、搜索、分页、原位查阅相邻节点、办理路径和状态图全屏退出后的焦点恢复。在[销售链路图](/__dev/flow-explorer?chain=sales_to_production)的图形工具栏点「动作核对」可对照办理条件，放行规则见[出货财务放行](/__dev/business-rules?flow=fact.shipment_finance_release)。

[门禁目录](/__dev/quality-gates?view=governance)可核对适用范围与证据，[改动缺口](/__dev/quality-gates?view=gaps)可从矩阵定位风险。质量验证的页签层级和筛选返回可在[链路实测](/__dev/business-chain-audit)核对，表格与依据详情在[质量概览](/__dev/quality)和[业务用例](/__dev/testing?view=coverage&coverage=rules)操作，场景联动在[链路用例](/__dev/testing?view=source-cases)核对。

| 核对事项 | 样例 |
| --- | --- |
| 单行输入、多行备注、搜索及筛选 | “录入与选值”里的“单行输入”“多行文本”，以及“搜索与筛选”里的“搜索框”“筛选下拉”。同组的“搜索与筛选联动”可操作 `BusinessSearchInput`，“筛选浮层”可核对筛选按钮及条件面板 |
| 表格排序、选行与翻页 | “数据表格”操作 `AppTable`。“分页”核对表格内分页、独立分页和仅上下页。 |
| 产品图片预览 | 在“弹窗与详情分栏 → 图片预览”操作 `BusinessImagePreview`，样图带「参考图」角标，核对左右翻图、选款、缩放及关闭后焦点。支持按中文名或组件名搜索，可[直达样例](/__dev/ui-design?page=controls&control=product-image-preview) |
| 订单详情同窗办理 | 在[电脑版销售订单](/erp/sales/project-orders/sales-orders)选择有待交明细的生效订单，验证 `BusinessDetailsModal` 内的申请、确认与返回。返回详情后核对分区、页码、滚动位置和焦点。 |
| 单据分区导航 | 在[采购订单预览](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fpurchase%2Faccessories)的「外观与密度」切换目录与页签，再打开编辑、登记到货和查看详情。核对宽窄窗口、长弹窗与单物料到货的差异，以及详情底部「状态记录」的返回。 |
| 产品附件缩略图与图片占位 | 搜 `ProductAttachmentThumbnail` 打开[产品附件缩略图](/__dev/ui-design?page=controls&control=product-attachment-thumbnail)，点击缩略图查看大图。搜 `BusinessImagePlaceholder` 打开[图片占位](/__dev/ui-design?page=controls&control=business-image-placeholder)，核对四种图片状态 |
| 任务范围与单据汇总 | 在[任务管理](/erp/task-board)切换四个范围，核对快捷筛选的数量、清空和返回。在「任务查询」选「进行中」，打开「按单据汇总」并点单号。返回后核对原搜索、快捷条件和位置。正式入口复用内容页签、快捷筛选、任务搜索及 `AppPagination` |
| 在任务详情核对资料和进度 | 在“可交互设计”的任务管理或手机版打开任务。核对待办、已处理及受阻清单。逐行核对分工与来源，确认仍在原任务。实际入口为[任务管理](/erp/task-board)和[手机岗位任务](/m/engineering/tasks) |
| 左右分栏 | 查阅时需要调宽用[可拖动分栏](/__dev/ui-design?page=controls&control=split-divider&example=docs)，等宽对照用[固定分栏](/__dev/ui-design?page=controls&control=split-divider&example=fixed)。换行联动用[列表与详情](/__dev/ui-design?page=controls&control=split-divider&example=records)，两页独立查询用[页头分栏](/__dev/ui-design?page=controls&control=split-divider&example=workspace)。切换样例后按各自的用法要求点行定位，再按步骤核对。 |
| 目录定位与层级 | 在“导航与视图 → 目录导航”切换分级与一级目录，在“设计规范”核对主题与完整章节切换。对照[应收](/erp/finance/receivables)的单分区正文和[质检](/erp/production/quality-inspections)的多分区目录，核对跳转、窄栏和返回 |
| 项目文档的章节和长表 | 打开[菜单与正式入口合同](../菜单与正式入口合同.md)。窄窗中用章节目录定位运行时真源，返回后核对阅读位置。键盘进入宽表后用方向键横向读完整行 |
| 项目文档的结构化图 | 打开[系统六层职责](/__dev/visualization?figure=erp-layers)和[采购入库节点](/__dev/visualization?figure=purchase-inbound)，核对分组、入口、结果标签和不同主题下的可读性，从原文展开完整图并返回 |
| 核心文档与其它资料 | 在[项目文档](/__dev/docs)从核心文档切换全部资料，再查一个后端专题。清除搜索后继续读同篇，旧书签打开对应的正式章节 |
| 从规则找到接口方法 | 打开[JSON-RPC API 说明](../../../server/docs/api.md)，输入 `post_purchase_receipt`，读所选方法的请求、返回及业务域规则。在相邻章节间切换，再回到原方法 |
| 查看与导出流程图 | 在“导航与视图 → 图形查看器”操作共享查看器，核对默认适应全图、小字放大阅读、横纵向切换、缩放、全屏返回和导出 SVG。支持按 DiagramViewer、Mermaid 或图表用途搜索，也可[直达样例](/__dev/ui-design?page=controls&control=diagram-viewer) |
| 按问题选图与读图 | 在[图形目录](/__dev/visualization)选「数据与架构」并搜「实体关系」，点击图名打开正式实体关系图，返回后核对筛选和焦点。再打开「规范」查证，关闭后回到触发按钮。也可从目录打开 ERP 六层职责图和采购入库节点图 |
| 弹窗、分栏与提示 | “业务编辑弹窗”“通用弹窗”“业务弹窗”“详情分栏”“会话提示”各用正式组件。“详情分栏”用本地文件名演示逐层返回，实际文件预览在有权限的任务附件中核对，“危险操作确认”核对动作前的后果、取消和确认，“操作反馈”核对动作后的消息和恢复 |
| 切换、空提示和提醒 | “导航与视图”展示内容页签、受控页签条和分段选择，“搜索与筛选”展示筛选按钮及按钮组，“操作与反馈”展示空提示和数字提醒。“页签与视图”和“页面状态”用于组合核对。在[受控页签条](/__dev/ui-design?page=controls&control=tab-list)切换订单交付与生产执行，核对主导航始终一排、专题按需展开、选择各自保留 |

“业务工具栏”（`/__dev/ui-design?page=controls&control=business-toolbar`）按需加载库存查询、采购订单、任务管理待办和历史记录，复用真实工具栏、表格、查询、筛选、详情与列设置。已访问业务保持挂载，往返保留本地搜索草稿、筛选、分页和选择；“恢复示例”回到初始状态。职责标注可关闭，分类增长与 30 项数据名单分开演示；假设分类不进入产品导航。查询、列设置与导出仅处理本地虚构数据，不读取业务记录、不保存账号偏好。

[多列明细](/__dev/ui-design?page=controls&control=business-form&example=wide-lines)直接使用 `AppSelect` 和 `BusinessLineItemsTable`，可切换长短名称、420px 窄区域和十列明细，默认核对两行名称和独立编码，再操作锁定值阅读、仓库搜索与清空；行为规则见[完整值读取](交互设计说明.md#select-overflow)。

[业务表单与明细](/__dev/ui-design?page=controls&control=business-form)打开即能填写演示采购草稿。草稿顶部切换普通明细、紧凑字段明细和联系人，切回会保留输入。底部先选「模拟保存结果」，再点「保存」。保存成功后可以继续编辑。用法要求和操作核对位于样例下方，页面上方可切换到多列明细。

搜索「明细补充区」可进入[字段宽度样例](/__dev/ui-design?page=controls&control=business-form&example=adaptive-details)，填写编码、长名称、颜色和备注，再缩窄窗口核对换行。清空主行材料名称后保存，可核对错误定位。

“来源选择”（`control=source-picker`）操作正式来源选择弹窗，覆盖搜索、跨页选择、停用限制、取消与重开、加载、空列表和失败恢复。两类按需加载，只操作本地虚构记录。组件使用指南和各分类同源展示真实消费者名称与核对任务；设计页不附加业务快捷跳转，实际业务从正式入口独立核对并沿用业务权限。

#### 日期、搜索与分组选择

日期输入、日期时间、日期范围筛选和整单与行交期的“用法要求”旁直接显示“日期控件选用”，与[组件使用指南](/__dev/ui-design?page=controls&control=components)使用同一份对照表。点各行链接可操作相应样例，核对即时选值、清空、快捷截止、倒置范围或恢复沿用整单。

[数据表格的复制样例](/__dev/ui-design?page=controls&control=table&example=copy)核对出货单的单项物流单号和整组收货资料。复制另一行后，当前选中行仍可继续办理。

[筛选下拉与选型对照](/__dev/ui-design?page=controls&control=filter-select)可分别试用状态按钮、链路分组浮层和办理人搜索。选型见[筛选控件选型](交互设计说明.md#filter-choice)。输入姓名缩小候选，选中后核对任务数，清空后恢复不限。规则见[下拉选择与清空](交互设计说明.md#select-controls)。

[下拉选择](/__dev/ui-design?page=controls&control=select)右侧提供基础选择、分组下拉和长名称。[分组下拉](/__dev/ui-design?page=controls&control=select&example=grouped)直接使用 `AppSelect` 和历史来源分组构造器，比较分类标题、缩进选项和勾选，操作单选、多选、清空与禁用状态；统一规则和当前使用入口见[分组选项](交互设计说明.md#grouped-select-options)。

[搜索与筛选联动](/__dev/ui-design?page=controls&control=filters)演示关键词、快捷条件和总筛选如何改变列表结果。电脑样例可连续调整记录范围和负责人，在右上角清空筛选，完成后手动收起。手机样例从右上角放大镜进入顶栏。快捷筛选与漏斗同排，快捷项保持至少 44px 点击区，窄屏自动露出选中项，也可横滑。提交后显示结果和命中词，点「取消」或用浏览器返回恢复浏览。位置与生效方式见[电脑版筛选气泡](交互设计说明.md#desktop-filter-popovers)。

[流程范围选择](/__dev/ui-design?page=controls&control=chain-view-picker)复用流程探索的 `BusinessChainDesignPicker`。面板标明选择方式，尖角对准露在面板外的按钮。选择流程范围后收起面板，按钮显示当前范围。

### 业务页说明与手册

在[库存台账预览](/__dev/ui-design?page=desktop&erp=%2Ferp%2Fwarehouse%2Finventory)点标题旁的 ⓘ 直接打开完整指南，确认办理、完成和交接仍在当前页；点「未预留数量」旁的 ⓘ 核对公式、来源和例子。也可在[组件样例](/__dev/ui-design?page=controls&control=help)核对键盘关闭、焦点恢复和草稿保留。[项目手册](../../manuals/README.md)从研发控制台阅读，实施交接使用离线包。

<a id="控制台与统计看什么"></a>
### 研发控制台与统计视图

| 预览 | 核对重点 | 事实边界 |
| --- | --- | --- |
| 研发控制台 | 先选目录、诊断、核验或阅读样板，再按“真实页面核对”中的任务独立验证导航与跨页操作 | 控制台页面使用共享组件。测试、部署和验收分别按对应证据核对 |
| 电脑版 → 进度看板 → 经营统计 | 交付、客户 / 产品维度、交期与币种、图表 / 表格、来源与返回、应收账龄 | 正式页面由服务端完整汇总，复用销售与财务字段权限 |

<a id="如何维护--maintenance"></a>
## 维护规范 / Maintenance

1. **沿用正式实现**。完整操作从同源 ERP 预览或正式控制台页面核对，共享组件状态从组件样例核对。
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

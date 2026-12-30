import { getWorkflowTaskIdentityPresentation, getWorkflowTaskIdentityCode } from '../../erp/utils/workflowTaskIdentity.mjs'
import { getWorkflowTaskDisplayName } from '../../erp/utils/processRuntimePresentation.mjs'
import { formatWorkflowTaskSource } from '../../erp/utils/dashboardTaskDisplay.mjs'
import { progressDelivery } from '../../erp/utils/businessProgress.mjs'
import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { getWorkflowTaskAssigneeLabel } from '../../erp/utils/workflowTaskEventPresentation.mjs'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'

const note = (key, title, shows, when, why) => Object.freeze({ key, title, shows, when, why })
const topic = (key, title, description, points, sources, devices = ['desktop', 'mobile']) => Object.freeze({
  key, title, description, points: Object.freeze(points), sources: Object.freeze(sources.map((path) => `web/src/erp/${path}`)), devices: Object.freeze(devices),
})

export const WORK_CENTER_DESIGN_TOPICS = Object.freeze([
  topic('task-cards', '任务卡片怎样统一', '先看要办什么，再核对产品、来源、责任与期限。', [
    note('identity', '任务标题为什么固定显示办理事项？', '办理事项作主标题，产品或物料放在关联信息区。电脑在状态列核对任务状态，手机在标题右侧核对。', '有产品、无产品、多项关联、资料缺失和受阻任务都遵循同一顺序；无关联时保留同尺寸图标和“未关联产品／物料”语义占位；常规条目等高，长文本或异常自然增高。', '同一产品可能同时需要确认颜色和补齐资料，固定的任务标题能直接区分要做的事，避免每一行换一种读法。'),
    note('references', '产品、编号和关联数量怎样读？', '产品或物料名称用于认出对象；有效编号和关联订单用于精确核对。产品按款数、物料按种数、混合关联按项数标明；点击数量查看完整关联清单。', '有真实编号才显示编号，已关联但编号缺失时明确提示；关联按唯一对象计数，同款跨订单的完整记录仍在清单中保留，采购明细条数单独说明；关联计数不表示产品件数，模拟造数序号不放在办理事项后面。', '把对象与动作分开，避免将括号数字误读成数量；来源失效时清除旧图、名称与编号，直接提示不可用。'),
    note('responsibility', '“未指定办理人”和姓名分别表示什么？', '“业务 · 未指定办理人”表示业务岗位尚未确定具体办理人；“业务 · 示例业务员”表示已指定的办理人。来源按实际关联显示。', '责任依据真实指派状态；已指定人员但姓名缺失时显示“已指定办理人”，不能误写为“未指定办理人”。业务来源显示类型与单号；独立任务显示“未关联业务单据”。', '来源回答从哪里来，责任回答谁接着办；两者各占固定位置，不把人名和业务状态拼成一句。'),
    note('attention', '任务状态、受阻原因和期限怎样区分？', '普通待办只标「待处理」。审批和已结束任务显示对应状态，逾期、受阻、即将到期和关键路径单独提示。路线归类留在流程里查。', '时间位置始终保留：待办无期限显示“未设置截止”，已办缺少结束时间显示“结束时间未记录”；非法时间提示待核对。原因按实际内容出现，所属业务状态另列，受阻与超期可以同时存在。', '核心字段缺值有明确提示，能区分未填写和没有读取到信息；手机版与电脑版保持同一含义，长文本和异常自然增高。'),
  ], ['mobile/components/MobileTaskListScreen.jsx', 'components/workflow/WorkflowTaskIdentity.jsx', 'components/workflow/WorkflowDashboardViews.jsx', 'utils/workflowTaskIdentity.mjs']),
  topic('task-handling', '办理信息为什么这样排', '身份、当前责任、可用动作和说明分层，避免边填边猜。', [
    note('context', '上方这一组先确认什么？', '两端固定为「任务详情」「同单关联」「处理记录」。详情先看任务、责任、期限和回执，紧接着办理或核对单据，辅助来源资料排在操作下方。', '电脑切换任务沿用当前栏宽，任务与进度均可展开宽屏并恢复分栏。切换页签保留草稿，查看权限不授予办理权限。', '先确认对象与当前责任，再接触输入，减少在相似订单或多产品任务中办错对象。'),
    note('action', '为什么先选处理方式，再填意见？', '动作决定意见的名称、必填条件和附加输入，例如退回原因、转交接收人、审批批准量。', '只显示当前状态和权限允许的动作；批准量没有填写与填写 0 含义不同，按正式校验核对。', '把输入放在对应动作下面，减少无关字段；限制和错误贴着相关输入，避免来回找原因。'),
    note('submit', '确认处理前还要核对什么？', '转交时核对接收人、原因和附件。两端用料审批先对照净用基准和申请量。差异包含损耗及取整。材料汇总可只读查阅，任务附件归入「任务概况」，获准操作归入「任务处理」。', '提交中锁定操作；失败保留可修正输入，结果未知先核对，不能当作失败立即再提交。', '长内容滚动时仍能找到下一步，辅助动作按需查看；完整交互仍在“可交互设计”中演示。'),
  ], ['components/workflow/WorkflowTaskActionDrawer.jsx', 'mobile/components/MobileTaskActionScreen.jsx']),
  topic('work-progress', '进度数字应该怎样读', '先分清交付和生产，再读分子、分母与单位。', [
    note('identity', '怎样定位订单或生产单？', '交付进度分订单交付和生产进度，均以紧凑列表呈现产品、单号、时间、进度与当前事项；非标准状态及未关联销售单的独立备库工单在标题旁以紧凑标签提示。', '分栏看同一整单时，左栏核对产品、日期和数量，右栏标题保留状态，页签紧接标题。宽屏、窄窗独占或逐款查看时保留整单摘要。生产单的计划结束时间未确定时显示「待定」。', '先确定对象和时间，再比较完成量，避免冗余状态列和长段阻塞说明撑爆行高。'),
    note('quantity', '交付和生产分别计算什么？', '同单位订单并列订购、已出和待交。订购 1000 只，已出 720 只，待交 280 只。生产看当前工序、有效完工 / 计划及在制/委外/待检/不合格批次分布。', '多单位不合计件数。桌面按已交齐条数 / 有效明细条数显示明细交齐比例。缺少可靠依据时只读提示，不计为零。', '同单位比数量，多单位比明细交齐情况。交齐 2 条不代表出货 2 只，生产完工也不等于出货。'),
    note('materials', '哪些材料还没领齐？', '在订单履约里程碑切到「生产与委外」，或在生产进度右侧的「工序与批次追溯」查看工序 WIP 流转轨、并行批次时间分布与领料明细，逐项对照计划、已领和单位。', '调量后核对现计划，保留原计划。换料后查看生效物料。', '单轨里程碑与车间 WIP 可视化把阶段事实与明细合二为一，不再重复堆叠多层旧目录与瀑布流。'),
    note('details', '当前关注和进度有什么区别？', '在「当前事项与办理人」核对待办及责任，主表仅呈现紧凑摘要，完整阻塞原因在右栏首层卡点警示条查看。数量来自单据，待办来自当前可见的任务。', '有权限时一项待办可直达，多项先查清单。暂无可见待办不能证明订单已交齐。', '把业务数量和待办分开，避免用办完的任务数推算出货量。'),
  ], ['pages/BusinessDashboardPage.jsx', 'mobile/components/MobileProgressPanel.jsx', 'components/business-visualizations/ProgressCompactContent.jsx', 'utils/businessProgress.mjs', 'components/business-visualizations/BusinessProgressDrawer.jsx', 'components/business-visualizations/OrderInlineProgress.jsx', 'components/business-visualizations/ProductionInlineProgress.jsx', 'components/business-visualizations/OrderLineage.jsx', 'components/business-visualizations/ProgressDetailRecords.jsx', 'components/business-visualizations/useBusinessStatistics.jsx']),
  topic('work-tracking', '当前环节和历史怎样区分', '电脑分栏保留事项清单，右侧显示当前由谁办理以及已发生的处理记录。', [
    note('summary', '事项名、岗位和发起人指向谁？', '事项名与来源单号识别整件流转，当前岗位与办理人说明现在轮到谁，发起人表示最初由谁发起。', '“我参与的”不等于“待我办理”；发起人与当前办理人不互相替代。', '先定位事项与当前去向，发起信息退居辅助位置，避免把历史参与者当作下一位办理人。'),
    note('flow', '这些节点为什么不能当作完整订单流水线？', '「同单关联」按图标标题分区查阅任务进度、流转步骤、发起信息、异常跟踪、全部节点处理记录和相关工作。独立事项提示无关联单据流程。相关工作的数量注明当前账号可见。', '切换任务后读取当前明细。读取失败或进度变化时在提示旁重新读取。未关联和无查看权限各有说明。', '财务放行结束后，业务仍可能有发货待办。展开详情时保留本任务、已选单据和当前分类。'),
    note('history', '处理记录为什么另放一组？', '任务处理记录与单据状态记录分区计数。电脑追溯默认最近在前，也可以按办理先后查看已加载的记录。图标区分催办、受阻、恢复和处理结果，普通更新用小圆点。', '记录来自已保存的事件。办理人、时间和意见直接可见，点「详情」查看精确时间、任务状态与版本。', '切到「含关联任务」后，逐条核对「本任务」和「关联任务」标签及关联任务名。标题统计记录条数，时间轴只表示先后。'),
    note('footer', '从哪个环节办理？', '电脑从右栏核对同单事项和资料，底部仅保留可办环节的操作。手机在底栏选择任务。返回后继续核对刚才的记录。', '选择待处理流程，分别核对可办理、仅查看和仅摘要。只读流程时不能打开其中未授权的任务。', '并行环节分开授权，进入任务前可核对办理人。返回后保留原查询和选中项。'),
  ], ['components/workflow/WorkflowTrackingDrawer.jsx', 'components/workflow/WorkflowTrackingPanel.jsx', 'components/workflow/WorkflowTaskHandlingChain.jsx', 'components/workflow/WorkflowBusinessChain.jsx', 'components/workflow/WorkflowTaskEventTrail.jsx']),
  topic('work-exceptions', '异常为什么单独强调', '先说明卡点与责任，再看已有处理和解除条件。', [
    note('reason', '醒目的那句话说明什么？', '异常名称识别事项，原因直接说明卡在哪里、影响什么，以及还缺哪些资料或支持。', '受阻、超时与其他风险分别表达；不能仅凭任务名猜测原因。', '把阻碍继续办理的信息放在前面，使用者无需翻历史才能知道为什么不能推进。'),
    note('owner', '责任与来源为什么紧跟原因？', '来源定位需要核对的业务，当前责任岗位和办理人说明应该由谁继续处理。', '责任取当前任务与异常记录；历史办理人不自动成为当前责任人。', '原因后面接对象和责任，能直接形成“什么问题、找谁处理”的阅读顺序。'),
    note('recovery', '解除条件与处理历史为什么都保留？', '历史说明已经采取的措施，解除条件说明还需满足什么，以及当前允许的动作。', '只有有权限且条件满足时才可解除；异常解除不等于任务、实际出货或库存入账已完成。', '把过去的处理与下一步分开，避免把一句“已回复”误认为异常已经结束。'),
  ], ['components/workflow/WorkflowExceptionPanel.jsx', 'mobile/pages/MobileRoleTasksPage.jsx']),
  topic('work-results', '怎样读懂办理结果', '先确认结果可信，再核对同一任务、本次影响和下一步。', [
    note('result', '为什么要区分三种回执？', '“已确认”表示取得明确结果；“未完成”保留输入供修正；“结果待确认”表示暂时不知道是否已经处理成功。', '结果待确认先重读或核对，不能画成成功，也不能直接重复提交。', '把结果性质放在首位，使用者先知道该继续、修正还是等待核对。'),
    note('effect', '任务已完成，为什么还要写影响范围？', '同一任务的本次动作、办理人和处理时间用于核对；影响范围说明改变了协同任务还是正式业务记录。', '任务完成、审批通过、异常解除分别按真实回执解释，不自动表示已出货、入库或收付款。', '先确认“这是谁的哪次结果”，再明确结果边界，防止成功提示被理解成整件业务都结束。'),
    note('next', '返回和继续查看为什么放在最后？', '根据当前结果提供返回原列表、查看任务、修正或核对结果的适用入口。', '返回保留原查询和定位；另一任务的结果与草稿不能带进当前任务。', '读完结果再决定下一步，避免重复放多个同等显眼的按钮，让恢复路径更明确。'),
  ], ['mobile/components/MobileTaskReceiptScreen.jsx', 'components/workflow/WorkflowTaskActionDrawer.jsx']),
  topic('work-overview', '业务汇总、日历与数量', '电脑工作中心按权限独立显示任务管理、交付进度和业务汇总。业务汇总可查销售订单汇总、材料核对、收付款汇总与经营统计。手机汇总前三类均可原位展开。订单按权限查单价、币种和附件，收付款按期间、币种和方向核对入账流水。', [
    note('mobile-risk', '风险清单在哪里？', '任务管理可以切到风险范围，超时是风险的一部分。手机从待办进入风险。', '跨岗监督按授权范围独立查询，查看权限不授予办理权限。', '交付进度按单据提示逾期和受阻。普通受阻直接展示原因，紧急事项优先强调。'),
    note('counts', '几个数量为什么不能直接相加？', '待我处理、审批、受阻或超时表示不同范围，同一任务可能落入多个范围。', '数量跟随账号、权限和当前查询；任务数不等于订单数、产品数或数量。', '用少量入口找需要先处理的事项；完整队列在任务管理，流程追溯与异常跟踪也在任务管理，避免维护两套任务。'),
    note('calendar', '日历里的日期是哪一种？', '日历按任务截止日期组织，选定日期后查看当天可见任务。订单交期在进度页另读。', '左右箭头翻月，点年月标题选年后仍看同一个月。没有截止日期的任务可从列表查询。', '选年时保留月份，便于直接查往年同月。「今天」可以随时回到当天。'),
  ], ['pages/WorkbenchPage.jsx', 'components/workbench/WorkbenchSummaries.jsx', 'mobile/components/MobileWorkbenchSummary.jsx', 'utils/workCenterPagination.mjs', 'components/workflow/WorkflowDashboardViews.jsx', 'components/workflow/WorkflowTaskCalendar.jsx']),
  topic('mobile-entry', '我的、岗位与换端', '账号、当前岗位、显示设置和工作入口各自承担不同职责。', [
    note('account', '姓名与岗位为什么放在一起？', '资料显示所属岗位和账号最近登录时间。超级管理员可另选任务查看范围，底栏数字跟随所选范围。', '切换范围不改变账号岗位或办理权限。', '先确认本人身份，再核对正在查看的任务范围。'),
    note('entry', '哪些操作直接可见？', '任务查看范围从底部单选，下拉顶部横线可保留原范围并返回。登录手机号、修改密码、登录设备、显示设置、规则与关于系统可直接打开。', '退出其他登录会保留本次登录。换端和退出均需确认。关于系统可复制版本信息。', '手机号脱敏，设备列表按有效登录计数。版本异常或外观未保存时，入口直接提示。'),
  ], ['mobile/components/MobileMinePanel.jsx', 'mobile/components/MobileSubPage.jsx'], ['mobile']),
])

const product = { kind: 'product', name: '示例毛绒狐狸', code: 'DEMO-CP-001', order_no: 'DEMO-XD-001' }
const products = [product, { kind: 'product', name: '示例星星挂兔', code: 'DEMO-CP-002' }, { kind: 'product', name: '示例草莓小熊', code: 'DEMO-CP-003' }]
const material = { kind: 'material', name: '示例黑色塑料眼', code: 'DEMO-WL-001', supplier_item_no: 'EY-08' }
export const DESIGN_TASK_NOW = Date.parse('2026-10-21T09:00:00+08:00')
const designTask = (entry) => ({ owner_role_key: 'sales', task_status_key: WorkflowTaskStatus.READY, created_at: DESIGN_TASK_NOW / 1000, group: 'common', ...entry })
const context = (sourceNo, items) => ({ available: true, source_no: sourceNo, items })
export const DESIGN_TASK_GROUPS = Object.freeze([{ value: 'common', label: '常规条目' }, { value: 'missing', label: '异常与缺值' }])
export const DESIGN_TASKS = Object.freeze([
  designTask({ id: 'product', task_name: '准备并办理发货', source_type: 'shipment', source_no: 'DEMO-CK-001', assignee_id: 31, discovery: { assignee_name: '示例业务员' }, due_at: Date.parse('2026-10-24T17:00:00+08:00') / 1000, display_context: context('DEMO-CK-001', [product]) }),
  designTask({ id: 'multi', task_name: '核对多款产品发货资料', source_type: 'shipment', source_no: 'DEMO-CK-003', display_context: context('DEMO-CK-003', products) }),
  designTask({ id: 'material', task_name: '核对辅料到货差异', source_type: 'purchase_order', source_no: 'DEMO-CG-008', owner_role_key: 'warehouse', display_context: { ...context('DEMO-CG-008', [material]), source_line_count: 1 } }),
  designTask({ id: 'mixed', task_name: '核对包装齐套资料', source_type: 'production_order', source_no: 'DEMO-SC-021', owner_role_key: 'pmc', display_context: context('DEMO-SC-021', [product, { ...material, name: '示例配套礼盒', code: 'DEMO-WL-002', supplier_item_no: 'BOX-08' }]) }),
  designTask({ id: 'task', task_name: '核对收款说明', source_type: 'finance_payment', source_no: 'DEMO-SK-002', owner_role_key: 'finance', display_context: context('DEMO-SK-002', []) }),
  designTask({ id: 'blocked', group: 'missing', task_name: '确认颜色', task_status_key: WorkflowTaskStatus.BLOCKED, due_at: Date.parse('2026-10-16T22:39:00+08:00') / 1000, display_context: context('', [{ kind: 'product', name: '示例星星挂兔', code: '' }]), reason: '客户尚未确认产品颜色。' }),
  designTask({ id: 'customer', group: 'missing', task_name: '补齐客户资料', source_type: 'sales_order', source_no: 'DEMO-XD-004', assignee_id: 31, discovery: { assignee_name: '' }, display_context: context('DEMO-XD-004', [{ kind: 'product', name: '', code: '' }]) }),
  designTask({ id: 'long', group: 'missing', task_name: '核对联名周年限定礼盒的包装与交付资料', source_type: 'sales_order', source_no: 'DEMO-XD-2026-OVERSEAS-031', display_context: context('DEMO-XD-2026-OVERSEAS-031', [{ kind: 'product', name: '森林系列刺绣公仔与可拆卸背包配件套装', code: 'DEMO-CP-2026-OVERSEAS', order_no: 'DEMO-XD-2026-OVERSEAS-031' }, ...products]) }),
  designTask({ id: 'unavailable', group: 'missing', task_name: '决定质量异常处理方案', source_type: 'production_wip_batch', source_no: 'DEMO-WIP-OLD', display_context: { available: false, source_no: 'DEMO-WIP-OLD', items: [product] } }),
  designTask({ id: 'ended-undated', group: 'missing', task_name: '核对收款说明', task_status_key: WorkflowTaskStatus.DONE, source_type: 'finance_payment', display_context: context('DEMO-SK-003', []) }),
  designTask({ id: 'invalid-date', group: 'missing', task_name: '核对交付时间', due_at: 'invalid', display_context: context('', []) }),
])
export function designTaskPresentation(task) {
  const identity = getWorkflowTaskIdentityPresentation(task)
  const first = identity.available ? identity.first : null
  const assignee = getWorkflowTaskAssigneeLabel(task)
  return {
    title: getWorkflowTaskDisplayName(task),
    productName: first ? first.name || `${first.kind === 'material' ? '物料' : '产品'}名称未填写` : '',
    count: first ? identity.compactCountLabel : '',
    reference: first ? getWorkflowTaskIdentityCode(first) : '',
    order: first?.orderNo && first.orderNo !== identity.sourceNo ? first.orderNo : '',
    available: identity.available,
    hasProduct: Boolean(first),
    source: formatWorkflowTaskSource(task),
    responsibility: `${getRoleDisplayName(task.owner_role_key, '岗位待确认')} · ${assignee}`,
  }
}
export const DESIGN_PROGRESS = Object.freeze([
  { key: 'orders', title: '示例毛绒狐狸', code: 'DEMO-XD-001', remaining_quantity: '280', view: 'orders', delivery_known: true, ordered_quantity: '1000', shipped_quantity: '720', unit: '只' },
  { key: 'production', title: '示例星星挂兔', code: 'DEMO-SC-002', current_operation: '车缝', status: 'IN_PROGRESS', view: 'production', ordered_quantity: '1000', completed_quantity: '800', unit: '只' },
  { key: 'mixed-known', title: '多单位订单', code: 'DEMO-XD-004', view: 'orders', delivery_known: true, ordered_quantity: null, shipped_quantity: null, product_count: 3, delivered_line_count: 2 },
  { key: 'mixed', title: '多单位订单', code: 'DEMO-XD-003', view: 'orders', delivery_known: true, ordered_quantity: null, shipped_quantity: null },
  { key: 'missing', title: '', code: '', view: 'orders', delivery_known: false, ordered_quantity: null, shipped_quantity: null, customer: '', sales_owner: '', due_date: '', product_count: 0 },
].map((entry) => Object.freeze({ product_id: 0, product_count: entry.key === 'mixed' ? 3 : 1, status: 'active', active: true, customer: '示例客户', due_date: entry.key === 'mixed' ? '' : '2026-10-24', open_tasks: 0, sales_owner: '示例业务员', ...entry, product: entry.title, order_no: entry.code, delivery: progressDelivery(entry) })))
export const DESIGN_PROGRESS_MATERIALS = {
  row: { order_no: 'DEMO-SC-01', view: 'production', material_total: 2, material_pending: 1 },
  access: { production: true },
  sections: {
    materials: [
      { id: 1, label: '替代绒布', number: 'ML-01', material_replaced: true, quantity: '0.6', original_quantity: '0.8', issued_quantity: '0', unit: '码', status: 'PENDING' },
      { id: 2, label: '填充棉', number: 'ML-02', material_replaced: false, quantity: '1.56', original_quantity: '1.56', issued_quantity: '1.56', unit: '千克', status: 'ISSUED' },
    ],
  },
  has_more: { materials: false },
}

const mobileProgressPoints = [
  note('identity', '卡片上方标识哪一笔业务？', '手机顶部用图片、产品、状态、客户和单号定位单据。下方左栏看交期或计划结束日期，右栏核对数量。', '手机详情顶栏显示单号和状态，页签紧接顶栏。点「资料」查看产品图、客户和日期。生产总览在生产阶段显示当前工序和并行数。未排交期与交期待核对分开提示。', '先定位单据，再看日期和进度，减少窄屏来回核对。'),
  note('quantity', '720 / 1000 与 800 / 1000 分别是什么？', '订单交付读作已出货 / 订购，生产执行读作有效完工 / 计划。数量必须连同单位阅读。', '多单位看已交齐的明细条数或逐款核对，不把不同单位相加。数量缺失或来源待核对时不显示数量百分比。', '把分子分母放在同一行，避免将生产完工误认成已经出货。'),
  note('materials', '手机怎样核对领料？', '打开生产中的领料分类，按行对照计划、已领和单位。', '未领齐时可筛选，窄栏将编码和单位放在料名旁。', '同一料号的不同需求分别核对，未领齐不表示库存短缺。'),
  note('details', '待办为什么单列在下方？', '点卡片主体看进度总览，在下方核对待办和责任。', '一项待办可直达，多项在本单详情的任务清单选择。暂无可见待办不能证明订单已交齐。', '任务数与实际完成量分别展示，避免在查看进度时误入任务。'),
]

export function getWorkCenterDesignTopic(key, mobile = false) {
  const entry = WORK_CENTER_DESIGN_TOPICS.find((item) => item.key === key) || WORK_CENTER_DESIGN_TOPICS[0]
  return mobile && key === 'work-progress' ? { ...entry, points: mobileProgressPoints } : entry
}
export function getWorkCenterDesignHref(key = 'task-cards', device = 'desktop') {
  const params = new URLSearchParams({ view: 'specification', topic: getWorkCenterDesignTopic(key).key })
  if (device === 'mobile') params.set('page', 'mobile-tasks')
  return `/__dev/ui-design?${params}`
}

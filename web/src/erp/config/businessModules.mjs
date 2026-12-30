import { WorkflowTaskDiscoveryCatalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'

const documentTypeBySource = new Map(
  WorkflowTaskDiscoveryCatalog.documents.flatMap((document) =>
    document.sources.map((source) => [source, document])
  )
)

export const ORDER_TITLES = Object.freeze({
  sales_order: `${documentTypeBySource.get('sales_order').label}（SO）`,
  purchase_order: `${documentTypeBySource.get('purchase_order').label}（PO）`,
  production_order: `${documentTypeBySource.get('production_order').label}（MO）`,
})
export const BOM_VERSION_LABEL = `${documentTypeBySource.get('bom_header').label}版本`

const businessSectionMeta = Object.freeze([
  { key: 'master', title: '基础资料' },
  { key: 'sales', title: '销售管理' },
  { key: 'engineering', title: '产品工程' },
  { key: 'purchase', title: '采购管理' },
  { key: 'outsourcing', title: '委外管理' },
  { key: 'production', title: '生产管理' },
  { key: 'warehouse', title: '仓储管理' },
  { key: 'quality', title: '质检管理' },
  { key: 'shipment', title: '出货管理' },
  { key: 'finance', title: '财务管理' },
])

const businessSectionTitleMap = new Map(
  businessSectionMeta.map((section) => [section.key, section.title])
)

export const businessModuleDefinitions = Object.freeze([
  {
    key: 'customers',
    sectionKey: 'master',
    title: '客户档案',
    path: '/erp/master/partners/customers',
    shortLabel: '客户',
    pageKind: 'formal',
    description: '客户档案用于维护客户交易主体；联系人请在客户详情中维护。',
    primaryEntity: 'customers',
    boundary:
      '客户档案只维护交易主体资料；销售订单、出货、应收和收款需到对应页面处理。',
  },
  {
    key: 'suppliers',
    sectionKey: 'master',
    title: '供应商与加工厂',
    path: '/erp/master/partners/suppliers',
    shortLabel: '供应商',
    pageKind: 'formal',
    description:
      '在同一入口维护供应商与加工厂交易主体；类型、联系人和可加工工序在档案中统一维护。',
    primaryEntity: 'suppliers',
    boundary:
      '供应商和加工厂档案只维护交易主体资料；采购、委外和应付需到对应页面处理。',
  },
  {
    key: 'products',
    sectionKey: 'master',
    title: '产品档案',
    path: '/erp/master/products',
    shortLabel: '产品',
    pageKind: 'formal',
    description:
      '维护产品规格（SKU）、颜色、尺码、条码、客户规格编号和包装版本。',
    primaryEntity: 'product_skus',
    factSource: 'product_skus',
    boundary:
      '产品档案只维护产品和规格资料；库存、物料清单、订单、生产和出货需到对应页面处理。',
    sourceRefs: ['products', 'product_skus'],
    currentScope: [
      '规格编号（SKU）、条码、客户规格编号、颜色、色号、尺码、包装版本',
      'SKU 归属产品和可选默认单位',
      'SKU 状态启停',
    ],
  },
  {
    key: 'materials',
    sectionKey: 'master',
    title: '材料档案',
    path: '/erp/master/materials',
    shortLabel: '材料',
    pageKind: 'formal',
    description:
      '维护材料基础资料；采购、库存、质检和物料清单用量请到对应页面处理。',
    primaryEntity: 'materials',
    factSource: 'materials',
    boundary:
      '材料档案只维护材料资料；采购订单、库存余额、来料质检和物料清单用量需到对应页面处理。',
    sourceRefs: ['materials', 'units'],
    currentScope: [
      '材料编号、名称、分类、规格、颜色',
      '默认单位和启停状态',
      '采购、库存、质检和物料清单使用这里的材料资料',
    ],
  },
  {
    key: 'sales-orders',
    sectionKey: 'sales',
    title: documentTypeBySource.get('sales_order').label,
    path: '/erp/sales/project-orders/sales-orders',
    shortLabel: '销售订单',
    pageKind: 'formal',
    description:
      '销售订单记录客户订单承诺；出货、库存和财务处理请到对应页面完成。',
    primaryEntity: 'sales_orders',
    boundary: '销售订单不会自动生成出货单、库存变动、应收、发票或收付款记录。',
  },
  {
    key: 'material-bom',
    sectionKey: 'engineering',
    title: documentTypeBySource.get('bom_header').label,
    path: '/erp/purchase/material-bom',
    shortLabel: documentTypeBySource.get('bom_header').label,
    pageKind: 'formal',
    description: '物料清单（BOM）用于维护产品结构、材料用量、损耗和版本状态。',
    primaryEntity: 'bom_headers / bom_items',
    factSource: 'bom_headers, bom_items, materials',
    boundary:
      '维护物料清单不会直接生成采购需求、采购入库或库存数量；同一产品只能保留一个当前生效版本。',
    sourceRefs: ['bom_headers', 'bom_items', 'materials', 'products'],
    currentScope: [
      '产品结构版本',
      '材料用量和损耗率',
      '物料清单状态和生效规则',
    ],
  },
  {
    key: 'processes',
    sectionKey: 'engineering',
    title: '加工环节',
    path: '/erp/engineering/processes',
    shortLabel: '环节',
    pageKind: 'formal',
    description:
      '加工环节维护委外合同与标准生产路线可引用的工序。',
    primaryEntity: 'processes',
    factSource: 'processes',
    boundary:
      '加工环节用于委外合同和标准生产路线引用。',
    sourceRefs: ['processes', 'bom_headers', 'outsourcing orders（后续评审）'],
    currentScope: [
      '环节编号和名称',
      '环节类别文本',
      '委外 / 内制适用标记',
      '启停状态',
    ],
  },
  {
    key: 'accessories-purchase',
    sectionKey: 'purchase',
    title: documentTypeBySource.get('purchase_order').label,
    path: '/erp/purchase/accessories',
    shortLabel: '采购',
    pageKind: 'formal',
    description:
      '采购订单维护供应商采购承诺和采购明细；入库、批次和财务处理请到对应页面完成。',
    primaryEntity: 'purchase_orders / purchase_order_items',
    factSource: 'purchase_orders, purchase_order_items',
    boundary: '采购订单不会自动生成采购收货、入库、退货或应付记录。',
    sourceRefs: [
      'purchase_orders',
      'purchase_order_items',
      'suppliers',
      'materials',
      'purchase_receipts',
      'purchase_returns',
    ],
    currentScope: [
      '采购订单和供应商信息',
      '采购订单明细、材料、数量、单价和预计到货日期',
      '已批准单补齐缺价与交期，已关闭单只补缺价',
      '提交、审核、关闭、取消等状态操作',
      '采购入库行可选关联采购订单行做追溯',
    ],
  },
  {
    key: 'inventory',
    sectionKey: 'warehouse',
    title: '库存查询',
    path: '/erp/warehouse/inventory',
    shortLabel: '库存',
    pageKind: 'formal',
    description:
      '库存台账统一查看库存余额、已预留、可用量、批次和变动记录；库存数量以已确认的入库、出库和调整记录为准。',
    primaryEntity:
      'inventory_operations / inventory_balances / inventory_txns / inventory_lots',
    factSource:
      'inventory_operations, inventory_operation_items, inventory_txns, inventory_balances, inventory_lots, stock_reservations',
    boundary:
      '入库、生产、委外、出货和预留必须通过对应来源单据或业务记录办理；本页只额外提供盘点、仓间调拨和有权限的人工调整，过账后才改变库存。',
    sourceRefs: [
      'inventory_txns',
      'inventory_balances',
      'inventory_lots',
      'inventory_operations',
      'inventory_operation_items',
      'stock_reservations',
    ],
    currentScope: [
      '库存余额',
      '已预留 / 可用量只读',
      '库存批次',
      '库存变动记录',
      '按来源单据和业务记录追溯',
      '盘点差异、仓间调拨和受控人工调整',
      '调整草稿过账、取消和并发版本校验',
    ],
  },
  {
    key: 'inbound',
    sectionKey: 'warehouse',
    title: '入库办理',
    path: '/erp/warehouse/inbound',
    shortLabel: '入库',
    pageKind: 'formal',
    description:
      '集中办理采购收货、成品入库、委外回货与工序回货；成品先质检、后收仓，再查货包装，工序回货只登记实点并交品质。',
    primaryEntity: 'purchase_receipts / production_facts / outsourcing_facts / production_wip_batches',
    factSource: 'purchase_receipts, purchase_receipt_items, production_facts, production_wip_batches, production_packaging_confirmations, inventory_txns',
    boundary: '任务完成不等于采购入库；合格行可分次确认，部分入库须逐行核对库存流水；每行入库或拒收处置完成后才能生成应付。',
    sourceRefs: [
      'purchase_orders',
      'purchase_order_items',
      'purchase_receipts',
      'purchase_returns',
      'production_facts',
      'production_wip_batches',
      'production_packaging_confirmations',
      'inventory_lots',
      'inventory_txns',
    ],
    currentScope: [
      '仓库从已审核采购订单登记到货',
      '待收货',
      '待质检',
      '已入库',
      '退货 / 调整追溯',
      '工序回货点数后交品质',
      '成品实收核对与入库确认',
      '按确切收仓记录查货包装',
    ],
  },
  {
    key: 'quality-inspections',
    sectionKey: 'quality',
    title: documentTypeBySource.get('quality_inspection').label,
    path: '/erp/production/quality-inspections',
    shortLabel: '质检',
    pageKind: 'formal',
    description:
      '质量检验汇总办理采购来料、委外回货、生产工序和出货前成品的检验判定；各类质检均从对应来源记录或在制批次发起，办理状态变化不会代替实际检验。',
    primaryEntity: 'quality_inspections',
    factSource: 'quality_inspections, inventory_lots',
    boundary:
      '每张质检单只表达一次通用判定，不能代表裁片、皮套、抽检或客户验货全部完成；估算不良比例不会自动换算退货数量；首次到货检验不合格只阻止对应行入库，同单合格行可先确认；未入库行可按来源办理退厂或补换，已入库行的不合格才走采购退货。质检状态变化不会自行增减库存总量。',
    sourceRefs: [
      'quality_inspections',
      'inventory_lots',
      'purchase_receipts',
      'outsourcing_facts',
      'production_wip_batches',
      'shipments',
    ],
    currentScope: [
      '采购来料检验',
      '委外回货检验',
      '生产 WIP 分段质检',
      '客户出货验货',
      '质检判定',
      '来源单据级估算不良比例（档位 / 自定义）',
      '批次冻结 / 可用 / 不合格状态',
    ],
  },

  {
    key: 'processing-contracts',
    sectionKey: 'outsourcing',
    title: documentTypeBySource.get('outsourcing_order').label,
    path: '/erp/purchase/processing-contracts',
    shortLabel: '委外',
    pageKind: 'formal',
    description:
      '委外订单维护加工合同、工序明细、加工厂承诺和打印内容；按明细办理材料发出、普通回货或关联生产工序。',
    primaryEntity: 'outsourcing_orders / outsourcing_order_items',
    factSource:
      'outsourcing_orders, outsourcing_order_items, outsourcing_facts, quality_inspections, finance_facts',
    boundary:
      '确认合同只表示加工约定成立；普通发料和回货须过账，工序回货从关联批次办理，全部验收后生成合同应付草稿，再到应付管理确认。',
    sourceRefs: [
      'outsourcing_orders',
      'outsourcing_order_items',
      'processes',
      'suppliers',
      'products',
      'outsourcing_facts',
      'quality_inspections',
      'finance_facts',
    ],
    currentScope: [
      '加工合同',
      '工序明细',
      '草稿 / 提交 / 确认 / 关闭 / 取消状态',
      '加工合同打印内容',
      '导出筛选结果 / 列设置 / 任务协作',
      '选择计量单位',
      '从已确认合同行生成委外发料 / 回货草稿',
      '从已过账回货发起质检 / 合格后生成应付',
    ],
  },
  {
    key: 'production-orders',
    sectionKey: 'production',
    title: documentTypeBySource.get('production_order').label,
    path: '/erp/production/orders',
    shortLabel: '生产订单',
    pageKind: 'formal',
    description:
      '生产订单维护生产计划与固定工序路线。发布后可查看物料齐套结果，按需调整未开工的计划，并安排裁片、车缝、手工及后续收仓与包装。',
    primaryEntity: 'production_orders / production_order_items',
    factSource:
      'production_orders, production_order_items, production_order_material_requirements, production_order_operations, production_wip_batches, production_wip_outsourcing_allocations, outsourcing_orders, outsourcing_order_items, production_packaging_confirmations, quality_inspections, production_facts',
    boundary:
      '计划、物料齐套和工序状态用于安排生产。领料、余料退仓与成品入库均在生产记录确认过账后变动库存。',
    sourceRefs: [
      'production_orders',
      'production_order_items',
      'products',
      'product_skus',
      'units',
      'sales_order_items',
      'bom_headers',
      'production_order_material_requirements',
      'production_order_operations',
      'production_wip_batches',
      'production_wip_outsourcing_allocations',
      'outsourcing_orders',
      'outsourcing_order_items',
      'production_packaging_confirmations',
      'quality_inspections',
      'production_facts',
    ],
    currentScope: [
      '生产计划草稿与明细',
      '发布、关闭和取消等状态操作',
      '发布时原子向计划人员（PMC）发送排产确认待办',
      '销售来源与当前生效 BOM 可读选择',
      '通过物料齐套查看需领量、可领库存和缺口',
      '按权限调整未开工明细的计划数量或材料',
      '固定路线：布料加工 → 车缝 → 手工 → 包装',
      '按在制批次办理拆分、内外发安排与车间移交',
      '布料整单外发与车缝 / 手工逐工序独立决策',
      '裁片、皮套、成品分段质检与包材确认',
      '从有效物料需求生成领料草稿',
      '从已发布订单行生成完工入库草稿',
    ],
  },
  {
    key: 'production-scheduling',
    sectionKey: 'production',
    title: '排产确认',
    path: '/erp/production/scheduling',
    shortLabel: '排程',
    sidebarVisible: false,
    sidebarParentPath: '/erp/production/orders',
    pageKind: 'formal',
    description:
      '排产确认处理生产订单发布时交给计划人员（PMC）的待办；完成排产任务不会代写领料、完工或库存记录。',
    primaryEntity: 'workflow_tasks',
    factSource: 'production_orders -> workflow_tasks',
    boundary:
      '排产确认只管理已有计划待办；当前不提供通用新建任务，完工、领料和成品入库需到对应页面登记。',
    sourceRefs: ['production_orders', 'workflow_tasks'],
    currentScope: [
      '生产订单发布生成的排程任务',
      '负责岗位',
      '到期跟进',
      '完成 / 阻塞 / 催办',
      '返回来源生产订单',
    ],
  },
  {
    key: 'production-progress',
    sectionKey: 'production',
    title: documentTypeBySource.get('production_fact').label,
    path: '/erp/production/progress',
    shortLabel: '记录',
    pageKind: 'formal',
    description:
      '生产记录用于办理领料、返工、成品入库和余料退仓。手工全行完成后，仓库可按原领料登记实退量并确认归还原批次。',
    primaryEntity: 'production_facts',
    factSource: 'production_facts, inventory_txns',
    boundary:
      '生产记录保留实际数量、来源和批次。仓库确认成品或余料入库后更新对应库存，已入库纠错走冲正。',
    sourceRefs: [
      'production_orders',
      'production_order_items',
      'production_facts',
      'inventory_txns',
      'workflow_tasks',
    ],
    currentScope: [
      '从已发布生产订单生成领料草稿 / 待入库成品收仓草稿',
      '生产发料',
      '按原领料登记余料退仓并确认原批次入库',
      '仓库核对并确认成品入库',
      '返工',
      '返工记录过账时原子生成生产异常待办',
      '仓库确认入库后更新成品库存，撤销后生成冲正记录',
    ],
  },
  {
    key: 'production-exceptions',
    sectionKey: 'production',
    title: '异常处理',
    path: '/erp/production/exceptions',
    shortLabel: '异常',
    sidebarVisible: false,
    sidebarParentPath: '/erp/production/progress',
    pageKind: 'formal',
    description:
      '异常处理用于办理原厂返工、换厂返工、补料重做、报废、在制让步和超领申请；业务提交方案，审批只记录决定，按是否已入库交生产或仓库显式执行或撤回，超领额度由正式领料消费。',
    primaryEntity:
      'production_exception_decisions / production_wip_events / workflow_tasks',
    factSource:
      'production_exception_decisions, production_wip_events, inventory_txns, workflow_tasks, process_instances',
    boundary:
      '审批任务完成只表达审批结论，不自动写生产或库存事实；必须在精确异常来源上执行。已执行异常不可改删，只能以独立冲正记录恢复。',
    sourceRefs: [
      'production_facts',
      'production_exception_decisions',
      'production_wip_events',
      'process_instances',
      'workflow_tasks',
      'workflow_task_events',
      'workflow_business_states',
    ],
    currentScope: [
      '报废、在制让步和超领处置申请',
      '提交审批、通过、退回、阻塞和恢复',
      '执行、冲正与来源记录核对',
      '处置申请生成正式审批任务，审批结果与执行结果核对',
    ],
  },
  {
    key: 'shipments',
    sectionKey: 'shipment',
    title: documentTypeBySource.get('shipment').label,
    path: '/erp/warehouse/shipments',
    shortLabel: '出货',
    pageKind: 'formal',
    description:
      '出货单维护出货信息和明细；确认出货后更新库存，取消已出货会保留原记录并恢复相应库存。',
    primaryEntity: 'shipments / shipment_items',
    factSource: 'shipments, shipment_items, inventory_txns',
    boundary:
      '出货放行只表示可以发货；只有出货单确认发货后，才记录实际出货和库存出库。',
    sourceRefs: [
      'sales_orders',
      'sales_order_items',
      'shipments',
      'shipment_items',
      'inventory_txns',
      'finance_facts',
    ],
    currentScope: [
      '出货单列表和明细维护',
      '新建出货单并填写商品明细，可关联销售订单',
      '确认出货和取消追溯',
      '从已出货记录生成应收 / 开票记录',
    ],
  },
  {
    key: 'production-monthly-cost',
    sectionKey: 'production',
    title: '月度成本',
    path: '/erp/production/monthly-cost',
    shortLabel: '月度成本',
    pageKind: 'formal',
    description: '按月选择生产工单，凭已核对的费用和来源试算期末在制、完工成本与计划差额。',
    primaryEntity: 'production_orders',
    factSource: 'production_orders',
    boundary: '金额由财务核对后录入。试算仅在当前页面会话保留，不改变库存、生产和财务事实。',
    sourceRefs: ['production_orders', 'production_order_items'],
    currentScope: ['生产工单选择', '按月试算归集、在制、完工成本及差额', '费用来源和缺项核对'],
  },
  {
    key: 'outbound',
    sectionKey: 'warehouse',
    title: '出库办理',
    path: '/erp/warehouse/outbound',
    shortLabel: '出库',
    pageKind: 'formal',
    description:
      '集中办理销售出货、生产领料、委外发料与库存预留，复用各来源业务的状态、权限与库存校验。',
    primaryEntity: 'shipments / production_facts / outsourcing_facts / stock_reservations',
    factSource: 'shipments, production_facts, outsourcing_facts, stock_reservations, inventory_txns',
    boundary:
      '审批放行、库存预留和释放不增减账面库存；销售出货确认后、生产领料和委外发料过账后才产生库存出库记录。',
    sourceRefs: [
      'sales_orders',
      'sales_order_items',
      'shipments',
      'shipment_items',
      'stock_reservations',
      'production_facts',
      'outsourcing_facts',
      'inventory_txns',
    ],
    currentScope: [
      '销售出货按放行、检验、包装与库存条件确认实际发货',
      '生产领料、委外发料按原业务来源确认过账',
      '按销售订单、仓库和批次核对库存预留数量、单位与状态',
      '按权限释放尚未消耗的库存预留',
    ],
  },
  {
    key: 'receivables',
    tabLabel: '应收',
    sectionKey: 'finance',
    title: '应收管理',
    path: '/erp/finance/receivables',
    shortLabel: '应收',
    pageKind: 'formal',
    description:
      '应收管理记录已出货业务产生的应收款项，可过账或取消；结清状态根据正式收款核销、红冲或冲正结果更新。',
    primaryEntity: 'finance_facts.RECEIVABLE',
    factSource: 'finance_facts',
    boundary:
      '应收只从已出货出货单生成，不由销售订单、出货放行或任务完成直接生成；当前不代表收款核销、总账或税控已交付。',
    sourceRefs: ['finance_facts', 'shipments'],
    currentScope: [
      '从已出货出货单生成应收',
      '过账',
      '读取收款核销或红冲后的结清状态',
      '取消',
    ],
  },
  {
    key: 'payables',
    tabLabel: '应付',
    sectionKey: 'finance',
    title: '应付管理',
    path: '/erp/finance/payables',
    shortLabel: '应付',
    pageKind: 'formal',
    description:
      '应付管理记录来源明确的应付款项，可过账或取消；结清状态根据正式付款核销、红冲或冲正结果更新。',
    primaryEntity: 'finance_facts.PAYABLE',
    factSource: 'finance_facts',
    boundary:
      '应付来自符合条件的采购入库、普通委外回货或工序委外合同。付款审批、实际付款和核销另行办理。总账和费用报销在当前范围外。',
    sourceRefs: ['finance_facts', 'purchase_receipts', 'outsourcing_facts', 'outsourcing_orders'],
    currentScope: [
      '从逐行办结且有实际入库的收货单生成应付',
      '从已过账且合格或让步接收的普通委外回货生成应付',
      '从全部有效工序已验收的委外合同生成应付',
      '过账',
      '读取付款核销或红冲后的结清状态',
      '取消',
    ],
  },
  {
    key: 'finance-payments',
    tabLabel: '收付款',
    sectionKey: 'finance',
    title: documentTypeBySource.get('finance_payment').label,
    path: '/erp/finance/payments',
    shortLabel: '收付款',
    pageKind: 'formal',
    description:
      '登记真实收款或付款，并按同一往来方和币种对多张应收或应付进行核销。',
    primaryEntity:
      'finance_payments / finance_allocations / finance_credit_notes',
    factSource:
      'finance_payments, finance_allocations, finance_credit_notes, finance_facts',
    boundary:
      '收付款过账才形成核销；冲销和红冲保留原记录及反向审计，不提供物理删除，也不替代总账凭证、税控或银行对账。',
    sourceRefs: [
      'finance_facts',
      'finance_payments',
      'finance_allocations',
      'finance_credit_notes',
    ],
    currentScope: [
      '真实收款和付款登记',
      '同一往来方和币种的多单核销',
      '已过账收付款冲销',
      '应收 / 应付红冲及红冲撤销',
    ],
  },
  {
    key: 'reconciliation',
    tabLabel: '对账',
    sectionKey: 'finance',
    title: '对账管理',
    path: '/erp/finance/reconciliation',
    shortLabel: '对账',
    pageKind: 'formal',
    description:
      '对账管理记录单笔业务核对结果；核对草稿只能从已过账应收、应付或发票生成。',
    primaryEntity: 'finance_facts.RECONCILIATION',
    factSource: 'finance_facts',
    boundary:
      '对账记录不会自动生成付款、应收、应付、发票、总账或会计凭证；差异需按实际业务继续处理。',
    sourceRefs: ['finance_facts'],
    currentScope: [
      '从已过账应收 / 应付 / 发票生成单笔核对',
      '过账',
      '完成核对',
      '取消',
    ],
  },
  {
    key: 'invoices',
    tabLabel: '发票',
    sectionKey: 'finance',
    title: '发票管理',
    path: '/erp/finance/invoices',
    shortLabel: '发票',
    pageKind: 'formal',
    description:
      '发票管理记录已出货业务的开票情况；系统中的发票记录不等于税控开票已经完成。',
    primaryEntity: 'finance_facts.INVOICE',
    factSource: 'finance_facts',
    boundary:
      '发票记录只从已出货出货单生成，不提供结清操作，也不替代税控、发票查验、纳税申报、附件归档或会计凭证。',
    sourceRefs: ['finance_facts', 'shipments'],
    currentScope: ['从已出货出货单生成发票记录', '过账', '取消'],
  },
  {
    key: 'finance-month-end-check',
    sectionKey: 'finance',
    title: '月末检查',
    path: '/erp/finance/month-end-check',
    shortLabel: '月末检查',
    pageKind: 'formal',
    description: '按月核对往来、流水、账款来源、三单与工单成本，独立复核后登记外部交接。',
    primaryEntity: '月末检查清单',
    boundary: '经办与复核分开，试算另查全月工单覆盖。凭证、关账、折旧和申报由现有系统办理。',
    currentScope: ['往来核对与出纳交接记录', '查阅来源、退回待核与复核', '按所选月份读取成本试算状态'],
  },
].map((moduleItem) => Object.freeze({ ...moduleItem, label: moduleItem.title })))

const businessModuleMap = new Map(
  businessModuleDefinitions.map((moduleItem) => [
    moduleItem.key,
    {
      ...moduleItem,
      sectionTitle: businessSectionTitleMap.get(moduleItem.sectionKey) || '',
    },
  ])
)

export function getBusinessModule(moduleKey) {
  return businessModuleMap.get(String(moduleKey || '').trim()) || null
}

// 单据分类描述关联对象，页面入口仍可表达汇总办理任务。
export function getBusinessDocumentTypeKey(sourceType) {
  const source = String(sourceType || '').trim()
  return documentTypeBySource.get(source)?.key || source
}

export function getBusinessDocumentTitle(sourceType, fallback = '来源待核对') {
  const source = String(sourceType || '').trim()
  return documentTypeBySource.get(source)?.label || getBusinessModule(source)?.title || fallback
}

export function getBusinessDocumentSectionKey(sourceType) {
  return documentTypeBySource.get(String(sourceType || '').trim())?.section_key || ''
}

export function businessDocumentSectionOptions(values = WorkflowTaskDiscoveryCatalog.documents.map(({ key }) => key)) {
  const available = new Set(values.map(getBusinessDocumentSectionKey))
  return businessSectionMeta
    .filter(({ key }) => available.has(key))
    .map(({ key, title }) => ({ value: key, label: title }))
}

export function businessDocumentTypeOptions(values = []) {
  return [...new Set(values.map(getBusinessDocumentTypeKey).filter((key) => key && key !== 'all'))]
    .map((value) => ({ value, label: getBusinessDocumentTitle(value) }))
    .sort((left, right) => left.label.localeCompare(right.label, 'zh-CN'))
}

const productCoreReviewBlockedPageKeys = new Set([
  'business-dashboard',
  'history-records',
  ...businessModuleDefinitions.map((moduleItem) => moduleItem.key),
])

export function isCustomerBusinessDataPageKey(pageKey = '') {
  return productCoreReviewBlockedPageKeys.has(String(pageKey || '').trim())
}

export function getBusinessNavigationSections() {
  return businessSectionMeta
    .map((section) => {
      const items = businessModuleDefinitions.filter(
        (item) => item.sectionKey === section.key
      )
      if (items.length === 0) {
        return null
      }

      return {
        key: section.key,
        title: section.title,
        items: items.map((item) => ({
          ...item,
          sectionTitle: section.title,
        })),
      }
    })
    .filter(Boolean)
}

export const businessNavigationSections = getBusinessNavigationSections()

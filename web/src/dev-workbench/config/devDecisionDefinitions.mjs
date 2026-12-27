// 只读决策说明。source 定位正式判断，表内枚举描述条件分区，不接收业务单据或执行命令。
// 每行依次为输入条件、决策结果、依据或下一步。星号表示该条件不影响本行结果。
const input = (label, ...values) => ({ label, values: values.length ? values : ['是', '否'] })
const needs = (label, decision) => ({ label, decision })
const table = (key, domain, label, flow, source, scope, inputs, output, rows) =>
  ({ key, domain, label, flow, source, scope, inputs, output, rows, policy: 'U' })

const sales = 'data/sales_order_repo.go'
const quality = 'data/quality_inspection_repo.go'
const finance = 'data/operational_fact_finance_business_source_repo.go'
const payable = 'data/purchase_payable_handoff.go'
const outsourced = 'biz/outsourcing_order.go'
const shipping = 'data/operational_fact_shipment_repo.go'
const inventory = 'data/inventory_operation_repo.go'

function approval(domain, label, flow) {
  return table(
    `${domain}.approval`,
    domain,
    label,
    flow,
    'biz/order_approval_condition.go#decideOrderApproval',
    '采用提交时冻结的审批条件。阈值为零按全部审批处理，不换算币种。免审只决定本次路由。',
    [
      input('审批方式', '全部审批', '金额门槛'), input('金额与门槛', '缺失或负数', '低于', '等于或高于'), input('币种一致'),
    ],
    '人工审批',
    [
      ['全部审批', '*', '*', '需要', '全部订单送审'],
      ['金额门槛', '缺失或负数', '*', '需要', '无法据金额免审'],
      ['金额门槛', ['低于', '等于或高于'], '否', '需要', '币种不同，不比较金额'],
      ['金额门槛', '等于或高于', '是', '需要', '达到门槛，含等额'],
      ['金额门槛', '低于', '是', '免审', '按免审分支继续'],
    ]
  )
}

// 送审决策与节点的异常处理共用同一行。办理方指下一步需要核对资料的岗位。
const submissionStops = [
  { owner: '业务', reason: '订单尚未生效', row: ['否', '*', '*', '*', '暂不送审', '等待订单生效'] },
  { owner: '系统', reason: '已有未退回的申请', row: ['是', '是', '*', '*', '不重复送审', '保留已有申请'] },
  { owner: '工程', reason: '开放行工程资料不齐', row: ['是', '否', '否', '*', '暂不送审', '补齐工程资料'] },
  { owner: '工程', reason: '用料汇总无效', row: ['是', '否', '是', '否', '暂不送审', '核对用料汇总与问题项'] },
]

export const decisionTables = [
  approval('sales', '销售订单是否需要审批', 'source.sales_order'),
  table(
    'sales.tax',
    'sales',
    '销售税务条件是否齐全',
    'source.sales_order',
    `${sales}#validateSalesOrderCommercialReadinessWithClient`,
    '只核对税务字段是否齐全。已填零税率与未填写分开判断。',
    [
      input('计税方式', '未填', '不计税', '计税'), input('税率已填'),
    ],
    '税务资料',
    [
      ['未填', '*', '缺项', '补计税方式'],
      ['不计税', '*', '齐全', '无需另填税率'],
      ['计税', '否', '缺项', '补税率'],
      ['计税', '是', '齐全', '继续核对金额'],
    ]
  ),
  table(
    'sales.freight',
    'sales',
    '运费报价是否齐全',
    'source.sales_order',
    `${sales}#validateSalesOrderCommercialReadinessWithClient`,
    '运费另计时必须有报价，报零与未填写分开判断。',
    [
      input('运费条款', '未填', '另计', '其他已定条款'), input('运费报价已填'),
    ],
    '运费资料',
    [
      ['未填', '*', '缺项', '补运费条款'],
      ['另计', '否', '缺项', '补运费报价'],
      ['另计', '是', '齐全', '已有报价'],
      ['其他已定条款', '*', '齐全', '无需另填运费报价'],
    ]
  ),
  table(
    'source.sales_order',
    'sales',
    '销售订单商业资料是否就绪',
    'source.sales_order',
    `${sales}#validateSalesOrderCommercialReadinessWithClient`,
    '只判断商业资料。汇总金额包括货款、税额和订单总额，订单生效还要核对审批与来源。',
    [
      needs('税务资料', 'sales.tax'), needs('运费资料', 'sales.freight'), input('开放行', '没有', '缺单价或金额', '价格齐全'), input('汇总金额齐全'),
    ],
    '就绪判断',
    [
      ['缺项', '*', '*', '*', '未就绪', '补齐税务及其他缺失条款'],
      ['齐全', '缺项', '*', '*', '未就绪', '补齐运费资料'],
      ['齐全', '齐全', '没有', '*', '未就绪', '至少有一条开放明细'],
      ['齐全', '齐全', '缺单价或金额', '*', '未就绪', '补齐明细价格'],
      ['齐全', '齐全', '价格齐全', '否', '未就绪', '核对汇总金额'],
      ['齐全', '齐全', '价格齐全', '是', '已就绪', '商业资料检查通过'],
    ]
  ),
  table(
    'sales.close',
    'sales',
    '销售关单是否仍有履约依赖',
    'source.sales_order',
    `${sales}#validateSalesOrderCloseDependencies`,
    '仅检查关单依赖。正常关单另核对开放行是否足量出货，短结另核对原因。',
    [
      input('有出货草稿'), input('有有效预留'), input('有关联草稿或已下达生产单'),
    ],
    '首个阻断项',
    [
      ['是', '*', '*', '出货草稿', '先处理未出货草稿'],
      ['否', '是', '*', '库存预留', '先处理预留'],
      ['否', '否', '是', '未结束生产单', '先处理关联生产单'],
      ['否', '否', '否', '无', '继续按关单方式检查'],
    ]
  ),
  table(
    'master.bom',
    'engineering',
    'BOM 版本能否申请启用',
    'master.bom',
    'biz/bom.go#ActivateBOMVersion',
    '版本已找到。产品、材料和单位在正式启用事务中还会复核。',
    [
      input('有明细'), input('版本状态', '草稿或归档', '已启用'), input('产品启用'), input('全部材料及单位启用'),
    ],
    '办理判断',
    [
      ['否', '*', '*', '*', '阻断', '缺少明细'],
      ['是', '已启用', '*', '*', '读回原版本', '不重复启用'],
      ['是', '草稿或归档', '否', '*', '阻断', '核对产品'],
      ['是', '草稿或归档', '是', '否', '阻断', '核对材料与单位'],
      ['是', '草稿或归档', '是', '是', '进入启用事务', '复核引用后保存'],
    ]
  ),
  {
    stops: submissionStops,
    ...table(
      'source.engineering_material_request',
      'engineering',
      '工程用料何时自动送审',
      'source.engineering_material_request',
      'data/engineering_material_request_repo.go#submitReadyEngineeringMaterials',
      '同一销售订单。工程资料齐备要求开放行均有 BOM 指纹。汇总有效要求没有校验问题且有用料明细。',
      [
        input('订单已生效'), input('已有未退回申请'), input('开放行资料齐备'), input('用料汇总有效'),
      ],
      '送审判断',
      [
        ...submissionStops.map(({ row }) => row),
        ['是', '否', '是', '是', '进入送审', '处理修订后创建申请'],
      ]
    ),
  },
  approval('purchase', '采购订单是否需要审批', 'source.purchase_order'),
  table(
    'quality.incoming',
    'quality',
    '来料有效检验如何判定',
    'fact.quality_inspection',
    `${quality}#evaluatePurchaseReceiptQualityGateInTx`,
    '同一未入库行，已绑定匹配批次。只查未替代的有效检验，忽略已取消记录。状态与结论矛盾时服务端报错。',
    [
      input('存在拒收'), input('存在草稿或已提交检验'), input('有合格或让步记录'), input('批次启用'),
    ],
    '质量判断',
    [
      ['是', '*', '*', '*', '拒收', '再核对处置数量'],
      ['否', '是', '*', '*', '待检', '未决检验优先'],
      ['否', '否', '否', '*', '待检', '缺有效放行记录'],
      ['否', '否', '是', '否', '待检', '批次未启用'],
      ['否', '否', '是', '是', '放行', '可进入仓库确认范围'],
    ]
  ),
  table(
    'fact.purchase_receipt',
    'purchase',
    '采购收货行能否入库',
    'fact.purchase_receipt',
    `${quality}#evaluatePurchaseReceiptQualityGateInTx`,
    '按收货明细判断。已入库行必须与原流水一致，批次、物料或仓库错配须报错。放行后仍需核对权限、采购余量与财务依赖。',
    [
      input('已入库'), input('已绑定批次'), needs('质量判断', 'quality.incoming'), input('已足量处置'),
    ],
    '本行去向',
    [
      ['是', '*', '*', '*', '不重复入库', '按行核对已有流水'],
      ['否', '否', '*', '*', '待检', '核对批次来源'],
      ['否', '是', '拒收', '是', '已处置', '保留拒收结论，不计入可收数量'],
      ['否', '是', '拒收', '否', '待处置', '交采购退厂或补换'],
      ['否', '是', '待检', '*', '待检', '留在原单'],
      ['否', '是', '放行', '*', '可入库', '交仓库确认'],
    ]
  ),
  table(
    'purchase.complete',
    'purchase',
    '整单入库命令能否交接',
    'fact.purchase_receipt',
    'biz/quality_inspection.go#ValidateInboundCompletion',
    '仅适用已绑定来源的整单命令。未决行扣除已入库和已完成处置的行。计数和检验汇总须已通过一致性检查。',
    [
      input('未决行均可收'), input('有未处置拒收'), input('已有或本次有入库'), input('汇总为拒收'),
    ],
    '交接判断',
    [
      ['否', '是', '*', '*', '拒收阻断', '先办拒收处置'],
      ['否', '否', '*', '*', '等待', '仍有未就绪行'],
      ['是', '*', '是', '*', '通过', '按事务提交结果核对命令回执'],
      ['是', '*', '否', '是', '拒收阻断', '全部处置且没有实际入库'],
      ['是', '*', '否', '否', '等待', '缺少实际入库'],
    ]
  ),
  table(
    'purchase.task',
    'purchase',
    '仓库入库待办如何分派',
    'workflow.task',
    'data/fulfillment_tasks.go#syncPurchaseReceiptHandoffs',
    '适用于有明细的草稿或已过账收货单。同步待办不写库存。',
    [
      input('剩余行情况', '有可收行', '仅有未就绪行', '无未决行'), input('已有入库行'),
    ],
    '入库待办',
    [
      ['有可收行', '*', '可办理', '可先确认就绪行'],
      ['仅有未就绪行', '*', '受阻', '等待检验或处置'],
      ['无未决行', '是', '已完成', '核对逐行流水'],
      ['无未决行', '否', '撤回', '原收货单不可入库'],
    ]
  ),
  table(
    'quality.route',
    'quality',
    '工序完工后须过哪些质检关口',
    'fact.production_wip_batch',
    'biz/production_wip.go#ProductionWIPRequiredQualityGates',
    '按已登记工序和生产行冻结的客户验货要求选择关口。未知工序拒绝办理。',
    [
      input('工序', '裁片', '车缝', '手工', '包装'), input('要求客户验货'),
    ],
    '必经关口',
    [
      ['裁片', '*', '裁片检验', '按裁片关口核对'],
      ['车缝', '*', '皮套检验', '按皮套关口核对'],
      ['手工', '否', '成品检验、抽检', '按顺序判定'],
      ['手工', '是', '成品检验、抽检、客户验货', '最后核对客户验货'],
      ['包装', '*', '不追加质检关口', '仍须核对包装条件'],
    ]
  ),
  table(
    'inventory.review',
    'inventory',
    '库存作业能否由当前人员复核',
    'fact.inventory_operation',
    `${inventory}#approveInventoryOperation`,
    '适用于新的审批请求，排除已成功请求的幂等读回。另查有效权限与流程绑定。',
    [
      input('作业类型', '盘点或人工调整', '调拨'), input('已提交且版本一致'), input('本人创建'),
    ],
    '复核判断',
    [
      ['调拨', '*', '*', '不适用', '调拨不走复核动作'],
      ['盘点或人工调整', '否', '*', '阻断', '检查提交状态和版本'],
      ['盘点或人工调整', '是', '是', '阻断', '创建人不得自审'],
      ['盘点或人工调整', '是', '否', '可继续', '交由正式审批事务校验'],
    ]
  ),
  table(
    'fact.inventory_operation',
    'inventory',
    '库存作业是否满足过账前态',
    'fact.inventory_operation',
    `${inventory}#postInventoryOperation`,
    '使用本次处理的有效版本，排除已成功请求的幂等读回。通过后仍核对明细和库存。',
    [
      input('作业类型', '盘点或人工调整', '调拨'), input('当前状态', '草稿', '已批准', '其他'), input('版本一致'),
    ],
    '前态判断',
    [
      ['*', '*', '否', '阻断', '版本不一致'],
      ['盘点或人工调整', '已批准', '是', '通过', '继续核对作业明细'],
      ['盘点或人工调整', ['草稿', '其他'], '是', '阻断', '必须先批准'],
      ['调拨', '草稿', '是', '通过', '继续核对调拨明细'],
      ['调拨', ['已批准', '其他'], '是', '阻断', '调拨须从草稿办理'],
    ]
  ),
  table(
    'source.production_order',
    'production',
    '生产明细是否通过工程放行检查',
    'source.production_order',
    'data/production_order_repo.go#validateProductionEngineeringRelease',
    '逐条检查。须关联同一 BOM，销售行保留的制造指纹须与当前版本相同。只判断工程依据。',
    [
      input('关联销售行'), input('BOM 一致且有原指纹'), input('指纹未变化'), input('该订单有已批准用料'),
    ],
    '工程检查',
    [
      ['否', '*', '*', '*', '不适用', '本行跳过销售工程检查'],
      ['是', '否', '*', '*', '阻断', '核对 BOM 与指纹'],
      ['是', '是', '否', '*', '阻断', '工程内容发生变化'],
      ['是', '是', '是', '否', '阻断', '缺少已批准用料'],
      ['是', '是', '是', '是', '通过', '继续核对其余放行条件'],
    ]
  ),
  table(
    'production.preparation',
    'production',
    '生产用料是否齐套',
    'source.production_order',
    'data/production_order_preparation.go#fillProductionPreparationStock',
    '已下达、需要用料且快照及领料来源核对通过。按材料和单位分别比较剩余需求与可见仓库、有效批次的可发数量。',
    [
      input('仍有剩余需求'), input('可查库存'), input('存在正缺口'),
    ],
    '齐套判断',
    [
      ['否', '*', '*', '已领齐', '剩余需求为零'],
      ['是', '否', '*', '无法判断', '库存不可见，不能当作零库存'],
      ['是', '是', '是', '缺料', '核对有缺口的材料'],
      ['是', '是', '否', '齐套', '仅表示可见库存足够，不代表已领料'],
    ]
  ),
  table(
    'production.packaging',
    'production',
    '包装能否占用该收仓批次',
    'fact.production_wip_batch',
    'data/production_finished_goods_readiness.go#validateProductionPackagingReceipt',
    '仅限包装工序。累计数量包括已分配包装量、已返工量和本次数量。',
    [
      input('提供收仓凭据'), input('已过账且对应原批的成品收仓'), input('累计量超过收仓量'),
    ],
    '占用检查',
    [
      ['否', '*', '*', '阻断', '缺少收仓凭据'],
      ['是', '否', '*', '阻断', '核对凭据类型、状态和来源批次'],
      ['是', '是', '是', '阻断', '累计数量超出可用量'],
      ['是', '是', '否', '通过', '允许进入后续包装检查'],
    ]
  ),
  table(
    'outsourcing.prices',
    'outsourcing',
    '委外合同计价是否完整',
    'source.outsourcing_order',
    `${outsourced}#ValidateOutsourcingContractPrices`,
    '排除已取消行。数量须为正，单价和金额须填写，单价不得为负。已定价的零金额合同允许通过。',
    [
      input('有有效行'), input('各行数量与计价字段有效'), input('行金额与计算一致'), input('合同合计未超限'),
    ],
    '计价判断',
    [
      ['否', '*', '*', '*', '不完整', '缺少有效行'],
      ['是', '否', '*', '*', '不完整', '补齐数量、单价和金额'],
      ['是', '是', '否', '*', '不完整', '核对冻结行金额'],
      ['是', '是', '是', '否', '不完整', '合计超出金额范围'],
      ['是', '是', '是', '是', '完整', '计价检查通过'],
    ]
  ),
  table(
    'source.outsourcing_order',
    'outsourcing',
    '委外合同资料是否可确认',
    'source.outsourcing_order',
    `${outsourced}#validateContractReadyForConfirmation`,
    '双方留存名称、联系人、电话与地址。委外方允许全称或简称、座机或手机。非取消明细须填写加工项目。',
    [
      input('有预计回货日期'), input('双方资料齐全'), input('加工项目齐全'), needs('合同计价', 'outsourcing.prices'),
    ],
    '资料判断',
    [
      ['否', '*', '*', '*', '不完整', '补预计回货日期'],
      ['是', '否', '*', '*', '不完整', '核对双方资料'],
      ['是', '是', '否', '*', '不完整', '补加工项目'],
      ['是', '是', '是', '不完整', '不完整', '核对计价依据'],
      ['是', '是', '是', '完整', '通过', '继续核对确认权限与状态'],
    ]
  ),
  table(
    'outsourcing.return',
    'outsourcing',
    '委外回货是否通过应付质检条件',
    'fact.outsourcing',
    `${finance}#requireAcceptedOutsourcingReturnQuality`,
    '只核对普通委外回货的有效检验，忽略被替代或已取消记录。',
    [
      input('恰有一次有效检验'), input('状态或结论为拒收'), input('已通过且结论合格或让步'),
    ],
    '质量判断',
    [
      ['否', '*', '*', '待检', '记录缺失或不唯一'],
      ['是', '是', '*', '拒收', '不得据此生成应付'],
      ['是', '否', '否', '待检', '等待有效放行'],
      ['是', '否', '是', '通过', '继续核对结算来源'],
    ]
  ),
  table(
    'shipment.quality',
    'shipping',
    '出货检验是否阻断发货',
    'fact.shipment',
    `${shipping}#validateShipmentFinishedGoodsQualityInspectionRows`,
    '同一出货单，排除取消及已被替代的检验。没有有效检验时此项不拦截。已通过的有效结论限合格或让步。',
    [
      input('有非法状态或矛盾结果'), input('有拒收'), input('有草稿或已提交检验'),
    ],
    '检验判断',
    [
      ['是', '*', '*', '资料异常', '核对检验记录'],
      ['否', '是', '*', '拒绝', '拒收优先于待检'],
      ['否', '否', '是', '等待', '等待检验结果'],
      ['否', '否', '否', '不阻断', '还须检查放行和库存'],
    ]
  ),
  table(
    'fact.shipment',
    'shipping',
    '出货放行任务是否满足发货要求',
    'fact.shipment_finance_release',
    `${shipping}#ValidateShipmentReleaseForShipping`,
    '出货单存在且来源合同可构建。放行通过不证明已经发货，也不替代出货检验。',
    [
      input('已经发货'), input('来源任务', '缺失', '意图不符', '一致'), input('任务状态', '已完成', '已拒绝', '其他'),
    ],
    '放行判断',
    [
      ['是', '*', '*', '已发货', '沿用既有结果'],
      ['否', '缺失', '*', '需放行', '没有对应任务'],
      ['否', '意图不符', '*', '冲突', '核对当前版本与来源'],
      ['否', '一致', '已完成', '通过', '继续核对发货条件'],
      ['否', '一致', '已拒绝', '拒绝', '保留拒绝记录'],
      ['否', '一致', '其他', '等待', '等待任务办理'],
    ]
  ),
  table(
    'finance.receipt',
    'finance',
    '采购收货是否满足应付闭合条件',
    'fact.purchase_receipt',
    `${payable}#receiptClosedForPayable`,
    '未决行按全部明细扣除已入库和拒收已处置行。可入库但尚未过账的行仍未办结。',
    [
      input('收货单已过账'), input('仍有未决行'), input('已有实际入库'),
    ],
    '闭合判断',
    [
      ['否', '*', '*', '未闭合', '核对收货状态'],
      ['是', '是', '*', '未闭合', '继续处理未决行'],
      ['是', '否', '否', '未闭合', '缺少实际入库'],
      ['是', '否', '是', '已闭合', '继续核对应付来源'],
    ]
  ),
  table(
    'finance.payable',
    'finance',
    '采购应付待办如何处理',
    'fact.finance',
    `${payable}#syncReceiptPayable`,
    '按同一收货单及有效应付判断。来源有效要求结算快照一致、确认价格齐全且净额为正。仅同步任务，不代替应付过账。',
    [
      needs('收货闭合', 'finance.receipt'), input('关联供应商'), input('有效应付', '无', '草稿', '已生效'), input('来源与净额有效'), input('供应商启用'),
    ],
    '应付待办',
    [
      ['未闭合', '*', '*', '*', '*', '撤回', '缺少完整的收货依据'],
      ['已闭合', '否', '*', '*', '*', '撤回', '缺少供应商'],
      ['已闭合', '是', '已生效', '*', '*', '已完成', '查看已有应付'],
      ['已闭合', '是', '草稿', '*', '*', '可办理', '核对并过账已有草稿'],
      ['已闭合', '是', '无', '否', '*', '撤回', '核对来源和净额'],
      ['已闭合', '是', '无', '是', '否', '受阻', '供应商已停用'],
      ['已闭合', '是', '无', '是', '是', '可办理', '进入应付核对'],
    ]
  ),
  table(
    'finance.receivable',
    'finance',
    '出货应收是否匹配来源与金额',
    'fact.finance',
    'data/operational_fact_finance_repo.go#lockAndValidateFinanceFactShipmentSource',
    '按出货单整单核对。要求真实发货时间，往来方为该出货客户，金额与出货快照一致。通过后还须核对收款条件和到期日。',
    [
      input('已发货且有发货时间'), input('客户一致'), input('整单且币种一致'), input('金额与快照相等'),
    ],
    '来源判断',
    [
      ['否', '*', '*', '*', '阻断', '核对真实发货依据'],
      ['是', '否', '*', '*', '阻断', '客户来源不匹配'],
      ['是', '是', '否', '*', '阻断', '不接受行级来源或其他币种'],
      ['是', '是', '是', '否', '阻断', '金额不符'],
      ['是', '是', '是', '是', '通过', '继续核对结算条件'],
    ]
  ),
]

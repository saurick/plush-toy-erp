import {
  businessModuleDefinitions,
  ORDER_TITLES,
  getBusinessModule,
} from './businessModules.mjs'
import { getCommandCenterView } from './commandCenter.mjs'
import { navigationItemRegistry } from './seedData.mjs'
import { getBusinessPageLineage } from './businessPageLineage.mjs'
import { ENGINEERING_MATERIAL_HELP } from './engineeringMaterialHelp.mjs'
import { auditSources } from '../utils/auditActionFilters.mjs'

export const BUSINESS_HELP_TYPES = Object.freeze({
  TERM: 'term',
  FORMULA: 'formula',
  SOURCE: 'source',
  FLOW: 'flow',
  DISABLED: 'disabled',
})

export const BUSINESS_HELP_TYPE_PRESENTATION = Object.freeze({
  [BUSINESS_HELP_TYPES.TERM]: Object.freeze({
    label: '名词解释',
  }),
  [BUSINESS_HELP_TYPES.FORMULA]: Object.freeze({
    label: '怎么算',
  }),
  [BUSINESS_HELP_TYPES.SOURCE]: Object.freeze({
    label: '从哪里来',
  }),
  [BUSINESS_HELP_TYPES.FLOW]: Object.freeze({
    label: '办理流程',
  }),
  [BUSINESS_HELP_TYPES.DISABLED]: Object.freeze({
    label: '为什么不能操作',
  }),
})

function helpItem(type, key, title, explanation, options = {}) {
  return Object.freeze({
    type,
    key,
    title,
    explanation,
    source: options.source || '',
    example: options.example || '',
    effect: options.effect || '',
    updateRule: options.updateRule || '',
  })
}

function guide(definition) {
  return Object.freeze({
    ...definition,
    requiredHelpTypes: Object.freeze([...definition.requiredHelpTypes]),
    flowSteps: Object.freeze([...definition.flowSteps]),
    items: Object.freeze([...definition.items]),
  })
}

const GUIDE_BY_PAGE_KEY = Object.freeze({
  customers: guide({
    task: '维护客户资料和联系人，供销售选择。',
    completion: '客户资料已保存，联系人和收货信息核对无误，启用状态可查。',
    handoff: '销售在订单中选择这个客户；收货信息有变化时，先联系客户核实。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先搜索名称和编号，确认是否已有这个客户。',
      '核对客户资料，在详情中维护联系人和收货信息。',
      '保存后重新查看，销售下单时再核对本单带出的内容。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'customer-defaults',
        '档案资料和订单资料有什么区别',
        '档案提供选客户时使用的资料；订单保存后的收货和联系人信息，要在该订单中核对。',
        { updateRule: '修改客户档案不表示已有订单已经重新确认。' }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'customer-blocked',
        '什么情况要先核实',
        '客户重名、联系人或收货信息不清楚时，先由销售联系客户确认，不重复建档或直接覆盖。'
      ),
    ],
  }),
  suppliers: guide({
    task: '维护供应商、加工厂及其交易条件。',
    completion: '主体类型、联系人和交易条件已核对，资料已保存并可引用。',
    handoff: '采购或委外经办岗位选择同一份档案；条件有差异先向对方核实。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '搜索已有名称和编号，不为同一个交易主体重复建档。',
      '核对供应商或加工厂类型、联系人、付款条件和可加工工序。',
      '保存后在采购或委外单据中核对实际采用的交易条件。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'supplier-terms',
        '档案付款条件就是本单条件吗',
        '不是。档案是填写单据的参考，实际付款条件以当前采购或委外单据确认并保存的内容为准。',
        { updateRule: '修改档案不会改写已有单据的冻结条件。' }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'supplier-blocked',
        '什么情况要先核实',
        '主体类型、联系人或付款条件不清楚时，先由采购或委外经办岗位向对方核实。'
      ),
    ],
  }),
  products: guide({
    task: '维护产品基础信息和不同规格。',
    completion: '产品与规格的归属、单位和启用状态正确，保存后能重新查到。',
    handoff: '销售、工程、生产和仓库选择对应规格；规格不清楚先找工程核对。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先搜索产品，在“产品基础信息”和“产品规格（SKU）”中选择要维护的资料。',
      '核对所属产品、颜色、尺码、包装、编号和默认单位。',
      '保存后重新查看，后续单据选择正确规格而不只看产品名称。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'hs-code',
        '海关编码（HS Code）是什么',
        'HS 是 Harmonized System 的缩写。海关编码（Harmonized System Code）用于商品归类，按确认的报关资料填写。它和内部款号、客户规格编号各有用途。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'product-sku',
        '产品和规格（SKU）有什么区别',
        '产品是基础款。产品规格（SKU，Stock Keeping Unit）是可单独下单和记录库存的具体款式。系统规格编号用于内部识别，客户 SKU 是客户提供的规格编号。',
        { example: '同一款玩偶的红色小号和蓝色大号，分别使用各自的规格。' }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'default-unit',
        '默认单位是什么意思',
        '表示选择产品或规格时优先采用的计量单位，不表示库存已经存在。',
        {
          updateRule:
            '修改单位后重新核对单重；未知单重可以留空，不用填零代替。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'product-blocked',
        '什么情况要先核实',
        '规格归属、单位或重复编号不明确时，先找工程核对，不把不同规格合成同一条记录。'
      ),
    ],
  }),
  materials: guide({
    task: '维护材料名称、规格和计量单位。',
    completion: '材料资料已保存，规格、默认单位和启用状态可查。',
    handoff: '工程、采购和仓库引用同一材料；规格或单位有疑问先核对再使用。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先搜索名称、编号和规格，避免同料重复建档。',
      '核对分类、规格、颜色、默认单位及供应商资料。',
      '保存后重新查看；采购、用料和库存数量到对应页面办理。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'material-unit',
        '默认单位会改变库存吗',
        '不会。默认单位是选材料时的参考，库存数量按实际库存记录中的单位查看。',
        {
          example: '按米采购的布料不能直接当成按卷记录的数量；先核对单据单位。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'material-blocked',
        '什么情况要先核实',
        '材料规格、单位或同料重复资料不明确时，先由工程、采购和仓库核对，再决定使用哪份资料。'
      ),
    ],
  }),
  processes: guide({
    task: '由计划人员（PMC）维护生产和委外可选择的加工环节。',
    completion: '环节名称、适用方式、对应生产环节和启用状态已核对并保存。',
    handoff: '工程或委外经办岗位引用；实际加工顺序回生产路线或合同核对。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先搜索环节名称和编号，确认是否已有可用资料。',
      '核对内制、委外适用范围及对应生产环节。',
      '保存后在生产路线或委外合同中核对引用结果。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'process-order',
        '列表排序就是加工顺序吗',
        '不是。列表排序方便查找，实际先后顺序由生产路线或委外合同确认。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'process-blocked',
        '什么情况要先核实',
        '内制或委外适用范围、对应生产环节不明确时，先找计划人员（PMC）核对，不靠名称猜测路线。'
      ),
    ],
  }),
  'production-scheduling': guide({
    sourceHint: '生产订单发布后，计划人员收到排产确认任务。',
    task: '核对能否按计划生产，再确认排产。',
    completion:
      '排产待办已完成，计划、责任人和预计日期可查；不代表已领料或完工。',
    handoff: '可执行安排交生产；缺料找采购，资料找工程，交期变化反馈销售。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '打开生产订单发布后生成的排产待办，核对来源订单和交期。',
      '核对工程资料、物料需求、库存、采购到料和生产安排。',
      '条件满足后完成排产确认，核对计划、责任人和预计日期。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'scheduling-source',
        '排产待办从哪里来',
        '由生产订单发布后生成，核对时从该待办打开来源生产订单。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'scheduling-blocked',
        '什么情况要先停下',
        '资料、物料或产能不能支持当前交期时，记录缺口并找对应岗位协调，不把有风险的订单标为可执行。'
      ),
    ],
  }),
  'production-progress': guide({
    sourceHint: '生产订单下达后，领料、退料、完工和返工办理形成生产记录。',
    task: '记录实际领料、返工和完工入库。',
    completion:
      '对应记录已过账且数量可查；成品收仓草稿须由仓库确认入库后才增加库存。',
    handoff: '成品收仓草稿交仓库；缺料找计划人员（PMC）/ 采购，数量差异找来源经办岗位核对。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '打开来源生产订单，选择本次领料、返工或成品入库记录。',
      '核对产品或材料、单位、数量、仓库和批次；成品收仓草稿交仓库核对实收。',
      '按当前记录允许的动作确认，再查看过账状态和相关库存变化。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'report-vs-receipt',
        '成品收仓草稿等于已经入库吗',
        '不等于。仓库登记草稿后，仓库还要核对实收并确认成品入库。',
        { effect: '草稿、工序完成和任务完成都不能代替正式库存记录。' }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'production-record-source',
        '数量从哪里核对',
        '领料核对生产订单物料需求和已领数量；返工核对原完工来源；成品入库核对成品收仓草稿和实收数量。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'production-record-blocked',
        '什么情况不能确认',
        '库存不足、来源不符或需要超领时先停下；超领到异常处理申请，条件满足后再回原记录办理。'
      ),
    ],
  }),
  'production-exceptions': guide({
    sourceHint: '生产和质检发现的报废、超领或让步事项提交处置申请后在这里跟进。',
    task: '由业务确定并跟进返工、补料重做、报废、在制让步或超领方案。',
    completion:
      '来源、原因和审批结果可查；需要执行的处置还须核对正式执行结果。',
    handoff:
      '质量判定找品质，缺料与计划找计划人员（PMC）/ 采购；批准后由生产按允许动作执行。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '核对生产来源、受影响数量和原因，选择原厂返工、换厂返工、补料重做、报废、在制让步或超领申请。',
      '补齐依据后提交申请，审批未通过前暂停受影响的办理。',
      '批准后按允许动作执行，回来源核对数量与状态；审批通过不等于已执行。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'exception-approval',
        '审批通过后还要做什么',
        '审批只确认处置意见；生产还要执行获批处置，并核对相应生产或库存结果。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'exception-source',
        '异常数量从哪里来',
        '从对应生产订单、在制批次或物料需求核对，不用其他订单的数量替代。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'exception-blocked',
        '什么情况要先停下',
        '来源不明确、审批退回或执行结果无法核对时，保留原因和来源单号，交责任岗位补齐依据。'
      ),
    ],
  }),
  outbound: guide({
    views: {
      reservations: { viewTitle: '库存预留', sourceHint: '销售订单占用可用库存，释放预留不改变账面数量。' },
      'material-issue': { viewTitle: '生产领料', sourceHint: '按生产订单的用料需求办理领料。' },
      'outsourcing-issue': { viewTitle: '委外发料', sourceHint: '按委外订单明细办理发料。' },
    },
    task: '选择销售出货、生产领料、委外发料或库存预留，按原业务来源办理。',
    completion:
      '出货、发料与预留来源、数量和状态可查；审批放行不代表已出库，实际发货或发料过账后才减少账面库存。',
    handoff: '实际出货按出货放行和执行权限办理；领料、外发和预留分别核对生产、委外与销售来源。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先选择办理类别，核对来源单据、存货、规格、仓库与批次。',
      '出货先核对放行与包装，客户要求时再核对验货结果，发料核对来源和可领用数量，预留核对占用数量与状态。',
      '办理后刷新核对结果；释放预留不产生出库，实际出货或发料须核对正式过账及流水。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'reservation-vs-shipment',
        '预留、释放和实际出库有什么区别',
        '预留只占用可用数量，释放只解除占用，都不改变账面库存；实际发货、生产领料或委外发料过账后才减少库存。',
        {
          example:
            '库存 100 个，预留 30 个后还能安排 70 个；释放这 30 个不表示新增入库。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'reservation-source',
        '预留对应什么来源',
        '对应具体销售订单和库存记录，核对时同时查看产品、仓库、单位和批次。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'reservation-blocked',
        '为什么不能释放',
        '已释放或已消耗的预留不能重复释放；没有权限时请仓库责任岗位处理。'
      ),
    ],
  }),
  receivables: guide({
    sourceHint: '从已出货的出货单登记应收。',
    task: '从实际出货登记应收，跟进收款结果。',
    completion:
      '应收已过账且来源、客户、币种、金额可查；结清以正式核销或红冲结果为准。',
    handoff: '收款到收付款页面核销；出货、客户或金额不符先交销售 / 仓库核对。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '从“已出货”记录生成应收，核对来源单号。',
      '核对客户、币种、金额、账期和到期日期，不用手填金额掩盖来源差异。',
      '确认后过账；收到款项后到收付款页面核销，再查看结清结果。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'receivable-source',
        '应收从哪里来',
        '从业务已确认实际出货的出货单生成，销售订单或放行审批本身不能代替出货来源。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'payment-term',
        '月结和到期日期怎么算',
        '按来源订单冻结的账期计算：0 天为发生日到期；月结 N 天为发生月份月底再加 N 天。',
        {
          source: '本记录发生日期和来源订单确认的付款周期。',
          example:
            '发生日期为 4 月 10 日，月结 30 天从 4 月 30 日再加 30 天，到期为 5 月 30 日。',
          updateRule: '档案后来改了账期，不会改写本记录已冻结的条件。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'receivable-blocked',
        '为什么不能过账或取消',
        '来源未实际出货、资料不符或已有核销、红冲、对账关联时，先核对相关记录，按当前允许动作办理。'
      ),
    ],
  }),
  payables: guide({
    views: {
      'source-adjustments': { viewTitle: '采购待调整', sourceHint: '按已过账的采购退货和数量变更核对应付差额。' },
    },
    sourceHint: '从已入库的采购收货单、委外回货或验收完成的工序委外合同登记应付。',
    task: '从符合条件的采购入库、普通委外回货或工序委外合同办理应付。',
    completion:
      '应付已过账且来源、往来方、币种、金额可查；结清以正式核销或红冲结果为准。',
    handoff:
      '付款到收付款页面核销；采购差异找采购 / 仓库，委外差异找委外经办岗位。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '在采购入库或普通委外回货记录上选择“生成应付”。工序委外从委外订单的“办理明细”选择“生成合同应付”。',
      '核对往来方、币种、金额、来源冻结账期和到期日期。',
      '确认后过账；实际付款后到收付款页面核销，再查看结清结果。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'three-way-match',
        '三单核对在哪里办',
        '在“对账 → 三单核对”或“采购入库 → 三单核对”选择已过账收货单。按采购行及净入库量分摊供应商发票。差异保留在核对记录，不改变应付或付款。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'payable-kind',
        '按什么来源查应付',
        '采购应付查采购入库单。普通委外查已验收的加工回货，工序委外查验收结清的加工合同。来源分类不改变应付、付款或核销结果。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'payable-source',
        '应付从哪里来',
        '采购收货单须已过账，各行都已入库或完成拒收处置，且至少一行实际入库。普通委外回货须已过账，并有唯一一张有效检验，结论为合格或让步接收。工序委外合同须已确认或关闭，全部有效明细按约定数量履约且对应工序全部通过验收，按冻结合同行金额合计生成一笔合同应付。',
        {
          updateRule: '同一来源已有有效应付时查原记录。普通回货应付与同一合同的工序委外应付互斥，零金额合同不生成应付。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'payment-term',
        '月结和到期日期怎么算',
        '按来源采购或委外单据冻结的账期计算：0 天为发生日到期；月结 N 天为发生月份月底再加 N 天。',
        {
          source: '本记录发生日期和来源单据确认的付款周期。',
          example:
            '发生日期为 4 月 10 日，月结 30 天从 4 月 30 日再加 30 天，到期为 5 月 30 日。',
          updateRule: '档案后来改了账期，不会改写本记录已冻结的条件。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'payable-blocked',
        '为什么不能过账或取消',
        '来源条件未满足时，先补齐实际入库、普通回货质检或工序验收结果。办理取消前，核对已有应付及其有效核销、红冲和单笔核对。'
      ),
    ],
  }),
  reconciliation: guide({
    views: {
      statement: { viewTitle: '期间对账', sourceHint: '按往来方和期间汇总账款及收付款记录。' },
      'invoice-checks': { viewTitle: '三单核对', sourceHint: '按收货单核对采购、应付与来票差异。' },
    },
    sourceHint: '从已确认的应收、应付或发票记录发起单笔核对。',
    task: '核对单笔记录、往来余额或采购订单与入库、供应商发票的差异。',
    completion:
      '当前对账记录已完成核对，来源和核对结果可查；不表示已收款或付款。',
    handoff: '金额或来源有差异找来源岗位；需要收付款仍到收付款页面办理。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '期间对账选择客户或供应商、币种和日期，查询并导出本期发生与余额。',
      '从一笔已过账应收、应付或发票记录生成对账草稿。',
      '核对来源、往来方、币种和金额，填写必要说明后确认过账。',
      '核对清楚后点“完成核对”；发现差异先联系来源岗位，不直接改余额。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'invoice-comparison',
        '三单核对查什么',
        '按已过账采购收货单核对采购订单、净入库和供应商发票。仓库与财务查看同一份分摊记录。差异仅提示，不限制应付、付款和核销。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'reconciliation-vs-settlement',
        '完成核对等于结清吗',
        '不等于。它只关闭本次核对事项，不会产生收付款或减少应收、应付余额。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'reconciliation-source',
        '当前核对多少笔记录',
        '期间对账按往来方和期间汇总；单笔核对中每张记录对应一笔已过账财务来源，两者都不自动匹配银行流水。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'reconciliation-blocked',
        '什么时候不能完成核对',
        '来源未过账、资料有差异或本次记录尚未满足操作条件时，先回来源核实。'
      ),
    ],
  }),
  invoices: guide({
    sourceHint: '从已出货的出货单登记业务发票，实际开票结果另行核实。',
    task: '按实际出货登记发票业务记录。',
    completion:
      '发票业务记录已过账，来源、客户、币种和金额可查；实际开票结果另行核实。',
    handoff:
      '来源差异找销售 / 仓库；财务核查实际开票，不把业务登记当作税控成功。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '从已实际出货记录生成发票业务草稿。',
      '核对出货来源、客户、币种、金额和发票类别。',
      '确认后过账并核查实际开票结果；需取消时按当前允许动作办理。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'invoice-business-record',
        '这里登记后就开好发票了吗',
        '不是。这里是业务记录，不替代税控平台开票，也不表示已收款。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'invoice-source',
        '发票业务来源是什么',
        '来自已确认实际出货的出货单，核对金额时回看该来源。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'invoice-blocked',
        '什么时候要先停下',
        '出货来源、客户、币种或金额不符时先找来源岗位核实；取消业务记录不等于税控作废。'
      ),
    ],
  }),
  'sales-orders': guide({
    completion:
      '订单号、客户需求、数量、价格和提交状态都能查到；需要审批的事项已经生成。只有显示“已生效”的订单，才可以继续按已批准订单办理。',
    handoff:
      '已生效订单交给计划人员（PMC）、工程和生产继续准备；实际出货、应收、发票和收款仍分别到对应页面办理。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '销售核对客户、产品、数量、价格和交期后保存订单。',
      '提交订单并等待审批；被退回时按原因修正后重新提交。',
      '订单显示“已生效”后，PMC、工程和生产再继续准备。',
      '业务确认实际出货后，财务再办理应收、发票和收款。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'sales-order-term',
        ORDER_TITLES.sales_order,
        'SO 是 Sales Order 的缩写。销售订单记录客户订购的产品、数量、价格和交期。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'active-order',
        '什么是“已生效订单”',
        '表示订单已经走完当前审批，可以作为后续排产、预留和出货的正式来源；“已提交”只表示正在等待处理。',
        {
          example:
            '订单提交后仍显示“已提交”，不能当作已批准；状态变为“已生效”后才能继续交接。',
          effect: '不会因为任务显示完成就自动出货、扣库存或生成应收。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'line-amount',
        '订单金额怎么算',
        '每行金额按“订购数量 × 单价”自动计算，货款金额是所有明细行金额相加；报价不含运费时，另计报价运费会加入同一计税基础和订单总额，报价含运费时不会重复增加。',
        {
          source:
            '销售订单每一行的订购数量、单价，以及整单计税方式、税率、运费条件和报价运费。',
          example:
            '当前币种下，货款 1,250.00、另计报价运费 50.00 时，系统以 1,300.00 作为计税基础；含运费时仍以 1,250.00 计算。',
          effect:
            '切换产品、单位、运费条件或修改数量后，要重新核对货款、报价运费、税额和订单总额。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'customer-product-source',
        '客户和产品从哪里来',
        '客户来自客户档案；尚无产品时先填写需求名称，工程接单后建立产品和规格。选择已有产品时带入可用资料，订单保存后以当前订单记录为准。',
        {
          updateRule:
            '切换客户、产品或规格时必须重新核对旧值；档案以后变化不会被当作订单已经重新确认。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'sales-order-action-disabled',
        '为什么按钮不能操作',
        '先选择一张订单，再核对订单状态、当前账号权限和是否仍有其他操作正在进行；被退回或已经关闭的订单只能走当前允许的处理。'
      ),
    ],
  }),
  'material-bom': guide({
    completion:
      '产品、版本号、材料、单件用量、损耗率和版本状态都能查到；需要用于新生产订单时，必须明确哪一个版本已经生效。',
    handoff:
      '完成工程资料后，启用版本交给 PMC 和生产；订单生效后自动生成用料汇总并送审，老板审核和财务审核后按厂商生成采购单。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '工程先按订单需求建立产品图样，再建立物料清单（BOM）；材料只选一次，同料各部位连续填写。',
      '核对每种材料的单位、单件用量和损耗率。',
      '确认无误后激活正确版本；同一产品只保留一个当前生效版本。',
      '新生产订单发布时读取并冻结当时的工程资料，后续变更不偷偷改写旧订单。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'bill-of-materials',
        '物料清单（BOM）是什么',
        'BOM 是 Bill of Materials 的缩写。物料清单按产品和版本列出各部位用到的材料、单位用量和损耗。下单时应核对所选版本。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'active-bom-version',
        '什么是“当前生效版本”',
        '表示新生产订单应采用的当前工程版本；草稿用于编辑，归档版本只供历史追溯。',
        {
          effect:
            '激活新版本不会自动改写已经发布的生产订单，也不会直接生成采购或库存记录。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'loss-rate',
        '损耗率怎么理解',
        '损耗按百分比填写，5% 填 5。手工添加物料或部位时，损耗栏默认留空，未填按 0% 计算和保存。Excel 导入时提示损耗有误的行，须核对后填写。部位用量为生产数量乘单位用量再乘一加损耗率，片数不重复相乘。采购汇总包含船头样，实际领料以发布时冻结的需求和领料事实为准。',
        {
          source: '物料清单明细中的单件用量和损耗率。',
          example: '净用量 100，损耗率 5%，可理解为额外考虑 5。',
          effect: '这里只解释参数，不会因此自动建立采购订单或改变库存。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'bom-master-data-source',
        '产品、材料和单位从哪里来',
        '产品和规格来自产品档案，材料来自材料档案，单位来自单位资料。',
        {
          updateRule:
            '切换产品或材料时要清理并重新核对旧明细；已经发布订单使用自己的冻结快照。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'bom-action-disabled',
        '为什么不能编辑或激活',
        '先选择一个版本，再核对版本状态和当前账号权限；已归档版本不能继续当作当前工程资料修改。'
      ),
    ],
  }),
  'accessories-purchase': guide({
    views: {
      list: { viewTitle: '订单列表', sourceHint: '采购按供应商和材料下单，也可承接工程用料需求。' },
      followup: {
        title: '采购跟进',
        barHint: '自动汇总采购交期、缺价与收货卡点。',
        parentLabel: '订单列表',
        sourceHint: '采购单汇集待到货和缺价明细，收货单汇集待检、拒收、待入库和待核对应付事项。',
        task: '按交期催货、补价，或核对到货后还需谁办理。',
        flowSteps: [
          '先选交期与缺价，按需打开 14 天日历。筛选中可选交期来源或指定日期。',
          '再选收货后卡点。按收货单核对质检、拒收处置、入库和应付。',
          '按行内提示打开原单办理，回到清单刷新核实结果。',
        ],
        completion: '相应岗位已在原单办妥，刷新后核实剩余事项。',
        handoff: '采购跟进供货或处置拒收，质检、仓库和财务分别办理对应事项。',
        boundary: '同一明细可能有多项待办。日历只计有交期的待到货明细，待核对应付按整单列出。',
        items: [],
      },
    },
    completion:
      '采购单号、供应商、材料、数量、单价、预计到货日期和状态都能查到；审批通过只代表采购承诺成立，不代表已经到货。',
    handoff:
      '审批通过后采购继续跟催；实际到料由仓库在采购订单登记到货，交品质检验，再由仓库确认材料入库。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先选供应商，再选该厂商或通用材料，核对单位、数量、价格和预计到货日期；切换供应商后须重选不匹配的材料。',
      '保存并提交采购订单，等待审批；被退回时按原因修改。',
      '已批准单可单独“维护交期”，缺价另用“补齐价格与交期”；通过“采购跟进”跟进，仓库在原单“登记到货”。',
      '品质逐行检验，仓库确认当前合格行入库；每行入库或拒收处置完成后，财务按实际入库来源登记应付。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'purchase-order-term',
        ORDER_TITLES.purchase_order,
        'PO 是 Purchase Order 的缩写。采购订单记录向供应商采购的材料、数量、价格和交期。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'purchase-commitment',
        '采购订单为什么不是入库单',
        '采购订单记录向供应商采购什么、多少和何时到货；只有业务确认入库过账后，库存才会变化。',
        {
          effect: '订单审批、任务完成或供应商口头确认都不会自动增加库存。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'purchase-line-amount',
        '采购金额怎么算',
        '每行金额按“采购数量 × 单价”自动计算，金额只读。清空单价后，本行金额和合计均显示待补齐。',
        {
          source: '采购订单每一行的采购数量和当前单价。',
          example: '200 个 × 单价 3.50（当前币种）= 700.00（当前币种）。',
          effect: '所有已录入明细的金额都齐全时才显示合计；明确填入零单价时计为零。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'supplier-material-source',
        '供应商和材料从哪里来',
        '供应商来自供应商与加工厂档案，材料和默认单位来自材料档案。',
        {
          updateRule:
            '切换供应商或材料时重新核对联系人、单位、价格和交期，不能沿用不匹配的旧值。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'purchase-action-disabled',
        '为什么不能提交、审核或登记到货',
        '先选择采购订单，再核对当前状态、必填明细、剩余可收数量和账号权限；已经关闭、取消或没有剩余数量时不能继续生成。'
      ),
    ],
  }),
  inbound: guide({
    sourceHint: '按来源办理采购收货、成品入库、委外回货或工序回货。',
    views: {
      purchase: { viewTitle: '采购收货', sourceHint: '从已审核采购订单登记收货，按质检和拒收处置结果办理入库。' },
      completion: { viewTitle: '成品入库', sourceHint: '生产完工后，仓库按收仓单核对实收数量。' },
      'process-return': { viewTitle: '工序回货', sourceHint: '从生产执行中的工序回仓记录核对实收。' },
      'outsourcing-return': { viewTitle: '委外回货', sourceHint: '从委外订单登记回货，按验收结果办理入库。' },
    },
    completion:
      '选择采购收货、成品入库、委外回货或工序回货，核对来源、实收数量、仓库、批次与当前去向；成品先质检放行，再入库和查货包装。',
    handoff:
      '采购材料按质量关口确认入库；成品经质检放行后入库，再查货包装；工序回货只点数后交品质，不增加成品库存。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '仓库从已审核采购订单登记到货，核对来源行和剩余可收数量。',
      '仓库登记实收、仓库和批次；需要检验时先进入待质检。',
      '品质给出合格、让步接收或不合格结论。',
      '仓库选择“确认材料入库”只增加当前合格且未入库的行；待检或拒收行继续办理，已入库差异通过退货或调整追溯。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'receipt-status',
        '待收货、待质检和已过账有什么区别',
        '待收货表示正在核对实物，待质检表示等待质量结论；“部分入库”时按每行状态核对，单头过账只表示已有行增加库存。',
        {
          effect: '任务完成或入库草稿保存都不等于库存已经增加。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'receipt-source',
        '入库明细从哪里来',
        '正式入库草稿来自已审核采购订单。仓库填写本次实点数量，可分批或分卷；送货标示数量只用于比较本次差异。',
        {
          updateRule:
            '未到货部分保留在订单余量中；未入库录错可取消后重录，已入库差异按退货、调整或冲正办理。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'receipt-action-disabled',
        '为什么不能确认入库',
        '先核对是否完成收货、必需质检是否已有允许接收的结论、仓库和批次是否完整，以及当前记录是否仍可过账。'
      ),
    ],
  }),
  'quality-inspections': guide({
    sourceHint: '按收货、生产工序和出货送检记录汇总检验任务。',
    completion:
      '检验来源、批次、逐项要求、实际情况、全检或抽检范围、判定及附件都能查到；下游岗位可以据此办理。',
    handoff:
      '合格或让步接收交回来源岗位继续办理；不合格时停止放行，并交采购、生产、委外或仓库按来源处理。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '从采购入库、委外回货、生产在制批次或出货单发起检验。',
      '仓库清点实收数量，品质人员办理来料检验（IQC），按材料记录检查项目、实际情况和检查范围。',
      '完成检查再提交判定；未检不算合格，不适用注明原因，抽检注明范围，让步接收填写理由。',
      '来源岗位根据判定继续入库、返工、退厂、补换或出货。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'quality-abbreviations',
        '检验名称里的字母代表什么',
        'IQC（Incoming Quality Control）指来料检验，IPQC（In-Process Quality Control）指制程检验，FQC（Final Quality Control）指成品检验。OSP（Outside Processing）指委外加工。客户出货验货按约定单独办理。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'quality-worklist',
        '怎样选择检验分类',
        '来料检验（IQC）查采购到货，委外回货检验（OSP）查普通加工回货。OSP 是 Outside Processing 的缩写，指委外加工。制程检验（IPQC）查裁片和皮套，成品检验（FQC）查手工完工后的成品、抽检和客户验货。客户出货验货按出货单查，无此约定无需办理。',
        {
          effect: '在下方状态筛选栏查看当前分类下的各状态数量。切换分类会清除原单定位和专属条件。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'concession-acceptance',
        '什么是“让步接收”',
        '表示虽然存在已知偏差，但经明确判断允许本次来源继续办理；它不是“完全合格”，原因必须保留。',
        {
          effect: '让步接收只影响当前检验来源，不会自动完成入库、生产或出货。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'defect-rate',
        '估算不良比例怎么理解',
        '这是检验人员对当前来源记录填写的估算比例，不由系统根据数量自动推算，也不会自动换算退货或返工数量。',
        {
          source: '当前检验结果和现场判断。',
          example: '填写约 5%，表示大约每 100 件有 5 件异常。',
          effect: '实际退货、返工或隔离数量仍由对应来源业务单独确认。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'inspection-source',
        '检验来源从哪里来',
        '检验必须从采购入库、委外回货、生产在制批次或出货单等明确来源发起。',
        {
          updateRule:
            '每张质检单只代表当前来源和当前关口，不能把一次判定当作其他批次或其他关口也已完成。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'inspection-action-disabled',
        '为什么不能提交判定',
        '先选择质检单，确认当前状态允许判定，并补齐判定、估算不良比例和必需说明；已经终结或取消的记录不能再次判定。'
      ),
    ],
  }),
  inventory: guide({
    sourceHint: '库存数据来自已过账的入库、出库和库存作业。',
    views: {
      balances: { viewTitle: '库存余额', sourceHint: '各仓库的账面结存来自已过账的库存变动，预留另计。' },
      lots: { viewTitle: '库存批次', sourceHint: '批次来自入库和库存作业，批次余量随出入库过账更新。' },
      txns: { viewTitle: '库存变动记录', sourceHint: '采购、生产、委外、出货和库存作业过账后形成逐笔变动。' },
    },
    completion:
      '材料或产品、规格、仓库、单位、批次、账面数量、已预留、未预留、可领用、受限和可发货数量及来源变动都能查到；库存作业只有过账后才改变库存。',
    handoff:
      '查询结果用于采购、PMC、生产、仓库和销售判断；差异必须从来源单据或受控库存作业继续办理。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '先按材料或产品、规格、仓库、单位和批次定位真实库存余额。',
      '核对账面、未预留、可领用、受限与可发货数量，再追溯对应变动记录。',
      '勾选一至 200 行真实余额逐行盘点；调拨和人工调整选择单行来源。',
      '盘点和人工调整经他人复核后过账；零差异盘点保留完成记录，不生成库存流水。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'quality-and-availability',
        '检验合格后能直接发货吗',
        '在质量检验按结果查合格或不合格，在库存批次查可用、冻结、不合格和停用。批次可用只表示该批次未受限。发货前还要核对已预留、待检、待包装和可发货数量。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'inventory-balance-reservation',
        '账面数量、预留与可执行数量',
        '账面数量是已经过账的库存；已预留为订单保留数量；未预留不代表可领用或可发货，还须核对批次状态、待检和待包装限制。',
        {
          effect: '释放预留不会增加账面库存，确认出货才会形成库存出库。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'available-quantity',
        '未预留数量怎么算',
        '未预留数量＝账面数量 − 当前有效预留数量（最低 0）',
        {
          source: '后端库存余额和有效销售预留。',
          example: '同一单位下，账面 100 只 − 已预留 30 只 ＝ 未预留 70 只。待检批次的可发货数量为 0。',
          effect: '材料看可领用数量，成品看可发货数量；受限批次禁止普通负向库存操作。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'inventory-source',
        '库存数量从哪里来',
        '库存来自已经过账的采购入库、生产完工入库、委外发料或回货、正式出货以及受控库存调整。',
        {
          updateRule:
            '任务完成、业务草稿或审批通过本身不会直接改变库存；必须核对对应业务记录是否已经过账。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'inventory-action-disabled',
        '为什么不能盘点、调拨或调整',
        '先选择明确的库存余额并核对仓库、单位、批次和权限；盘点期间库存发生变化，必须取消原单后重新盘点和复核。'
      ),
    ],
  }),
  'processing-contracts': guide({
    views: {
      contracts: { viewTitle: '委外订单', sourceHint: '按加工厂和加工项目建立委外订单。' },
      items: {
        title: '加工明细',
        barHint: '自动汇总已保存合同的加工明细。',
        parentLabel: '委外订单',
        sourceHint: '每行来自委外订单的加工项目，发料和回货进度随实际办理更新。',
        task: '按项目核对委外数量和回货进度。',
        flowSteps: ['按合同或加工项目查找明细。', '核对加工厂、工序和待回数量。', '回到委外订单办理发料或回货。'],
        completion: '加工项目与合同、实际发料和回货记录一致。',
        handoff: '差异由委外经办人回到原合同核实。',
        items: [],
      },
    },
    completion:
      '加工合同号、加工厂、产品、工序、数量、单价、金额和状态都能查到；确认合同只表示约定成立，发料和回货仍需分别办理。',
    handoff:
      '确认合同交生产或委外经办人办理发料和回货；回货后交品质检验，合格或让步接收后再交仓库和财务。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '核对加工厂、产品、工序、数量、价格和交期后保存加工合同。',
      '补齐每行数量、单价和金额后提交并确认合同；零单价须明确填写，空价不能确认。',
      '选中合同后打开“办理明细”：材料行办理“委外发料”；普通产品委外办理“登记回货”；关联生产工序的明细点击“办理工序回货”，按批次点数并送检。',
      '普通回货按已过账回货和质量结论生成应付；工序委外全部验收后，在“办理明细”中点击“生成合同应付”，再到应付管理核对并确认。',
      '普通混合合同逐行核对材料实发量和产品净回货量，发料不能抵回货。普通回货已送检的先完成检验，拒收的须全部处置，返厂后再核对净回货量。工序合同另查工序验收。足量履约且没有待办依赖时可正常关闭合同，确定不再完成的欠量按短结办理并填写原因。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'outsourcing-kind',
        '普通委外和工序委外怎样区分',
        '工序委外合同关联生产批次，回货和质检在生产工序中跟进。普通委外在加工合同里跟进发料和回货。合同含工序明细时归入工序委外，具体办理仍逐行核对。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'confirmed-outsourcing-contract',
        '合同确认为什么不等于已经发料或回货',
        '合同确认只表示加工约定已经确认；实物发出、实物回厂、质量结论和应付都必须在各自业务记录中办理。',
        {
          effect: '不能把合同状态当作库存、质检或财务结果。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'outsourcing-line-amount',
        '加工金额怎么算',
        '默认金额按“委托加工数量 × 单价”计算，金额合计是所有明细金额相加。',
        {
          source: '加工合同每一行的加工数量和单价。',
          example: '500 件 × 单价 1.20（当前币种）= 600.00（当前币种）。',
          effect:
            '打印内容允许按已确认合同金额核对，但不能改变已经保存的业务事实。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'outsourcing-master-data-source',
        '加工厂、产品和工序从哪里来',
        '加工厂来自供应商与加工厂档案，产品来自产品档案，工序来自加工环节。',
        {
          updateRule:
            '切换加工厂、产品或工序时要重新核对旧数量、价格和交期，不能保留不匹配的旧值。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'outsourcing-action-disabled',
        '为什么不能确认、发料或回货',
        '先选择合同并核对当前状态、明细剩余数量、必填来源和账号权限；未确认、已关闭或没有剩余数量的合同不能继续办理。'
      ),
    ],
  }),
  'production-orders': guide({
    completion:
      '可以核对生产单的当前计划、工序、领料和缺口，并从生产记录追查已办的领料、完工和余料退仓。',
    handoff:
      '缺料交计划人员和采购，质量关口交品质。成品收仓和余料退仓分别由仓库核对实收并确认。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '从销售来源、产品和当前生效物料清单准备生产订单。',
      '发布时冻结产品、物料需求和固定工序路线，并向计划人员（PMC）发送排程待办。排产退回前先取消尚未分配和执行的工序委外合同。退回后撤回工序和包材待办，旧领料草稿可撤销。合同已分配、已开工或已有有效领料、发料、入库时，请标记受阻，处理后恢复并确认。',
      '打开「物料齐套」查看还需领、可领库存和缺口。调整数量或换料后，按新计划重新检查物料是否齐套。',
      '生产按在制批次推进布料加工、车缝、手工、包装及必要质检。',
      '手工全部完成后，仓库可从原领料办理余料退仓。成品按批质检放行后入库，完成查货与包装后再发货。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'production-order-term',
        ORDER_TITLES.production_order,
        'MO 是 Manufacturing Order 的缩写。生产订单安排要生产的产品、数量、用料和工序。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'production-planning',
        '生产计划与物料控制（PMC）和在制品（WIP）',
        'PMC 是 Production and Material Control 的缩写。计划人员核对交期、物料和产能，安排生产。WIP 是 Work in Process 的缩写，表示仍在加工或等待下一道工序的在制品。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'production-wip',
        '什么是在制品（WIP）',
        '表示已经投入生产、但还没有完成并入库的数量；它会在工序之间流转，不能当成成品库存。',
        {
          effect: '工序完成或任务完成都不等于成品已经入库。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'production-order-source',
        '产品、物料需求和工序从哪里来',
        '产品和规格来自产品档案，物料需求来自发布时采用的生效物料清单，工序路线在发布时冻结。',
        {
          updateRule:
            '已发布订单保留原物料清单。符合条件的数量和材料调整记录在当前生产单，领料按当前有效需求办理。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'production-order-action-disabled',
        '为什么不能发布或继续推进',
        '先选择生产订单，核对产品、规格、数量、物料需求、工序路线、当前状态和账号权限；资料不完整时不能发布。'
      ),
    ],
  }),
  shipments: guide({
    completion:
      '出货单号、客户、销售来源、产品与规格、仓库、批次、数量、质检和财务放行状态都能查到；只有“已出货”才表示实际出货和库存扣减完成。',
    handoff:
      '需要检验时先交品质，随后交财务放行，最后由业务确认实际出货；已出货结果再交销售和财务办理应收及开票。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '从销售订单准备出货草稿，核对客户、产品、规格、仓库、批次和数量。本行在同一批次的预留须一次用完。检验或包装不足时，先完成相关作业或调整预留。',
      '出货不重复厂内质检。客户要求验货时，品质从待办登记客户验货结果。不合格时发货仍受阻，合格或让步接收后再申请财务放行。',
      '提交出货审批后，在任务管理的待我审批中办理；出货单显示财务审批状态，查看审批直达本单流程。',
      '业务确认实际出货后才扣减库存，再由财务生成应收或发票记录。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'release-vs-shipped',
        '“财务放行”和“已出货”有什么区别',
        '财务放行表示这张出货单可以继续发货；已出货表示仓库已经确认实物发出并记录库存出库。',
        {
          effect: '审批通过或任务完成都不等于已经出货。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'shipment-source',
        '客户、产品和可出货数量从哪里来',
        '客户、产品和销售来源来自销售订单；仓库、批次、库存和预留来自当前库存记录。',
        {
          updateRule:
            '切换销售来源、产品、仓库或批次时必须重新核对数量，不能沿用不匹配的旧值。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'shipment-action-disabled',
        '为什么不能启动放行或确认出货',
        '先选择出货单，核对明细、库存、预留、必要质检、财务放行、当前版本和账号权限；任一条件不满足都不能继续。'
      ),
    ],
  }),
  'production-monthly-cost': guide({
    sourceHint: '从生产订单选取工单，按本月用料和费用试算，已保存的核对按月份查阅。',
    completion: '已纳入工单的金额和来源均补齐，可核对归集金额、期末在制、完工成本及计划差额。',
    handoff: '让成本会计和仓库从月末检查打开同月试算，继续核对本月应纳入的工单范围。',
    requiredHelpTypes: [BUSINESS_HELP_TYPES.FORMULA, BUSINESS_HELP_TYPES.SOURCE],
    flowSteps: [
      '选核算月份，按生产订单号查找并添加已发布或已关闭的工单。',
      '录入期末进度、已核对的费用和来源。无发生额明确填 0。',
      '应用试算后，选中工单，在表格上方点「用料核对」。在「实耗计价」确认数量和计价，核对「费用与在制」，在底部重新试算并保存核对版本。需要月末检查时，在「财务管理 → 月末检查」选择同一月份。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'cost-calculation',
        '怎样核对在制和完工成本',
        '归集金额为期初在制加领料、委外、人工及制造费用，再扣除退料。完工成本为归集金额减去期末在制。',
        {
          source: '本月已核对的费用及期初、期末在制金额。',
          example: '归集 1,200.00 元，期末在制 420.00 元，完工成本为 780.00 元。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'cost-amount-sources',
        '费用及来源怎么填',
        '用已过账领退料的计价依据、委外验收与确认加工单价及财务认可的分配表。正金额须填写可追溯的单据或表号。',
        {
          effect: '应用试算只在当前页面会话保留。保存成本核对后可在所选月份的记录中查看快照，原始凭证仍由各岗位保管。',
        }
      ),
    ],
  }),
  'finance-month-end-check': guide({
    sourceHint: '按月汇集应收、应付、收付款、对账和工单成本核对结果。',
    completion: '能查到本月往来核对与出纳交接的依据、办理人和时间，查明待核原因及成本试算进度。',
    handoff: '往来会计和出纳继续用业务列表核对。总账、折旧和申报在现有财务或税务系统办理。',
    requiredHelpTypes: [BUSINESS_HELP_TYPES.SOURCE],
    flowSteps: [
      '选检查月份，查看事项、责任岗位和当前状态。',
      '核对往来、出纳、来源与三单及工单成本，暂存差异，在业务页面处理后，返回月末检查，点页头的「刷新」。',
      '经办人填依据并提交，另一人复核。四项通过后到月末汇交复核登记三份交接回执。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'month-check-review-source',
        '为什么需要重新核对',
        '按本月入账、冲销和未办单据检查往来与收付款，往来还核对期初。补录或冲销后请刷新，依据变化须重核。银行流水和接收回执由出纳核实。'
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'month-check-cost-source',
        '试算就绪表示什么',
        '当前会话在所选月份纳入的工单均已通过金额与来源完整性校验。是否已覆盖本月全部工单，由成本会计核对。'
      ),
    ],
  }),
  'finance-payments': guide({
    completion:
      '收付款单号、方向、往来方、币种、金额、核销明细和状态都能查到；只有过账后才真正减少对应应收或应付的未核销金额。',
    handoff:
      '期间汇总和单笔核对到“对账”；账款调整到“应收 / 应付”，采购差额到“应付”的“采购待调整”。来源或金额不一致时先停止核销。',
    requiredHelpTypes: [
      BUSINESS_HELP_TYPES.TERM,
      BUSINESS_HELP_TYPES.FORMULA,
      BUSINESS_HELP_TYPES.SOURCE,
      BUSINESS_HELP_TYPES.FLOW,
      BUSINESS_HELP_TYPES.DISABLED,
    ],
    flowSteps: [
      '选择收款或付款方向，填写真实往来方、币种、金额和日期。',
      '订单首款关联原订单，审批后确认实际收付；可用余额保留到应收应付产生后再抵扣。',
      '普通结算款批准后全额分配；核销前核对收付款单号，切单后重新选择核销记录。首款可分批抵扣同订单、同往来方和币种的应收应付。',
      '抵扣错误可撤销；实际退款须关联原款另建退款单，重新审批并登记凭据。',
    ],
    items: [
      helpItem(
        BUSINESS_HELP_TYPES.TERM,
        'allocation-reversal',
        '核销、冲销和红冲分别是什么',
        '核销是把真实收付款分配到应收或应付；冲销是撤回已过账收付款的影响；红冲是用独立反向记录调整应收或应付。',
        {
          effect: '三种操作都会保留原记录和审计，不提供物理删除。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.FORMULA,
        'allocation-amount',
        '核销金额怎么核对',
        '每笔抵扣不能超过应收应付余额，合计不能超过款项可用余额；普通结算款首次过账时合计必须等于本次收付款金额。',
        {
          source: '本次收付款金额和候选应收或应付的当前未核销金额。',
          example:
            '收款 1,000（当前币种），可以核销两张应收 600 和 400；不能合计核销 1,100。',
          effect: '部分核销后，剩余未核销金额继续保留。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.SOURCE,
        'payment-source',
        '可核销单据从哪里来',
        '收款只匹配同一客户、同一币种的已过账应收；付款只匹配同一供应商或加工厂、同一币种的已过账应付。',
        {
          updateRule:
            '切换方向、往来方或币种时，原核销选择必须清空并重新选择，不能保留旧分配。',
        }
      ),
      helpItem(
        BUSINESS_HELP_TYPES.DISABLED,
        'payment-action-disabled',
        '为什么不能提交、过账或冲销',
        '先选择记录，核对方向、往来方、币种、金额、核销合计、当前状态和账号权限；已经冲销或没有可核销余额时不能重复办理。'
      ),
    ],
  }),
})

function pageLabels(pageKeys = []) {
  return pageKeys
    .map((pageKey) => getBusinessModule(pageKey)?.title || '')
    .filter(Boolean)
}

export const BUSINESS_USABILITY_CATALOG = Object.freeze(
  businessModuleDefinitions.map((moduleItem) => {
    const pageGuide = GUIDE_BY_PAGE_KEY[moduleItem.key] || null
    const businessModule = getBusinessModule(moduleItem.key)
    const lineage = getBusinessPageLineage(moduleItem.key)

    return Object.freeze({
      key: moduleItem.key,
      sectionKey: moduleItem.sectionKey,
      sectionTitle: businessModule?.sectionTitle || '',
      title: moduleItem.title,
      path: moduleItem.path,
      sourceHint: pageGuide?.sourceHint || (lineage.upstreamPageKeys.length
        ? `关联${pageLabels(lineage.upstreamPageKeys).join('、')}。`
        : '由本页维护基础资料。'),
      views: Object.freeze(Object.fromEntries(Object.entries(pageGuide?.views || {}).map(([key, view]) => {
        const links = lineage.views[key] || lineage
        return [key, Object.freeze({
          ...view,
          viewKey: key,
          upstreamPageKeys: links.upstreamPageKeys,
          downstreamPageKeys: links.downstreamPageKeys,
          upstreamLabels: Object.freeze(pageLabels(links.upstreamPageKeys)),
          downstreamLabels: Object.freeze(pageLabels(links.downstreamPageKeys)),
        })]
      }))),
      task: pageGuide?.task || moduleItem.description || '',
      boundary: moduleItem.boundary || '',
      completion: pageGuide?.completion || '',
      handoff: pageGuide?.handoff || '',
      flowSteps: pageGuide?.flowSteps || Object.freeze([]),
      items: pageGuide?.items || Object.freeze([]),
      requiredHelpTypes: pageGuide?.requiredHelpTypes || Object.freeze([]),
      upstreamPageKeys: lineage.upstreamPageKeys,
      downstreamPageKeys: lineage.downstreamPageKeys,
      upstreamLabels: Object.freeze(
        pageLabels(lineage?.upstreamPageKeys || [])
      ),
      downstreamLabels: Object.freeze(
        pageLabels(lineage?.downstreamPageKeys || [])
      ),
      hasPageHelp: Boolean(pageGuide),
    })
  })
)

const auditPage = navigationItemRegistry['system-audit-logs']
const auditPageHelp = Object.freeze({
  key: auditPage.key,
  title: auditPage.label,
  path: auditPage.path,
  hasPageHelp: true,
  task: '按账号、姓名或单号查找记录，核对谁在何时做了什么、操作前后有哪些变化。可查范围取决于当前账号的权限。',
  lookup: {
    sources: [
      [auditSources.security.label, '哪些登录成功或失败了？哪些访问因权限不足被拒绝？'],
      [auditSources.masterdata.label, '谁修改了客户结算条件、供应商资料或 BOM 用料？'],
      [auditSources.admin_manage.label, '谁调整了员工岗位、权限或仓库范围？'],
      [auditSources.customer_config.label, '谁调整了审批责任或回滚了设置？'],
      [auditSources.server_bootstrap.label, '系统准备是否完成？'],
      [auditSources.sensitive_access.label, '谁读取了附件原件、导出了销售订单或 BOM 用料明细？'],
      [auditSources.workflow.label, '谁发起了流程或转交了任务？'],
      ['业务单据', '谁取消了订单？取消原因是什么？'],
    ],
    changes: [
      ['手工取消销售订单', '已生效', '已取消'],
      ['停用员工账号', '正常使用', '已停用'],
    ],
  },
  flowTitle: '如何追查一张单据？',
  flowSteps: [
    '在操作来源中选择「业务单据」，再选单据类型。',
    '在「筛选」里输入完整单号。需要时可按操作人、时间或风险等级缩小范围。',
    '点选记录，再点「查看该单全部操作」，核对这张单的其他记录。',
  ],
  boundary: '「未记录」表示当时没有保存这项信息。审批通过或财务放行后，实际入库、出货和收付款仍要核对相应的业务记录。',
  items: [],
})

export const BUSINESS_HANDBOOK_PAGES = Object.freeze([
  ...BUSINESS_USABILITY_CATALOG,
  ENGINEERING_MATERIAL_HELP,
])

const BUSINESS_USABILITY_BY_KEY = new Map(
  [...BUSINESS_HANDBOOK_PAGES, auditPageHelp].map((entry) => [entry.key, entry])
)

export function getBusinessUsabilityEntry(pageKey = '', viewKey = '') {
  const entry = BUSINESS_USABILITY_BY_KEY.get(String(pageKey || '').trim()) || null
  if (!entry?.views || !Object.hasOwn(entry.views, viewKey)) return entry
  return Object.freeze({ ...entry, ...entry.views[viewKey] })
}

export function getBusinessPagePresentation(pageKey = '') {
  const key = String(pageKey || '').trim()
  const businessPage = getBusinessUsabilityEntry(key)
  if (businessPage) {
    return Object.freeze({ title: businessPage.title, path: businessPage.path })
  }
  const workEntry = getCommandCenterView(key) || (
    Object.hasOwn(navigationItemRegistry, key) ? navigationItemRegistry[key] : null
  )
  return workEntry
    ? Object.freeze({ title: workEntry.label, path: workEntry.path })
    : null
}

export function getBusinessHelpItem(pageKey = '', itemKey = '') {
  const entry = getBusinessUsabilityEntry(pageKey)
  if (!entry) return null
  return (
    entry.items.find((item) => item.key === String(itemKey || '').trim()) ||
    null
  )
}

export function getBusinessUsabilityTargetPageKeys() {
  return Object.keys(GUIDE_BY_PAGE_KEY)
}

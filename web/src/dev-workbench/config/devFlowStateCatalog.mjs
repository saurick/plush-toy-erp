import { PAYMENT_STATUS_META } from '../../erp/components/finance/financePaymentStatus.mjs'
import { warehouseProductionStageLabels } from '../../erp/utils/warehouseProductionWork.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import {
  getCustomerPackage,
  getCustomerPackageSourcePath,
  listCustomerPackageKeys,
} from '../../../../config/customers/index.mjs'
import { DEV_STATUS_FLOWS_ROUTE } from './devRoutes.mjs'
import { BUSINESS_STATUS_OPTIONS } from '../../erp/config/workflowStatus.mjs'
import { buildDevBusinessChainCatalog } from './devBusinessChainCatalog.mjs'
import { buildDevFactLedgerCatalog } from './devFactLedgerCatalog.mjs'
import { getDevFlowActionRules, DEV_FLOW_MASTER_LIFECYCLE_RULES } from './devFlowActionRules.mjs'

export const DEV_FLOW_STATE_ROUTE = DEV_STATUS_FLOWS_ROUTE
const STATUS_BOUNDARY_DOC = 'docs/architecture/状态工作流事实边界.md'
const STATUS_INDEX_DOC = 'docs/architecture/状态字典与生命周期索引.md'
export const DEV_FLOW_PATH_KINDS = Object.freeze([
  'blocked',
  'rejected',
  'cancelled',
  'reversed',
  'adjusted',
  'returned',
  'rework',
  'resumed',
  'reopened',
])

const PATH_KIND_SET = new Set(DEV_FLOW_PATH_KINDS)

const entCheckContract = (path, constraint, field = 'status') =>
  Object.freeze({
    kind: 'ent_check',
    path,
    constraint,
    field,
  })

const goConstContract = (path, prefix) =>
  Object.freeze({
    kind: 'go_const_prefix',
    path,
    prefix,
  })

const schemaStatusRef = (path, field = 'status') =>
  Object.freeze({ path, field })

export const DEV_FLOW_STATUS_CONTRACT_REFS = Object.freeze({
  'source.engineering_material_request': entCheckContract(
    'server/internal/data/model/schema/engineering_material_request.go',
    'engineering_material_requests_status_allowed'
  ),

  'source.sales_order': entCheckContract(
    'server/internal/data/model/schema/sales_order.go',
    'sales_orders_lifecycle_status_allowed',
    'lifecycle_status'
  ),
  'source.purchase_order': entCheckContract(
    'server/internal/data/model/schema/purchase_order.go',
    'purchase_orders_lifecycle_status_allowed',
    'lifecycle_status'
  ),
  'source.outsourcing_order': entCheckContract(
    'server/internal/data/model/schema/outsourcing_order.go',
    'outsourcing_orders_lifecycle_status_allowed',
    'lifecycle_status'
  ),
  'source.production_order': entCheckContract(
    'server/internal/data/model/schema/production_order.go',
    'production_orders_status_allowed'
  ),
  'source.order_item': Object.freeze({
    kind: 'ent_check_agreement',
    refs: Object.freeze([
      entCheckContract(
        'server/internal/data/model/schema/sales_order_item.go',
        'sales_order_items_line_status_allowed',
        'line_status'
      ),
      entCheckContract(
        'server/internal/data/model/schema/purchase_order_item.go',
        'purchase_order_items_line_status_allowed',
        'line_status'
      ),
      entCheckContract(
        'server/internal/data/model/schema/outsourcing_order_item.go',
        'outsourcing_order_items_line_status_allowed',
        'line_status'
      ),
    ]),
  }),
  'master.bom': entCheckContract(
    'server/internal/data/model/schema/bom_header.go',
    'bom_headers_status_allowed'
  ),
  'master.lifecycle': Object.freeze({
    kind: 'ent_check_agreement',
    refs: ['material', 'product', 'product_sku', 'customer', 'supplier', 'warehouse', 'contact', 'process', 'unit'].map((name) => ({
      kind: 'ent_bool_activation',
      path: `server/internal/data/model/schema/${name}.go`,
      field: 'is_active',
    })),
  }),
  'workflow.task': entCheckContract(
    'server/internal/data/model/schema/workflow_task.go',
    'workflow_tasks_status_allowed',
    'task_status_key'
  ),
  'workflow.business_projection': entCheckContract(
    'server/internal/data/model/schema/workflow_business_state.go',
    'workflow_business_states_status_allowed',
    'business_status_key'
  ),
  'process.instance': entCheckContract(
    'server/internal/data/model/schema/process_instance.go',
    'process_instances_status_allowed'
  ),
  'process.node': entCheckContract(
    'server/internal/data/model/schema/process_node_instance.go',
    'process_node_instances_status_allowed'
  ),
  'fact.purchase_receipt': goConstContract(
    'server/internal/core/status/posting_document.go',
    'PurchaseReceipt'
  ),
  'fact.purchase_return': goConstContract(
    'server/internal/core/status/posting_document.go',
    'PurchaseReturn'
  ),
  'fact.purchase_receipt_adjustment': goConstContract(
    'server/internal/core/status/posting_document.go',
    'PurchaseReceiptAdjustment'
  ),
  'fact.quality_inspection': goConstContract(
    'server/internal/core/status/quality_inspection.go',
    'QualityInspection'
  ),
  'fact.shipment': goConstContract(
    'server/internal/core/status/shipment.go',
    'Shipment'
  ),
  'fact.production': entCheckContract(
    'server/internal/data/model/schema/production_fact.go',
    'production_facts_status_allowed'
  ),
  'fact.outsourcing': entCheckContract(
    'server/internal/data/model/schema/outsourcing_fact.go',
    'outsourcing_facts_status_allowed'
  ),
  'fact.stock_reservation': entCheckContract(
    'server/internal/data/model/schema/stock_reservation.go',
    'stock_reservations_status_allowed'
  ),
  'fact.finance': entCheckContract(
    'server/internal/data/model/schema/finance_fact.go',
    'finance_facts_status_allowed'
  ),
  'fact.inventory_lot': goConstContract(
    'server/internal/core/status/inventory_lot.go',
    'InventoryLot'
  ),
  'fact.production_wip_batch': entCheckContract(
    'server/internal/data/model/schema/production_wip_batch.go',
    'production_wip_batches_status_allowed'
  ),
  'fact.production_packaging_confirmation': entCheckContract(
    'server/internal/data/model/schema/production_packaging_confirmation.go',
    'production_packaging_confirmations_status_allowed'
  ),
  'source.production_exception_decision': entCheckContract(
    'server/internal/data/model/schema/production_exception_decision.go',
    'production_exception_decisions_status_allowed'
  ),
  'source.production_exception_execution': entCheckContract(
    'server/internal/data/model/schema/production_exception_decision.go',
    'production_exception_decisions_execution_allowed',
    'execution_status'
  ),
  'fact.purchase_rejection_disposition': entCheckContract(
    'server/internal/data/model/schema/purchase_rejection_disposition.go',
    'purchase_rejection_dispositions_status_allowed'
  ),
  'fact.outsourcing_return_disposition': entCheckContract(
    'server/internal/data/model/schema/outsourcing_return_disposition.go',
    'outsourcing_return_dispositions_status_allowed'
  ),
  'fact.finance_payment': entCheckContract(
    'server/internal/data/model/schema/finance_payment.go',
    'finance_payments_status_allowed'
  ),
  'fact.finance_allocation': entCheckContract(
    'server/internal/data/model/schema/finance_allocation.go',
    'finance_allocations_status_allowed'
  ),
  'fact.finance_credit_note': entCheckContract(
    'server/internal/data/model/schema/finance_credit_note.go',
    'finance_credit_notes_status_allowed'
  ),
  'fact.shipment_finance_release': entCheckContract(
    'server/internal/data/model/schema/shipment.go',
    'shipments_finance_release_status_allowed',
    'finance_release_status'
  ),
  'fact.inventory_operation': entCheckContract(
    'server/internal/data/model/schema/inventory_operation.go',
    'inventory_operations_status_allowed'
  ),
  'control.customer_config_revision': entCheckContract(
    'server/internal/data/model/schema/customer_config_revision.go',
    'customer_config_revisions_status_allowed'
  ),
})

const pathMetadata = (pathKinds, pathKindWhen = '', { includesStandardPath = false } = {}) =>
  Object.freeze({
    pathKinds: Object.freeze(pathKinds),
    pathKindWhen,
    includesStandardPath,
  })

export const DEV_FLOW_PATH_KIND_REGISTRY = Object.freeze({
  'source.engineering_material_request:SUBMITTED->REJECTED': pathMetadata(['rejected']),
  'source.engineering_material_request:BOSS_APPROVED->REJECTED': pathMetadata(['rejected']),
  'source.sales_order:draft->canceled': pathMetadata(['cancelled']),
  'source.sales_order:submitted->canceled': pathMetadata(['cancelled']),
  'source.sales_order:active->canceled': pathMetadata(['cancelled']),
  'source.purchase_order:draft->canceled': pathMetadata(['cancelled']),
  'source.purchase_order:submitted->canceled': pathMetadata(['cancelled']),
  'source.purchase_order:approved->canceled': pathMetadata(['cancelled']),
  'source.outsourcing_order:draft->canceled': pathMetadata(['cancelled']),
  'source.outsourcing_order:submitted->canceled': pathMetadata(['cancelled']),
  'source.outsourcing_order:confirmed->canceled': pathMetadata(['cancelled']),
  'source.production_order:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'source.production_order:RELEASED->CANCELLED': pathMetadata(['cancelled']),
  'workflow.task:ready->blocked': pathMetadata(['blocked']),
  'workflow.task:ready->rejected': pathMetadata(['rejected']),
  'workflow.task:done->ready': pathMetadata(['reopened']),
  'workflow.task:blocked->ready': pathMetadata(['resumed']),
  'workflow.task:ready->withdrawn': pathMetadata(['cancelled']),
  'workflow.task:blocked->withdrawn': pathMetadata(['cancelled']),
  'process.instance:active->blocked': pathMetadata(['blocked']),
  'process.instance:blocked->active': pathMetadata(['resumed']),
  'process.node:active->blocked': pathMetadata(['blocked']),
  'process.node:blocked->active': pathMetadata(['resumed']),
  'process.node:waiting->withdrawn': pathMetadata(['cancelled']),
  'process.node:active->withdrawn': pathMetadata(['cancelled']),
  'process.node:blocked->withdrawn': pathMetadata(['cancelled']),
  'fact.production:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.outsourcing:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.finance:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.shipment_finance_release:PENDING->REJECTED': pathMetadata(['rejected']),
  'fact.purchase_receipt:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.purchase_receipt:POSTED->CANCELLED': pathMetadata([
    'cancelled',
    'reversed',
  ]),
  'fact.purchase_return:DRAFT->POSTED': pathMetadata(['returned']),
  'fact.purchase_return:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.purchase_return:POSTED->CANCELLED': pathMetadata([
    'cancelled',
    'reversed',
  ]),
  'fact.purchase_receipt_adjustment:DRAFT->POSTED': pathMetadata(['adjusted']),
  'fact.purchase_receipt_adjustment:DRAFT->CANCELLED': pathMetadata([
    'cancelled',
  ]),
  'fact.purchase_receipt_adjustment:POSTED->CANCELLED': pathMetadata([
    'cancelled',
    'reversed',
  ]),
  'fact.quality_inspection:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.quality_inspection:SUBMITTED->REJECTED': pathMetadata(['rejected']),
  'fact.quality_inspection:SUBMITTED->CANCELLED': pathMetadata(['cancelled']),
  'fact.shipment:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.shipment:SHIPPED->CANCELLED': pathMetadata(['cancelled', 'reversed']),
  'fact.production:DRAFT->POSTED': pathMetadata(
    ['rework'],
    '仅当 production_fact.fact_type=REWORK；其它事实类型不是返工路径。',
    { includesStandardPath: true }
  ),
  'fact.production:POSTED->CANCELLED': pathMetadata(['cancelled', 'reversed']),
  'fact.outsourcing:POSTED->CANCELLED': pathMetadata(['cancelled', 'reversed']),
  'fact.finance:POSTED->CANCELLED': pathMetadata(['cancelled', 'reversed']),
  'fact.finance:SETTLED->POSTED': pathMetadata(['reopened']),
  'fact.finance:SETTLED->CANCELLED': pathMetadata(['cancelled']),
  'fact.production_wip_batch:REJECTED->WAITING_QUALITY': pathMetadata(['resumed']),
  'fact.production_wip_batch:REJECTED->ACCEPTED': pathMetadata(['resumed']),
  'fact.production_wip_batch:REJECTED->CANCELLED': pathMetadata(['cancelled']),
  'fact.production_wip_batch:ACCEPTED->REJECTED': pathMetadata(['reversed']),
  'fact.production_wip_batch:CANCELLED->REJECTED': pathMetadata(['reversed']),
  'fact.production_wip_batch:PLANNED->CANCELLED': pathMetadata(['cancelled']),
  'fact.production_wip_batch:WAITING_QUALITY->REJECTED': pathMetadata([
    'rejected',
  ]),
  'source.production_exception_decision:SUBMITTED->REJECTED': pathMetadata([
    'rejected',
  ]),
  'source.production_exception_decision:SUBMITTED->CANCELLED': pathMetadata([
    'cancelled',
  ]),
  'source.production_exception_execution:PENDING->REVERSED': pathMetadata([
    'reversed',
  ]),
  'source.production_exception_execution:APPLIED->REVERSED': pathMetadata([
    'reversed',
  ]),
  'fact.purchase_rejection_disposition:DRAFT->CANCELLED': pathMetadata([
    'cancelled',
  ]),
  'fact.purchase_rejection_disposition:POSTED->CANCELLED': pathMetadata([
    'cancelled',
    'reversed',
  ]),
  'fact.outsourcing_return_disposition:DRAFT->POSTED': pathMetadata([
    'returned',
  ]),
  'fact.outsourcing_return_disposition:DRAFT->CANCELLED': pathMetadata([
    'cancelled',
  ]),
  'fact.outsourcing_return_disposition:POSTED->CANCELLED': pathMetadata([
    'cancelled',
    'reversed',
  ]),
  'fact.finance_payment:DRAFT->REJECTED': pathMetadata(['rejected']),
  'fact.finance_payment:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.finance_payment:APPROVED->CANCELLED': pathMetadata(['cancelled']),
  'fact.finance_payment:POSTED->REVERSED': pathMetadata(['reversed']),
  'fact.inventory_operation:DRAFT->SUBMITTED': pathMetadata(
    ['adjusted'],
    '盘点 CYCLE_COUNT 与人工调整 MANUAL_ADJUSTMENT 均进入复核链。'
  ),
  'fact.inventory_operation:SUBMITTED->REJECTED': pathMetadata(['rejected']),
  'fact.inventory_operation:DRAFT->CANCELLED': pathMetadata(['cancelled']),
  'fact.inventory_operation:SUBMITTED->CANCELLED': pathMetadata(['cancelled']),
  'fact.inventory_operation:APPROVED->CANCELLED': pathMetadata(['cancelled']),
  'fact.inventory_operation:POSTED->CANCELLED': pathMetadata([
    'cancelled',
    'reversed',
  ]),
  'fact.inventory_operation:APPROVED->POSTED': pathMetadata(
    ['adjusted'],
    '盘点与人工调整批准后过账；盘点零差异只保留完成记录。'
  ),
})

const evidence = (kind, ref, summary) =>
  Object.freeze({
    kind,
    ref,
    summary,
    status: 'current_source',
  })

const state = (key, label, summary) => ({ key, label, summary })

const transition = (
  from,
  to,
  {
    guard,
    action,
    label = '',
    outcomeDimensionKey = '',
    outcomeKeys = [],
    permission = [],
    systemOnly = false,
    responsibilityMode,
    factBoundary,
    sourceRefs = [],
    evidence: transitionEvidence = [],
    pathKinds = [],
  }
) => ({
  key: `${from}->${to}`,
  from,
  to,
  guard,
  action,
  label,
  outcomeDimensionKey,
  outcomeKeys,
  permission,
  systemOnly,
  responsibilityMode,
  factBoundary,
  sourceRefs,
  evidence: transitionEvidence,
  pathKinds,
})

const unique = (values = []) => [...new Set(values)]

function exactNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0
}

function freezeStrings(values = []) {
  return Object.freeze([...values])
}

function freezeContractRef(value, ownerKey) {
  if (!value || typeof value !== 'object' || !exactNonEmptyString(value.kind)) {
    throw new Error(`${ownerKey} must declare a canonical contractRef`)
  }
  if (value.kind === 'ent_check_agreement') {
    if (!Array.isArray(value.refs) || value.refs.length < 2) {
      throw new Error(`${ownerKey} has an invalid contractRef agreement`)
    }
    return Object.freeze({
      kind: value.kind,
      refs: Object.freeze(
        value.refs.map((item) => freezeContractRef(item, ownerKey))
      ),
    })
  }
  if (
    !exactNonEmptyString(value.path) ||
    (value.kind === 'ent_check' &&
      (!exactNonEmptyString(value.constraint) ||
        !exactNonEmptyString(value.field))) ||
    (value.kind === 'go_const_prefix' && !exactNonEmptyString(value.prefix)) ||
    (value.kind === 'ent_bool_activation' && !exactNonEmptyString(value.field))
  ) {
    throw new Error(`${ownerKey} has an invalid contractRef`)
  }
  return Object.freeze({ ...value })
}

function freezeSchemaStatusRefs(ownerKey, values = []) {
  if (!Array.isArray(values)) {
    throw new Error(`${ownerKey} has invalid schemaStatusRefs`)
  }
  const identities = new Set()
  return Object.freeze(
    values.map((item) => {
      if (
        !item ||
        !/^server\/internal\/data\/model\/schema\/[a-z0-9_]+\.go$/u.test(
          item.path
        ) ||
        !/^[a-z][a-z0-9_]*$/u.test(item.field)
      ) {
        throw new Error(`${ownerKey} has an invalid schemaStatusRef`)
      }
      const identity = `${item.path}#${item.field}`
      if (identities.has(identity)) {
        throw new Error(`${ownerKey} has duplicate schemaStatusRef ${identity}`)
      }
      identities.add(identity)
      return Object.freeze({ path: item.path, field: item.field })
    })
  )
}

function normalizeEvidence(items = [], ownerKey = '') {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(`${ownerKey} must declare evidence`)
  }
  return Object.freeze(
    items.map((item) => {
      if (
        !item ||
        !exactNonEmptyString(item.kind) ||
        !exactNonEmptyString(item.ref) ||
        !exactNonEmptyString(item.summary)
      ) {
        throw new Error(`${ownerKey} has invalid evidence`)
      }
      return Object.freeze({ ...item })
    })
  )
}

const RULE_DIMENSIONS = Object.freeze({
  'source.production_order': [{
    key: 'material_requirements_state',
    label: '生产用料依据',
    guard: '用料依据由生产单明细、绑定的物料清单和已保存的用量逐项核对。',
    contractRef: goConstContract('server/internal/biz/production_order.go', 'ProductionOrderMaterialRequirements'),
    states: [
      state('NOT_REQUIRED', '无需用料快照', '这张生产单的明细都没有绑定物料清单。'),
      state('READY', '用料依据齐全', '已保存的用料与各行绑定的物料清单对应，可以据此核对领料。'),
      state('NEEDS_REVIEW', '用料依据待核对', '用料和生产单或物料清单对不上，需要先查清再办理领料。'),
    ],
  }],
  'fact.production_wip_batch': [{
    key: 'warehouse_production_stage',
    label: '仓库回货与成品入库进度',
    guard: '仓库结合回货批次、入库单、待检数量和待包装数量判断当前要办的事。',
    contractRef: goConstContract('server/internal/biz/warehouse_production_work.go', 'WarehouseProductionStage'),
    states: [
      state('AWAITING_RETURN', warehouseProductionStageLabels.AWAITING_RETURN, '外发加工的货要由仓库清点并登记收回数量。'),
      state('AWAITING_INBOUND', warehouseProductionStageLabels.AWAITING_INBOUND, '成品入库单已开好，等仓库核对实物并入库。'),
      state('AWAITING_QUALITY', warehouseProductionStageLabels.AWAITING_QUALITY, '还有待品质人员判定的数量。'),
      state('AWAITING_PACKAGING', warehouseProductionStageLabels.AWAITING_PACKAGING, '还有待查货包装的数量，可查看包材是否已经确认。'),
      state('READY', warehouseProductionStageLabels.READY, '当前没有待检或待包装数量，可以核对出货条件。'),
      state('COMPLETED', warehouseProductionStageLabels.COMPLETED, '成品入库已办完，或这批回货已走完当前仓库步骤。'),
      state('REJECTED', warehouseProductionStageLabels.REJECTED, '关联批次未通过检验，等核对异常处置。'),
      state('CANCELLED', warehouseProductionStageLabels.CANCELLED, '对应的回货批次或成品入库记录已取消。'),
    ],
  }],
  'process.instance': [{
    key: 'resolution_kind',
    label: '流程结束结果',
    states: [
      state('succeeded', '成功结束', '这次流程按预期办完。'),
      state('rejected', '驳回结束', '审批人驳回了本次申请，流程已经结束。'),
      state('cancelled', '取消结束', '来源业务取消，这次流程随之结束。'),
      state('compensated', '补偿结束', '先前生效的业务影响已经抵消，流程据此结束。'),
    ],
    guard: '实例 completed 必须结合结束结果、原因和时间阅读。来源取消或正式补偿可更新已结束实例的结果，不重开或重放领域副作用。',
    contractRef: entCheckContract('server/internal/data/model/schema/process_instance.go', 'process_instances_resolution_allowed', 'resolution_kind'),
  }],
  'process.node': [{
    key: 'block_kind',
    label: '流程受阻原因',
    guard: '查看阻碍的原因，再决定由谁处理或恢复这一步。',
    contractRef: goConstContract('server/internal/biz/process_runtime.go', 'ProcessBlockKind'),
    states: [
      state('manual', '人工暂停', '经办人主动暂停了这一步。'),
      state('domain_command', '业务操作受阻', '系统办理关联单据时遇到阻碍，需要查对应记录。'),
      state('overdue', '超过期限', '已超过这一步的办理期限。'),
      state('rejection_without_route', '退回后无去向', '审批已拒绝，当前流程没有可接着走的退回步骤。'),
    ],
  }, {
    key: 'domain_command_result_state',
    label: '领域命令执行结果',
    states: [
      state('succeeded', '执行成功', '系统已记下这次办理成功的结果。'),
      state('blocked', '执行受阻', '这次办理遇到问题，需要查明原因后再处理。'),
    ],
    guard: '结果属于一次节点尝试的持久回执；受阻恢复不删除旧回执或假定副作用未发生。',
    contractRef: goConstContract('server/internal/biz/process_runtime.go', 'ProcessDomainCommandResultState'),
    schemaStatusRefs: [schemaStatusRef('server/internal/data/model/schema/process_node_instance.go', 'domain_command_result_state')],
  }, {
    key: 'domain_command_effect_state',
    label: '领域副作用与补偿',
    states: [
      state('unknown', '影响待确认', '还需要查证这次操作是否影响了业务。'),
      state('none', '没有业务副作用', '已确认这次尝试没有改变业务记录。'),
      state('applied', '业务影响已生效', '这次操作已经改变了对应业务记录。'),
      state('compensated', '业务影响已补偿', '先前生效的操作已通过正式的撤销或冲销抵消。'),
    ],
    guard: '这些是结果维度，不是顺序步骤。已生效影响经正式取消或冲正、精确回执校验后才能记为已补偿；恢复必须验证下游安全并撤回受影响任务，不能重放原命令。',
    contractRef: goConstContract('server/internal/biz/process_runtime.go', 'ProcessDomainCommandEffectState'),
    schemaStatusRefs: [schemaStatusRef('server/internal/data/model/schema/process_node_instance.go', 'domain_command_effect_state')],
  }],
  'fact.quality_inspection': [{
    key: 'result',
    label: '质检判定结果',
    states: [
      state('PASS', '合格', '检验达到接收标准。'),
      state('REJECT', '不合格', '本次检验判定不符合接收要求。'),
      state('CONCESSION', '让步接收', '存在偏差，已按让步条件同意接收。'),
    ],
    guard: '检验生命周期与判定结果分开：PASSED 可对应 PASS 或 CONCESSION，不能把让步接收显示成普通合格；无结论时不推测结果。',
    contractRef: entCheckContract('server/internal/data/model/schema/quality_inspection.go', 'quality_inspections_result_allowed', 'result'),
  }],
  'control.customer_config_revision': [{
    key: 'module_availability',
    label: '模块可用状态',
    states: [
      state('enabled', '可读写', '该模块允许按岗位权限查看和办理业务。'),
      state('read_only', '只读', '该模块只开放查看。'),
      state('disabled', '停用', '当前配置已停用该模块。'),
    ],
    guard: '模块可用状态经客户配置发布、切换检查和激活生效，决定入口与动作是否可用；属于配置控制面，不是订单办理步骤。',
    contractRef: { kind: 'go_comparison_set', path: 'server/internal/biz/customer_config_validation.go', selector: 'item.State' },
    schemaStatusRefs: [schemaStatusRef('server/internal/data/model/schema/deployment_module_state.go', 'state')],
  }],
})

function normalizeRuleDimensions(flowKey) {
  return Object.freeze((RULE_DIMENSIONS[flowKey] || []).map((dimension) => Object.freeze({
    ...dimension,
    states: Object.freeze(dimension.states.map((item) => Object.freeze(item))),
    contractRef: freezeContractRef(dimension.contractRef, `${flowKey}.${dimension.key}`),
    schemaStatusRefs: freezeSchemaStatusRefs(`${flowKey}.${dimension.key}`, dimension.schemaStatusRefs),
  })))
}

function normalizeFlow(definition) {
  if (
    !definition ||
    !exactNonEmptyString(definition.key) ||
    !exactNonEmptyString(definition.scopeKey) ||
    !exactNonEmptyString(definition.kind) ||
    !exactNonEmptyString(definition.label) ||
    !exactNonEmptyString(definition.factBoundary)
  ) {
    throw new Error('flow definition is incomplete')
  }

  const sourceRefs = freezeStrings(unique(definition.sourceRefs || []))
  if (sourceRefs.length === 0) {
    throw new Error(`${definition.key} must declare sourceRefs`)
  }
  const flowEvidence = normalizeEvidence(definition.evidence, definition.key)
  const contractRef = freezeContractRef(
    definition.contractRef || DEV_FLOW_STATUS_CONTRACT_REFS[definition.key],
    definition.key
  )
  const schemaStatusRefs = freezeSchemaStatusRefs(
    definition.key,
    definition.schemaStatusRefs
  )
  const rawStates = Array.isArray(definition.states) ? definition.states : []
  const stateKeys = rawStates.map((item) => item?.key)
  if (
    stateKeys.length === 0 ||
    stateKeys.some((key) => !exactNonEmptyString(key)) ||
    new Set(stateKeys).size !== stateKeys.length
  ) {
    throw new Error(`${definition.key} has invalid states`)
  }
  if (rawStates.some((item) => !item || !exactNonEmptyString(item.label))) {
    throw new Error(`${definition.key} has a state without a label`)
  }

  const initialStates = unique(definition.initialStates || [])
  const terminalStates = unique(definition.terminalStates || [])
  const knownStateKeys = new Set(stateKeys)
  if (
    [...initialStates, ...terminalStates].some(
      (key) => !knownStateKeys.has(key)
    )
  ) {
    throw new Error(`${definition.key} references an unknown state`)
  }

  const states = Object.freeze(
    rawStates.map((item) =>
      Object.freeze({
        key: item.key,
        label: item.label,
        summary: item.summary || '',
        initial: initialStates.includes(item.key),
        terminal: terminalStates.includes(item.key),
        sourceRefs: freezeStrings(
          item.sourceRefs?.length ? item.sourceRefs : sourceRefs
        ),
        evidence: normalizeEvidence(
          item.evidence?.length ? item.evidence : flowEvidence,
          `${definition.key}:${item.key}`
        ),
      })
    )
  )

  const rawTransitions = Array.isArray(definition.transitions)
    ? definition.transitions
    : []
  const transitionKeys = new Set()
  const transitions = Object.freeze(
    rawTransitions.map((item) => {
      if (
        !item ||
        !knownStateKeys.has(item.from) ||
        !knownStateKeys.has(item.to) ||
        !exactNonEmptyString(item.guard) ||
        !exactNonEmptyString(item.action) ||
        !exactNonEmptyString(item.factBoundary)
      ) {
        throw new Error(`${definition.key} has an invalid transition`)
      }
      const key = `${item.from}->${item.to}`
      if (item.outcomeDimensionKey) {
        const dimension = (RULE_DIMENSIONS[definition.key] || []).find((dimension) => dimension.key === item.outcomeDimensionKey)
        if (!dimension || !item.outcomeKeys?.length || item.outcomeKeys.some((key) => !dimension.states.some((state) => state.key === key))) {
          throw new Error(`${definition.key}:${key} references an unknown result dimension or outcome`)
        }
      }
      const registeredPathMetadata =
        DEV_FLOW_PATH_KIND_REGISTRY[`${definition.key}:${key}`] || null
      const pathKinds = unique(
        item.pathKinds?.length
          ? item.pathKinds
          : registeredPathMetadata?.pathKinds || []
      )
      const pathKindWhen =
        item.pathKindWhen || registeredPathMetadata?.pathKindWhen || ''
      if (
        pathKinds.some(
          (pathKind) =>
            !exactNonEmptyString(pathKind) || !PATH_KIND_SET.has(pathKind)
        )
      ) {
        throw new Error(`${definition.key}:${key} has an unknown pathKind`)
      }
      if (
        pathKinds.length > 0 &&
        !(definition.kind === 'runtime' || item.systemOnly) &&
        (!Array.isArray(item.permission) || item.permission.length === 0)
      ) {
        throw new Error(
          `${definition.key}:${key} exceptional path lacks a permission`
        )
      }
      if (transitionKeys.has(key)) {
        throw new Error(`${definition.key} has duplicate transition ${key}`)
      }
      transitionKeys.add(key)
      if (
        /(^|[._-])(set|update|upsert)[._-]?status($|[._-])/iu.test(item.action)
      ) {
        throw new Error(
          `${definition.key} cannot expose generic status mutation`
        )
      }
      const responsibilityMode = item.responsibilityMode ??
        (definition.kind === 'runtime' || item.systemOnly ? 'system' : 'human')
      if (!['human', 'system', 'derived'].includes(responsibilityMode)) {
        throw new Error(`${definition.key}:${key} has an unknown responsibility mode`)
      }
      return Object.freeze({
        key,
        from: item.from,
        to: item.to,
        guard: item.guard,
        action: item.action,
        label: item.label || '',
        outcomeDimensionKey: item.outcomeDimensionKey || '',
        outcomeKeys: freezeStrings(unique(item.outcomeKeys || [])),
        systemOnly: definition.kind === 'runtime' || item.systemOnly,
        responsibilityMode,
        permission: freezeStrings(unique(item.permission || [])),
        factBoundary: item.factBoundary,
        pathKinds: freezeStrings(pathKinds),
        pathKindWhen,
        includesStandardPath: registeredPathMetadata?.includesStandardPath === true,
        sourceRefs: freezeStrings(
          item.sourceRefs?.length ? item.sourceRefs : sourceRefs
        ),
        evidence: normalizeEvidence(
          item.evidence?.length ? item.evidence : flowEvidence,
          `${definition.key}:${key}`
        ),
      })
    })
  )

  if (definition.kind === 'taxonomy' && transitions.length > 0) {
    throw new Error(`${definition.key} taxonomy cannot invent transitions`)
  }
  if (definition.kind === 'projection' && transitions.length > 0) {
    throw new Error(`${definition.key} projection cannot invent transitions`)
  }
  const transitionAuthority =
    definition.transitionAuthority ||
    (definition.kind === 'runtime'
      ? 'process_runtime'
      : definition.kind === 'state_machine'
        ? 'backend_contract'
        : '')
  if (!transitionAuthority) {
    throw new Error(`${definition.key} must declare transitionAuthority`)
  }
  const terminalPolicy =
    definition.terminalPolicy ||
    (definition.kind === 'projection'
      ? 'none_derived_projection'
      : definition.kind === 'taxonomy' && terminalStates.length === 0
        ? 'none_object_specific'
        : 'explicit')
  if (
    terminalPolicy === 'explicit' &&
    ['state_machine', 'runtime'].includes(definition.kind) &&
    terminalStates.length === 0
  ) {
    throw new Error(
      `${definition.key} must declare terminal states or an explicit no-terminal policy`
    )
  }
  if (terminalPolicy.startsWith('none_') && terminalStates.length > 0) {
    throw new Error(
      `${definition.key} no-terminal policy conflicts with terminal states`
    )
  }

  const permissions = unique(transitions.flatMap((item) => item.permission))

  return Object.freeze({
    key: definition.key,
    machineKey: definition.key,
    scopeKey: definition.scopeKey,
    kind: definition.kind,
    label: definition.label,
    summary: definition.summary || '',
    readOnly: true,
    previewOnly: false,
    runtimeAuthority: 'backend_domain_contract',
    authority: 'observed_backend_contract',
    allowsActionExecution: false,
    allowsGenericStatusWrite: false,
    unknownStatePolicy: 'fail_closed',
    transitionAuthority,
    terminalPolicy,
    dimensions: normalizeRuleDimensions(definition.key),
    actionRules: getDevFlowActionRules(definition),
    lifecycleRules: definition.key === 'master.lifecycle' ? DEV_FLOW_MASTER_LIFECYCLE_RULES : Object.freeze([]),
    linearLifecycle: definition.linearLifecycle !== false,
    initialStates: freezeStrings(initialStates),
    terminalStates: freezeStrings(terminalStates),
    states,
    transitions,
    guard: definition.guard || '合法动作由后端领域合同判定。',
    action: null,
    permission: freezeStrings(permissions),
    factBoundary: definition.factBoundary,
    contractRef,
    schemaStatusRefs,
    sourceRefs,
    evidence: flowEvidence,
  })
}

const sourceDocumentEvidence = [
  evidence(
    'doc',
    STATUS_BOUNDARY_DOC,
    'Source Document 表达业务承诺，不替代库存、出货或财务事实。'
  ),
  evidence(
    'doc',
    STATUS_INDEX_DOC,
    '状态字典提供到业务规则的查阅入口。'
  ),
]

const factEvidence = [
  evidence(
    'doc',
    STATUS_BOUNDARY_DOC,
    'Fact 与 Ledger 只能由对应领域 usecase 写入和纠错。'
  ),
  evidence('doc', STATUS_INDEX_DOC, '状态字典提供查阅事实对象状态图和正式规则的入口。'),
]

function draftPostedCancelledDefinition({
  key,
  label,
  postedMeaning,
  sourceRefs,
  postAction,
  cancelAction,
  postPermission,
  cancelPermission,
}) {
  return {
    key,
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label,
    summary: `${label}从草稿过账；取消会保留正式冲销或处置证据。`,
    states: [
      state('DRAFT', '草稿', `这张${label}单已经填写，等核对后办理。`),
      state('POSTED', '已过账', postedMeaning),
      state('CANCELLED', '已取消', `这张${label}单已经撤销，可查原记录和撤销依据。`),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['CANCELLED'],
    transitions: [
      transition('DRAFT', 'POSTED', {
        guard: '来源、数量、版本和幂等条件由领域 usecase 校验。',
        action: postAction,
        permission: [postPermission],
        factBoundary: 'fact_ledger',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: '草稿取消必须提供领域动作要求的正式参数。',
        action: cancelAction,
        permission: [cancelPermission],
        factBoundary: 'fact_ledger',
      }),
      transition('POSTED', 'CANCELLED', {
        guard: '已过账取消必须在领域事务内反向处理已生效影响。',
        action: cancelAction,
        permission: [cancelPermission],
        factBoundary: 'fact_ledger',
      }),
    ],
    guard: '状态只能由命名领域动作推进，不提供通用状态写入口。',
    factBoundary: 'fact_ledger',
    sourceRefs,
    evidence: [
      ...factEvidence,
      evidence('code', sourceRefs[0], `${label}状态与命名 usecase。`),
      evidence('code', sourceRefs[1], `${label}事务与精确状态门禁。`),
    ],
  }
}

function immutableRedEntryDefinition({ key, label, sourceRefs, summary, postedMeaning, reversedMeaning }) {
  return {
    key,
    scopeKey: 'fact_ledger',
    kind: 'taxonomy',
    label,
    summary,
    states: [
      state('POSTED', '已过账', postedMeaning),
      state('REVERSED', '反向记录', reversedMeaning),
    ],
    initialStates: ['POSTED', 'REVERSED'],
    terminalStates: ['POSTED', 'REVERSED'],
    transitions: [],
    transitionAuthority: 'object-specific',
    guard: '原记录不可变；REVERSED 是引用原记录的新反向事实，不是原行改状态。',
    factBoundary: 'immutable_red_entry_fact',
    sourceRefs,
    evidence: [
      ...factEvidence,
      evidence('code', sourceRefs[0], `${label}状态和命名 usecase。`),
      evidence('code', sourceRefs[1], `${label}以不可变反向记录纠错。`),
    ],
  }
}

const FLOW_DEFINITIONS = [
  {
    key: 'source.engineering_material_request',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '工程用料审批',
    summary:
      '按订单和已确认 BOM 冻结应需数量，老板、财务两级审核后按厂商生成采购订单；库存与在途不自动抵扣。',
    states: [
      state('SUBMITTED', '待老板审核', '工程已提交用料，等老板核准。'),
      state('BOSS_APPROVED', '待财务审核', '老板已经同意，轮到财务核对用料。'),
      state('APPROVED', '已批准采购', '财务已批准，系统按供应商生成对应采购单。'),
      state('REJECTED', '已退回', '审核人退回用料，工程要按原因修改后再提交。'),
    ],
    initialStates: ['SUBMITTED'],
    terminalStates: ['APPROVED', 'REJECTED'],
    transitions: [
      transition('SUBMITTED', 'BOSS_APPROVED', {
        label: '老板批准用料',
        guard: '当前样品和材料与提交资料一致。',
        action: 'boss_review_engineering_material_request',
        permission: [PermissionCode.ENGINEERING_MATERIAL_BOSS_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('SUBMITTED', 'REJECTED', {
        label: '老板退回用料',
        guard: '老板填写退回原因。',
        action: 'boss_review_engineering_material_request',
        permission: [PermissionCode.ENGINEERING_MATERIAL_BOSS_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('BOSS_APPROVED', 'APPROVED', {
        label: '财务批准采购',
        guard:
          '另一位财务审批人核对冻结的订单、BOM、材料、厂商与应需数量；不可改量，批准后按厂商生成采购单。',
        action: 'finance_review_engineering_material_request',
        permission: [PermissionCode.ENGINEERING_MATERIAL_FINANCE_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('BOSS_APPROVED', 'REJECTED', {
        label: '财务退回用料',
        guard: '财务填写退回原因。',
        action: 'finance_review_engineering_material_request',
        permission: [PermissionCode.ENGINEERING_MATERIAL_FINANCE_APPROVE],
        factBoundary: 'source_document_only',
      }),
    ],
    factBoundary: 'source_document_only',
    sourceRefs: [
      'server/internal/biz/engineering_material_request.go',
      'server/internal/data/engineering_material_request_repo.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/data/engineering_material_request_repo.go',
        '审批记录与按厂商生成的采购源单在同一事务保存；采购数量取冻结应需数量，库存与在途不抵扣，也不生成收货事实。'
      ),
    ],
  },

  {
    key: 'source.sales_order',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '销售订单',
    summary: '销售承诺从草稿、提交、生效到关闭或取消。',
    states: [
      state('draft', '草稿', '销售正在整理客户要什么、多少件、何时交货。'),
      state('submitted', '已提交', '订单已交给相关岗位受理，等待生效。'),
      state('active', '已生效', '订单已经确认，可以按单准备生产和交付。'),
      state('closed', '已关闭', '这张订单的后续履约已结束，记录可供查阅。'),
      state('canceled', '已取消', '这张订单已撤销，后续不再按它办理。'),
    ],
    initialStates: ['draft'],
    terminalStates: ['closed', 'canceled'],
    transitions: [
      transition('draft', 'submitted', {
        guard: '草稿提交必须由正式销售订单受理流程发起。',
        action: 'start_sales_order_acceptance_process',
        permission: [PermissionCode.SALES_ORDER_SUBMIT],
        factBoundary: 'source_document_only',
      }),
      transition('submitted', 'active', {
        guard: '销售审批节点完成后，由 ProcessRuntime 白名单命令生效。',
        action: 'SalesOrderUsecase.ActivateSalesOrderForProcessCommand',
        permission: [PermissionCode.SALES_ORDER_ACTIVATE, PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('draft', 'canceled', {
        guard: '仅允许通过销售订单取消 usecase。',
        action: 'cancel_sales_order',
        permission: [PermissionCode.SALES_ORDER_CANCEL],
        factBoundary: 'source_document_only',
      }),
      transition('submitted', 'canceled', {
        guard: '仅允许通过销售订单取消 usecase。',
        action: 'cancel_sales_order',
        permission: [PermissionCode.SALES_ORDER_CANCEL],
        factBoundary: 'source_document_only',
      }),
      transition('active', 'closed', {
        guard: '关闭条件由销售订单领域 usecase 校验。',
        action: 'close_sales_order',
        permission: [PermissionCode.SALES_ORDER_CLOSE],
        factBoundary: 'source_document_only',
      }),
      transition('active', 'canceled', {
        guard: '取消条件由销售订单领域 usecase 校验。',
        action: 'cancel_sales_order',
        permission: [PermissionCode.SALES_ORDER_CANCEL],
        factBoundary: 'source_document_only',
      }),
    ],
    guard: '只有 draft 可编辑；状态变化不能证明任何 Fact 已过账。',
    factBoundary: 'source_document_only',
    sourceRefs: [
      'server/internal/core/status/sales_order.go',
      'server/internal/biz/sales_order.go',
      'server/internal/service/jsonrpc_sales_order_lifecycle.go',
    ],
    evidence: [
      ...sourceDocumentEvidence,
      evidence(
        'code',
        'server/internal/core/status/sales_order.go',
        '销售订单状态集合与合法转换 helper。'
      ),
    ],
  },
  {
    key: 'source.purchase_order',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '采购订单',
    summary: '采购承诺从草稿、提交、批准到关闭或取消。',
    states: [
      state('draft', '草稿', '采购正在填写要买的材料、数量和供应商。'),
      state('submitted', '已提交', '采购要求已经提交，等审批。'),
      state('approved', '已批准', '采购已获准，可以按仍开放的明细收货。'),
      state('closed', '已关闭', '这张采购单已经收尾，剩余明细不再继续收货。'),
      state('canceled', '已取消', '这张采购单已撤销。'),
    ],
    initialStates: ['draft', 'approved'],
    terminalStates: ['closed', 'canceled'],
    transitions: [
      transition('draft', 'submitted', {
        guard: '采购草稿经正式提交动作冻结。',
        action: 'submit_purchase_order',
        permission: [PermissionCode.PURCHASE_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('submitted', 'approved', {
        guard: '采购审批节点完成后执行唯一批准命令。',
        action: 'PurchaseOrderUsecase.ApprovePurchaseOrderForProcessCommand',
        permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('draft', 'canceled', {
        guard: '取消条件由采购订单领域 usecase 校验。',
        action: 'cancel_purchase_order',
        permission: [PermissionCode.PURCHASE_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('submitted', 'canceled', {
        guard: '取消条件由采购订单领域 usecase 校验。',
        action: 'cancel_purchase_order',
        permission: [PermissionCode.PURCHASE_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('approved', 'closed', {
        guard: '关闭条件由采购订单领域 usecase 校验。',
        action: 'close_purchase_order',
        permission: [PermissionCode.PURCHASE_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('approved', 'canceled', {
        guard: '取消条件由采购订单领域 usecase 校验。',
        action: 'cancel_purchase_order',
        permission: [PermissionCode.PURCHASE_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
    ],
    guard: '采购批准仍只是业务承诺，不生成采购入库或库存事实。',
    factBoundary: 'source_document_only',
    sourceRefs: [
      'server/internal/core/status/purchase_order.go',
      'server/internal/biz/purchase_order.go',
      'server/internal/service/jsonrpc_purchase_order_lifecycle.go',
    ],
    evidence: [
      ...sourceDocumentEvidence,
      evidence(
        'code',
        'server/internal/core/status/purchase_order.go',
        '采购订单状态集合与合法转换 helper。'
      ),
    ],
  },
  {
    key: 'source.outsourcing_order',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '委外订单',
    summary: '委外承诺从草稿、提交、确认到关闭或取消。',
    states: [
      state('draft', '草稿', '正在拟定外发给哪家工厂、做什么和做多少。'),
      state('submitted', '已提交', '加工合同已提交，等确认。'),
      state('confirmed', '已确认', '合同已确认，可按合同办理发料或工序外发。'),
      state('closed', '已关闭', '这份合同的后续加工业务已经收尾。'),
      state('canceled', '已取消', '这份加工合同已撤销。'),
    ],
    initialStates: ['draft'],
    terminalStates: ['closed', 'canceled'],
    transitions: [
      transition('draft', 'submitted', {
        guard: '仅正式委外提交动作可推进。',
        action: 'submit_outsourcing_order',
        permission: [PermissionCode.OUTSOURCING_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('submitted', 'confirmed', {
        guard: '仅正式委外确认动作可推进。',
        action: 'confirm_outsourcing_order',
        permission: [PermissionCode.OUTSOURCING_ORDER_CONFIRM],
        factBoundary: 'source_document_only',
      }),
      transition('draft', 'canceled', {
        guard: '取消条件由委外订单 usecase 校验。',
        action: 'cancel_outsourcing_order',
        permission: [PermissionCode.OUTSOURCING_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('submitted', 'canceled', {
        guard: '取消条件由委外订单 usecase 校验。',
        action: 'cancel_outsourcing_order',
        permission: [PermissionCode.OUTSOURCING_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('confirmed', 'closed', {
        guard: '关闭条件由委外订单 usecase 校验。',
        action: 'close_outsourcing_order',
        permission: [PermissionCode.OUTSOURCING_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('confirmed', 'canceled', {
        guard: '取消条件由委外订单 usecase 校验。',
        action: 'cancel_outsourcing_order',
        permission: [PermissionCode.OUTSOURCING_ORDER_UPDATE],
        factBoundary: 'source_document_only',
      }),
    ],
    guard: '委外确认不等于委外发料、回货、质检或应付事实。',
    factBoundary: 'source_document_only',
    sourceRefs: [
      'server/internal/biz/outsourcing_order.go',
      'server/internal/service/jsonrpc_outsourcing_order_lifecycle.go',
    ],
    evidence: [
      ...sourceDocumentEvidence,
      evidence(
        'code',
        'server/internal/biz/outsourcing_order.go',
        '委外订单状态常量、合法转换和 usecase 动作。'
      ),
    ],
  },
  {
    key: 'source.production_order',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '生产订单',
    summary: '生产承诺从草稿发布，随后关闭或受事实门禁取消。',
    states: [
      state('DRAFT', '草稿', '正在准备生产任务，尚未下达。'),
      state('RELEASED', '已发布', '生产任务已经下达，可以安排工序和批次。'),
      state('CLOSED', '已关闭', '这张生产单已经收尾。'),
      state('CANCELLED', '已取消', '生产安排已撤销，该单停止执行。'),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['CLOSED', 'CANCELLED'],
    transitions: [
      transition('DRAFT', 'RELEASED', {
        label: '下达生产单',
        guard: '发布会冻结正式生产需求并校验当前版本。',
        action: 'release_production_order',
        permission: [PermissionCode.PMC_PLAN_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('RELEASED', 'CLOSED', {
        guard: '关闭前校验 WIP、事实和关联任务门禁。',
        action: 'close_production_order',
        permission: [PermissionCode.PMC_PLAN_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: '取消必须提供正式原因并走生产订单 receipt。',
        action: 'cancel_production_order',
        permission: [PermissionCode.PMC_PLAN_UPDATE],
        factBoundary: 'source_document_only',
      }),
      transition('RELEASED', 'CANCELLED', {
        guard: '存在生效事实、WIP 或关联任务时失败关闭。',
        action: 'cancel_production_order',
        permission: [PermissionCode.PMC_PLAN_UPDATE],
        factBoundary: 'source_document_only',
      }),
    ],
    guard: '状态变化受 version、幂等 receipt 和事实关联门禁约束。',
    factBoundary: 'source_document_only',
    sourceRefs: [
      'server/internal/biz/production_order.go',
      'server/internal/data/production_order_repo.go',
      'server/internal/service/jsonrpc_production_order.go',
    ],
    evidence: [
      ...sourceDocumentEvidence,
      evidence(
        'code',
        'server/internal/biz/production_order.go',
        '生产订单 canonical 状态和命令。'
      ),
      evidence(
        'code',
        'server/internal/data/production_order_repo.go',
        '发布、关闭和取消的 CAS 与事实门禁。'
      ),
    ],
  },
  {
    key: 'source.order_item',
    scopeKey: 'source_document',
    kind: 'taxonomy',
    label: '销售 / 采购 / 委外订单行',
    summary: '订单行共享开放、关闭、取消词汇，但不存在跨源单的通用迁移器。',
    states: [
      state('open', '开放', '这行商品或材料还可按剩余数量继续办理。'),
      state('closed', '已关闭', '这行已经收尾，余量不再继续履行。'),
      state('canceled', '已取消', '这一行已撤销，请按单上其他有效明细办理。'),
    ],
    initialStates: ['open'],
    terminalStates: ['closed', 'canceled'],
    transitions: [],
    transitionAuthority: 'object-specific',
    linearLifecycle: false,
    guard: '行状态由所属源单 usecase 维护；目录不得伪造统一行级动作。',
    factBoundary: 'source_document_item_only',
    sourceRefs: [
      'server/internal/core/status/sales_order.go',
      'server/internal/core/status/purchase_order.go',
      'server/internal/biz/outsourcing_order.go',
    ],
    evidence: [
      ...sourceDocumentEvidence,
      evidence(
        'code',
        'server/internal/core/status/sales_order.go',
        '销售订单行状态集合。'
      ),
      evidence(
        'code',
        'server/internal/core/status/purchase_order.go',
        '采购订单行状态集合。'
      ),
    ],
  },
  {
    key: 'master.bom',
    scopeKey: 'masterdata_lifecycle',
    kind: 'state_machine',
    label: 'BOM 版本',
    summary: 'BOM 版本可以从草稿激活或归档，并允许归档版本重新激活。',
    states: [
      state('DRAFT', '草稿', '工程正在编制这版产品用料。'),
      state('ACTIVE', '生效', '这版用料清单已生效，可供业务选用。'),
      state('ARCHIVED', '已归档', '这版清单已收存，历史用料仍可追查。'),
    ],
    initialStates: ['DRAFT'],
    terminalStates: [],
    terminalPolicy: 'none_reactivatable',
    transitions: [
      transition('DRAFT', 'ACTIVE', {
        guard: '激活前校验 BOM 头、明细和引用完整性。',
        action: 'activate_bom_version',
        permission: [PermissionCode.BOM_ACTIVATE],
        factBoundary: 'master_data_only',
      }),
      transition('DRAFT', 'ARCHIVED', {
        guard: '归档只改变版本生命周期，不删除引用。',
        action: 'archive_bom_version',
        permission: [PermissionCode.BOM_UPDATE],
        factBoundary: 'master_data_only',
      }),
      transition('ACTIVE', 'ARCHIVED', {
        guard: '归档只改变版本生命周期，不删除引用。',
        action: 'archive_bom_version',
        permission: [PermissionCode.BOM_UPDATE],
        factBoundary: 'master_data_only',
      }),
      transition('ARCHIVED', 'ACTIVE', {
        guard: '重新激活仍需通过 BOM 领域校验。',
        action: 'activate_bom_version',
        permission: [PermissionCode.BOM_ACTIVATE],
        factBoundary: 'master_data_only',
      }),
    ],
    guard: 'BOM 生命周期不生成采购、生产、库存或成本事实。',
    factBoundary: 'master_data_only',
    sourceRefs: [
      'server/internal/biz/inventory.go',
      'server/internal/service/jsonrpc_bom.go',
      'server/internal/service/jsonrpc_bom_version.go',
    ],
    evidence: [
      evidence(
        'doc',
        STATUS_INDEX_DOC,
        '状态字典提供业务规则入口，可在状态流转中选择 BOM 版本。'
      ),
      evidence(
        'code',
        'server/internal/biz/inventory.go',
        'BOM 状态集合、创建初态和显式转换。'
      ),
    ],
  },
  {
    key: 'master.lifecycle',
    scopeKey: 'masterdata_lifecycle',
    kind: 'taxonomy',
    label: '主数据启停规则',
    summary: '材料、产品、客户、供应商与仓库按各自后端规则启停；BOM 归档见 BOM 版本规则。',
    states: [
      state('active', '启用', '办理新业务时，可按使用条件选用这条资料。'),
      state('inactive', '停用', '这条资料已停止供新业务选用，旧单仍可查。'),
    ],
    initialStates: [],
    terminalStates: [],
    transitions: [],
    transitionAuthority: 'object-specific',
    linearLifecycle: false,
    guard: '启停保留历史引用；仓库另查库存与默认仓依赖。按对象查看启停条件，本页不提供启停操作。',
    factBoundary: 'master_data_only',
    sourceRefs: [STATUS_INDEX_DOC],
    evidence: [
      evidence('doc', STATUS_INDEX_DOC, '状态字典提供业务规则入口，可在状态流转中选择主数据启停规则。'),
    ],
  },
  {
    key: 'workflow.task',
    scopeKey: 'workflow_task',
    kind: 'state_machine',
    label: 'Workflow 协同任务',
    summary: '任务表达可执行、阻塞、完成、退回或系统撤回；任务完成不替代业务事实。',
    states: [
      state('ready', '可执行', '已经轮到对应岗位办理这件事。'),
      state('blocked', '阻塞', '暂时还办不了，例如正在等来料检验结果。'),
      state('done', '已完成', '岗位已经办完这件事，实际入库、出货或账款到对应单据查看。'),
      state('rejected', '已退回', '经办人退回了这件事，可以查看退回原因。'),
      state('withdrawn', '已撤回', '来源业务或流程已收回这件待办。'),
    ],
    initialStates: ['ready', 'blocked'],
    terminalStates: ['done', 'rejected', 'withdrawn'],
    transitions: [
      transition('ready', 'blocked', {
        guard: '必须提供非空阻塞原因、version 和幂等键。',
        action: 'block_task_action',
        permission: [PermissionCode.WORKFLOW_TASK_UPDATE],
        factBoundary: 'workflow_only',
      }),
      transition('ready', 'done', {
        guard: '同时校验任务类型、责任池、owner/assignee、version 和幂等。',
        action: 'complete_task_action',
        permission: [PermissionCode.WORKFLOW_TASK_COMPLETE, PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'workflow_only',
      }),
      transition('ready', 'rejected', {
        guard: '必须提供非空退回原因、version 和幂等键。',
        action: 'reject_task_action',
        permission: [PermissionCode.WORKFLOW_TASK_REJECT],
        factBoundary: 'workflow_only',
      }),
      transition('blocked', 'ready', {
        guard: '处理说明选填；校验责任权限、version 和幂等键，清理当前阻塞原因并保留历史记录；仅恢复任务待处理。',
        action: 'resume_task_action',
        permission: [PermissionCode.WORKFLOW_TASK_UPDATE],
        factBoundary: 'workflow_only',
      }),
      transition('done', 'ready', {
        guard: '仅适用于由来源单据持续同步的待办。例如委外回货发起检验后，若检验草稿被取消，原来的发起检验待办重新可办。',
        action: 'syncFulfillmentTaskRecord',
        systemOnly: true,
        factBoundary: 'workflow_only',
        sourceRefs: ['server/internal/data/fulfillment_tasks.go', 'server/internal/data/fulfillment_tasks_test.go'],
      }),
      ...['ready', 'blocked'].map((from) => transition(from, 'withdrawn', {
        guard: '仅来源取消、流程终止或上游补偿恢复由系统撤回；校验来源、任务与节点版本，保留撤回原因；无通用人工撤回入口。',
        action: 'ProcessRuntime internal withdrawal',
        permission: [],
        systemOnly: true,
        factBoundary: 'workflow_only',
        sourceRefs: ['server/internal/data/process_runtime_source_resolution.go', 'server/internal/data/process_runtime_repo.go'],
      })),
    ],
    guard:
      '岗位待办显示谁还需要处理这件事。由单据派发的待办随来源重新核对，图中标有专用恢复动作。库存和欠款分别查看对应单据。',
    factBoundary: 'workflow_only',
    sourceRefs: [
      'server/internal/biz/workflow_metadata.go',
      'server/internal/biz/workflow.go',
      'server/internal/service/jsonrpc_workflow_task.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/biz/workflow_metadata.go',
        '五状态 registry、唯一公开转换图、系统撤回终态和动作权限。'
      ),
      evidence(
        'doc',
        STATUS_BOUNDARY_DOC,
        'Workflow 任务合同、API 边界和 Fact 禁区。'
      ),
    ],
  },
  {
    key: 'workflow.business_projection',
    scopeKey: 'business_projection',
    kind: 'projection',
    label: 'Workflow 业务进度投影',
    summary: '跨来源共用的阶段词汇，不是所有来源共享的线性状态机。',
    states: BUSINESS_STATUS_OPTIONS.map((item) =>
      state(item.key, item.label, item.summary)
    ),
    initialStates: [],
    terminalStates: [],
    transitions: [],
    transitionAuthority: 'derived-only',
    linearLifecycle: false,
    guard: '只有受控任务动作、ProcessRuntime 或领域 usecase 可以生产投影。',
    factBoundary: 'read_only_projection',
    schemaStatusRefs: [
      schemaStatusRef(
        'server/internal/data/model/schema/workflow_task.go',
        'business_status_key'
      ),
    ],
    sourceRefs: [
      'server/internal/biz/workflow_metadata.go',
      'server/internal/data/model/schema/workflow_business_state.go',
      'web/src/erp/config/workflowStatus.mjs',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/biz/workflow_metadata.go',
        '业务投影 canonical taxonomy。'
      ),
      evidence(
        'doc',
        STATUS_BOUNDARY_DOC,
        '业务进度投影不替代真实出货、对账或结算。'
      ),
      evidence(
        'ui_mapping',
        'web/src/erp/config/workflowStatus.mjs',
        '共享中文展示映射，不是运行时写入真源。'
      ),
    ],
  },
  {
    key: 'process.instance',
    scopeKey: 'process_runtime',
    kind: 'runtime',
    label: 'ProcessRuntime 实例',
    summary: '流程受阻可恢复；结束时另记成功、驳回、取消或补偿结果。',
    states: [
      state('active', '运行中', '这次流程正在推进，可查看目前轮到哪一步。'),
      state('completed', '已结束', '这次流程已经结束，具体是办成、驳回、取消还是抵消后结束，要看结束结果。'),
      state('blocked', '已阻塞', '流程遇到了阻碍，等负责岗位处理后继续。'),
    ],
    initialStates: ['active'],
    terminalStates: ['completed'],
    transitions: [
      transition('active', 'completed', {
        label: '结束流程',
        outcomeDimensionKey: 'resolution_kind',
        outcomeKeys: ['succeeded', 'rejected', 'cancelled', 'compensated'],
        guard: '选定路径按冻结流程合同结算后结束；来源取消或补偿恢复也可终止。必须同时读取 resolution_kind、原因与时间，completed 不表示一定成功。',
        action: 'ProcessRuntimeUsecase.CompleteProcessInstance',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('active', 'blocked', {
        guard: '节点或领域命令失败关闭时，runtime 原子阻塞实例。',
        action: 'ProcessRuntimeUsecase.BlockProcessInstance',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('blocked', 'active', {
        guard: '仅受控恢复动作，校验实例、节点和任务版本并记录非空恢复原因；保留原 attempt。',
        action: 'ProcessRuntimeUsecase.ResumeBlockedProcess',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('blocked', 'completed', {
        label: '取消或补偿后结束',
        outcomeDimensionKey: 'resolution_kind',
        outcomeKeys: ['cancelled', 'compensated'],
        guard: '仅正式来源取消或已确认补偿的恢复决策可终止；保留结束结果、原因、时间及下游撤回证据，不把阻塞改成成功。',
        action: 'ProcessRuntime source cancellation / compensation recovery',
        permission: [],
        factBoundary: 'orchestration_only',
        sourceRefs: ['server/internal/data/process_runtime_source_resolution.go', 'server/internal/data/process_runtime_repo.go'],
      }),
    ],
    guard: '实例状态由 runtime 内部推进，外部没有通用 set_status。',
    factBoundary: 'orchestration_only',
    sourceRefs: [
      'server/internal/biz/process_runtime.go',
      'server/internal/data/process_runtime_repo.go',
      'server/internal/data/model/schema/process_instance.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/biz/process_runtime.go',
        '流程实例状态、节点类型和运行时合同。'
      ),
      evidence(
        'doc',
        STATUS_BOUNDARY_DOC,
        'ProcessRuntime 只编排白名单领域命令。'
      ),
    ],
  },
  {
    key: 'process.node',
    scopeKey: 'process_runtime',
    kind: 'runtime',
    label: 'ProcessRuntime 节点 attempt',
    summary: '节点 attempt 从等待激活，可完成、阻塞后恢复，或由运行时撤回。',
    states: [
      state('waiting', '等待中', '前面的步骤还没走到这里。'),
      state('active', '运行中', '当前轮到这一步办理。'),
      state('completed', '已完成', '这一步已办完，后续走向取决于办理结果。'),
      state('blocked', '已阻塞', '这一步遇到了问题，原因和处理进展可查。'),
      state('withdrawn', '已撤回', '流程已收回这一步待办。'),
    ],
    initialStates: ['waiting'],
    terminalStates: ['completed', 'withdrawn'],
    transitions: [
      transition('waiting', 'active', {
        guard: '由 runtime 根据上游结果和冻结定义激活。',
        action: 'ProcessRuntimeUsecase.ActivateProcessNodeInstance',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('active', 'completed', {
        guard: '必须具备节点 outcome；领域命令还需 durable result 证据。',
        action: 'ProcessRuntimeUsecase.CompleteProcessNodeInstance',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('active', 'blocked', {
        guard: '阻塞原因、version 与领域命令 fingerprint 必须一致。',
        action: 'ProcessRuntimeUsecase.BlockProcessNodeAndInstance',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('blocked', 'active', {
        guard: '仅恢复原 attempt；必须记录恢复原因、操作者和 version。',
        action: 'ProcessRuntimeUsecase.ResumeBlockedProcess',
        permission: [],
        factBoundary: 'orchestration_only',
      }),
      transition('waiting', 'withdrawn', {
        guard: '仅来源取消、流程终止或上游补偿恢复可触发。',
        action: 'ProcessRuntime internal withdrawal',
        permission: [],
        systemOnly: true,
        factBoundary: 'orchestration_only',
      }),
      transition('active', 'withdrawn', {
        guard: '仅来源取消、流程终止或上游补偿恢复可触发。',
        action: 'ProcessRuntime internal withdrawal',
        permission: [],
        systemOnly: true,
        factBoundary: 'orchestration_only',
      }),
      transition('blocked', 'withdrawn', {
        guard: '仅来源取消、流程终止或上游补偿恢复可触发。',
        action: 'ProcessRuntime internal withdrawal',
        permission: [],
        systemOnly: true,
        factBoundary: 'orchestration_only',
      }),
    ],
    guard: 'node completed 只表示节点结算，不替代领域 Fact。',
    factBoundary: 'orchestration_only',
    sourceRefs: [
      'server/internal/biz/process_runtime.go',
      'server/internal/data/process_runtime_repo.go',
      'server/internal/data/model/schema/process_node_instance.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/biz/process_runtime.go',
        '节点状态、类型、attempt、outcome 和 durable command 证据。'
      ),
      evidence('doc', STATUS_BOUNDARY_DOC, '节点完成与领域事实必须分别取证。'),
    ],
  },
  ...[
    {
      key: 'fact.purchase_receipt',
      label: '采购入库',
      postedMeaning: '实际接收入库的数量已加入库存。',
      schemaPath: 'server/internal/data/model/schema/purchase_receipt.go',
      postAction: 'post_purchase_receipt',
      cancelAction: 'cancel_purchase_receipt',
      postPermission: [PermissionCode.WAREHOUSE_INBOUND_CONFIRM],
      cancelPermission: [PermissionCode.WAREHOUSE_INBOUND_CONFIRM],
      draftCancelAction: 'cancel_purchase_receipt_draft',
      draftCancelPermission: [PermissionCode.PURCHASE_RECEIPT_CANCEL_DRAFT],
    },
    {
      key: 'fact.purchase_return',
      label: '采购退货',
      postedMeaning: '已经按退货明细从采购库存中扣回相应数量。',
      schemaPath: 'server/internal/data/model/schema/purchase_return.go',
      postAction: 'post_purchase_return',
      cancelAction: 'cancel_purchase_return',
      postPermission: [PermissionCode.PURCHASE_RETURN_POST],
      cancelPermission: [PermissionCode.PURCHASE_RETURN_CANCEL],
    },
    {
      key: 'fact.purchase_receipt_adjustment',
      label: '采购入库调整',
      postedMeaning: '入库数量的差额已计入库存，可查到关联的原入库单。',
      schemaPath:
        'server/internal/data/model/schema/purchase_receipt_adjustment.go',
      postAction: 'post_purchase_receipt_adjustment',
      cancelAction: 'cancel_purchase_receipt_adjustment',
      postPermission: [PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_POST],
      cancelPermission: [PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_CANCEL],
    },
  ].map((item) => ({
    key: item.key,
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: item.label,
    summary: `${item.label}使用草稿、过账和取消的正式事实生命周期。`,
    states: [
      state('DRAFT', '草稿', `这张${item.label}单已经填写，等核对后办理。`),
      state('POSTED', '已过账', item.postedMeaning),
      state('CANCELLED', '已取消', `这张${item.label}单已经撤销，可查原记录和撤销依据。`),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['CANCELLED'],
    transitions: [
      transition('DRAFT', 'POSTED', {
        guard: '后端在领域事务内校验来源、数量、状态和库存影响。',
        action: item.postAction,
        permission: item.postPermission,
        factBoundary: 'fact_ledger',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: item.draftCancelAction
          ? '撤回入库草稿时，关联的待检记录和零余额预备批次一并收尾。'
          : '这张草稿尚未改变库存，经办人可按单据权限取消。',
        action: item.draftCancelAction || item.cancelAction,
        permission: item.draftCancelPermission || item.cancelPermission,
        factBoundary: 'fact_ledger',
      }),
      transition('POSTED', 'CANCELLED', {
        guard: '取消已过账事实必须在同一事实链写 REVERSAL。',
        action: item.cancelAction,
        permission: item.cancelPermission,
        factBoundary: 'fact_ledger',
      }),
    ],
    guard: '已过账记录不改回草稿、不物理删除。',
    factBoundary: 'fact_ledger',
    schemaStatusRefs: [schemaStatusRef(item.schemaPath)],
    sourceRefs: [
      'server/internal/core/status/posting_document.go',
      'server/internal/biz/purchase_receipt.go',
      'server/internal/biz/purchase_return.go',
      'server/internal/biz/purchase_receipt_adjustment.go',
      'server/internal/data/purchase_receipt_repo.go',
      'server/internal/data/purchase_return_repo.go',
      'server/internal/data/purchase_receipt_adjustment_repo.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/core/status/posting_document.go',
        '采购入库、退货和调整共享的精确状态转换 helper。'
      ),
    ],
  })),
  {
    key: 'fact.quality_inspection',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '质量检验',
    summary:
      '来料登记自动建立待检记录；IQC 逐项记录要求、实测、全检或抽检与结果，再办理判定。',
    states: [
      state('DRAFT', '草稿', '已经开了检验单，等补齐并提交。'),
      state('SUBMITTED', '已提交', '检验单已提交，等品质人员给出结论。'),
      state('PASSED', '已通过', '品质已同意接收，具体看结果是合格还是让步接收。'),
      state('REJECTED', '不通过', '品质判定无法接收，按来源办理退货、返工等处置。'),
      state('CANCELLED', '已取消', '这次检验已撤销。'),
    ],
    initialStates: ['DRAFT', 'SUBMITTED'],
    terminalStates: ['PASSED', 'REJECTED', 'CANCELLED'],
    transitions: [
      transition('DRAFT', 'SUBMITTED', {
        guard: '提交前校验正式检验来源和必填数据。',
        action: 'submit_quality_inspection',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        factBoundary: 'fact_ledger',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: '草稿质检只能通过正式取消动作终止。',
        action: 'cancel_quality_inspection',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        factBoundary: 'fact_ledger',
      }),
      transition('SUBMITTED', 'PASSED', {
        guard:
          '来料必须保留实际检查项目；未检不能通过，异常项只允许拒收或有理由的让步接收。',
        action: 'pass_quality_inspection',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        factBoundary: 'fact_ledger',
      }),
      transition('SUBMITTED', 'REJECTED', {
        guard: '通过正式质检操作记录判定结果。',
        action: 'reject_quality_inspection',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        factBoundary: 'fact_ledger',
      }),
      transition('SUBMITTED', 'CANCELLED', {
        guard: '取消已提交检验前，须通过质检业务规则校验。',
        action: 'cancel_quality_inspection',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        factBoundary: 'fact_ledger',
      }),
    ],
    guard: 'Workflow 质检任务完成不等于 Quality Fact 已判定。',
    factBoundary: 'fact_ledger',
    schemaStatusRefs: [
      schemaStatusRef(
        'server/internal/data/model/schema/quality_inspection.go'
      ),
    ],
    sourceRefs: [
      'server/internal/core/status/quality_inspection.go',
      'server/internal/biz/quality_inspection.go',
      'server/internal/service/jsonrpc_quality.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/core/status/quality_inspection.go',
        '质检提交、判定和取消的精确转换。'
      ),
    ],
  },
  {
    key: 'fact.shipment',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '出货单',
    summary: '出货单由草稿确认出货；取消时写库存 REVERSAL。',
    states: [
      state('DRAFT', '草稿', '仓库已开出货单，等核对货物和放行条件。'),
      state('SHIPPED', '已出货', '货物已按这张单出库，出货数量和库存扣减已登记。'),
      state('CANCELLED', '已取消', '这次出货已撤销，若已出库则会留下库存冲回记录。'),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['CANCELLED'],
    transitions: [
      transition('DRAFT', 'SHIPPED', {
        guard: '重新校验财务放行、质检、来源数量、预留和可用库存。',
        action: 'ship_shipment',
        permission: [PermissionCode.SHIPMENT_SHIP],
        factBoundary: 'fact_ledger',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: '草稿出货取消必须走正式领域动作。',
        action: 'cancel_shipment',
        permission: [PermissionCode.SHIPMENT_CANCEL],
        factBoundary: 'fact_ledger',
      }),
      transition('SHIPPED', 'CANCELLED', {
        guard: '取消已出货单必须在同一事务写库存 REVERSAL。',
        action: 'cancel_shipment',
        permission: [PermissionCode.SHIPMENT_CANCEL],
        factBoundary: 'fact_ledger',
      }),
    ],
    guard: 'shipping_released 只是协同投影，不是 SHIPPED。',
    factBoundary: 'fact_ledger',
    schemaStatusRefs: [
      schemaStatusRef('server/internal/data/model/schema/shipment.go'),
    ],
    sourceRefs: [
      'server/internal/core/status/shipment.go',
      'server/internal/biz/operational_fact_shipment.go',
      'server/internal/service/jsonrpc_operational_fact_shipment.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/core/status/shipment.go',
        '出货与取消的精确状态转换。'
      ),
      evidence(
        'doc',
        STATUS_BOUNDARY_DOC,
        '出货放行、真实 SHIPPED 和库存流水必须分层。'
      ),
    ],
  },
  ...[
    {
      key: 'fact.production',
      usecaseSource: 'server/internal/biz/operational_fact_production.go',
      label: '生产事实',
      postedMeaning: '本次领料、余料退仓、完工入库或返工已按单据类型过账，可查到对应数量和批次。',
      postAction: 'post_production_fact',
      cancelAction: 'cancel_production_fact',
      postPermission: [PermissionCode.PRODUCTION_FACT_POST],
      cancelPermission: [PermissionCode.PRODUCTION_FACT_CANCEL],
    },
    {
      key: 'fact.outsourcing',
      usecaseSource: 'server/internal/biz/operational_fact_outsourcing.go',
      label: '委外事实',
      postedMeaning: '本次委外发料或回货已经登记，相关数量和批次可追查。',
      postAction: 'post_outsourcing_fact',
      cancelAction: 'cancel_outsourcing_fact',
      postPermission: [PermissionCode.OUTSOURCING_FACT_POST],
      cancelPermission: [PermissionCode.OUTSOURCING_FACT_CANCEL],
    },
  ].map((item) => ({
    key: item.key,
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: item.label,
    summary: `${item.label}使用草稿、过账和取消生命周期。`,
    states: [
      state('DRAFT', '草稿', `这张${item.label}单已经填写，等核对后办理。`),
      state('POSTED', '已过账', item.postedMeaning),
      state('CANCELLED', '已取消', `这张${item.label}单已经撤销，可查原记录和撤销依据。`),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['CANCELLED'],
    transitions: [
      transition('DRAFT', 'POSTED', {
        guard: '来源、数量、批次和关联门禁由领域事务校验。',
        action: item.postAction,
        permission: item.postPermission,
        factBoundary: 'fact_ledger',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: '仅合法生产单或委外订单来源的草稿，校验来源、版本、原因与幂等；不生成库存冲正，释放对应草稿占用并保留审计。',
        action: item.cancelAction,
        permission: item.cancelPermission,
        factBoundary: 'fact_ledger',
        sourceRefs: ['server/internal/data/operational_fact_draft_cancellation_test.go'],
      }),
      transition('POSTED', 'CANCELLED', {
        guard: '取消通过对应领域 usecase 保留冲正与审计证据。',
        action: item.cancelAction,
        permission: item.cancelPermission,
        factBoundary: 'fact_ledger',
      }),
    ],
    guard: 'Fact 不能由 Workflow payload 或页面状态补造。',
    factBoundary: 'fact_ledger',
    sourceRefs: [
      item.usecaseSource,
      'server/internal/service/jsonrpc_operational_fact.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        item.usecaseSource,
        `${item.label}的过账和取消用例。`
      ),
    ],
  })),
  {
    key: 'fact.stock_reservation',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '库存预留',
    summary: 'ACTIVE 预留只能释放、消费或取消。',
    states: [
      state('ACTIVE', '生效', '库存中的这部分数量已留给指定业务。'),
      state('RELEASED', '已释放', '原先留用的数量已解除占用。'),
      state('CONSUMED', '已消耗', '这份预留已用于实际出库。'),
      state('CANCELLED', '已取消', '这笔预留安排已撤销。'),
    ],
    initialStates: ['ACTIVE'],
    terminalStates: ['RELEASED', 'CONSUMED', 'CANCELLED'],
    transitions: [
      transition('ACTIVE', 'RELEASED', {
        label: '释放预留库存',
        guard: '释放必须走预留领域 usecase。',
        action: 'release_stock_reservation',
        permission: [PermissionCode.STOCK_RESERVATION_RELEASE],
        factBoundary: 'fact_ledger',
      }),
      transition('ACTIVE', 'CONSUMED', {
        label: '出库使用预留量',
        guard: '仅正式出货事务可以消费匹配的 ACTIVE 预留。',
        action: 'OperationalFactUsecase.ConsumeStockReservationForShipment',
        permission: [PermissionCode.SHIPMENT_SHIP],
        factBoundary: 'fact_ledger',
      }),
      transition('ACTIVE', 'CANCELLED', {
        guard: '取消由来源失效或正式领域动作决定，不开放通用写入。',
        action: 'OperationalFactUsecase.CancelStockReservation',
        permission: [],
        factBoundary: 'fact_ledger',
      }),
    ],
    guard: '预留影响可用量，但不替代追加式 inventory_txns。',
    factBoundary: 'fact_ledger',
    sourceRefs: [
      'server/internal/biz/operational_fact_reservation.go',
      'server/internal/data/operational_fact_repo.go',
      'server/internal/service/jsonrpc_operational_fact_reservation.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/biz/operational_fact.go',
        '库存预留精确状态集合。'
      ),
    ],
  },
  {
    key: 'fact.finance',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '业务财务事实',
    summary:
      '财务事实从草稿过账或取消；对账可显式完成，应收应付由收付款核销、红冲或冲正派生结清，也会在反向动作恢复未结余额后重开。',
    states: [
      state('DRAFT', '草稿', '财务已开单，金额和来源等财务核对。'),
      state('POSTED', '已过账', '这笔财务记录已正式入账，应收或应付从此计入账款。'),
      state('SETTLED', '已结清', '应收或应付的剩余金额是 0 元，单笔核对单上的这个状态表示核对完成。'),
      state('CANCELLED', '已取消', '财务已取消这张单，仍可查到原记录和取消原因。'),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['CANCELLED'],
    transitions: [
      transition('DRAFT', 'POSTED', {
        guard: '财务核对这笔记录来自哪张业务单，确认往来单位、币种和金额后办理。',
        action: 'post_finance_fact',
        permission: [
          PermissionCode.FINANCE_RECEIVABLE_CONFIRM,
          PermissionCode.FINANCE_PAYABLE_CONFIRM,
          PermissionCode.FINANCE_INVOICE_CONFIRM,
          PermissionCode.FINANCE_RECONCILIATION_CONFIRM,
        ],
        factBoundary: 'fact_ledger',
      }),
      transition('DRAFT', 'CANCELLED', {
        guard: '草稿有明确的来源单据时，财务可以填写原因作废。此时账款尚未生效。',
        action: 'cancel_finance_fact',
        permission: [PermissionCode.FINANCE_RECEIVABLE_CONFIRM, PermissionCode.FINANCE_PAYABLE_CONFIRM, PermissionCode.FINANCE_INVOICE_CONFIRM, PermissionCode.FINANCE_RECONCILIATION_CONFIRM],
        factBoundary: 'fact_ledger',
        sourceRefs: ['server/internal/data/operational_fact_draft_cancellation_test.go'],
      }),
      transition('POSTED', 'SETTLED', {
        label: '余额归零或完成核对',
        guard:
          '应收或应付的剩余金额归零后，系统自动记为已结清。单笔核对由财务确认完成。发票只办理过账或取消。',
        action:
          'settle_finance_fact / execute_finance_payment_post / create_finance_credit_note',
        permission: [
          PermissionCode.FINANCE_RECONCILIATION_CONFIRM,
          PermissionCode.FINANCE_PAYMENT_POST,
          PermissionCode.FINANCE_CREDIT_NOTE_CREATE,
        ],
        factBoundary: 'fact_ledger',
      }),
      transition('SETTLED', 'POSTED', {
        label: '应收应付恢复余额',
        guard:
          '只适用于应收或应付。撤销原来的抵扣、冲销收付款、冲回账款调整，或调增采购应付后，只要又有金额待收或待付，系统就自动恢复到已过账。',
        action: 'reverse_finance_payment / reverse_finance_credit_note / reverse_finance_allocation / create_finance_source_adjustment',
        permission: [PermissionCode.FINANCE_PAYMENT_REVERSE, PermissionCode.FINANCE_CREDIT_NOTE_REVERSE, PermissionCode.FINANCE_CREDIT_NOTE_CREATE],
        factBoundary: 'fact_ledger',
      }),
      transition('POSTED', 'CANCELLED', {
        guard: '先处理仍然有效的单笔核对、款项抵扣和账款调整，再填写原因取消。可以追查原过账时间和取消人。',
        action: 'cancel_finance_fact',
        permission: [
          PermissionCode.FINANCE_RECEIVABLE_CONFIRM,
          PermissionCode.FINANCE_PAYABLE_CONFIRM,
          PermissionCode.FINANCE_INVOICE_CONFIRM,
          PermissionCode.FINANCE_RECONCILIATION_CONFIRM,
        ],
        factBoundary: 'fact_ledger',
      }),
      transition('SETTLED', 'CANCELLED', {
        label: '仅取消已完成的核对单',
        guard: '只适用于已完成的单笔核对。财务填写取消原因，系统保留原过账和完成核对的时间、人员。',
        action: 'cancel_finance_fact',
        permission: [PermissionCode.FINANCE_RECONCILIATION_CONFIRM],
        factBoundary: 'fact_ledger',
        sourceRefs: ['server/internal/data/finance_fact_cancel_audit_postgres_test.go'],
      }),
    ],
    guard:
      '这张图包括应收、应付、发票和单笔核对。看欠款是否结清时，查应收或应付的剩余金额。实际收了或付了多少钱，看收付款单。',
    factBoundary: 'fact_ledger',
    sourceRefs: [
      'server/internal/biz/operational_fact_finance.go',
      'server/internal/data/model/schema/finance_fact.go',
      'server/internal/service/jsonrpc_operational_fact_finance.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/data/operational_fact_finance_payment_repo.go',
        '应收应付结清由收付款分配与红冲后的余额重算派生。'
      ),
      evidence(
        'schema',
        'server/internal/data/model/schema/finance_fact.go',
        '财务事实状态 CHECK、取消审计束和不可变字段。'
      ),
    ],
  },
  {
    key: 'fact.inventory_lot',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '库存批次',
    summary: '批次可用、冻结、拒收和停用受余额门禁约束。',
    states: [
      state('ACTIVE', '可用', '这批货可以按库位、可用数量等条件使用。'),
      state('HOLD', '冻结', '这批货已被暂时冻结，等检验或处理。'),
      state('REJECTED', '拒收', '这批货已被拒收，等按原因处置。'),
      state('DISABLED', '停用', '这个库存批次已停止使用。'),
    ],
    initialStates: ['ACTIVE'],
    terminalStates: ['DISABLED'],
    transitions: [
      transition('ACTIVE', 'HOLD', {
        guard: '由库存批次领域动作冻结。',
        action: 'InventoryUsecase.ChangeInventoryLotStatus',
        permission: [],
        factBoundary: 'fact_ledger',
      }),
      transition('HOLD', 'ACTIVE', {
        guard: '由库存批次领域动作解除冻结。',
        action: 'InventoryUsecase.ChangeInventoryLotStatus',
        permission: [],
        factBoundary: 'fact_ledger',
      }),
      transition('HOLD', 'REJECTED', {
        guard: '拒收判定必须保留正式质检或处置依据。',
        action: 'InventoryUsecase.ChangeInventoryLotStatus',
        permission: [],
        factBoundary: 'fact_ledger',
      }),
      transition('REJECTED', 'ACTIVE', {
        guard: '恢复可用必须走库存批次领域校验。',
        action: 'InventoryUsecase.ChangeInventoryLotStatus',
        permission: [],
        factBoundary: 'fact_ledger',
      }),
      transition('REJECTED', 'HOLD', {
        guard: '恢复为冻结必须走库存批次领域校验。',
        action: 'InventoryUsecase.ChangeInventoryLotStatus',
        permission: [],
        factBoundary: 'fact_ledger',
      }),
      ...['ACTIVE', 'HOLD', 'REJECTED'].map((from) =>
        transition(from, 'DISABLED', {
          guard: '只有批次余额不为正时才允许停用。',
          action: 'InventoryUsecase.ChangeInventoryLotStatus',
          permission: [],
          factBoundary: 'fact_ledger',
        })
      ),
    ],
    guard: '未知状态或正余额停用请求一律失败关闭。',
    factBoundary: 'fact_ledger',
    schemaStatusRefs: [
      schemaStatusRef('server/internal/data/model/schema/inventory_lot.go'),
    ],
    sourceRefs: [
      'server/internal/core/status/inventory_lot.go',
      'server/internal/biz/inventory.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/core/status/inventory_lot.go',
        '库存批次状态集合、转换和正余额停用门禁。'
      ),
    ],
  },
  {
    key: 'fact.production_wip_batch',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '生产在制批次',
    summary: '在制批次由命名工序动作和正式质量关口推进。',
    states: [
      state('PLANNED', '待安排', '这批在制品等安排到工序。'),
      state('SPLIT', '已拆分', '原批次已拆为子批，进度看各个子批。'),
      state('IN_PROGRESS', '本厂加工中', '这批正在本厂的工序加工。'),
      state('OUTSOURCED', '委外加工中', '这批已经外发，等加工厂回货。'),
      state('WAITING_QUALITY', '待质量判定', '本工序已交回或完工，等品质给出结论。'),
      state('ACCEPTED', '已接收', '这批可以交下一步，需检的已判定合格或办妥让步接收。'),
      state('REJECTED', '不通过', '这批未通过检验，等处理质量问题。'),
      state('CANCELLED', '已取消', '这批因撤销、报废、返工或重做而停止办理。'),
    ],
    initialStates: ['PLANNED'],
    terminalStates: ['SPLIT'],
    transitions: [
      transition('PLANNED', 'SPLIT', {
        guard: '拆分数量、来源批次和幂等 receipt 必须通过领域校验。',
        action: 'execute_production_wip_action:SPLIT_BATCH',
        permission: [PermissionCode.PRODUCTION_WIP_ASSIGN],
        factBoundary: 'production_wip',
      }),
      transition('PLANNED', 'IN_PROGRESS', {
        guard: '执行模式必须为 IN_HOUSE，包材和工序前置条件均满足。',
        action: 'execute_production_wip_action:START_OPERATION',
        permission: [PermissionCode.PRODUCTION_WIP_EXECUTE],
        factBoundary: 'production_wip',
      }),
      transition('PLANNED', 'OUTSOURCED', {
        guard: '执行模式必须为 OUTSOURCED 且存在合法委外分配。',
        action: 'execute_production_wip_action:START_OPERATION',
        permission: [PermissionCode.PRODUCTION_WIP_EXECUTE],
        factBoundary: 'production_wip',
      }),
      transition('PLANNED', 'CANCELLED', {
        label: '撤回未开工批次',
        guard: '有分派权限时可取消未开工批次。生产冲正返工或重做处置时，系统也会撤回该处置创建的未开工批次。',
        action: 'execute_production_wip_action:CANCEL_BATCH / reverse_production_exception',
        permission: [PermissionCode.PRODUCTION_WIP_ASSIGN, PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'production_wip',
      }),
      ...['IN_PROGRESS', 'OUTSOURCED'].flatMap((from) => [
        transition(from, 'WAITING_QUALITY', {
          label: from === 'OUTSOURCED' ? '回货后送检' : '完工后送检',
          guard: '工序完成且冻结路线包含必需质量关口。',
          action:
            from === 'IN_PROGRESS'
              ? 'execute_production_wip_action:COMPLETE_OPERATION'
              : 'execute_production_wip_action:RECEIVE_OUTSOURCING_RETURN',
          permission: [PermissionCode.PRODUCTION_WIP_EXECUTE],
          factBoundary: 'production_wip',
        }),
        transition(from, 'ACCEPTED', {
          label: from === 'OUTSOURCED' ? '回货后接收' : '完工后接收',
          guard: '工序完成且冻结路线不要求质量关口。',
          action:
            from === 'IN_PROGRESS'
              ? 'execute_production_wip_action:COMPLETE_OPERATION'
              : 'execute_production_wip_action:RECEIVE_OUTSOURCING_RETURN',
          permission: [PermissionCode.PRODUCTION_WIP_EXECUTE],
          factBoundary: 'production_wip',
        }),
      ]),
      ...[
        ['WAITING_QUALITY', '让步后继续检验', '批准的让步只覆盖本次拒收的检验，仍有下一项必检项目时，系统创建下一张待检单。'],
        ['ACCEPTED', '让步接收', '执行已批准的整批让步方案，且本次已是最后一项必检项目。'],
        ['CANCELLED', '结束原批次', '执行已批准的报废、返工或重做方案。返工和重做另外创建批次承接后续生产。'],
      ].map(([to, label, guard]) => transition('REJECTED', to, {
        label,
        guard,
        action: 'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand',
        responsibilityMode: 'system',
        permission: [PermissionCode.WORKFLOW_TASK_COMPLETE, PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'production_wip_batch_and_event',
      })),
      ...[
        ['ACCEPTED', '撤销最后一项检验的让步', '仅可冲正原来执行的让步，须核对批次数量、后续使用和检验依据。'],
        ['CANCELLED', '撤销报废、返工或重做', '冲正原来的处置，并处理对应库存影响。返工或重做还要求新建的批次仍可撤回。'],
      ].map(([from, label, guard]) => transition(from, 'REJECTED', {
        label,
        guard,
        action: 'reverse_production_exception',
        responsibilityMode: 'system',
        permission: [PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'production_wip_batch_and_event',
      })),
      transition('WAITING_QUALITY', 'ACCEPTED', {
        guard: '品质完成全部适用的冻结质量关口并正式判定 PASS 后，由质检事务自动回写为已接收；没有额外的手工接收步骤。',
        action: 'updateProductionWIPBatchQualityStatus',
        responsibilityMode: 'system',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        factBoundary: 'quality_fact_updates_wip',
      }),
      transition('WAITING_QUALITY', 'REJECTED', {
        label: '判为不合格或撤销上次让步',
        guard: '品质判本次检验不合格时，系统记为拒收。生产冲正前一次已执行的让步时，下一张检验单必须仍是未办理的草稿，系统撤回它并恢复原批拒收。',
        action: 'updateProductionWIPBatchQualityStatus / reverse_production_exception',
        responsibilityMode: 'system',
        permission: [PermissionCode.QUALITY_INSPECTION_UPDATE, PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'production_wip_batch_and_event',
      }),
    ],
    guard: '图中每个节点都指同一批在制品。拆分、返工或重做产生的新批次各自记录进度。',
    factBoundary: 'production_wip',
    sourceRefs: [
      'server/internal/biz/production_wip.go',
      'server/internal/data/production_wip_repo.go',
      'server/internal/data/production_exception_decision_repo.go',
      'server/internal/data/production_wip_quality_concession.go',
      'server/internal/data/quality_inspection_repo.go',
      'server/internal/service/jsonrpc_production_wip.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/biz/production_wip.go',
        '在制状态、命名动作、合法转换和关闭门禁。'
      ),
      evidence(
        'code',
        'server/internal/data/quality_inspection_repo.go',
        'WAITING_QUALITY 到 ACCEPTED / REJECTED 的事务写入。'
      ),
    ],
  },
  {
    key: 'fact.production_packaging_confirmation',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '生产包材确认',
    summary: '包材版面确认只允许从待确认推进为已确认。',
    states: [
      state('PENDING', '待确认', '业务还要核对这批货使用的包材。'),
      state('CONFIRMED', '已确认', '所用包材已经确认，实际包装进度另看仓库办理记录。'),
    ],
    initialStates: ['PENDING'],
    terminalStates: ['CONFIRMED'],
    transitions: [
      transition('PENDING', 'CONFIRMED', {
        guard: '包材版本快照、生产订单行、version 和 receipt 必须匹配。',
        action: 'execute_production_wip_action:CONFIRM_PACKAGING_MATERIAL',
        permission: [PermissionCode.PRODUCTION_PACKAGING_MATERIAL_CONFIRM],
        factBoundary: 'production_confirmation',
      }),
    ],
    guard: '确认记录不能由页面直接改写或回退。',
    factBoundary: 'production_confirmation',
    sourceRefs: [
      'server/internal/biz/production_wip.go',
      'server/internal/data/production_wip_repo.go',
      'server/internal/service/jsonrpc_production_wip.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/biz/production_wip.go',
        '包材确认状态和精确 NextProductionPackagingConfirmationStatus。'
      ),
    ],
  },
  {
    key: 'source.production_exception_decision',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '生产异常决策',
    summary: '异常申请在来源单据上记录正式批准、拒绝或取消决定。',
    states: [
      state('SUBMITTED', '已提交', '异常处理方案已提交，等审批。'),
      state('APPROVED', '已批准', '方案已获准，可按批准的数量和方式办理。'),
      state('REJECTED', '已拒绝', '审批人已拒绝这次方案。'),
      state('CANCELLED', '已取消', '申请人在审批完成前收回了方案。'),
    ],
    initialStates: ['SUBMITTED'],
    terminalStates: ['APPROVED', 'REJECTED', 'CANCELLED'],
    transitions: [
      transition('SUBMITTED', 'APPROVED', {
        guard:
          '审批人不得为申请人；批准数量、当前 version、流程节点和原因必须合法。',
        action:
          'OperationalFactUsecase.ApproveProductionExceptionForProcessCommand',
        permission: [PermissionCode.PRODUCTION_EXCEPTION_APPROVE, PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'source_document_decision_only',
      }),
      transition('SUBMITTED', 'REJECTED', {
        guard:
          '审批人不得为申请人；拒绝必须提供正式原因并匹配当前 version 和流程节点。',
        action:
          'OperationalFactUsecase.RejectProductionExceptionForProcessCommand',
        permission: [PermissionCode.PRODUCTION_EXCEPTION_APPROVE, PermissionCode.WORKFLOW_TASK_REJECT],
        factBoundary: 'source_document_decision_only',
      }),
      transition('SUBMITTED', 'CANCELLED', {
        guard: '取消必须提供正式原因并匹配当前 version；生产只能撤回超领，销售只能撤回质量异常方案。',
        action: 'cancel_production_exception',
        permission: [PermissionCode.PRODUCTION_EXCEPTION_SUBMIT, PermissionCode.PRODUCTION_OVER_ISSUE_SUBMIT],
        factBoundary: 'source_document_decision_only',
      }),
    ],
    guard: 'APPROVED 只表示决策完成，不证明异常影响已执行。',
    factBoundary: 'source_document_decision_only',
    sourceRefs: [
      'server/internal/biz/production_exception_decision.go',
      'server/internal/biz/production_exception_process_command.go',
      'server/internal/data/production_exception_decision_repo.go',
      'server/internal/service/jsonrpc_operational_fact_exception.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/data/production_exception_decision_repo.go',
        '异常决策仅允许从 SUBMITTED 进入三个决策终态。'
      ),
    ],
  },
  {
    key: 'source.production_exception_execution',
    scopeKey: 'source_document',
    kind: 'state_machine',
    label: '生产异常执行与额度状态',
    summary:
      '同一来源单据记录质量处置是否执行，以及超领额度是否仍有效或已撤销。',
    states: [
      state('PENDING', '待执行或额度有效', '待批准后执行质量处置，超领按获批额度办理。'),
      state('APPLIED', '处置已执行', '已按批准的方案办理报废、让步接收、返工或重做。'),
      state('REVERSED', '已冲正', '这次处置的影响已抵消，或未使用的超领额度已撤销。'),
    ],
    initialStates: ['PENDING'],
    terminalStates: ['REVERSED'],
    transitions: [
      transition('PENDING', 'APPLIED', {
        guard:
          '批准后由生产执行报废、让步、返工或重做。超领通过正常领料使用批准额度。',
        action:
          'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand',
        permission: [PermissionCode.WORKFLOW_TASK_COMPLETE, PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'source_document_execution_status_and_wip_effect',
      }),
      transition('PENDING', 'REVERSED', {
        guard:
          '仅未被正常领料消费的超领额度可直接撤销；必须匹配当前 version、actor 和非空原因。',
        action: 'reverse_production_exception',
        permission: [PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'source_document_allowance_reversal_only',
      }),
      transition('APPLIED', 'REVERSED', {
        guard:
          '已执行的质量处置可按原影响申请冲正，须核对在制批次、库存和下游依赖，填写原因。',
        action: 'reverse_production_exception',
        permission: [PermissionCode.PRODUCTION_FACT_POST],
        factBoundary: 'source_document_execution_status_and_wip_reversal',
      }),
    ],
    guard:
      'execution_status 是生产异常来源单据的子状态；它不能冒充 Fact，也不能由决策状态或 Workflow task 状态替代。',
    factBoundary: 'source_document_execution_status_only',
    sourceRefs: [
      'server/internal/biz/production_exception_decision.go',
      'server/internal/biz/production_exception_process_command.go',
      'server/internal/data/production_exception_decision_repo.go',
      'server/internal/service/jsonrpc_operational_fact_exception.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/data/production_exception_decision_repo.go',
        '同一生产异常单上的执行、额度撤销和在制冲正门禁。'
      ),
    ],
  },
  draftPostedCancelledDefinition({
    key: 'fact.purchase_rejection_disposition',
    label: '采购拒收处置',
    postedMeaning: '本次退厂或补换处置已按拒收行登记，可查看相应的剩余待处理量。',
    sourceRefs: [
      'server/internal/biz/purchase_rejection_disposition.go',
      'server/internal/data/purchase_rejection_disposition_repo.go',
      'server/internal/service/jsonrpc_purchase_rejection_disposition.go',
    ],
    postAction: 'post_purchase_rejection_disposition',
    cancelAction: 'cancel_purchase_rejection_disposition',
    postPermission: PermissionCode.PURCHASE_RETURN_POST,
    cancelPermission: PermissionCode.PURCHASE_RETURN_CANCEL,
  }),
  draftPostedCancelledDefinition({
    key: 'fact.outsourcing_return_disposition',
    label: '委外回货处置',
    postedMeaning: '委外回货的异常处置已登记，可从回货记录追查处理结果。',
    sourceRefs: [
      'server/internal/biz/outsourcing_return_disposition.go',
      'server/internal/data/outsourcing_return_disposition_repo.go',
      'server/internal/service/jsonrpc_operational_fact_outsourcing.go',
    ],
    postAction: 'post_outsourcing_return_disposition',
    cancelAction: 'cancel_outsourcing_return_disposition',
    postPermission: PermissionCode.OUTSOURCING_FACT_POST,
    cancelPermission: PermissionCode.OUTSOURCING_FACT_CANCEL,
  }),
  {
    key: 'fact.finance_payment',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '收付款单',
    summary: '收付款单先审批或退回，批准后过账并生成核销，已过账单只能冲正。',
    states: [
      state('DRAFT', PAYMENT_STATUS_META.DRAFT[0], '收款或付款已登记，等审批。'),
      state('APPROVED', PAYMENT_STATUS_META.APPROVED[0], '审批已通过，等财务确认实际收付并入账。'),
      state('REJECTED', PAYMENT_STATUS_META.REJECTED[0], '审批人已退回这张收付款单。'),
      state('POSTED', PAYMENT_STATUS_META.POSTED[0], '财务已把实际收款或付款记入账中。'),
      state('REVERSED', PAYMENT_STATUS_META.REVERSED[0], '财务已抵消这笔登记的影响，原单和冲销记录都可追查。'),
      state('CANCELLED', PAYMENT_STATUS_META.CANCELLED[0], '尚未入账的收付款单已经撤销。'),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['REJECTED', 'REVERSED', 'CANCELLED'],
    transitions: [
      transition('DRAFT', 'APPROVED', {
        guard: '审批人不得为创建人，流程节点、原因和 version 必须匹配。',
        action: 'approve_finance_payment',
        permission: [PermissionCode.FINANCE_PAYMENT_APPROVE, PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('DRAFT', 'REJECTED', {
        guard: '审批人不得为创建人，必须提供退回原因并匹配当前 version。',
        action: 'reject_finance_payment',
        permission: [PermissionCode.FINANCE_PAYMENT_APPROVE, PermissionCode.WORKFLOW_TASK_REJECT],
        factBoundary: 'source_document_only',
      }),
      transition('APPROVED', 'POSTED', {
        guard: '往来方、币种、金额、核销目标和 version 必须一致。',
        action: 'post_finance_payment',
        permission: [PermissionCode.FINANCE_PAYMENT_POST],
        factBoundary: 'finance_fact',
      }),
      ...['DRAFT', 'APPROVED'].map((from) =>
        transition(from, 'CANCELLED', {
          guard: '仅草稿或已批准且尚未过账的收付款单可取消，必须提供原因。',
          action: 'cancel_finance_payment',
          permission: [PermissionCode.FINANCE_PAYMENT_CREATE],
          factBoundary: 'source_document_only',
        })
      ),
      transition('POSTED', 'REVERSED', {
        guard: '冲正必须提供原因并创建匹配的反向核销记录。',
        action: 'reverse_finance_payment',
        permission: [PermissionCode.FINANCE_PAYMENT_REVERSE],
        factBoundary: 'finance_fact',
      }),
    ],
    guard:
      '审批不生成财务事实；只有批准后的过账命令写核销，过账后不允许取消或回到 DRAFT。',
    factBoundary: 'finance_fact',
    sourceRefs: [
      'server/internal/biz/finance_payment.go',
      'server/internal/data/operational_fact_finance_payment_repo.go',
      'server/internal/service/jsonrpc_operational_fact_finance_payment.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/data/operational_fact_finance_payment_repo.go',
        '收付款过账、核销和冲正的事务合同。'
      ),
    ],
  },
  immutableRedEntryDefinition({
    key: 'fact.finance_allocation',
    label: '财务核销记录',
    postedMeaning: '这笔收付款中的一部分已分到指定账单上，抵掉相应的欠款。',
    reversedMeaning: '系统另记一笔，撤销原来的抵扣并重新计算欠款。',
    summary: 'POSTED 核销与 REVERSED 反向核销是两条不可变记录，不是单行迁移。',
    sourceRefs: [
      'server/internal/biz/finance_payment.go',
      'server/internal/data/operational_fact_finance_payment_repo.go',
      'server/internal/data/model/schema/finance_allocation.go',
    ],
  }),
  immutableRedEntryDefinition({
    key: 'fact.finance_credit_note',
    label: '财务红冲单',
    postedMeaning: '财务已登记这笔账款调整，余额按调整方向增加或减少。',
    reversedMeaning: '系统另记一笔，抵消原来那次调整。',
    summary:
      'POSTED 红冲与 REVERSED 反向红冲是两条不可变记录，原红冲保持不变。',
    sourceRefs: [
      'server/internal/biz/finance_payment.go',
      'server/internal/data/operational_fact_finance_payment_repo.go',
      'server/internal/data/model/schema/finance_credit_note.go',
    ],
  }),
  {
    key: 'fact.shipment_finance_release',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '出货财务放行',
    summary: '出货单财务放行字段与真实 SHIPPED 状态分开。',
    states: [
      state('PENDING', '待放行', '出货前的财务放行还待确认。'),
      state('APPROVED', '已放行', '财务已同意放行，实际出库要看仓库的出货单。'),
      state('REJECTED', '已拒绝', '财务已拒绝这次出货放行。'),
    ],
    initialStates: ['PENDING'],
    terminalStates: ['APPROVED', 'REJECTED'],
    transitions: [
      transition('PENDING', 'APPROVED', {
        guard: '仅出货审批同意分支的领域命令；校验出货单与财务放行版本、冻结审批节点和幂等回执。',
        action: 'RecordShipmentFinanceReleaseProcessCommand',
        permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'shipment_release_not_shipped',
      }),
      transition('PENDING', 'REJECTED', {
        guard: '仅出货审批驳回分支的领域命令；校验版本与非空原因，保留驳回回执，不产生出库或应收。',
        action: 'RecordShipmentFinanceRejectionProcessCommand',
        permission: [PermissionCode.WORKFLOW_TASK_REJECT],
        factBoundary: 'shipment_release_not_shipped',
      }),
    ],
    guard:
      '财务审批由命名领域命令记录放行或驳回；两者均不等于实际出货，当前没有驳回后直接改成放行的通用动作。',
    factBoundary: 'shipment_release_not_shipped',
    sourceRefs: [
      'server/internal/biz/process_runtime.go',
      'server/internal/biz/shipment_process_command.go',
      'server/internal/data/operational_fact_shipment_repo.go',
      'server/internal/data/model/schema/shipment.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/data/operational_fact_shipment_repo.go',
        '财务放行与驳回命令按精确版本门禁从 PENDING 写入 APPROVED 或 REJECTED。'
      ),
    ],
  },
  {
    key: 'fact.inventory_operation',
    scopeKey: 'fact_ledger',
    kind: 'state_machine',
    label: '库存操作单',
    summary: '调拨核对后直接过账；盘点与人工调整必须先提交、由他人复核，再过账。',
    states: [
      state('DRAFT', '草稿', '仓库已填写本次作业，等核对数量和库位。'),
      state('SUBMITTED', '已提交', '盘点或人工库存调整已提交复核。'),
      state('APPROVED', '已批准', '盘点或人工调整已获准，等仓库确认结果。'),
      state('REJECTED', '已退回', '审批人已退回本次盘点或人工调整。'),
      state('POSTED', '已过账', '仓库已确认结果，有差额就计入库存，零差异盘点只记完成。'),
      state('CANCELLED', '已取消', '这次库存作业已撤销，已记入库存的变动通过反向记录抵消。'),
    ],
    initialStates: ['DRAFT'],
    terminalStates: ['REJECTED', 'CANCELLED'],
    transitions: [
      transition('DRAFT', 'SUBMITTED', {
        guard:
          '仅 CYCLE_COUNT 或 MANUAL_ADJUSTMENT 可提交，且创建人、version 与流程节点必须匹配。',
        action: 'submit_inventory_adjustment',
        permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
        factBoundary: 'source_document_only',
      }),
      transition('SUBMITTED', 'APPROVED', {
        guard:
          '仅 CYCLE_COUNT 或 MANUAL_ADJUSTMENT 可批准，审批人不得为创建人并必须匹配 version。',
        action: 'approve_inventory_adjustment',
        permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_APPROVE, PermissionCode.WORKFLOW_TASK_APPROVE],
        factBoundary: 'source_document_only',
      }),
      transition('SUBMITTED', 'REJECTED', {
        guard:
          '仅 CYCLE_COUNT 或 MANUAL_ADJUSTMENT 可退回，必须提供原因且审批人不得为创建人。',
        action: 'reject_inventory_adjustment',
        permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_APPROVE, PermissionCode.WORKFLOW_TASK_REJECT],
        factBoundary: 'source_document_only',
      }),
      transition('DRAFT', 'POSTED', {
        guard:
          '仅 TRANSFER 从草稿直接过账，并原子写调出、调入流水与余额。',
        action: 'post_inventory_operation',
        permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
        factBoundary: 'inventory_fact',
      }),
      transition('APPROVED', 'POSTED', {
        guard: '仅已批准 CYCLE_COUNT 或 MANUAL_ADJUSTMENT 可过账；盘点账面数必须仍匹配，零差异不生成流水。',
        action: 'post_inventory_adjustment',
        permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
        factBoundary: 'inventory_fact',
      }),
      ...['DRAFT', 'SUBMITTED', 'APPROVED'].map((from) =>
        transition(from, 'CANCELLED', {
          guard: '未过账单由创建人提供原因并匹配 version 后取消。',
          action: 'cancel_inventory_operation',
          permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
          factBoundary: 'source_document_only',
        })
      ),
      transition('POSTED', 'CANCELLED', {
        guard: '已过账单只允许原过账人提供原因后取消，为原有非零差异流水追加反向记录；零差异不生成流水。',
        action: 'cancel_inventory_operation',
        permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
        factBoundary: 'inventory_fact',
      }),
    ],
    guard:
      '提交或批准不写库存事实；POSTED 才改变库存，POSTED 后取消必须反向原影响。',
    factBoundary: 'source_and_inventory_fact',
    sourceRefs: [
      'server/internal/biz/inventory_operation.go',
      'server/internal/data/inventory_operation_repo.go',
      'server/internal/service/jsonrpc_inventory_operation.go',
      'server/internal/data/model/schema/inventory_operation.go',
    ],
    evidence: [
      ...factEvidence,
      evidence(
        'code',
        'server/internal/data/inventory_operation_repo.go',
        '人工调整审批链、普通操作直接过账和已过账取消的反向库存事务。'
      ),
    ],
  },
  {
    key: 'control.customer_config_revision',
    scopeKey: 'customer_config_control',
    kind: 'taxonomy',
    label: '客户配置 Revision',
    summary: '配置 revision 经事务内构建、发布、激活和被后续 revision 替代。',
    states: [
      state('building', '构建中', '正在整理这个客户要启用的功能和岗位配置。'),
      state('published', '已发布', '配置版本已经发布，可以按条件切换使用。'),
      state('active', '已激活', '系统正在使用这版客户配置。'),
      state('superseded', '已被替代', '已有其他配置版本接替了这一版。'),
    ],
    initialStates: ['building'],
    terminalStates: [],
    terminalPolicy: 'none_multi_revision_switch',
    transitions: [],
    transitionAuthority: 'object-specific',
    guard:
      'activate / rollback 会锁定同一客户的全部 revisions，并在同一事务切换 active 与 superseded；不得画成单 revision 万能回退。',
    factBoundary: 'customer_config_control_plane',
    sourceRefs: [
      'server/internal/biz/customer_config.go',
      'server/internal/biz/customer_config_transition.go',
      'server/internal/data/customer_config_repo.go',
      'server/internal/data/model/schema/customer_config_revision.go',
      'server/internal/service/jsonrpc_customer_config.go',
    ],
    evidence: [
      evidence(
        'code',
        'server/internal/data/customer_config_repo.go',
        'building 仅存在于发布事务，activate / rollback 是多 revision 切换。'
      ),
      evidence(
        'schema',
        'server/internal/data/model/schema/customer_config_revision.go',
        '客户配置 revision 的四个合法状态。'
      ),
    ],
  },
]

const SCOPE_DEFINITIONS = [
  {
    key: 'source_document',
    label: '源单生命周期',
    summary: '销售、采购、委外和生产等业务承诺。',
    guardrail: '源单状态不证明库存、质检、出货或财务事实发生。',
  },
  {
    key: 'workflow_task',
    label: 'Workflow 协同任务',
    summary: '责任人或责任池的任务处理状态。',
    guardrail: 'task done 不等于 Fact posted。',
  },
  {
    key: 'process_runtime',
    label: 'ProcessRuntime',
    summary: '流程实例、节点 attempt、等待事件和白名单领域命令。',
    guardrail: 'ProcessRuntime 不是任意脚本或通用单据状态机。',
  },
  {
    key: 'business_projection',
    label: '业务进度投影',
    summary: '跨岗位协同进度的只读词汇。',
    guardrail: '投影 key 不是统一线性生命周期或事实真源。',
  },
  {
    key: 'fact_ledger',
    label: 'Fact / Ledger',
    summary: '实际发生并可审计、取消、冲正或调整的业务事实。',
    guardrail: 'Fact 只能由领域 usecase 写入。',
  },
  {
    key: 'masterdata_lifecycle',
    label: 'MasterData 生命周期',
    summary: '主数据和版本对象的启用、停用或归档。',
    guardrail: '停用和归档不删除既有正式引用。',
  },
  {
    key: 'derived_result',
    label: '派生结果',
    summary: '余额、完成度和履约进度等计算结果。',
    guardrail: '派生结果不建立重复事实真源。',
  },
  {
    key: 'customer_config_control',
    label: '客户配置控制面',
    summary: '客户配置 revision 的发布、激活和回滚控制面。',
    guardrail: '激活与回滚是多 revision 事务切换，不是单对象任意改状态。',
  },
]

const FLOW_LAYER_DEFINITIONS = [
  {
    key: 'business',
    label: '业务承诺',
    summary: '销售、采购、生产和委外等源单表达业务承诺。',
    boundary: 'source_document_not_fact',
    sourceRefs: [STATUS_BOUNDARY_DOC, STATUS_INDEX_DOC],
  },
  {
    key: 'state',
    label: '状态合同',
    summary: '状态集合、合法转换、初态与终态来自后端领域合同。',
    boundary: 'backend_contract_observation',
    sourceRefs: [
      STATUS_INDEX_DOC,
      'server/internal/core/status/sales_order.go',
    ],
  },
  {
    key: 'workflow',
    label: '流程编排',
    summary: 'ProcessRuntime 冻结定义并按节点编排白名单领域命令。',
    boundary: 'orchestration_not_fact',
    sourceRefs: [STATUS_BOUNDARY_DOC, 'server/internal/biz/process_runtime.go'],
  },
  {
    key: 'approval',
    label: '审批',
    summary: '审批只处理责任与决策，领域变化仍由命名命令执行。',
    boundary: 'approval_decision_not_posting',
    sourceRefs: [
      STATUS_BOUNDARY_DOC,
      'server/internal/biz/customer_process_contracts.go',
    ],
  },
  {
    key: 'task',
    label: '协同任务',
    summary: 'Workflow task 表达责任人、责任池和处理结果。',
    boundary: 'task_done_not_fact_posted',
    sourceRefs: [STATUS_BOUNDARY_DOC, 'server/internal/biz/workflow.go'],
  },
  {
    key: 'exception',
    label: '异常处置',
    summary: '异常决策与执行事实分别取证，支持明确的冲正路径。',
    boundary: 'decision_separate_from_execution',
    sourceRefs: [
      STATUS_BOUNDARY_DOC,
      'server/internal/biz/production_exception_decision.go',
    ],
  },
  {
    key: 'notification',
    label: '通知',
    summary: '通知只传递可见信息，不推进领域状态。',
    boundary: 'notification_has_no_transition_authority',
    sourceRefs: [
      STATUS_BOUNDARY_DOC,
      'server/internal/biz/workflow_metadata.go',
    ],
  },
  {
    key: 'automation',
    label: '自动化',
    summary: '自动化仅可调用已登记的窄领域命令。',
    boundary: 'registered_domain_commands_only',
    sourceRefs: [STATUS_BOUNDARY_DOC, 'server/internal/biz/process_runtime.go'],
  },
  {
    key: 'fact',
    label: '事实与账本',
    summary: '库存、质检、出货、生产和财务事实由领域事务写入。',
    boundary: 'domain_usecase_owned_fact',
    sourceRefs: [
      STATUS_BOUNDARY_DOC,
      'server/internal/biz/operational_fact.go',
    ],
  },
]

function normalizeFlowLayer(definition) {
  const sourceRefs = freezeStrings(unique(definition.sourceRefs))
  return Object.freeze({
    ...definition,
    readOnly: true,
    runtimeAuthority: 'backend_domain_contract',
    allowsActionExecution: false,
    allowsGenericStatusWrite: false,
    sourceRefs,
    evidence: Object.freeze(
      sourceRefs.map((ref) =>
        evidence(
          ref.endsWith('.md') ? 'doc' : 'code',
          ref,
          `${definition.label}边界的当前真源。`
        )
      )
    ),
  })
}

export const flowLayers = Object.freeze(
  FLOW_LAYER_DEFINITIONS.map(normalizeFlowLayer)
)

const PROCESS_SOURCE_REFS = Object.freeze([
  'server/internal/biz/customer_process_contracts.go',
  'server/internal/biz/process_runtime.go',
])

function processNode(
  key,
  type,
  label,
  {
    ownerPool = null,
    action = null,
    permission = [],
    factBoundary = 'no_fact_posting',
  } = {}
) {
  return {
    key,
    type,
    label,
    ownerPool,
    action,
    permission,
    factBoundary,
    sourceRefs: PROCESS_SOURCE_REFS,
  }
}

function processEdge(from, to, branchPolicy = null, branchLabel = '') {
  return {
    from,
    to,
    ...(branchPolicy ? { branchPolicy } : {}),
    ...(branchLabel ? { branchLabel } : {}),
    factBoundary: 'orchestration_only',
    sourceRefs: PROCESS_SOURCE_REFS,
  }
}

function normalizeProcessDefinition(definition) {
  const sourceRefs = freezeStrings(PROCESS_SOURCE_REFS)
  const nodes = Object.freeze(
    definition.nodes.map((node) =>
      Object.freeze({
        ...node,
        permission: freezeStrings(unique(node.permission)),
        sourceRefs: freezeStrings(node.sourceRefs),
        evidence: Object.freeze([
          evidence(
            'code',
            'server/internal/biz/customer_process_contracts.go',
            `${node.key} 节点的 Product Core 登记合同。`
          ),
        ]),
      })
    )
  )
  const nodeKeys = new Set(nodes.map((node) => node.key))
  const declaredEdges =
    definition.edges ||
    nodes
      .slice(0, -1)
      .map((node, index) => processEdge(node.key, nodes[index + 1].key))
  const edges = Object.freeze(
    declaredEdges.map((edge) => {
      if (!nodeKeys.has(edge.from) || !nodeKeys.has(edge.to)) {
        throw new Error(
          `${definition.key} has an edge outside its registered nodes`
        )
      }
      return Object.freeze({
        ...edge,
        key: edge.key || `${edge.from}->${edge.to}`,
        factBoundary: edge.factBoundary || 'orchestration_only',
        sourceRefs: freezeStrings(edge.sourceRefs || sourceRefs),
        evidence: Object.freeze([
          evidence(
            'code',
            'server/internal/biz/customer_process_contracts.go',
            '边来自 Product Core 冻结节点序列或登记的命名分支策略。'
          ),
          ...(edge.branchPolicy
            ? [
                evidence(
                  'code',
                  'server/internal/biz/exception_approval_branch_policy.go',
                  `${edge.branchPolicy} 命名分支策略的显式路由。`
                ),
              ]
            : []),
        ]),
      })
    })
  )
  if (!nodeKeys.has(definition.initial) || !nodeKeys.has(definition.terminal)) {
    throw new Error(`${definition.key} has an invalid process boundary`)
  }
  return Object.freeze({
    ...definition,
    nodes,
    edges,
    readOnly: true,
    runtimeAuthority: 'backend_domain_contract',
    allowsActionExecution: false,
    factBoundary: 'no_fact_posting',
    guardrail:
      'ProcessRuntime 本身不因节点完成而过账；只有登记的 domain command 可调用对应领域 usecase。',
    sourceRefs,
    evidence: Object.freeze([
      evidence(
        'code',
        'server/internal/biz/customer_process_contracts.go',
        'Product Core 登记流程 variant、节点、责任池和命令合同。'
      ),
      evidence(
        'code',
        'server/internal/biz/process_runtime.go',
        'ProcessRuntime 冻结并执行已登记的流程定义。'
      ),
    ]),
  })
}

const salesProcessNodes = (includeEngineering) => [
  processNode('submit_sales_order', 'domain_command', '提交销售订单', {
    action: 'SalesOrderUsecase.SubmitSalesOrder',
    permission: [PermissionCode.SALES_ORDER_SUBMIT],
    factBoundary: 'source_document_only',
  }),
  processNode('order_approval', 'approval', '订单审批', {
    ownerPool: 'boss',
    permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
    factBoundary: 'orchestration_only',
  }),
  processNode('activate_sales_order', 'domain_command', '生效销售订单', {
    action: 'SalesOrderUsecase.ActivateSalesOrderForProcessCommand',
    permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
    factBoundary: 'source_document_only',
  }),
  ...(includeEngineering
    ? [
        processNode('engineering_data', 'human_task', '工程资料', {
          ownerPool: 'engineering_data',
          permission: [PermissionCode.WORKFLOW_TASK_COMPLETE],
          factBoundary: 'orchestration_only',
        }),
      ]
    : []),
  processNode('order_review', 'human_task', '订单评审', {
    ownerPool: 'order_review',
    permission: [PermissionCode.WORKFLOW_TASK_COMPLETE],
    factBoundary: 'orchestration_only',
  }),
  processNode('end', 'end', '结束'),
  processNode('reject_sales_order', 'domain_command', '驳回销售订单', {
    action: 'SalesOrderUsecase.RejectSalesOrderForProcessCommand',
    permission: [PermissionCode.WORKFLOW_TASK_REJECT],
    factBoundary: 'source_document_only',
  }),
  processNode('sales_order_rejected_end', 'end', '销售订单审批驳回结束'),
]

const salesProcessEdges = (includeEngineering) => [
  processEdge('submit_sales_order', 'order_approval'),
  processEdge(
    'order_approval',
    'activate_sales_order',
    'sales_order.approval_outcome',
    '通过'
  ),
  processEdge(
    'order_approval',
    'reject_sales_order',
    'sales_order.approval_outcome',
    '驳回'
  ),
  processEdge(
    'activate_sales_order',
    includeEngineering ? 'engineering_data' : 'order_review'
  ),
  ...(includeEngineering
    ? [processEdge('engineering_data', 'order_review')]
    : []),
  processEdge('order_review', 'end'),
  processEdge('reject_sales_order', 'sales_order_rejected_end'),
]

export const processDefinitions = Object.freeze(
  [
    {
      key: 'sales_order_acceptance/approval_pmc',
      processKey: 'sales_order_acceptance',
      processVersion: 'v1',
      variantKey: 'approval_pmc',
      businessRefType: 'sales_order',
      label: '销售订单受理（审批 + PMC）',
      readingLabel: '直接评审',
      initial: 'submit_sales_order',
      terminal: 'end',
      nodes: salesProcessNodes(false),
      edges: salesProcessEdges(false),
    },
    {
      key: 'sales_order_acceptance/approval_engineering_pmc',
      processKey: 'sales_order_acceptance',
      processVersion: 'v1',
      variantKey: 'approval_engineering_pmc',
      businessRefType: 'sales_order',
      label: '销售订单受理（审批 + 工程 + PMC）',
      readingLabel: '先办工程资料',
      initial: 'submit_sales_order',
      terminal: 'end',
      nodes: salesProcessNodes(true),
      edges: salesProcessEdges(true),
    },
    {
      key: 'material_supply/purchase_order_approval',
      processKey: 'material_supply',
      processVersion: 'v1',
      variantKey: 'purchase_order_approval',
      businessRefType: 'purchase_order',
      label: '物料供应（采购提交与审批）',
      initial: 'submit_purchase_order',
      terminal: 'end',
      nodes: [
        processNode('submit_purchase_order', 'domain_command', '提交采购订单', {
          action: 'PurchaseOrderUsecase.SubmitPurchaseOrderForProcessCommand',
          permission: [PermissionCode.PURCHASE_ORDER_SUBMIT],
          factBoundary: 'source_document_only',
        }),
        processNode('purchase_order_approval', 'approval', '采购订单审批', {
          ownerPool: 'boss',
          permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
          factBoundary: 'orchestration_only',
        }),
        processNode(
          'approve_purchase_order',
          'domain_command',
          '批准采购订单',
          {
            action: 'PurchaseOrderUsecase.ApprovePurchaseOrder',
            permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
            factBoundary: 'source_document_only',
          }
        ),
        processNode('end', 'end', '结束'),
        processNode('reject_purchase_order', 'domain_command', '驳回采购订单', {
          action: 'PurchaseOrderUsecase.RejectPurchaseOrderForProcessCommand',
          permission: [PermissionCode.WORKFLOW_TASK_REJECT],
          factBoundary: 'source_document_only',
        }),
        processNode(
          'purchase_order_rejected_end',
          'end',
          '采购订单审批驳回结束'
        ),
      ],
      edges: [
        processEdge('submit_purchase_order', 'purchase_order_approval'),
        processEdge(
          'purchase_order_approval',
          'approve_purchase_order',
          'purchase_order.approval_outcome',
          '通过'
        ),
        processEdge(
          'purchase_order_approval',
          'reject_purchase_order',
          'purchase_order.approval_outcome',
          '驳回'
        ),
        processEdge('approve_purchase_order', 'end'),
        processEdge('reject_purchase_order', 'purchase_order_rejected_end'),
      ],
    },
    {
      key: 'finished_goods_delivery/shipment_finance_approval',
      processKey: 'finished_goods_delivery',
      processVersion: 'v1',
      variantKey: 'shipment_finance_approval',
      businessRefType: 'shipment',
      label: '成品交付（财务审批与版本化放行）',
      initial: 'shipment_finance_approval',
      terminal: 'end',
      nodes: [
        processNode('shipment_finance_approval', 'approval', '出货财务审批', {
          ownerPool: 'finance',
          permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
          factBoundary: 'orchestration_only',
        }),
        processNode(
          'shipment_finance_release',
          'domain_command',
          '记录财务放行',
          {
            ownerPool: 'shipment_finance_release',
            action: 'OperationalFactUsecase.RecordShipmentFinanceRelease',
            permission: [PermissionCode.FINANCE_RECEIVABLE_CONFIRM],
            factBoundary: 'shipment_release_via_domain_usecase',
          }
        ),
        processNode('end', 'end', '结束'),
        processNode(
          'shipment_finance_reject',
          'domain_command',
          '记录财务驳回',
          {
            action: 'OperationalFactUsecase.RecordShipmentFinanceRejection',
            permission: [PermissionCode.WORKFLOW_TASK_REJECT],
            factBoundary: 'shipment_rejection_via_domain_usecase',
          }
        ),
        processNode('shipment_finance_rejected_end', 'end', '出货财务驳回结束'),
      ],
      edges: [
        processEdge(
          'shipment_finance_approval',
          'shipment_finance_release',
          'shipment.finance_approval_outcome',
          '通过'
        ),
        processEdge(
          'shipment_finance_approval',
          'shipment_finance_reject',
          'shipment.finance_approval_outcome',
          '驳回'
        ),
        processEdge('shipment_finance_release', 'end'),
        processEdge('shipment_finance_reject', 'shipment_finance_rejected_end'),
      ],
    },
    {
      key: 'finance_payment_approval/approval_post',
      processKey: 'finance_payment_approval',
      processVersion: 'v1',
      variantKey: 'approval_post',
      businessRefType: 'finance_payment',
      label: '收付款审批（审批 + 过账）',
      initial: 'finance_payment_approval',
      terminal: 'end',
      nodes: [
        processNode('finance_payment_approval', 'approval', '收付款审批', {
          ownerPool: 'boss',
          permission: [PermissionCode.FINANCE_PAYMENT_APPROVE],
          factBoundary: 'orchestration_only',
        }),
        processNode('approve_finance_payment', 'domain_command', '批准收付款', {
          action:
            'OperationalFactUsecase.ApproveFinancePaymentForProcessCommand',
          permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
          factBoundary: 'source_document_only',
        }),
        processNode('finance_payment_execution', 'human_task', '收付款执行', {
          ownerPool: 'finance',
          permission: [PermissionCode.WORKFLOW_TASK_COMPLETE],
          factBoundary: 'orchestration_only',
        }),
        processNode(
          'post_finance_payment',
          'domain_command',
          '过账并核销收付款',
          {
            ownerPool: 'finance',
            action:
              'OperationalFactUsecase.PostFinancePaymentForProcessCommand',
            permission: [PermissionCode.FINANCE_PAYMENT_POST],
            factBoundary: 'finance_payment_post_via_domain_usecase',
          }
        ),
        processNode('end', 'end', '结束'),
        processNode('reject_finance_payment', 'domain_command', '驳回收付款', {
          action:
            'OperationalFactUsecase.RejectFinancePaymentForProcessCommand',
          permission: [PermissionCode.WORKFLOW_TASK_REJECT],
          factBoundary: 'source_document_only',
        }),
        processNode('rejected_end', 'end', '驳回结束'),
      ],
      edges: [
        processEdge(
          'finance_payment_approval',
          'approve_finance_payment',
          'finance_payment.approval_outcome',
          '通过'
        ),
        processEdge(
          'finance_payment_approval',
          'reject_finance_payment',
          'finance_payment.approval_outcome',
          '驳回'
        ),
        processEdge('approve_finance_payment', 'finance_payment_execution'),
        processEdge('finance_payment_execution', 'post_finance_payment'),
        processEdge('post_finance_payment', 'end'),
        processEdge('reject_finance_payment', 'rejected_end'),
      ],
    },
    {
      key: 'inventory_adjustment_approval/manual_adjustment_approval',
      processKey: 'inventory_adjustment_approval',
      processVersion: 'v1',
      variantKey: 'manual_adjustment_approval',
      businessRefType: 'inventory_operation',
      label: '人工库存调整（提交 + 审批 + 过账）',
      initial: 'submit_inventory_adjustment',
      terminal: 'end',
      nodes: [
        processNode(
          'submit_inventory_adjustment',
          'domain_command',
          '提交人工库存调整',
          {
            action:
              'InventoryUsecase.SubmitInventoryOperationForProcessCommand',
            permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
            factBoundary: 'source_document_only',
          }
        ),
        processNode(
          'inventory_adjustment_approval',
          'approval',
          '人工库存调整审批',
          {
            ownerPool: 'boss',
            permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_APPROVE],
            factBoundary: 'orchestration_only',
          }
        ),
        processNode(
          'approve_inventory_adjustment',
          'domain_command',
          '批准人工库存调整',
          {
            action:
              'InventoryUsecase.ApproveInventoryOperationForProcessCommand',
            permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
            factBoundary: 'source_document_only',
          }
        ),
        processNode(
          'inventory_adjustment_execution',
          'human_task',
          '人工库存调整执行',
          {
            ownerPool: 'warehouse',
            permission: [PermissionCode.WORKFLOW_TASK_COMPLETE],
            factBoundary: 'orchestration_only',
          }
        ),
        processNode(
          'post_inventory_adjustment',
          'domain_command',
          '过账人工库存调整',
          {
            ownerPool: 'warehouse',
            action: 'InventoryUsecase.PostInventoryOperationForProcessCommand',
            permission: [PermissionCode.WAREHOUSE_ADJUSTMENT_CREATE],
            factBoundary: 'inventory_adjustment_post_via_domain_usecase',
          }
        ),
        processNode('end', 'end', '结束'),
        processNode(
          'reject_inventory_adjustment',
          'domain_command',
          '驳回人工库存调整',
          {
            action:
              'InventoryUsecase.RejectInventoryOperationForProcessCommand',
            permission: [PermissionCode.WORKFLOW_TASK_REJECT],
            factBoundary: 'source_document_only',
          }
        ),
        processNode('rejected_end', 'end', '驳回结束'),
      ],
      edges: [
        processEdge(
          'submit_inventory_adjustment',
          'inventory_adjustment_approval'
        ),
        processEdge(
          'inventory_adjustment_approval',
          'approve_inventory_adjustment',
          'inventory_adjustment.approval_outcome',
          '通过'
        ),
        processEdge(
          'inventory_adjustment_approval',
          'reject_inventory_adjustment',
          'inventory_adjustment.approval_outcome',
          '驳回'
        ),
        processEdge(
          'approve_inventory_adjustment',
          'inventory_adjustment_execution'
        ),
        processEdge(
          'inventory_adjustment_execution',
          'post_inventory_adjustment'
        ),
        processEdge('post_inventory_adjustment', 'end'),
        processEdge('reject_inventory_adjustment', 'rejected_end'),
      ],
    },
    {
      key: 'production_exception_approval/exception_decision_approval',
      processKey: 'production_exception_approval',
      processVersion: 'v1',
      variantKey: 'exception_decision_approval',
      businessRefType: 'production_exception_decision',
      label: '生产异常决策（审批 + 分流执行）',
      initial: 'production_exception_decision_approval',
      terminal: 'end',
      nodes: [
        processNode(
          'production_exception_decision_approval',
          'approval',
          '生产异常决策审批',
          {
            ownerPool: 'boss',
            permission: [PermissionCode.PRODUCTION_EXCEPTION_APPROVE],
            factBoundary: 'orchestration_only',
          }
        ),
        processNode(
          'approve_production_exception',
          'domain_command',
          '批准生产异常决策',
          {
            action:
              'OperationalFactUsecase.ApproveProductionExceptionForProcessCommand',
            permission: [PermissionCode.WORKFLOW_TASK_APPROVE],
            factBoundary: 'source_document_only',
          }
        ),
        processNode(
          'production_exception_execution',
          'human_task',
          '未入库异常执行',
          {
            ownerPool: 'production',
            permission: [PermissionCode.WORKFLOW_TASK_COMPLETE],
            factBoundary: 'orchestration_only',
          }
        ),
        processNode(
          'execute_production_exception',
          'domain_command',
          '执行生产异常处置',
          {
            ownerPool: 'production',
            action:
              'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand',
            permission: [PermissionCode.PRODUCTION_EXCEPTION_EXECUTE],
            factBoundary: 'production_wip_via_domain_usecase',
          }
        ),
        processNode('end', 'end', '处置执行结束'),
        processNode(
          'reject_production_exception',
          'domain_command',
          '驳回生产异常决策',
          {
            action:
              'OperationalFactUsecase.RejectProductionExceptionForProcessCommand',
            permission: [PermissionCode.WORKFLOW_TASK_REJECT],
            factBoundary: 'source_document_only',
          }
        ),
        processNode('rejected_end', 'end', '拒绝结束'),
        processNode('over_issue_end', 'end', '超领额度批准结束'),
        processNode('warehouse_exception_execution', 'human_task', '已入库异常执行', {
          ownerPool: 'warehouse',
          permission: [PermissionCode.WORKFLOW_TASK_COMPLETE],
          factBoundary: 'orchestration_only',
        }),
        processNode('execute_warehouse_production_exception', 'domain_command', '执行关联库存处置', {
          ownerPool: 'warehouse',
          action: 'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand',
          permission: [PermissionCode.PRODUCTION_EXCEPTION_EXECUTE],
          factBoundary: 'inventory_disposition_via_domain_usecase',
        }),
        processNode('warehouse_exception_end', 'end', '库存处置执行结束'),
      ],
      edges: [
        processEdge(
          'production_exception_decision_approval',
          'approve_production_exception',
          'production_exception.approval_outcome',
          '批准'
        ),
        processEdge(
          'production_exception_decision_approval',
          'reject_production_exception',
          'production_exception.approval_outcome',
          '拒绝'
        ),
        processEdge(
          'approve_production_exception',
          'production_exception_execution',
          'production_exception.execution_route',
          '尚未入库的在制批次'
        ),
        processEdge('approve_production_exception', 'warehouse_exception_execution', 'production_exception.execution_route', '已经正式入库的批次'),
        processEdge(
          'approve_production_exception',
          'over_issue_end',
          'production_exception.execution_route',
          '超领额度'
        ),
        processEdge(
          'production_exception_execution',
          'execute_production_exception'
        ),
        processEdge('execute_production_exception', 'end'),
        processEdge('reject_production_exception', 'rejected_end'),
        processEdge('warehouse_exception_execution', 'execute_warehouse_production_exception'),
        processEdge('execute_warehouse_production_exception', 'warehouse_exception_end'),
      ],
    },
  ].map(normalizeProcessDefinition)
)

const CUSTOMER_PACKAGE_REGISTRY = Object.freeze(
  listCustomerPackageKeys().map((customerKey) =>
    Object.freeze({
      customerPackage: getCustomerPackage(customerKey),
      sourceRef: getCustomerPackageSourcePath(customerKey),
    })
  )
)

const PREVIEW_MACHINE_BINDINGS = Object.freeze({
  demo_sales_lifecycle: 'source.sales_order',
  demo_purchase_lifecycle: 'source.purchase_order',
  demo_finance_lifecycle: 'fact.finance',
  sales_order_lifecycle: 'source.sales_order',
  purchase_order_lifecycle: 'source.purchase_order',
  production_order_lifecycle: 'source.production_order',
})

function transitionSet(items = []) {
  return new Set(
    items.map((item) =>
      Array.isArray(item) ? `${item[0]}->${item[1]}` : item.key
    )
  )
}

function setDifference(left, right) {
  return [...left].filter((value) => !right.has(value))
}

function inferBoundaryStates(states, transitions, direction) {
  const touched = new Set(
    transitions.map((item) => (direction === 'initial' ? item[1] : item[0]))
  )
  return states.filter((key) => !touched.has(key))
}

export function comparePreviewStateMachine(
  previewDefinition,
  canonicalMachine
) {
  if (
    !previewDefinition ||
    previewDefinition.status !== 'preview_only' ||
    !Array.isArray(previewDefinition.states) ||
    !Array.isArray(previewDefinition.transitions)
  ) {
    return Object.freeze({
      status: 'invalid_preview',
      isDrift: true,
      canonicalMachineKey: canonicalMachine?.key || null,
      reasons: Object.freeze(['preview_contract_invalid']),
    })
  }
  if (!canonicalMachine) {
    return Object.freeze({
      status: 'unmapped',
      isDrift: true,
      canonicalMachineKey: null,
      reasons: Object.freeze(['no_exact_canonical_binding']),
    })
  }

  const previewStates = previewDefinition.states
  const previewStateSet = new Set(previewStates)
  const previewTransitions = previewDefinition.transitions
  const internallyInvalid =
    previewStates.some((key) => !exactNonEmptyString(key)) ||
    previewStateSet.size !== previewStates.length ||
    previewTransitions.some(
      (item) =>
        !Array.isArray(item) ||
        item.length !== 2 ||
        !previewStateSet.has(item[0]) ||
        !previewStateSet.has(item[1])
    )
  if (internallyInvalid) {
    return Object.freeze({
      status: 'invalid_preview',
      isDrift: true,
      canonicalMachineKey: canonicalMachine.key,
      reasons: Object.freeze(['preview_contract_invalid']),
    })
  }

  const canonicalStateSet = new Set(
    canonicalMachine.states.map((item) => item.key)
  )
  const previewTransitionSet = transitionSet(previewTransitions)
  const canonicalTransitionSet = transitionSet(canonicalMachine.transitions)
  const previewInitialStates = inferBoundaryStates(
    previewStates,
    previewTransitions,
    'initial'
  )
  const previewTerminalStates = inferBoundaryStates(
    previewStates,
    previewTransitions,
    'terminal'
  )
  const canonicalInitialSet = new Set(canonicalMachine.initialStates)
  const canonicalTerminalSet = new Set(canonicalMachine.terminalStates)
  const previewInitialSet = new Set(previewInitialStates)
  const previewTerminalSet = new Set(previewTerminalStates)

  const stateDiff = Object.freeze({
    missing: freezeStrings(setDifference(canonicalStateSet, previewStateSet)),
    extra: freezeStrings(setDifference(previewStateSet, canonicalStateSet)),
  })
  const transitionDiff = Object.freeze({
    missing: freezeStrings(
      setDifference(canonicalTransitionSet, previewTransitionSet)
    ),
    extra: freezeStrings(
      setDifference(previewTransitionSet, canonicalTransitionSet)
    ),
  })
  const initialDiff = Object.freeze({
    preview: freezeStrings(previewInitialStates),
    canonical: canonicalMachine.initialStates,
    missing: freezeStrings(
      setDifference(canonicalInitialSet, previewInitialSet)
    ),
    extra: freezeStrings(setDifference(previewInitialSet, canonicalInitialSet)),
  })
  const terminalDiff = Object.freeze({
    preview: freezeStrings(previewTerminalStates),
    canonical: canonicalMachine.terminalStates,
    missing: freezeStrings(
      setDifference(canonicalTerminalSet, previewTerminalSet)
    ),
    extra: freezeStrings(
      setDifference(previewTerminalSet, canonicalTerminalSet)
    ),
  })
  const isDrift = [stateDiff, transitionDiff, initialDiff, terminalDiff].some(
    (item) => item.missing.length > 0 || item.extra.length > 0
  )

  return Object.freeze({
    status: isDrift ? 'drift' : 'match',
    isDrift,
    canonicalMachineKey: canonicalMachine.key,
    states: stateDiff,
    transitions: transitionDiff,
    initialStates: initialDiff,
    terminalStates: terminalDiff,
    reasons: freezeStrings(isDrift ? ['preview_differs_from_runtime'] : []),
  })
}

function buildPreviewEntry({ item, kind, customerKey, sourceRef, flowByKey }) {
  const canonicalMachineKey =
    kind === 'state_machine'
      ? PREVIEW_MACHINE_BINDINGS[item?.key] || null
      : null
  const comparison =
    kind === 'state_machine'
      ? comparePreviewStateMachine(
          item,
          canonicalMachineKey
            ? flowByKey.get(canonicalMachineKey) || null
            : null
        )
      : Object.freeze({
          status: 'not_comparable',
          isDrift: false,
          canonicalMachineKey: null,
          reasons: Object.freeze(['preview_structure_has_no_runtime_machine']),
        })

  return Object.freeze({
    key: item?.key || '',
    kind,
    customerKey,
    label: item?.label || item?.key || '未命名预览项',
    status: item?.status || 'unknown',
    previewOnly: true,
    runtimeAuthority: 'customer_preview_only',
    readOnly: true,
    allowsActionExecution: false,
    allowsGenericStatusWrite: false,
    guardrail: item?.guardrail || '',
    sourceRefs: freezeStrings([sourceRef]),
    evidence: Object.freeze([
      evidence(
        'customer_preview',
        sourceRef,
        '客户包声明式预览；不覆盖后端 usecase、RBAC 或 Fact。'
      ),
    ]),
    canonicalMachineKey,
    comparison,
    definition: item,
  })
}

function processDefinitionIdentity({ processKey, processVersion, variantKey, businessRefType }) {
  return [processKey, processVersion, variantKey, businessRefType].join('/')
}

const processDefinitionByIdentity = new Map(
  processDefinitions.map((definition) => [processDefinitionIdentity(definition), definition])
)

export function buildRuntimeProcessSelection(item, customerKey, sourceRef) {
  const processKey = item?.processKey || ''
  const processVersion = item?.processVersion || ''
  const variantKey = item?.variantKey || ''
  const businessRefType = item?.businessRefType || ''
  const identity = processDefinitionIdentity({ processKey, processVersion, variantKey, businessRefType })
  const canonicalProcessDefinition =
    processDefinitionByIdentity.get(identity) || null
  const sameProcess = processDefinitions.filter(
    (definition) => definition.processKey === processKey
  )
  const sameVariant = sameProcess.find(
    (definition) => definition.variantKey === variantKey
  )
  const status = canonicalProcessDefinition
    ? 'registered_preview_selection'
    : sameProcess.length === 0
      ? 'unknown_process'
      : !sameVariant
        ? 'unknown_variant'
        : 'identity_mismatch'

  return Object.freeze({
    key: identity,
    customerKey,
    processKey,
    processVersion,
    variantKey,
    businessRefType,
    status,
    previewOnly: true,
    runtimeAuthority: 'customer_preview_only',
    readOnly: true,
    allowsActionExecution: false,
    sourceRefs: freezeStrings([sourceRef]),
    evidence: Object.freeze([
      evidence(
        'customer_preview',
        sourceRef,
        '客户包只选择 Product Core 已登记流程 variant，不提供运行图。'
      ),
    ]),
    canonicalProcessDefinition,
    definition: item,
  })
}

function buildCustomerOverlay(registration, flowByKey) {
  const customerPackage = registration?.customerPackage || {}
  const sourceRef = registration?.sourceRef || ''
  const customerKey = customerPackage.customerKey || ''
  const mapPreviewItems = (items, kind) =>
    Object.freeze(
      (Array.isArray(items) ? items : []).map((item) =>
        buildPreviewEntry({
          item,
          kind,
          customerKey,
          sourceRef,
          flowByKey,
        })
      )
    )

  return Object.freeze({
    key: customerKey,
    customerKey,
    packageKey: customerPackage.packageKey || '',
    label: customerPackage.label || customerKey,
    status: customerPackage.status || 'unknown',
    previewOnly: true,
    runtimeAuthority: 'customer_preview_only',
    readOnly: true,
    allowsActionExecution: false,
    allowsGenericStatusWrite: false,
    sourceRefs: freezeStrings([sourceRef]),
    evidence: Object.freeze([
      evidence(
        'customer_preview',
        sourceRef,
        'overlay 直接派生自已登记 customerPackage。'
      ),
    ]),
    businessFlows: mapPreviewItems(
      customerPackage.businessFlows,
      'business_flow'
    ),
    stateMachines: mapPreviewItems(
      customerPackage.stateMachines,
      'state_machine'
    ),
    processPolicies: mapPreviewItems(
      customerPackage.processPolicies,
      'process_policy'
    ),
    runtimeProcessSelections: Object.freeze(
      (Array.isArray(customerPackage.runtimeProcessSelections)
        ? customerPackage.runtimeProcessSelections
        : []
      ).map((item) => buildRuntimeProcessSelection(item, customerKey, sourceRef))
    ),
    definition: customerPackage,
  })
}

function normalizeScope(definition) {
  const sourceRefs = freezeStrings([STATUS_BOUNDARY_DOC, STATUS_INDEX_DOC])
  return Object.freeze({
    ...definition,
    readOnly: true,
    runtimeAuthority: 'backend_domain_contract',
    sourceRefs,
    evidence: Object.freeze([
      evidence(
        'doc',
        STATUS_BOUNDARY_DOC,
        '正式状态分层与 Workflow / Fact 责任边界。'
      ),
      evidence('doc', STATUS_INDEX_DOC, '采购应付状态示例与业务规则入口。'),
    ]),
  })
}

export function buildDevFlowStateCatalog({
  customerPackages = CUSTOMER_PACKAGE_REGISTRY,
} = {}) {
  const scopes = Object.freeze(SCOPE_DEFINITIONS.map(normalizeScope))
  const scopeKeys = new Set(scopes.map((item) => item.key))
  const flows = Object.freeze(FLOW_DEFINITIONS.map(normalizeFlow))
  if (new Set(flows.map((item) => item.key)).size !== flows.length) {
    throw new Error('flow catalog has duplicate machine keys')
  }
  if (flows.some((item) => !scopeKeys.has(item.scopeKey))) {
    throw new Error('flow catalog references an unknown scope')
  }
  const flowByKey = new Map(flows.map((item) => [item.key, item]))
  const overlays = Object.freeze(
    (Array.isArray(customerPackages) ? customerPackages : []).map(
      (registration) => buildCustomerOverlay(registration, flowByKey)
    )
  )
  const factLedgerCatalog = buildDevFactLedgerCatalog({ flows })
  const businessChainCatalog = buildDevBusinessChainCatalog({
    flows,
    processDefinitions,
    factDefinitions: factLedgerCatalog.definitions,
  })

  return Object.freeze({
    route: DEV_FLOW_STATE_ROUTE,
    readOnly: true,
    runtimeAuthority: 'read_only_observation',
    allowsActionExecution: false,
    allowsGenericStatusWrite: false,
    unknownStatePolicy: 'fail_closed',
    writeApis: Object.freeze([]),
    pathKinds: DEV_FLOW_PATH_KINDS,
    scopes,
    flowLayers,
    processDefinitions,
    factDefinitionGroups: factLedgerCatalog.displayGroups,
    factDefinitions: factLedgerCatalog.definitions,
    factRuntimeQuery: factLedgerCatalog.runtimeQuery,
    factLedgerCoverage: factLedgerCatalog.coverage,
    businessChains: businessChainCatalog.chains,
    businessChainOverview: businessChainCatalog.overview,
    businessChainCoverage: businessChainCatalog.coverage,
    overlays,
    flows,
  })
}

export const DEV_FLOW_STATE_CATALOG = buildDevFlowStateCatalog()

export function getDevFlowStateMachine(key, catalog = DEV_FLOW_STATE_CATALOG) {
  if (!exactNonEmptyString(key)) return null
  return catalog?.flows?.find((item) => item.key === key) || null
}

export function getDevFlowState(
  machineKey,
  stateKey,
  catalog = DEV_FLOW_STATE_CATALOG
) {
  if (!exactNonEmptyString(stateKey)) return null
  const machine = getDevFlowStateMachine(machineKey, catalog)
  if (!machine) return null
  return machine.states.find((item) => item.key === stateKey) || null
}

export function getDevFlowStateTransitions(
  machineKey,
  stateKey = '',
  catalog = DEV_FLOW_STATE_CATALOG
) {
  const machine = getDevFlowStateMachine(machineKey, catalog)
  if (!machine) return []
  if (stateKey === '') return [...machine.transitions]
  if (!getDevFlowState(machineKey, stateKey, catalog)) return []
  return machine.transitions.filter((item) => item.from === stateKey)
}

export function canDevFlowStateTransition(
  machineKey,
  from,
  to,
  catalog = DEV_FLOW_STATE_CATALOG
) {
  if (
    !getDevFlowState(machineKey, from, catalog) ||
    !getDevFlowState(machineKey, to, catalog)
  ) {
    return false
  }
  return getDevFlowStateTransitions(machineKey, from, catalog).some(
    (item) => item.to === to
  )
}

function includesSearchValue(value, query) {
  return String(value || '')
    .toLocaleLowerCase()
    .includes(query)
}

function flowSearchText(flow) {
  return [
    flow.key,
    flow.label,
    flow.summary,
    flow.scopeKey,
    flow.kind,
    flow.factBoundary,
    flow.guard,
    ...flow.sourceRefs,
    ...flow.states.flatMap((item) => [item.key, item.label, item.summary]),
    ...flow.transitions.flatMap((item) => [
      item.key,
      item.label,
      item.guard,
      item.action,
      ...item.permission,
    ]),
  ].join('\n')
}

function previewSearchText(item) {
  const definition = item.definition || {}
  return [
    item.key,
    item.label,
    item.kind,
    item.customerKey,
    item.guardrail,
    item.comparison?.status,
    item.canonicalMachineKey,
    ...(Array.isArray(definition.modules) ? definition.modules : []),
    ...(Array.isArray(definition.states) ? definition.states : []),
    ...(Array.isArray(definition.transitions)
      ? definition.transitions.flat()
      : []),
    ...(Array.isArray(definition.rules)
      ? definition.rules.flatMap((rule) => Object.values(rule || {}))
      : []),
  ].join('\n')
}

function filterPreviewEntries(items, filters, query) {
  const driftStatuses = new Set(filters.driftStatuses || [])
  return items.filter((item) => {
    if (driftStatuses.size > 0 && !driftStatuses.has(item.comparison?.status)) {
      return false
    }
    return !query || includesSearchValue(previewSearchText(item), query)
  })
}

export function filterDevFlowStateCatalog(
  filters = {},
  catalog = DEV_FLOW_STATE_CATALOG
) {
  const scopeKeys = new Set(filters.scopeKeys || [])
  const machineKeys = new Set(filters.machineKeys || [])
  const kinds = new Set(filters.kinds || [])
  const customerKeys = new Set(filters.customerKeys || [])
  const query = String(filters.query || '')
    .trim()
    .toLocaleLowerCase()
  const includeCanonical = filters.includeCanonical !== false
  const includeOverlays = filters.includeOverlays !== false

  const flows = includeCanonical
    ? catalog.flows.filter((flow) => {
        if (scopeKeys.size > 0 && !scopeKeys.has(flow.scopeKey)) return false
        if (machineKeys.size > 0 && !machineKeys.has(flow.key)) return false
        if (kinds.size > 0 && !kinds.has(flow.kind)) return false
        return !query || includesSearchValue(flowSearchText(flow), query)
      })
    : []

  const overlays = includeOverlays
    ? catalog.overlays
        .filter(
          (overlay) =>
            customerKeys.size === 0 || customerKeys.has(overlay.customerKey)
        )
        .map((overlay) =>
          Object.freeze({
            ...overlay,
            businessFlows: Object.freeze(
              filterPreviewEntries(overlay.businessFlows, filters, query)
            ),
            stateMachines: Object.freeze(
              filterPreviewEntries(overlay.stateMachines, filters, query)
            ),
            processPolicies: Object.freeze(
              filterPreviewEntries(overlay.processPolicies, filters, query)
            ),
          })
        )
        .filter(
          (overlay) =>
            !query ||
            overlay.businessFlows.length > 0 ||
            overlay.stateMachines.length > 0 ||
            overlay.processPolicies.length > 0 ||
            includesSearchValue(
              `${overlay.customerKey}\n${overlay.label}`,
              query
            )
        )
    : []

  return Object.freeze({
    ...catalog,
    scopes: Object.freeze(
      catalog.scopes.filter(
        (scope) => scopeKeys.size === 0 || scopeKeys.has(scope.key)
      )
    ),
    flows: Object.freeze(flows),
    overlays: Object.freeze(overlays),
  })
}

export function searchDevFlowStateCatalog(
  query = '',
  catalog = DEV_FLOW_STATE_CATALOG
) {
  return filterDevFlowStateCatalog({ query }, catalog)
}

function escapeMermaidLabel(value) {
  return String(value || '')
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\r', ' ')
    .replaceAll('\n', ' ')
}

export function buildDevFlowStateMermaid(
  machineKey,
  catalog = DEV_FLOW_STATE_CATALOG
) {
  const machine = getDevFlowStateMachine(machineKey, catalog)
  if (!machine) return ''
  const idByStateKey = new Map(
    machine.states.map((item, index) => [item.key, `S${index}`])
  )
  const lines = [
    'stateDiagram-v2',
    '  direction LR',
    ...machine.states.map(
      (item) =>
        `  state "${escapeMermaidLabel(
          `${item.label} (${item.key})`
        )}" as ${idByStateKey.get(item.key)}`
    ),
    ...machine.initialStates.map((key) => `  [*] --> ${idByStateKey.get(key)}`),
    ...machine.transitions.map((item) => {
      const label = escapeMermaidLabel(item.action)
      return `  ${idByStateKey.get(item.from)} --> ${idByStateKey.get(
        item.to
      )}: ${label}`
    }),
    ...machine.terminalStates.map(
      (key) => `  ${idByStateKey.get(key)} --> [*]`
    ),
  ]
  return lines.join('\n')
}

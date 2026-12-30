import { RpcErrorCode } from '../../common/consts/errorCodes.generated.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { FinancePaymentDirection, FinancePaymentStatus, MaterialRequestStatus } from '../../common/consts/statuses.generated.mjs'
import { hasActionPermission } from '../../erp/utils/masterDataOrderView.mjs'
import { currentBusinessDate } from '../../erp/utils/businessDate.mjs'
import { lifecycleScopeIncludesStatus } from '../../erp/utils/lifecycleScope.mjs'
import {
  compareNumeric20Scale6Values,
  numeric20Scale6TextFromUnits,
  numeric20Scale6Units,
  subtractNumeric20Scale6Units,
  sumNumeric20Scale6Values,
} from '../../erp/utils/numeric20Scale6.mjs'
import { stylePaginatedRpcData } from '../../../scripts/style-l1/rpcMockResult.mjs'
import { statisticsFixtureData } from '../../../scripts/style-l1/businessStatisticsFixtures.mjs'
import { previewRPCResult } from './offlineTransport.mjs'

const arrival = {
  id: 99141,
  role: 'warehouse',
  code: 'purchase_arrival',
  name: '登记采购到货实点 · 长名面料与卷包',
  capability: PermissionCode.PURCHASE_RECEIPT_CREATE,
  source: {
    type: 'purchase_order',
    id: 2,
    number: 'PO-DEMO-0002',
    path: '/erp/purchase/accessories?purchase_order_id=2',
  },
}
const quality = {
  id: 99142,
  role: 'quality',
  code: 'receipt_quality',
  name: '判定来料质检 · 演示面料',
  capability: PermissionCode.QUALITY_INSPECTION_UPDATE,
  source: {
    type: 'quality_inspection',
    id: 701,
    number: 'QI-STYLE-L1',
    path: '/erp/production/quality-inspections?quality_inspection_id=701',
  },
}
const now = () => Math.floor(Date.now() / 1000)
const date = (value) => new Date(value * 1000).toISOString().slice(0, 10)
const includes = (value, term) =>
  String(value ?? '')
    .toLowerCase()
    .includes(
      String(term ?? '')
        .trim()
        .toLowerCase()
    )

export function makePreviewTasks() {
  const sourceTasks = [arrival, quality].map(
    ({ id, code, name, role, capability, source }) => ({
      id,
      version: 1,
      task_no: `TASK-${id}`,
      task_name: name,
      task_group: `handoff_${code}`,
      task_code: `source-handoff-${code.replaceAll('_', '-')}-${source.id}`,
      task_status_key: 'ready',
      owner_role_key: role,
      required_capability_key: capability,
      source_type: source.type,
      source_id: source.id,
      source_no: source.number,
      created_at: now() - 1800,
      due_at: now() + 86400,
      payload: {
        source_task_contract: 'workflow.source-task/v1',
        source_task_producer: 'fulfillment.source',
        source_record_id: source.id,
        source_task_intent_hash: 'a'.repeat(64),
        entry_path: source.path,
      },
    })
  )
  const followups = [
    ['boss', '跟进销售订单审批交接'],
    ['sales', '跟进样品确认与客户交期'],
    ['purchase', '跟进供应商回签和预计到料'],
    ['production', '跟进车缝工序与当日生产记录'],
    ['finance', '核对订单交付后的应收资料'],
    ['pmc', '核对排产与物料齐套情况'],
    ['engineering', '核对样品与工艺资料'],
    ['warehouse', '跟进卷包标识与供应商送货备注'],
  ].map(([role, name], index) => ({
    id: 99150 + index,
    task_no: `TASK-${99150 + index}`,
    version: 1,
    task_name: name,
    task_group: 'business_followup',
    task_code: `preview-followup-${role}`,
    task_status_key: role === 'warehouse' ? 'blocked' : 'ready',
    blocked_reason:
      role === 'warehouse' ? '供应商送货标签部分折损，待核对批次。' : '',
    required_capability_key: PermissionCode.WORKFLOW_TASK_COMPLETE,
    owner_role_key: role,
    source_type: 'sales_order',
    source_id: 1,
    source_no: 'SO-STYLE-L1',
    created_at: now() - 3600,
    due_at: now() + (role === 'warehouse' ? -3600 : 86400),
    payload: {
      reason: '核对演示订单的当前进度与交接资料。',
      product_name: '云朵系列深棕长耳兔毛绒公仔',
    },
  }))
  const history = {
    ...followups.at(-1),
    id: 99159,
    task_no: 'TASK-99159',
    task_code: 'preview-arrival-history',
    task_name: '查看上次到货沟通记录',
    task_status_key: 'done',
    blocked_reason: '',
    completed_at: now() - 1800,
  }
  return [...sourceTasks, ...followups, history]
}

export function createPreviewBusinessState() {
  const supplier = { id: 1, code: 'SUP-STYLE-L1', name: '样式供应商' }
  const order = {
    id: arrival.source.id,
    purchase_order_no: arrival.source.number,
    supplier_id: supplier.id,
    supplier_snapshot: supplier,
    currency: 'CNY',
    purchase_date: now(),
    expected_arrival_date: now() + 604800,
    lifecycle_status: 'approved',
    version: 1,
    item_count: 2,
    created_at: now(),
    updated_at: now(),
  }
  const items = [
    {
      id: 2,
      material_id: 1,
      material_code_snapshot: 'MAT-STYLE-L1',
      material_name_snapshot: '青禾长绒面料（演示卷包 · 染色批次与门幅核对）',
      purchased_quantity: '10',
    },
    {
      id: 4,
      material_id: 2,
      material_code_snapshot: 'MAT-STYLE-L2',
      material_name_snapshot: '聚酯里布',
      purchased_quantity: '4',
    },
  ].map((item, index) => ({
    ...item,
    line_no: index + 1,
    purchase_order_id: order.id,
    color_snapshot: '米白',
    unit_id: 1,
    unit_price: '3.50',
    amount: (Number(item.purchased_quantity) * 3.5).toFixed(2),
    expected_arrival_date: order.expected_arrival_date,
    line_status: 'open',
  }))
  return { order, items, arrivalReceipts: new Map(), inspection: null }
}

function purchaseProgress(state) {
  return state.items.map((item) => {
    const counted = [...state.arrivalReceipts.values()]
      .flatMap((receipt) => receipt.items)
      .filter((row) => Number(row.purchase_order_item_id) === item.id)
      .map((row) => row.quantity)
    const received = sumNumeric20Scale6Values(counted)
    const canGenerate =
      compareNumeric20Scale6Values(item.purchased_quantity, received) > 0
    const remaining = canGenerate
      ? numeric20Scale6TextFromUnits(
          subtractNumeric20Scale6Units(
            numeric20Scale6Units(item.purchased_quantity),
            numeric20Scale6Units(received)
          )
        )
      : '0'
    return {
      purchase_order_item_id: item.id,
      line_no: item.line_no,
      material_id: item.material_id,
      material_code: item.material_code_snapshot,
      material_name: item.material_name_snapshot,
      unit_id: item.unit_id,
      unit_code: 'PCS',
      unit_name: '件',
      line_status: item.line_status,
      purchased_quantity: item.purchased_quantity,
      effective_received_quantity: '0',
      draft_reserved_quantity: received,
      remaining_receivable_quantity: remaining,
      remaining_generatable_quantity: remaining,
      can_generate: canGenerate,
      disabled_reason: '',
    }
  })
}

function completeSourceTask(tasks, id, recordNumber) {
  const task = tasks.find((item) => item.id === id)
  if (task?.task_status_key !== 'ready') return
  Object.assign(task, {
    task_status_key: 'done',
    completed_at: now(),
    updated_at: now(),
    version: task.version + 1,
    payload: { ...task.payload, result_record_no: recordNumber },
  })
}

async function mountRPC(page, domain, handle) {
  await page.route(`**/rpc/${domain}`, async (route) => {
    const { id, method, params = {} } = route.request().postDataJSON()
    const respond = (...args) =>
      route.fulfill({ json: previewRPCResult(id, ...args) })
    return handle({ method, params, respond, fallback: route.fallback })
  })
}

export async function installPreviewBusiness(page, state, tasks, actor) {
  const can = (permission) => hasActionPermission(actor, permission)
  const { order, items } = state
  const summaryCustomer = { id: 1, name: '暗色客户', code: 'CUS-STYLE-L1' }
  const materialSummary = {
    id: 51,
    sales_order_id: 101,
    order_no: 'SO-DEMO-MATERIAL-01',
    order_status: 'active',
    products: ['演示小熊'],
    status: MaterialRequestStatus.APPROVED,
    submitted_at: new Date().toISOString(),
  }
  const material = { material_id: 1, material_code: 'MAT-DEMO-01', material_name: '示例短毛绒', unit_id: 1, unit_name: '米', required_quantity: '6.4' }
  await mountRPC(
    page,
    'sales_order',
    ({ method, params, respond, fallback }) => {
      if (method === 'list_engineering_material_requests') {
        const matching = [materialSummary.order_no, ...materialSummary.products, material.material_name, material.material_code]
          .some((value) => includes(value, params.keyword)) &&
          (!params.status || params.status === materialSummary.status)
        return respond(stylePaginatedRpcData(matching ? [materialSummary] : [], 'items', params))
      }
      if (method === 'get_engineering_material_request' &&
        Number(params.request_id) === materialSummary.id &&
        Number(params.sales_order_id) === materialSummary.sales_order_id) {
        return respond({
          ...materialSummary,
          version: 1,
          issues: [],
          sources: [],
          items: [material],
        })
      }
      if (method === 'list_sales_order_summary_filter_options') {
        return respond({
          customers: [summaryCustomer],
          sales_owners: ['演示业务岗'],
        })
      }
      if (method !== 'list_sales_order_summary') return fallback()
      const sale = {
        id: 1,
        sales_order_id: 1,
        order_no: 'SO-STYLE-L1',
        customer_id: summaryCustomer.id,
        customer_name: summaryCustomer.name,
        customer_order_no: 'PO-STYLE-L1',
        order_date: now(),
        planned_delivery_date: now() + 604800,
        requested_product_name: '样式产品',
        customer_product_no: 'PROD-STYLE-L1',
        product_id: 1,
        order_category: 'NEW',
        ordered_quantity: '10',
        production_quantity: '10',
        unshipped_quantity: '10',
        unit_name: '只',
        sales_owner: '演示业务岗',
        lifecycle_status: 'draft',
        line_status: 'open',
        unit_price: '12.50',
        currency: 'CNY',
      }
      const matching =
        [
          sale.order_no,
          sale.customer_order_no,
          sale.customer_product_no,
          sale.requested_product_name,
        ].some((value) => includes(value, params.keyword)) &&
        (!params.customer_id ||
          Number(params.customer_id) === sale.customer_id) &&
        (!params.sales_owner_name ||
          params.sales_owner_name === sale.sales_owner) &&
        (!params.lifecycle_status ||
          params.lifecycle_status === sale.lifecycle_status) &&
        (!params.date_from || date(sale.order_date) >= params.date_from) &&
        (!params.date_to || date(sale.order_date) <= params.date_to)
      return respond(
        stylePaginatedRpcData(matching ? [sale] : [], 'items', params)
      )
    }
  )

  await mountRPC(page, 'operational_fact', ({ method, params, respond, fallback }) => {
    if (method !== 'list_finance_payments' || !params.include_totals || params.status !== FinancePaymentStatus.POSTED) return fallback()
    const today = currentBusinessDate()
    const inPeriod = (!params.date_from || params.date_from <= today) && (!params.date_to || today <= params.date_to)
    const paidAt = now()
    const posted = (inPeriod ? [
      { id: 61, currency: 'CNY', direction: FinancePaymentDirection.RECEIPT, amount: '1200.00' },
      { id: 62, currency: 'CNY', direction: FinancePaymentDirection.DISBURSEMENT, amount: '350.00' },
    ] : []).filter(({ currency, direction }) => (!params.currency || params.currency === currency) && (!params.direction || params.direction === direction))
    const payments = posted.map((row) => ({
      ...row,
      payment_no: `PAY-DEMO-${row.direction}`,
      status: FinancePaymentStatus.POSTED,
      occurred_at: paidAt,
      posted_at: paidAt,
    }))
    return respond({
      ...stylePaginatedRpcData(payments, 'payments', params),
      totals: payments.map(({ currency, direction, amount, status }) => ({ currency, direction, amount, status, count: 1 })),
    })
  })

  await mountRPC(
    page,
    'purchase_order',
    async ({ method, params, respond, fallback }) => {
      if (method === 'get_purchase_order' && Number(params.id) === order.id) {
        return respond({ purchase_order: order })
      }
      if (Number(params.purchase_order_id || params.id) === order.id) {
        if (method === 'list_purchase_order_items') {
          return respond(
            stylePaginatedRpcData(items, 'purchase_order_items', params)
          )
        }
        if (method === 'get_purchase_order_receipt_progress') {
          return respond({
            purchase_order_receipt_progress: {
              purchase_order_id: order.id,
              purchase_order_no: order.purchase_order_no,
              lifecycle_status: order.lifecycle_status,
              items: purchaseProgress(state),
            },
          })
        }
      }
      if (method !== 'list_purchase_orders') return fallback()
      const prior = (await (await fallback()).json()).result.data
        .purchase_orders
      const matches = [order, ...prior].filter((record) => {
        const effectiveDate = date(
          record[params.date_field] || record.purchase_date
        )
        const material =
          record.id === order.id
            ? items.map((item) => item.material_name_snapshot).join(' ')
            : ''
        return (
          lifecycleScopeIncludesStatus(
            params.lifecycle_scope,
            record.lifecycle_status,
            ['canceled', 'closed']
          ) &&
          (!params.supplier_id ||
            Number(params.supplier_id) === record.supplier_id) &&
          (!params.date_from || effectiveDate >= params.date_from) &&
          (!params.date_to || effectiveDate <= params.date_to) &&
          [
            record.purchase_order_no,
            record.supplier_snapshot?.name,
            material,
          ].some((value) => includes(value, params.keyword))
        )
      })
      const counts = {}
      for (const record of matches) {
        counts[record.lifecycle_status] =
          (counts[record.lifecycle_status] ?? 0) + 1
      }
      const rows = matches.filter(
        (record) =>
          !params.lifecycle_status ||
          params.lifecycle_status === record.lifecycle_status
      )
      return respond({
        ...stylePaginatedRpcData(rows, 'purchase_orders', params),
        status_counts: counts,
      })
    }
  )

  await mountRPC(
    page,
    'workflow',
    async ({ method, params, respond, fallback }) => {
      if (method === 'list_exceptions') {
        const task = tasks.find(
          ({ owner_role_key, task_status_key }) =>
            owner_role_key === 'warehouse' && task_status_key === 'blocked'
        )
        const item = task && {
          key: 'preview-arrival',
          number: 'EX-DEMO-001',
          state: 'open',
          reason: task.blocked_reason,
          batch_no: 'ROLL-DEMO-001',
          occurred_at: new Date().toISOString(),
          tasks: [task],
          task_ids: [task.id],
          orders: [],
          quality_photo_sources: [],
        }
        const items =
          item && includes(item.reason + item.number, params.keyword)
            ? [item]
            : []
        return respond({
          items,
          tasks: items.flatMap(({ tasks }) => tasks),
          orders: [],
          total: items.length,
          view_total: items.length,
          open: items.length,
          closed: 0,
          pending_plan: items.length,
          executing: 0,
          pending_tasks: items.length,
        })
      }
      const source = [arrival, quality].find(
        ({ id }) => id === Number(params.task_id)
      )
      if (method !== 'explain_action_access' || !source) return fallback()
      const prior = (await (await fallback()).json()).result
      if (prior.code !== 0) return
      return respond({
        ...prior.data,
        source_access: {
          applicable: true,
          resolved: true,
          allowed: can(source.capability),
        },
      })
    }
  )

  await mountRPC(
    page,
    'purchase',
    async ({ method, params, respond, fallback }) => {
      if (
        method !== 'create_purchase_receipt_from_purchase_order' ||
        Number(params.purchase_order_id) !== order.id
      ) {
        return fallback()
      }
      if (!can(arrival.capability)) {
        return respond(
          {},
          RpcErrorCode.PERMISSION_DENIED,
          '当前演示岗位缺少收货登记权限'
        )
      }
      const { result } = await (await fallback()).json()
      const receipt = result?.data?.purchase_receipt
      if (result?.code !== 0 || !receipt?.id || !receipt.receipt_no) return
      state.arrivalReceipts.set(params.idempotency_key, receipt)
      if (purchaseProgress(state).every((item) => !item.can_generate)) {
        completeSourceTask(tasks, arrival.id, receipt.receipt_no)
      }
    }
  )

  await mountRPC(
    page,
    'quality',
    async ({ method, params, respond, fallback }) => {
      if (method === 'list_quality_inspections' && state.inspection) {
        const { result } = await (await fallback()).json()
        const rows = result.data.quality_inspections.map((row) =>
          row.id === state.inspection.id ? state.inspection : row
        )
        return respond({ ...result.data, quality_inspections: rows })
      }
      if (Number(params.id) !== quality.source.id) return fallback()
      if (method === 'get_quality_inspection' && state.inspection) {
        return respond({ quality_inspection: state.inspection })
      }
      if (
        !['pass_quality_inspection', 'reject_quality_inspection'].includes(
          method
        )
      ) {
        return fallback()
      }
      if (!can(quality.capability)) {
        return respond(
          {},
          RpcErrorCode.PERMISSION_DENIED,
          '当前演示岗位缺少质检判定权限'
        )
      }
      if (state.inspection) {
        return respond({ quality_inspection: state.inspection })
      }
      const receipt = (await (await fallback()).json()).result?.data
        ?.quality_inspection
      if (!receipt?.id) return
      const passed = method === 'pass_quality_inspection'
      state.inspection = {
        ...receipt,
        status: passed ? 'PASSED' : 'REJECTED',
        result: passed ? params.result || 'PASS' : 'REJECT',
        inspected_at: now(),
        inspector_id: actor.id,
        updated_at: now(),
      }
      completeSourceTask(tasks, quality.id, state.inspection.inspection_no)
      return respond({ quality_inspection: state.inspection })
    }
  )

  await mountRPC(page, 'business', ({ method, params, respond, fallback }) => {
    if (
      !/^(get_(delivery|receivable)_statistics|list_(delivery|receivable)_statistics_sources)$/u.test(
        method
      )
    ) {
      return fallback()
    }
    return respond(
      statisticsFixtureData(params, {
        sources: method.startsWith('list_'),
        ages: method.includes('receivable'),
      })
    )
  })
}

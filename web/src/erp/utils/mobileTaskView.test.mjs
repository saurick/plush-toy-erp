import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildMobileTaskActionPayload,
  buildMobileTaskListForRole,
  buildMobileTaskSummary,
  buildMobileTaskView,
  explainMobileTaskVisibility,
  getMobileTaskDueStatusLabel,
  normalizeMobileActionEvidenceRefs,
  normalizeRelatedDocuments,
} from './mobileTaskView.mjs'

test('mobileTaskView: 服务端排序不被当前页优先级或更新时间重排', () => {
  const tasks = [
    { id: 1, task_status_key: 'ready', priority: 1, updated_at: 100 },
    { id: 2, task_status_key: 'blocked', priority: 5, updated_at: 300 },
    { id: 3, task_status_key: 'ready', priority: 3, updated_at: 200 },
  ]
  assert.deepEqual(
    buildMobileTaskListForRole(tasks, 'boss', {
      preserveServerOrder: true,
    }).map((task) => task.id),
    [1, 2, 3]
  )
  assert.deepEqual(
    tasks.map((task) => task.id),
    [1, 2, 3]
  )
})

const NOW_SEC = 1_800_000_000
const NOW_MS = NOW_SEC * 1000
const VISIBLE_TECHNICAL_TASK_FIELD_PATTERN =
  /owner_role_key|role_key|task_status_key|task_group|source_type|payload|critical_path|high priority|finance critical|shipment risk|confirm_role_key|outsource_owner_role_key/u

function task(overrides = {}) {
  return {
    id: 1,
    task_name: '移动端测试任务',
    task_group: 'production',
    task_status_key: 'ready',
    business_status_key: 'qc_pending',
    owner_role_key: 'quality',
    source_type: 'quality-inspections',
    source_id: 8,
    source_no: 'QC000008',
    priority: 0,
    due_at: NOW_SEC + 60 * 60,
    payload: {},
    ...overrides,
  }
}

function assertNoVisibleTechnicalTaskFields(explanation) {
  const visibleTexts = [
    ...explanation.reasons,
    ...explanation.blockers,
    ...explanation.warnings,
    ...explanation.checks,
  ]
  for (const text of visibleTexts) {
    assert.doesNotMatch(text, VISIBLE_TECHNICAL_TASK_FIELD_PATTERN)
  }
}

test('mobileTaskView: due_at 与状态中文 label 计算正确', () => {
  const view = buildMobileTaskView(task(), { nowMs: NOW_MS })

  assert.equal(view.due_status, 'due_soon')
  assert.equal(view.due_status_label, '即将到期')
  assert.equal(view.task_status_label, '可执行')
  assert.equal(view.business_status_label, '待检验')
  assert.equal(view.source_no, 'QC000008')
  assert.equal(view.source_type, 'quality-inspections')
  assert.equal(view.source_id, 8)
})

test('mobileTaskView: 未知业务状态不透出内部 key', () => {
  const view = buildMobileTaskView(
    task({ business_status_key: 'unknown_business_status_key' }),
    { nowMs: NOW_MS }
  )

  assert.equal(view.business_status_label, '未知业务状态')
  assert.doesNotMatch(
    view.business_status_label,
    /unknown_business_status_key/u
  )
})

test('mobileTaskView: 未知任务状态不透出内部 key', () => {
  const view = buildMobileTaskView(
    task({ task_status_key: 'unknown_task_status_key' }),
    { nowMs: NOW_MS }
  )

  assert.equal(view.task_status_label, '未知状态')
  assert.doesNotMatch(view.task_status_label, /unknown_task_status_key/u)
})

test('mobileTaskView: 未知到期状态不透出内部 key', () => {
  assert.equal(
    getMobileTaskDueStatusLabel('unknown_due_status_key'),
    '到期状态'
  )
  assert.equal(getMobileTaskDueStatusLabel(''), '-')
  assert.doesNotMatch(
    getMobileTaskDueStatusLabel('unknown_due_status_key'),
    /unknown_due_status_key/u
  )
})

test('mobileTaskView: alert_level / alert_label 和 payload 字段读取正确', () => {
  const view = buildMobileTaskView(
    task({
      urge_count: 1,
      last_urged_at: NOW_SEC,
      last_urged_by: 7,
      last_urged_by_role_key: 'pmc',
      payload: {
        qc_result: 'failed',
        complete_condition: '返工复检通过后放行',
        related_documents: ['IN000001', 'PO000001'],
        last_urge_reason: '请今天复核',
        last_urge_action: 'urge_task',
      },
    }),
    { nowMs: NOW_MS }
  )

  assert.equal(view.alert_level, 'critical')
  assert.equal(view.alert_label, '质检不合格')
  assert.equal(view.complete_condition, '返工复检通过后放行')
  assert.deepEqual(view.related_documents, ['IN000001', 'PO000001'])
  assert.equal(view.is_urged, true)
  assert.equal(view.urge_count, 1)
  assert.equal(view.last_urge_reason, '请今天复核')
  assert.equal(view.last_urge_action, 'urge_task')
  assert.equal(view.last_urge_action_label, '催办')
  assert.notEqual(view.last_urge_at_label, '-')
})

test('mobileTaskView: related_documents 结果类文案不透出 raw key', () => {
  const view = buildMobileTaskView(
    task({
      payload: {
        related_documents: [
          'IQC 结果：pass',
          '检验结果：failed',
          '委外回货检验结果：custom_outsource_qc_key',
          '成品抽检结果：custom_finished_goods_qc_key',
          '订单：SO-001',
        ],
      },
    }),
    { nowMs: NOW_MS }
  )

  assert.deepEqual(view.related_documents, [
    '来料检验（IQC）结果：合格',
    '检验结果：不合格',
    '委外回货检验结果：质检已记录',
    '成品抽检结果：抽检已记录',
    '订单：SO-001',
  ])
  assert.equal(
    view.related_documents.some((item) =>
      /pass|failed|custom_outsource_qc_key|custom_finished_goods_qc_key/u.test(
        item
      )
    ),
    false
  )
})

test('mobileTaskView: 空 payload 不报错并提供安全默认值', () => {
  const view = buildMobileTaskView(task({ payload: null }), { nowMs: NOW_MS })

  assert.deepEqual(view.payload, {})
  assert.equal(view.complete_condition, '')
  assert.deepEqual(view.related_documents, [])
})

test('mobileTaskView: 办理要求使用具体任务说明，来源单据待办和空说明不显示', () => {
  const options = { nowMs: NOW_MS }
  const wrapped = task({ payload: { complete_condition: '  核对本次实收数量。  ' } })
  assert.equal(buildMobileTaskView(wrapped, options).complete_condition, '核对本次实收数量。')
  assert.equal(buildMobileTaskView(task({ payload: { complete_condition: '  ' } }), options).complete_condition, '')
  const fulfillment = task({
    task_group: 'handoff_shipment_execute',
    payload: { complete_condition: '办理来源单据后自动更新待办' },
  })
  const view = buildMobileTaskView(fulfillment, options)
  assert.equal(view.complete_condition, '')
  assert.equal(view.payload.complete_condition, fulfillment.payload.complete_condition)
})

test('mobileTaskView: 服务端授权的 todo history risk 只做映射和排序', () => {
  const todoViews = buildMobileTaskListForRole(
    [
      task({
        id: 101,
        owner_role_key: 'quality',
        assignee_id: 7,
        source_type: 'quality-inspections',
        priority: 0,
        due_at: NOW_SEC + 10 * 24 * 60 * 60,
        updated_at: 10,
      }),
      task({
        id: 102,
        owner_role_key: 'warehouse',
        source_type: 'inventory',
        priority: 2,
        due_at: NOW_SEC + 10 * 24 * 60 * 60,
        updated_at: 20,
      }),
    ],
    'warehouse',
    { nowMs: NOW_MS }
  )
  const historyViews = buildMobileTaskListForRole(
    [
      task({
        id: 201,
        owner_role_key: 'sales',
        task_status_key: 'done',
        business_status_key: '',
        priority: 0,
        due_at: 0,
        updated_at: 10,
      }),
      task({
        id: 202,
        owner_role_key: 'purchase',
        task_status_key: 'done',
        business_status_key: '',
        priority: 1,
        due_at: 0,
        updated_at: 20,
      }),
    ],
    'boss',
    { nowMs: NOW_MS }
  )
  const riskViews = buildMobileTaskListForRole(
    [
      task({
        id: 301,
        owner_role_key: 'purchase',
        source_type: 'accessories-purchase',
        task_status_key: 'blocked',
        priority: 0,
        updated_at: 10,
      }),
      task({
        id: 302,
        owner_role_key: 'finance',
        source_type: 'receivables',
        priority: 3,
        updated_at: 20,
      }),
    ],
    'boss',
    { nowMs: NOW_MS }
  )

  assert.deepEqual(
    todoViews.map((item) => item.id),
    [102, 101]
  )
  assert.equal(todoViews.find((item) => item.id === 101).assignee_id, 7)
  assert.equal(
    todoViews.find((item) => item.id === 101).owner_role_key,
    'quality'
  )
  assert.deepEqual(
    historyViews.map((item) => item.id),
    [202, 201]
  )
  assert.equal(historyViews[0].task_status_label, '已完成')
  assert.deepEqual(
    riskViews.map((item) => item.id),
    [301, 302]
  )
  assert.equal(
    riskViews.find((item) => item.id === 301).alert_label,
    '任务阻塞'
  )
})

test('mobileTaskView: 老板能看到订单审批任务并读取审批提醒', () => {
  const views = buildMobileTaskListForRole(
    [
      task({
        id: 9,
        owner_role_key: 'boss',
        source_type: 'project-orders',
        task_group: 'order_approval',
        business_status_key: 'project_pending',
        due_at: NOW_SEC + 3 * 24 * 60 * 60,
        payload: {
          notification_type: 'approval_required',
          alert_type: 'approval_pending',
          complete_condition: '老板审批通过或驳回',
          related_documents: ['订单/款式立项记录：PO-001'],
        },
      }),
    ],
    'boss',
    { nowMs: NOW_MS }
  )

  assert.equal(views.length, 1)
  assert.equal(views[0].alert_label, '待审批')
  assert.equal(views[0].complete_condition, '老板审批通过或驳回')
  assert.deepEqual(views[0].related_documents, ['订单/款式立项记录：PO-001'])
})

test('mobileTaskView: 品质和仓库能看到采购到货闭环任务字段', () => {
  const qualityViews = buildMobileTaskListForRole(
    [
      task({
        id: 10,
        owner_role_key: 'quality',
        source_type: 'inbound',
        task_group: 'purchase_iqc',
        business_status_key: 'iqc_pending',
        due_at: NOW_SEC + 3 * 24 * 60 * 60,
        payload: {
          complete_condition: '品质完成来料检验',
          related_documents: ['到货记录：IN-001'],
          supplier_name: '联调供应商',
          material_name: 'PP 棉',
          quantity: 120,
          unit: 'kg',
        },
      }),
    ],
    'quality',
    { nowMs: NOW_MS }
  )
  const warehouseViews = buildMobileTaskListForRole(
    [
      task({
        id: 11,
        owner_role_key: 'warehouse',
        source_type: 'inbound',
        task_group: 'warehouse_inbound',
        business_status_key: 'warehouse_inbound_pending',
        due_at: NOW_SEC + 3 * 24 * 60 * 60,
        payload: {
          qc_result: 'pass',
          complete_condition: '仓库确认入库数量',
          related_documents: ['IQC 结果：pass'],
        },
      }),
    ],
    'warehouse',
    { nowMs: NOW_MS }
  )
  const purchaseViews = buildMobileTaskListForRole(
    [
      task({
        id: 12,
        owner_role_key: 'purchase',
        source_type: 'accessories-purchase',
        task_group: 'purchase_quality_exception',
        business_status_key: 'qc_failed',
        task_status_key: 'blocked',
        due_at: NOW_SEC + 3 * 24 * 60 * 60,
        payload: {
          complete_condition: '采购处理来料异常',
          related_documents: ['IQC 结果：failed'],
        },
      }),
    ],
    'purchase',
    { nowMs: NOW_MS }
  )

  assert.equal(qualityViews[0].business_status_label, '来料检验（IQC）待处理')
  assert.equal(qualityViews[0].complete_condition, '品质完成来料检验')
  assert.equal(qualityViews[0].payload.supplier_name, '联调供应商')
  assert.equal(warehouseViews[0].business_status_label, '待确认入库')
  assert.equal(warehouseViews[0].payload.qc_result, 'pass')
  assert.deepEqual(warehouseViews[0].related_documents, ['来料检验（IQC）结果：合格'])
  assert.equal(purchaseViews[0].task_group, 'purchase_quality_exception')
  assert.equal(purchaseViews[0].complete_condition, '采购处理来料异常')
  assert.deepEqual(purchaseViews[0].related_documents, ['来料检验（IQC）结果：不合格'])
})

test('mobileTaskView: 委外回货任务按生产 品质 仓库 PMC 视角展示', () => {
  const tasks = [
    task({
      id: 21,
      owner_role_key: 'production',
      source_type: 'processing-contracts',
      task_group: 'outsource_return_tracking',
      business_status_key: 'production_processing',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'outsource_return_pending',
        complete_condition: '加工商完成回货登记',
        related_documents: ['加工合同：PC-001'],
        supplier_name: '联调加工厂',
        product_name: '兔子挂件',
        quantity: 300,
        unit: 'pcs',
        outsource_processing: true,
      },
    }),
    task({
      id: 22,
      owner_role_key: 'quality',
      source_type: 'processing-contracts',
      task_group: 'outsource_return_qc',
      business_status_key: 'qc_pending',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'outsource_return_qc_pending',
        complete_condition: '品质完成委外回货检验',
        related_documents: ['回货记录：IN-001'],
        outsource_processing: true,
        critical_path: true,
      },
    }),
    task({
      id: 23,
      owner_role_key: 'warehouse',
      source_type: 'processing-contracts',
      task_group: 'outsource_warehouse_inbound',
      business_status_key: 'warehouse_inbound_pending',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'inbound_pending',
        complete_condition: '仓库确认委外回货入库数量、库位和经手人',
        related_documents: ['委外回货检验结果：pass'],
        outsource_processing: true,
        critical_path: true,
      },
    }),
    task({
      id: 24,
      owner_role_key: 'production',
      source_type: 'processing-contracts',
      task_group: 'outsource_rework',
      business_status_key: 'qc_failed',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'qc_failed',
        notification_type: 'qc_failed',
        complete_condition: '生产/委外负责人确认返工或补做',
        related_documents: ['不良记录：QC-001'],
        outsource_processing: true,
        critical_path: true,
      },
    }),
  ]

  assert.deepEqual(
    buildMobileTaskListForRole(tasks, 'production', { nowMs: NOW_MS }).map(
      (item) => item.id
    ),
    [24, 21, 22, 23]
  )

  const qualityViews = buildMobileTaskListForRole(tasks, 'quality', {
    nowMs: NOW_MS,
  })
  const warehouseViews = buildMobileTaskListForRole(tasks, 'warehouse', {
    nowMs: NOW_MS,
  })
  const pmcViews = buildMobileTaskListForRole(tasks, 'pmc', { nowMs: NOW_MS })

  assert.equal(
    qualityViews.some((item) => item.id === 22),
    true
  )
  assert.equal(
    qualityViews.find((item) => item.id === 22).alert_label,
    '委外回货待检验'
  )
  assert.equal(
    warehouseViews.some((item) => item.id === 23),
    true
  )
  assert.match(
    warehouseViews.find((item) => item.id === 23).complete_condition,
    /委外回货入库数量/
  )
  assert.deepEqual(
    warehouseViews.find((item) => item.id === 23).related_documents,
    ['委外回货检验结果：合格']
  )
  assert.equal(
    pmcViews.some((item) => item.id === 24),
    true
  )
  assert.equal(pmcViews.find((item) => item.id === 24).alert_level, 'critical')
})

test('mobileTaskView: 成品抽检 入库 出货任务按角色视角展示', () => {
  const tasks = [
    task({
      id: 31,
      owner_role_key: 'quality',
      source_type: 'production-progress',
      task_group: 'finished_goods_qc',
      business_status_key: 'qc_pending',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'finished_goods_qc_pending',
        complete_condition: '品质完成成品抽检',
        related_documents: ['生产进度：PP-001'],
        finished_goods: true,
        critical_path: true,
      },
    }),
    task({
      id: 32,
      owner_role_key: 'warehouse',
      source_type: 'production-progress',
      task_group: 'finished_goods_inbound',
      business_status_key: 'warehouse_inbound_pending',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'finished_goods_inbound_pending',
        complete_condition: '仓库确认成品入库数量、库位和经手人',
        related_documents: ['成品抽检结果：pass'],
        finished_goods: true,
        critical_path: true,
      },
    }),
    task({
      id: 33,
      owner_role_key: 'warehouse',
      source_type: 'production-progress',
      task_group: 'shipment_release',
      business_status_key: 'shipment_pending',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'shipment_pending',
        complete_condition: '确认出货数量、装箱、唛头、客户要求和出货状态',
        related_documents: ['成品入库记录：IN-001'],
        finished_goods: true,
        critical_path: true,
        confirm_role_key: 'sales',
      },
    }),
    task({
      id: 34,
      owner_role_key: 'production',
      source_type: 'production-progress',
      task_group: 'finished_goods_rework',
      business_status_key: 'qc_failed',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        alert_type: 'qc_failed',
        notification_type: 'qc_failed',
        complete_condition: '生产确认返工完成',
        related_documents: ['成品抽检不良记录：QC-001'],
        finished_goods: true,
        critical_path: true,
      },
    }),
  ]

  const qualityViews = buildMobileTaskListForRole(tasks, 'quality', {
    nowMs: NOW_MS,
  })
  const warehouseViews = buildMobileTaskListForRole(tasks, 'warehouse', {
    nowMs: NOW_MS,
  })
  const productionViews = buildMobileTaskListForRole(tasks, 'production', {
    nowMs: NOW_MS,
  })
  const pmcViews = buildMobileTaskListForRole(tasks, 'pmc', { nowMs: NOW_MS })
  const salesViews = buildMobileTaskListForRole(tasks, 'sales', {
    nowMs: NOW_MS,
  })

  assert.equal(
    qualityViews.some((item) => item.id === 31),
    true
  )
  assert.equal(
    qualityViews.find((item) => item.id === 31).alert_label,
    '成品抽检待处理'
  )
  assert.deepEqual(
    warehouseViews.map((item) => item.id),
    [34, 31, 32, 33]
  )
  assert.deepEqual(
    warehouseViews.find((item) => item.id === 32).related_documents,
    ['成品抽检结果：合格']
  )
  assert.equal(
    productionViews.some((item) => item.id === 34),
    true
  )
  assert.equal(
    pmcViews.some((item) => item.id === 34),
    true
  )
  assert.equal(pmcViews.find((item) => item.id === 34).alert_level, 'critical')
  assert.equal(
    salesViews.some((item) => item.id === 33),
    true
  )
  assert.match(
    salesViews.find((item) => item.id === 33).complete_condition,
    /出货数量/
  )
})

test('mobileTaskView: 财务应收和开票任务按财务 PMC 老板视角展示', () => {
  const tasks = [
    task({
      id: 41,
      owner_role_key: 'finance',
      source_type: 'outbound',
      task_group: 'receivable_registration',
      business_status_key: 'shipped',
      priority: 2,
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'finance_pending',
        complete_condition: '财务确认客户、出货数量和应收金额',
        related_documents: ['出货记录：OUT-001', '订单：SO-001'],
        customer_name: '联调客户',
        product_name: '小熊公仔',
        amount: 36000,
        tax_rate: '13%',
        tax_amount: 4141.59,
        amount_with_tax: 36000,
        amount_without_tax: 31858.41,
        critical_path: true,
      },
    }),
    task({
      id: 42,
      owner_role_key: 'finance',
      source_type: 'receivables',
      task_group: 'invoice_registration',
      business_status_key: 'reconciling',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'invoice_pending',
        complete_condition: '财务登记发票号和发票状态',
        related_documents: ['应收登记：AR-001'],
      },
    }),
    task({
      id: 43,
      owner_role_key: 'finance',
      source_type: 'invoices',
      task_group: 'invoice_registration',
      task_status_key: 'blocked',
      business_status_key: 'blocked',
      blocked_reason: '客户开票资料未确认',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'invoice_pending',
      },
    }),
    task({
      id: 44,
      owner_role_key: 'finance',
      source_type: 'receivables',
      task_group: 'receivable_registration',
      business_status_key: 'shipped',
      priority: 3,
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'finance_pending',
      },
    }),
  ]

  const financeViews = buildMobileTaskListForRole(tasks, 'finance', {
    nowMs: NOW_MS,
  })
  const pmcViews = buildMobileTaskListForRole(tasks, 'pmc', { nowMs: NOW_MS })
  const bossViews = buildMobileTaskListForRole(tasks, 'boss', { nowMs: NOW_MS })

  assert.equal(
    financeViews.some((item) => item.id === 41),
    true
  )
  assert.equal(
    financeViews.find((item) => item.id === 41).payload.amount,
    36000
  )
  assert.equal(
    financeViews.find((item) => item.id === 42).alert_label,
    '开票待登记'
  )
  assert.equal(
    pmcViews.some((item) => item.id === 41),
    true
  )
  assert.equal(
    pmcViews.some((item) => item.id === 43),
    true
  )
  assert.equal(pmcViews.find((item) => item.id === 43).alert_level, 'critical')
  assert.equal(
    bossViews.some((item) => item.id === 44),
    true
  )
  assert.equal(
    bossViews.find((item) => item.id === 44).owner_role_key,
    'finance'
  )
  assert.equal(
    bossViews.some((item) => item.id === 42),
    true
  )
})

test('mobileTaskView: 财务应付和对账任务按财务 PMC 老板视角展示', () => {
  const tasks = [
    task({
      id: 51,
      owner_role_key: 'finance',
      source_type: 'accessories-purchase',
      task_group: 'purchase_payable_registration',
      business_status_key: 'inbound_done',
      priority: 2,
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'payable_pending',
        complete_condition: '财务确认供应商、采购数量和采购金额',
        related_documents: ['采购单：AP-001', '入库记录：IN-001'],
        supplier_name: '联调供应商',
        material_name: 'PP 棉',
        amount: 9600,
        tax_rate: '13%',
        tax_amount: 1104.42,
        amount_with_tax: 9600,
        amount_without_tax: 8495.58,
        payable_type: 'purchase',
      },
    }),
    task({
      id: 52,
      owner_role_key: 'finance',
      source_type: 'payables',
      task_group: 'outsource_reconciliation',
      business_status_key: 'reconciling',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'reconciliation_pending',
        complete_condition: '财务完成加工费、扣款或差异核对',
        related_documents: ['应付登记：AP-OUT-001'],
        payable_type: 'outsource',
      },
    }),
    task({
      id: 53,
      owner_role_key: 'finance',
      source_type: 'reconciliation',
      task_group: 'purchase_reconciliation',
      task_status_key: 'blocked',
      business_status_key: 'blocked',
      blocked_reason: '供应商金额差异未确认',
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'reconciliation_pending',
        payable_type: 'purchase',
      },
    }),
    task({
      id: 54,
      owner_role_key: 'finance',
      source_type: 'payables',
      task_group: 'purchase_payable_registration',
      business_status_key: 'inbound_done',
      priority: 3,
      due_at: NOW_SEC + 3 * 24 * 60 * 60,
      payload: {
        notification_type: 'finance_pending',
        alert_type: 'payable_pending',
        payable_type: 'purchase',
      },
    }),
  ]

  const financeViews = buildMobileTaskListForRole(tasks, 'finance', {
    nowMs: NOW_MS,
  })
  const pmcViews = buildMobileTaskListForRole(tasks, 'pmc', { nowMs: NOW_MS })
  const bossViews = buildMobileTaskListForRole(tasks, 'boss', { nowMs: NOW_MS })

  assert.equal(
    financeViews.some((item) => item.id === 51),
    true
  )
  assert.equal(
    financeViews.find((item) => item.id === 51).payload.payable_type,
    'purchase'
  )
  assert.equal(
    financeViews.find((item) => item.id === 51).alert_label,
    '应付待登记'
  )
  assert.equal(
    financeViews.find((item) => item.id === 52).alert_label,
    '对账待处理'
  )
  assert.equal(
    pmcViews.some((item) => item.id === 53),
    true
  )
  assert.equal(pmcViews.find((item) => item.id === 53).alert_level, 'critical')
  assert.equal(
    bossViews.some((item) => item.id === 54),
    true
  )
  assert.equal(
    bossViews.find((item) => item.id === 54).owner_role_key,
    'finance'
  )
})

test('mobileTaskView: 催办和升级任务进入 PMC / 老板关注', () => {
  const tasks = [
    task({
      id: 61,
      owner_role_key: 'warehouse',
      source_type: 'shipping-release',
      task_group: 'shipment_release',
      urge_count: 3,
      last_urged_at: NOW_SEC,
      last_urged_by: 7,
      last_urged_by_role_key: 'pmc',
      payload: {
        last_urge_reason: '客户催交',
        last_urge_action: 'urge_task',
      },
    }),
    task({
      id: 62,
      owner_role_key: 'finance',
      source_type: 'payables',
      task_group: 'purchase_reconciliation',
      urge_count: 1,
      last_urged_at: NOW_SEC,
      last_urged_by: 8,
      last_urged_by_role_key: 'boss',
      escalated_at: NOW_SEC,
      escalate_target_role_key: 'boss',
      payload: {
        last_urge_action: 'escalate_to_boss',
      },
    }),
  ]

  const pmcViews = buildMobileTaskListForRole(tasks, 'pmc', { nowMs: NOW_MS })
  const bossViews = buildMobileTaskListForRole(tasks, 'boss', { nowMs: NOW_MS })

  assert.equal(
    pmcViews.some((item) => item.id === 61),
    true
  )
  assert.equal(pmcViews.find((item) => item.id === 61).urge_count, 3)
  assert.equal(
    pmcViews.find((item) => item.id === 61).last_urge_action_label,
    '催办'
  )
  assert.equal(
    bossViews.find((item) => item.id === 62).last_urge_action_label,
    '升级给老板'
  )
  assert.equal(
    pmcViews.some((item) => item.id === 62),
    true
  )
  assert.equal(
    bossViews.some((item) => item.id === 62),
    true
  )
  assert.equal(bossViews.find((item) => item.id === 62).alert_level, 'critical')
  assert.equal(
    bossViews.find((item) => item.id === 62).escalate_target_role_key,
    'boss'
  )
})

test('mobileTaskView: explainMobileTaskVisibility 解释负责岗位和已结束任务', () => {
  const explanation = explainMobileTaskVisibility(
    task({
      owner_role_key: 'quality',
      task_status_key: 'done',
    }),
    'quality',
    { nowMs: NOW_MS }
  )

  assert.equal(explanation.visible, true)
  assert.equal(explanation.terminal, true)
  assert(
    explanation.reasons.some((item) =>
      item.includes('品质是这项任务的负责岗位')
    )
  )
  assert(explanation.warnings.some((item) => item.includes('任务已完成或退回')))
  assertNoVisibleTechnicalTaskFields(explanation)
})

test('mobileTaskView: explainMobileTaskVisibility 解释 PMC 关注原因', () => {
  const explanation = explainMobileTaskVisibility(
    task({
      owner_role_key: 'purchase',
      task_status_key: 'blocked',
      blocked_reason: '欠料',
      payload: { critical_path: true },
    }),
    'pmc',
    { nowMs: NOW_MS }
  )

  assert.equal(explanation.visible, true)
  assert(explanation.reasons.some((item) => item.includes('已阻塞或被退回')))
  assert(explanation.reasons.some((item) => item.includes('关键环节')))
  assertNoVisibleTechnicalTaskFields(explanation)
})

test('mobileTaskView: explainMobileTaskVisibility 解释老板关注原因', () => {
  const highPriority = explainMobileTaskVisibility(
    task({
      owner_role_key: 'finance',
      source_type: 'receivables',
      task_group: 'receivable_registration',
      priority: 3,
      payload: { notification_type: 'finance_pending' },
    }),
    'boss',
    { nowMs: NOW_MS }
  )
  const financeCritical = explainMobileTaskVisibility(
    task({
      owner_role_key: 'finance',
      source_type: 'receivables',
      task_group: 'receivable_registration',
      due_at: NOW_SEC - 60,
      payload: { notification_type: 'finance_pending' },
    }),
    'boss',
    { nowMs: NOW_MS }
  )
  const shipmentRisk = explainMobileTaskVisibility(
    task({
      owner_role_key: 'warehouse',
      source_type: 'shipping-release',
      task_group: 'shipment_release',
      payload: { shipment_risk: true },
    }),
    'boss',
    { nowMs: NOW_MS }
  )

  assert.equal(highPriority.visible, true)
  assert(highPriority.reasons.some((item) => item.includes('优先级较高')))
  assert.equal(financeCritical.visible, true)
  assert(financeCritical.reasons.some((item) => item.includes('财务风险')))
  assert.equal(shipmentRisk.visible, true)
  assert(shipmentRisk.reasons.some((item) => item.includes('出货风险')))
  assertNoVisibleTechnicalTaskFields(highPriority)
  assertNoVisibleTechnicalTaskFields(financeCritical)
  assertNoVisibleTechnicalTaskFields(shipmentRisk)
})

test('mobileTaskView: explainMobileTaskVisibility 解释生产关注和不可见原因', () => {
  const productionVisible = explainMobileTaskVisibility(
    task({
      owner_role_key: 'quality',
      source_type: 'processing-contracts',
      task_group: 'outsource_return_tracking',
      payload: { outsource_processing: true },
    }),
    'production',
    { nowMs: NOW_MS }
  )
  const notVisible = explainMobileTaskVisibility(
    task({
      owner_role_key: 'warehouse',
      source_type: 'inventory',
      task_group: 'cycle_count',
      payload: {},
    }),
    'boss',
    { nowMs: NOW_MS }
  )

  assert.equal(productionVisible.visible, true)
  assert(productionVisible.reasons.some((item) => item.includes('委外回货')))
  assert.equal(notVisible.visible, false)
  assert(
    notVisible.blockers.some((item) =>
      item.includes('这项任务由仓库负责，不在老板的任务列表中')
    )
  )
  assert(
    notVisible.blockers.some((item) =>
      item.includes('没有需要当前岗位关注的风险或提醒')
    )
  )
  assertNoVisibleTechnicalTaskFields(productionVisible)
  assertNoVisibleTechnicalTaskFields(notVisible)
})

test('mobileTaskView: 预警摘要统计可用于移动端顶部卡片', () => {
  const views = buildMobileTaskListForRole(
    [
      task({
        id: 1,
        owner_role_key: 'quality',
        payload: { qc_result: 'failed' },
      }),
      task({ id: 2, owner_role_key: 'quality', due_at: NOW_SEC - 60 }),
      task({ id: 3, owner_role_key: 'quality', priority: 3 }),
      task({ id: 4, owner_role_key: 'quality', task_status_key: 'blocked' }),
    ],
    'quality',
    { nowMs: NOW_MS }
  )
  const summary = buildMobileTaskSummary(views)

  assert.equal(summary.alerts, 4)
  assert.equal(summary.overdue, 1)
  assert.equal(summary.blocked, 1)
  assert.equal(summary.highPriority, 1)
  assert.deepEqual(normalizeRelatedDocuments('INV000001'), ['INV000001'])
})

test('mobileTaskView: 历史处理线索支持旧字符串归一化和去重', () => {
  assert.deepEqual(
    normalizeMobileActionEvidenceRefs('P-001\nP-002，P-001; https://e.test/a'),
    ['P-001', 'P-002', 'https://e.test/a']
  )
  assert.deepEqual(
    normalizeMobileActionEvidenceRefs([' PHOTO-001 ', '', 'PHOTO-001']),
    ['PHOTO-001']
  )

  const payload = buildMobileTaskActionPayload({
    evidenceRefs: ['PHOTO-001', 'ATT-002'],
    feedback: '已完成并核对',
  })

  assert.deepEqual(payload, {
    feedback: '已完成并核对',
    surface_key: 'mobile_role_tasks',
  })
})

test('mobileTaskView: 新移动动作不生产证据引用，历史 payload 仍可只读回显', () => {
  const actionPayload = buildMobileTaskActionPayload()

  assert.deepEqual(actionPayload, {
    surface_key: 'mobile_role_tasks',
  })

  const payload = {
    mobile_action_evidence_refs: ['QC-PHOTO-001'],
    surface_key: 'mobile_role_tasks',
  }

  const view = buildMobileTaskView(
    task({
      payload,
    }),
    { nowMs: NOW_MS }
  )

  assert.equal(view.mobile_action, null)
  assert.deepEqual(view.mobile_action_evidence_refs, ['QC-PHOTO-001'])
  assert.equal(view.mobile_exception_report, null)
  assert.equal(Object.hasOwn(payload, 'role_key'), false)
  assert.equal(Object.hasOwn(payload, 'recorded_at'), false)
  assert.equal(Object.hasOwn(payload, 'action_key'), false)
})

test('mobileTaskView: 旧 mobile_action 只有 action_key 时补中文标签', () => {
  const view = buildMobileTaskView(
    task({
      payload: {
        mobile_action: {
          role_key: 'quality',
          action_key: 'rejected',
          reason: '资料不完整',
          evidence_refs: ['QC-REJECT-001'],
        },
      },
    }),
    { nowMs: NOW_MS }
  )

  assert.equal(view.mobile_action.action_key, 'rejected')
  assert.equal(view.mobile_action.action_label, '退回')
  assert.deepEqual(view.mobile_action.evidence_refs, ['QC-REJECT-001'])
  assert.doesNotMatch(view.mobile_action.action_label, /rejected/u)
})

test('mobileTaskView: 旧 mobile_action 的 raw action_label 不进入用户可见视图', () => {
  const view = buildMobileTaskView(
    task({
      payload: {
        mobile_action: {
          role_key: 'warehouse',
          action_key: 'done',
          action_label: 'unknown_action_key',
          reason: '已完成入库',
          evidence_refs: ['WH-001'],
        },
      },
    }),
    { nowMs: NOW_MS }
  )

  assert.equal(view.mobile_action.action_label, '完成')
  assert.doesNotMatch(view.mobile_action.action_label, /unknown_action_key/u)
})

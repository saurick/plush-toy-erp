import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canEditShipmentDraft,
  resolveFinancePaymentActionAvailability,
  resolveProductionExceptionActionAvailability,
  resolveRelatedRecordActionAvailability,
  resolveShipmentActionAvailability,
} from './operationalActionAvailability.mjs'

function state(result) {
  return [result.visible, result.disabled, result.disabledReason]
}

test('核销结果未知时保留零余额恢复入口且不绕过权限、终态或忙碌限制', () => {
  const input = {
    action: 'allocation',
    authorized: true,
    payment: { id: 41, status: 'POSTED', kind: 'ADVANCE', available_amount: '0' },
    pendingAllocation: true,
  }
  assert.deepEqual(state(resolveFinancePaymentActionAvailability(input)), [true, false, ''])
  for (const overrides of [
    { pendingAllocation: false },
    { authorized: false },
    { payment: { ...input.payment, kind: 'REFUND' } },
    { payment: { ...input.payment, status: 'REVERSED' } },
  ]) {
    const result = resolveFinancePaymentActionAvailability({ ...input, ...overrides })
    assert.equal(result.visible, overrides.authorized !== false)
    assert.equal(result.disabled, true)
    assert.equal(Boolean(result.disabledReason), result.visible)
  }
  assert.deepEqual(state(resolveFinancePaymentActionAvailability({ ...input, busy: true })), [true, true, '当前操作完成后可办理核销'])
  assert.deepEqual(state(resolveFinancePaymentActionAvailability({ ...input, referenceLoading: true })), [true, true, '核销资料加载完成后可继续'])
})

test('收付款动作：前置不足保留原因，无权限隐藏，已完成置灰', () => {
  for (const action of ['allocation', 'approval', 'cancel', 'reverse']) {
    assert.deepEqual(
      state(
        resolveFinancePaymentActionAvailability({
          action,
          authorized: false,
        })
      ),
      [false, true, '']
    )
    assert.deepEqual(
      state(
        resolveFinancePaymentActionAvailability({
          action,
          authorized: true,
        })
      ),
      [true, true, '请先选择一条收付款记录']
    )
  }

  const draft = { status: 'DRAFT' }
  assert.deepEqual(
    state(
      resolveFinancePaymentActionAvailability({
        action: 'allocation',
        authorized: true,
        payment: draft,
      })
    ),
    [true, true, '审批通过后可选择应收 / 应付核销']
  )
  assert.deepEqual(
    state(
      resolveFinancePaymentActionAvailability({
        action: 'reverse',
        authorized: true,
        payment: draft,
      })
    ),
    [true, true, '仅已入账的收付款可以冲销']
  )
  assert.deepEqual(
    state(
      resolveFinancePaymentActionAvailability({
        action: 'approval',
        authorized: true,
        payment: draft,
      })
    ),
    [true, false, '']
  )

  const approved = { status: 'APPROVED' }
  assert.deepEqual(
    state(
      resolveFinancePaymentActionAvailability({
        action: 'allocation',
        authorized: true,
        payment: approved,
        referenceLoading: true,
      })
    ),
    [true, true, '核销资料加载完成后可继续']
  )
  assert.deepEqual(
    state(
      resolveFinancePaymentActionAvailability({
        action: 'approval',
        authorized: true,
        payment: approved,
      })
    ),
    [true, true, '只有待审批收付款可以核对审批流']
  )

  const posted = { status: 'POSTED' }
  assert.deepEqual(
    state(
      resolveFinancePaymentActionAvailability({
        action: 'reverse',
        authorized: true,
        payment: posted,
      })
    ),
    [true, false, '']
  )
  for (const status of ['REJECTED', 'CANCELLED', 'REVERSED']) {
    for (const action of ['allocation', 'approval', 'cancel', 'reverse']) {
      const result = resolveFinancePaymentActionAvailability({
        action,
        authorized: true,
        payment: { status },
      })
      assert.equal(result.visible, true, `${status}/${action} 保留入口`)
      assert.equal(result.disabled, true, `${status}/${action} 应置灰`)
      assert.ok(result.disabledReason)
    }
  }
})

test('出货动作：放行前置保留原因，已完成和驳回后置灰', () => {
  const draftPending = {
    status: 'DRAFT',
    finance_release_status: 'PENDING',
  }
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'release',
      authorized: true,
      shipment: draftPending,
    }).disabled,
    false
  )
  for (const action of ['ship', 'receivable', 'invoice']) {
    assert.equal(
      resolveShipmentActionAvailability({
        action,
        authorized: true,
        shipment: draftPending,
      }).disabled,
      true,
      `${action} 应保留为前置条件置灰`
    )
  }

  const draftApproved = {
    status: 'DRAFT',
    finance_release_status: 'APPROVED',
  }
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'release',
      authorized: true,
      shipment: draftApproved,
    }).visible,
    true
  )
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'release',
      authorized: true,
      shipment: draftApproved,
    }).disabled,
    true
  )
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'ship',
      authorized: true,
      shipment: draftApproved,
    }).disabled,
    false
  )

  const draftRejected = {
    status: 'DRAFT',
    finance_release_status: 'REJECTED',
  }
  for (const action of ['release', 'ship', 'receivable', 'invoice']) {
    const result = resolveShipmentActionAvailability({
      action,
      authorized: true,
      shipment: draftRejected,
    })
    assert.equal(result.visible, true, `${action} 在放行驳回后保留入口`)
    assert.equal(result.disabled, true, `${action} 在放行驳回后应置灰`)
    assert.ok(result.disabledReason)
  }
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'cancel',
      authorized: true,
      shipment: draftRejected,
    }).disabled,
    false
  )

  const shipped = { status: 'SHIPPED', finance_release_status: 'APPROVED' }
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'ship',
      authorized: true,
      shipment: shipped,
    }).visible,
    true
  )
  assert.equal(
    resolveShipmentActionAvailability({
      action: 'ship',
      authorized: true,
      shipment: shipped,
    }).disabled,
    true
  )
  for (const action of ['cancel', 'receivable', 'invoice']) {
    assert.equal(
      resolveShipmentActionAvailability({
        action,
        authorized: true,
        shipment: shipped,
      }).disabled,
      false,
      `${action} 在已出货时应可用`
    )
  }
})

test('生产异常动作：按异常类型、审批状态、执行状态和申请人归属稳定展示', () => {
  const submittedScrap = {
    status: 'SUBMITTED',
    execution_status: 'PENDING',
    decision_type: 'SCRAP',
  }
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'approval',
      authorized: true,
      productionException: submittedScrap,
      requesterOwned: false,
    }).visible,
    true
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'approval',
      authorized: true,
      productionException: submittedScrap,
      requesterOwned: false,
    }).disabled,
    true
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'approval',
      authorized: true,
      productionException: submittedScrap,
      requesterOwned: true,
    }).disabled,
    false
  )
  assert.deepEqual(
    state(
      resolveProductionExceptionActionAvailability({
        action: 'execute',
        authorized: true,
        productionException: submittedScrap,
      })
    ),
    [true, true, '审批通过后可确认执行报废或在制品让步']
  )

  const approvedScrap = {
    ...submittedScrap,
    status: 'APPROVED',
  }
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'execute',
      authorized: true,
      productionException: approvedScrap,
    }).disabled,
    false
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'reverse',
      authorized: true,
      productionException: approvedScrap,
    }).disabled,
    true
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'reverse',
      authorized: true,
      productionException: {
        ...approvedScrap,
        execution_status: 'APPLIED',
      },
    }).disabled,
    false
  )

  const approvedQuota = {
    status: 'APPROVED',
    execution_status: 'PENDING',
    decision_type: 'OVER_ISSUE',
  }
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'execute',
      authorized: true,
      productionException: approvedQuota,
    }).visible,
    true
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'execute',
      authorized: true,
      productionException: approvedQuota,
    }).disabled,
    true
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'revokeQuota',
      authorized: true,
      productionException: approvedQuota,
    }).disabled,
    false
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'revokeQuota',
      authorized: true,
      productionException: {
        ...approvedQuota,
        execution_status: 'REVERSED',
      },
    }).visible,
    true
  )
  assert.equal(
    resolveProductionExceptionActionAvailability({
      action: 'revokeQuota',
      authorized: true,
      productionException: {
        ...approvedQuota,
        execution_status: 'REVERSED',
      },
    }).disabled,
    true
  )
})

test('相关单据动作：无选择或无关联时置灰，记录相关时才可用', () => {
  assert.deepEqual(
    state(
      resolveRelatedRecordActionAvailability({
        authorized: false,
      })
    ),
    [false, true, '']
  )
  assert.deepEqual(
    state(
      resolveRelatedRecordActionAvailability({
        authorized: true,
      })
    ),
    [true, true, '请先选择一条记录']
  )
  assert.deepEqual(
    state(
      resolveRelatedRecordActionAvailability({
        authorized: true,
        record: { id: 1 },
        itemCount: 0,
      })
    ),
    [true, true, '当前业务记录没有可打开的关联单据']
  )
  assert.deepEqual(
    state(
      resolveRelatedRecordActionAvailability({
        authorized: true,
        record: { id: 1 },
        itemCount: 2,
      })
    ),
    [true, false, '']
  )
  assert.deepEqual(
    state(
      resolveRelatedRecordActionAvailability({
        authorized: true,
        record: { id: 1 },
        itemCount: 2,
        busy: true,
      })
    ),
    [true, true, '当前操作完成后可查看相关单据']
  )
})

test('出货草稿编辑：进入财务流程后禁止编辑，缺少版本信息时不猜测可编辑', () => {
  const draft = {
    status: 'DRAFT',
    finance_release_status: 'PENDING',
    finance_release_version: 1,
  }
  assert.equal(canEditShipmentDraft(draft), true)
  for (const patch of [
    { status: 'SHIPPED' },
    { status: 'CANCELLED' },
    { finance_release_status: 'APPROVED' },
    { finance_release_status: 'REJECTED' },
    { finance_release_version: 2 },
    { finance_release_version: undefined },
    { finance_release_process_instance_id: 7 },
    { finance_release_process_node_id: 8 },
    { finance_released_at: 1789657200 },
  ]) {
    assert.equal(canEditShipmentDraft({ ...draft, ...patch }), false)
  }
  assert.equal(canEditShipmentDraft(null), false)
})

test('取消、驳回和冲正后不再提示完成前置步骤即可办理', () => {
  for (const [result, reason] of [
    [resolveShipmentActionAvailability({ action: 'invoice', authorized: true, shipment: { status: 'CANCELLED' } }), /已取消/u],
    [resolveShipmentActionAvailability({ action: 'ship', authorized: true, shipment: { status: 'DRAFT', finance_release_status: 'REJECTED' } }), /驳回/u],
    [resolveFinancePaymentActionAvailability({ action: 'reverse', authorized: true, payment: { status: 'REVERSED' } }), /已冲销/u],
    [resolveProductionExceptionActionAvailability({ action: 'execute', authorized: true, productionException: { status: 'CANCELLED' } }), /撤回或取消/u],
    [resolveProductionExceptionActionAvailability({ action: 'withdraw', authorized: true, requesterOwned: true, sourceAuthorized: false, productionException: { status: 'SUBMITTED' } }), /权限/u],
  ]) {
    assert.equal(result.visible, true)
    assert.equal(result.disabled, true)
    assert.match(result.disabledReason, reason)
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'

import * as api from './customerConfigApi.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'

test('customerConfigApi: submission route requires matching process and valid amount condition', async (t) => {
  const valid = {
    config_revision: 'config-a',
    process_key: 'sales_order_acceptance',
    node_key: 'order_approval',
    owner_role_key: 'boss',
    approval_key: 'sales_order',
    condition: { mode: 'all' },
  }
  const params = { process_key: 'sales_order_acceptance' }
  const setResponse = mockRpc(t)
  setResponse(async (method, input, options) => {
    assert.equal(method, 'get_process_submission_route')
    assert.deepEqual(input, params)
    assert.ok(options.init.signal)
    return { data: { route: valid } }
  })
  assert.equal(
    (
      await api.getProcessSubmissionRoute(params, {
        signal: new AbortController().signal,
      })
    ).owner_role_key,
    'boss'
  )
  for (const patch of [
    { config_revision: '' },
    { owner_role_key: '' },
    { process_key: 'material_supply' },
    { condition: { mode: 'amount', amount: 'bad', currency: 'CNY' } },
  ]) {
    setResponse(async () => ({ data: { route: { ...valid, ...patch } } }))
    await assert.rejects(() => api.getProcessSubmissionRoute(params))
  }
})

function processStartData({
  salesOrderID = 81,
  status = 'active',
  outcome = null,
} = {}) {
  const startedNode = {
    id: 6,
    process_instance_id: 2,
    node_key: 'submit_sales_order',
    node_type: 'domain_command',
    status,
    outcome,
    version: status === 'completed' ? 2 : 1,
  }
  return {
    process_instance: {
      id: 2,
      process_key: 'sales_order_acceptance',
      business_ref_type: 'sales_order',
      business_ref_id: salesOrderID,
      status: 'active',
    },
    started_node: startedNode,
    nodes: [
      startedNode,
      ...(status === 'completed'
        ? [
            {
              id: 7,
              process_instance_id: 2,
              node_key: 'order_approval',
              node_type: 'approval',
              status: 'active',
              version: 2,
            },
          ]
        : []),
    ],
  }
}

function processExecutionData() {
  const completedNode = {
    id: 6,
    process_instance_id: 2,
    node_key: 'submit_sales_order',
    node_type: 'domain_command',
    status: 'completed',
    outcome: 'sales_order.submitted',
    version: 2,
  }
  return {
    completed_node: completedNode,
    nodes: [
      completedNode,
      {
        id: 7,
        process_instance_id: 2,
        node_key: 'order_approval',
        node_type: 'approval',
        status: 'active',
        version: 2,
      },
    ],
  }
}

function processReadData(startData = processStartData()) {
  return {
    process_context: {
      process_instance: startData.process_instance,
      nodes: startData.nodes,
      active_nodes: startData.nodes.filter((node) => node.status === 'active'),
      settled_nodes: startData.nodes.filter((node) => node.status !== 'active'),
    },
    source_readback: {
      type: 'sales_order',
      id: startData.process_instance.business_ref_id,
      no: 'SIM-SO-036',
    },
  }
}

function purchaseProcessStartData({
  purchaseOrderID = 5001,
  status = 'active',
  outcome = null,
} = {}) {
  const startedNode = {
    id: 16,
    process_instance_id: 12,
    node_key: 'submit_purchase_order',
    node_type: 'domain_command',
    status,
    outcome,
    version: status === 'completed' ? 2 : 1,
  }
  return {
    process_instance: {
      id: 12,
      process_key: 'material_supply',
      business_ref_type: 'purchase_order',
      business_ref_id: purchaseOrderID,
      status: 'active',
    },
    started_node: startedNode,
    nodes: [
      startedNode,
      ...(status === 'completed'
        ? [
            {
              id: 17,
              process_instance_id: 12,
              node_key: 'purchase_order_approval',
              node_type: 'approval',
              status: 'active',
              version: 2,
            },
          ]
        : []),
    ],
  }
}

function purchaseProcessExecutionData() {
  const completedNode = {
    id: 16,
    process_instance_id: 12,
    node_key: 'submit_purchase_order',
    node_type: 'domain_command',
    status: 'completed',
    outcome: 'purchase_order.submitted',
    version: 2,
  }
  return {
    completed_node: completedNode,
    nodes: [
      completedNode,
      {
        id: 17,
        process_instance_id: 12,
        node_key: 'purchase_order_approval',
        node_type: 'approval',
        status: 'active',
        version: 2,
      },
    ],
  }
}

test('customerConfigApi: fresh sales order acceptance submit calls start then execute', async (t) => {
  const calls = []
  const setResponse = mockRpc(t)
  setResponse(async (method, params) => {
    calls.push({ method, params })
    if (method === 'get_sales_order_acceptance_process') {
      return { data: { process_context: null } }
    }
    if (method === 'start_sales_order_acceptance_process') {
      return { data: processStartData() }
    }
    if (method === 'execute_sales_order_acceptance_submit') {
      return { data: processExecutionData() }
    }
    throw new Error(`unexpected method ${method}`)
  })

  const result = await api.submitSalesOrderAcceptanceProcess({
    sales_order_id: 81,
    order_no: 'SIM-SO-036',
    customer_key: 'yoyoosun',
    idempotency_key: 'submit-81',
  })

  assert.deepEqual(
    calls.map((item) => item.method),
    [
      'get_sales_order_acceptance_process',
      'start_sales_order_acceptance_process',
      'execute_sales_order_acceptance_submit',
    ]
  )
  assert.deepEqual(calls[0].params, {
    sales_order_id: 81,
    customer_key: 'yoyoosun',
  })
  assert.deepEqual(calls[1].params, {
    sales_order_id: 81,
    business_ref_no: 'SIM-SO-036',
    idempotency_key: 'submit-81',
    customer_key: 'yoyoosun',
  })
  assert.deepEqual(calls[2].params, {
    customer_key: 'yoyoosun',
    process_instance_id: 2,
    process_node_instance_id: 6,
    expected_version: 1,
    sales_order_id: 81,
    idempotency_key: 'submit-81/submit',
  })
  assert.equal(result.completed_node.outcome, 'sales_order.submitted')
  assert.equal(result.process_instance.id, 2)
})

test('customerConfigApi: completed start replay succeeds without repeating domain command', async (t) => {
  const calls = []
  const replay = processStartData({
    status: 'completed',
    outcome: 'sales_order.submitted',
  })
  const setResponse = mockRpc(t)
  setResponse(async (method, params) => {
    calls.push({ method, params })
    assert.equal(method, 'get_sales_order_acceptance_process')
    return { data: processReadData(replay) }
  })

  const result = await api.submitSalesOrderAcceptanceProcess({
    sales_order_id: 81,
    idempotency_key: 'submit-81',
  })

  assert.deepEqual(
    calls.map((item) => item.method),
    ['get_sales_order_acceptance_process']
  )
  assert.equal(result.started_node.status, 'completed')
  assert.equal(result.nodes[1].node_key, 'order_approval')
})

test('customerConfigApi: malformed, blocked, and compensated start results fail closed', async (t) => {
  const cases = [
    {
      name: 'missing nodes',
      data: { ...processStartData(), nodes: undefined },
    },
    {
      name: 'wrong business reference',
      data: processStartData({ salesOrderID: 82 }),
    },
    {
      name: 'blocked first node',
      data: processStartData({ status: 'blocked' }),
    },
    {
      name: 'compensated first node',
      data: processStartData({
        status: 'completed',
        outcome: 'domain_command.compensated',
      }),
    },
  ]
  for (const item of cases) {
    await t.test(item.name, async (t) => {
      const calls = []
      const setResponse = mockRpc(t)
      setResponse(async (method, params) => {
        calls.push({ method, params })
        if (method === 'get_sales_order_acceptance_process') {
          return { data: { process_context: null } }
        }
        return { data: item.data }
      })
      await assert.rejects(
        api.submitSalesOrderAcceptanceProcess({ sales_order_id: 81 }),
        /销售订单提交结果无法确认，请刷新后重试/
      )
      assert.deepEqual(
        calls.map((call) => call.method),
        [
          'get_sales_order_acceptance_process',
          'start_sales_order_acceptance_process',
        ]
      )
    })
  }
})

test('customerConfigApi: malformed execution result fails closed', async (t) => {
  const calls = []
  const setResponse = mockRpc(t)
  setResponse(async (method, params) => {
    calls.push({ method, params })
    if (method === 'get_sales_order_acceptance_process') {
      return { data: { process_context: null } }
    }
    if (method === 'start_sales_order_acceptance_process') {
      return { data: processStartData() }
    }
    return {
      data: {
        ...processExecutionData(),
        completed_node: {
          ...processExecutionData().completed_node,
          status: 'blocked',
          outcome: 'domain_command.compensated',
        },
      },
    }
  })
  await assert.rejects(
    api.submitSalesOrderAcceptanceProcess({ sales_order_id: 81 }),
    /销售订单提交结果无法确认，请刷新后重试/
  )
  assert.equal(calls.length, 3)
})

test('customerConfigApi: purchase submit uses process start then durable domain command', async (t) => {
  const calls = []
  const setResponse = mockRpc(t)
  setResponse(async (method, params) => {
    calls.push({ method, params })
    if (method === 'start_material_supply_purchase_order_process') {
      return { data: purchaseProcessStartData() }
    }
    if (method === 'execute_material_supply_purchase_order_submit') {
      return { data: purchaseProcessExecutionData() }
    }
    throw new Error(`unexpected method ${method}`)
  })

  const result = await api.submitPurchaseOrderApprovalProcess({
    purchase_order_id: 5001,
    purchase_order_no: 'PO-5001',
    customer_key: 'yoyoosun',
    idempotency_key: 'purchase-submit-5001',
  })

  assert.deepEqual(
    calls.map((item) => item.method),
    [
      'start_material_supply_purchase_order_process',
      'execute_material_supply_purchase_order_submit',
    ]
  )
  assert.deepEqual(calls[0].params, {
    customer_key: 'yoyoosun',
    purchase_order_id: 5001,
    business_ref_no: 'PO-5001',
    idempotency_key: 'purchase-submit-5001',
  })
  assert.deepEqual(calls[1].params, {
    customer_key: 'yoyoosun',
    process_instance_id: 12,
    process_node_instance_id: 16,
    expected_version: 1,
    purchase_order_id: 5001,
    idempotency_key: 'purchase-submit-5001/submit',
  })
  assert.equal(result.completed_node.outcome, 'purchase_order.submitted')
  assert.equal(result.process_instance.id, 12)
})

test('customerConfigApi: completed purchase submit replay does not execute twice', async (t) => {
  const calls = []
  const replay = purchaseProcessStartData({
    status: 'completed',
    outcome: 'purchase_order.submitted',
  })
  const setResponse = mockRpc(t)
  setResponse(async (method, params) => {
    calls.push({ method, params })
    return { data: replay }
  })

  const result = await api.submitPurchaseOrderApprovalProcess({
    purchase_order_id: 5001,
    idempotency_key: 'purchase-submit-5001',
  })

  assert.deepEqual(
    calls.map((item) => item.method),
    ['start_material_supply_purchase_order_process']
  )
  assert.equal(result.nodes[1].node_key, 'purchase_order_approval')
})

test('customerConfigApi: malformed purchase process result fails closed', async (t) => {
  const cases = [
    {
      name: 'wrong source',
      data: purchaseProcessStartData({ purchaseOrderID: 5002 }),
    },
    {
      name: 'blocked submit',
      data: purchaseProcessStartData({ status: 'blocked' }),
    },
    {
      name: 'compensated submit',
      data: purchaseProcessStartData({
        status: 'completed',
        outcome: 'domain_command.compensated',
      }),
    },
  ]
  for (const item of cases) {
    await t.test(item.name, async (t) => {
      const setResponse = mockRpc(t)
      setResponse(async () => ({
        data: item.data,
      }))
      await assert.rejects(
        api.submitPurchaseOrderApprovalProcess({ purchase_order_id: 5001 }),
        /采购订单提交结果无法确认，请刷新后重试/
      )
    })
  }
})

test('customerConfigApi: exempt orders require completed source activation, including retries', async (t) => {
  for (const kind of ['sales_order', 'purchase_order']) {
    for (const replay of [false, true]) {
      for (const receipt of [
        'completed',
        'missing',
        'wrong_process',
        'blocked',
      ]) {
        await t.test(
          `${kind}/${replay ? 'replay' : 'fresh'}/${receipt}`,
          async (t) => {
            const sales = kind === 'sales_order'
            const start = sales ? processStartData : purchaseProcessStartData
            const execution = sales
              ? processExecutionData
              : purchaseProcessExecutionData
            const data = replay
              ? start({
                  status: 'completed',
                  outcome: `${kind}.submitted_without_approval`,
                })
              : execution()
            const submit = data.started_node || data.completed_node
            submit.outcome = `${kind}.submitted_without_approval`
            const effective = {
              id: 30,
              process_instance_id: submit.process_instance_id,
              node_key: sales
                ? 'activate_sales_order'
                : 'approve_purchase_order',
              node_type: 'domain_command',
              status: 'completed',
              version: 2,
              outcome: sales
                ? 'sales_order.activated'
                : 'purchase_order.approved',
            }
            if (receipt === 'wrong_process') effective.process_instance_id += 1
            if (receipt === 'blocked') effective.status = 'blocked'
            data.nodes = [submit, ...(receipt === 'missing' ? [] : [effective])]
            let executions = 0
            const setResponse = mockRpc(t)
            setResponse(async (method) => {
              if (method === 'get_sales_order_acceptance_process') {
                return {
                  data: replay
                    ? processReadData(data)
                    : { process_context: null },
                }
              }
              if (method.startsWith('start_')) {
                return { data: replay ? data : start() }
              }
              if (method.startsWith('execute_')) {
                executions += 1
                return { data }
              }
              throw new Error(`unexpected method ${method}`)
            })
            const action = () =>
              sales
                ? api.submitSalesOrderAcceptanceProcess({ sales_order_id: 81 })
                : api.submitPurchaseOrderApprovalProcess({
                    purchase_order_id: 5001,
                  })
            if (receipt === 'completed') {
              const result = await action()
              assert.equal(
                (result.completed_node || result.started_node).outcome,
                `${kind}.submitted_without_approval`
              )
            } else {
              await assert.rejects(action(), /提交结果无法确认/)
            }
            assert.equal(executions, replay ? 0 : 1)
          }
        )
      }
    }
  }
})

test('销售提交未指定幂等键时按订单派生启动键与提交键', async (t) => {
  const calls = []
  mockRpc(t)((method, params, { url }) => {
    calls.push([url, method, params.idempotency_key])
    if (method === 'get_sales_order_acceptance_process') {
      return { data: { process_context: null } }
    }
    return {
      data:
        method === 'start_sales_order_acceptance_process'
          ? processStartData()
          : processExecutionData(),
    }
  })
  await api.submitSalesOrderAcceptanceProcess({ sales_order_id: 81 })
  assert.deepEqual(calls, [
    ['/rpc/customer_config', 'get_sales_order_acceptance_process', undefined],
    [
      '/rpc/customer_config',
      'start_sales_order_acceptance_process',
      'sales-order-acceptance/81',
    ],
    [
      '/rpc/customer_config',
      'execute_sales_order_acceptance_submit',
      'sales-order-acceptance/81/submit',
    ],
  ])
})

test('配置预检、激活和回退区分目标版本，不发送越界字段', async (t) => {
  const calls = []
  mockRpc(t)((method, params, { url }) => {
    calls.push([url, method, params])
    return { data: { transition: { allowed: true }, revision: { id: 7 } } }
  })
  const common = {
    customer_key: 'demo',
    expected_config_hash: 'sample',
    expected_product_version: 'test',
    expected_active_revision: 'r1',
  }
  const activate = { ...common, revision: 'r2' }
  const rollback = { ...common, target_revision: 'r0' }
  await assert.rejects(api.activateCustomerConfig(rollback))
  await assert.rejects(api.rollbackCustomerConfig(activate))
  assert.equal(calls.length, 0)
  assert.deepEqual(await api.checkCustomerConfigTransition(activate), {
    allowed: true,
  })
  assert.deepEqual(
    await api.activateCustomerConfig({ ...activate, revision: ' r2 ' }),
    { id: 7 }
  )
  assert.deepEqual(
    await api.rollbackCustomerConfig({ ...rollback, target_revision: ' r0 ' }),
    { id: 7 }
  )
  assert.deepEqual(calls, [
    ['/rpc/customer_config', 'check_customer_config_transition', activate],
    ['/rpc/customer_config', 'activate_customer_config', activate],
    ['/rpc/customer_config', 'rollback_customer_config', rollback],
  ])
})

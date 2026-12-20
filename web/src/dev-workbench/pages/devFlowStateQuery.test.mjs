import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canonicalizeDevFlowStateSearchParams,
  DEV_BUSINESS_RULE_VIEWS,
  resolveDevFlowViewRoute,
} from './devFlowStateQuery.mjs'

test('财务专项与规则同属规则与事实，按单核对保留原查询地址', () => {
  for (const view of [...DEV_BUSINESS_RULE_VIEWS, 'finance_records']) {
    assert.equal(resolveDevFlowViewRoute(view), '/__dev/business-rules')
  }
  for (const view of ['chain', 'tracking', 'workflow', 'runtime']) {
    assert.equal(resolveDevFlowViewRoute(view), '/__dev/status-flows')
  }
})

test('按单核对与财务专项互不带入任务筛选和账款编号', () => {
  const normalize = (query) => canonicalizeDevFlowStateSearchParams(query).searchParams.toString()
  assert.equal(normalize('view=finance_records&task_id=4&task_stage=x&task_filter=pending&finance_fact_id=9'), 'view=finance_records&finance_fact_id=9')
  assert.equal(normalize('view=tracking&task_id=4&finance_fact_id=9'), 'view=tracking&task_id=4')
})

test('独立规则菜单首次读取保留状态对象、状态和关联范围，清除其他分类残值', () => {
  const result = canonicalizeDevFlowStateSearchParams(
    new URLSearchParams('flow=source.sales_order&state=active&flow_role=sales&flow_stage=sales_order&fact=fact.shipment'),
    { defaultView: 'states' }
  )
  assert.equal(result.searchParams.get('flow'), 'source.sales_order')
  assert.equal(result.searchParams.get('state'), 'active')
  assert.equal(result.searchParams.get('flow_role'), 'sales')
  assert.equal(result.searchParams.get('flow_stage'), 'sales_order')
  assert.equal(result.searchParams.has('fact'), false)
})

test('动作选择及显式清空只属于状态规则，其他分类不能残留该选择', () => {
  for (const action of ['cancel', '']) {
    const source = new URLSearchParams({ view: 'states', flow: 'fact.shipment', rule_action: action })
    assert.equal(canonicalizeDevFlowStateSearchParams(source).searchParams.get('rule_action'), action)
    source.set('view', 'facts')
    assert.equal(canonicalizeDevFlowStateSearchParams(source).searchParams.has('rule_action'), false)
  }
})

test('状态转换和审批节点只留在所属页签', () => {
  const source = new URLSearchParams('view=states&flow=source.sales_order&transition=submitted-%3Eactive&process_node=activate_sales_order')
  const states = canonicalizeDevFlowStateSearchParams(source).searchParams
  assert.equal(states.get('transition'), 'submitted->active')
  assert.equal(states.has('process_node'), false)
  source.set('view', 'processes')
  const processes = canonicalizeDevFlowStateSearchParams(source).searchParams
  assert.equal(processes.has('transition'), false)
  assert.equal(processes.get('process_node'), 'activate_sales_order')
  source.set('view', 'runtime')
  assert.equal(canonicalizeDevFlowStateSearchParams(source).searchParams.has('process_node'), false)
})

function canonicalize(query) {
  const result = canonicalizeDevFlowStateSearchParams(
    new URLSearchParams(query)
  )
  return {
    changed: result.changed,
    query: result.searchParams.toString(),
  }
}

test('dev flow state query removes a stale process selection from the chain overview', () => {
  assert.deepEqual(
    canonicalize(
      'view=chain&chain=all&process=production_exception_approval%2Fexception_decision_approval'
    ),
    {
      changed: true,
      query: 'view=chain&chain=all',
    }
  )
})

test('dev flow state query keeps the active selection and task while removing inactive selections', () => {
  assert.deepEqual(
    canonicalize(
      'view=states&flow=source.production_exception_decision&state=APPROVED&chain=production_exception&fact=fact.production&task_id=42'
    ),
    {
      changed: true,
      query:
        'view=states&flow=source.production_exception_decision&state=APPROVED&chain=production_exception&task_id=42',
    }
  )
})

test('dev flow state query preserves chain and node context in specialist views', () => {
  assert.deepEqual(
    canonicalize(
      'view=facts&chain=delivery_to_settlement&node=shipped&fact=fact.shipment'
    ),
    {
      changed: false,
      query:
        'view=facts&chain=delivery_to_settlement&node=shipped&fact=fact.shipment',
    }
  )
  assert.deepEqual(
    canonicalize('view=runtime&chain=all&node=retired&process=missing'),
    {
      changed: true,
      query: 'view=runtime&chain=all&process=missing',
    }
  )
})

test('dev flow state query removes a stale single-chain node from the overview', () => {
  assert.deepEqual(canonicalize('view=chain&chain=all&node=retired-node'), {
    changed: true,
    query: 'view=chain&chain=all',
  })
})

test('节点端口选择只在履约端口页保留，其他视图继续保留岗位范围', () => {
  const node = 'flow_port_node=node%3Agenerated_purchase_order'
  assert.deepEqual(canonicalize(`flow_tab=ports&${node}&flow_role=engineering`), {
    changed: false,
    query: `flow_tab=ports&${node}&flow_role=engineering`,
  })
  assert.deepEqual(canonicalize(`flow_tab=exceptions&${node}&flow_role=engineering`), {
    changed: true,
    query: 'flow_tab=exceptions&flow_role=engineering',
  })
  assert.deepEqual(canonicalize(`view=tracking&flow_tab=ports&${node}&flow_role=engineering`), {
    changed: true,
    query: 'view=tracking&flow_role=engineering',
  })
})

test('dev flow state query preserves unknown values for fail-closed validation', () => {
  assert.deepEqual(
    canonicalize('view=facts&fact=fact.retired&task_id=abc&extra=1'),
    {
      changed: false,
      query: 'view=facts&fact=fact.retired&task_id=abc&extra=1',
    }
  )
})

test('dev flow state query does not hide duplicate parameters', () => {
  assert.deepEqual(
    canonicalize('view=chain&view=facts&chain=all&process=retired'),
    {
      changed: false,
      query: 'view=chain&view=facts&chain=all&process=retired',
    }
  )
})

test('instance tracking retains task and chain context without specialist selections', () => {
  assert.deepEqual(
    canonicalize(
      'view=tracking&chain=production_to_inventory&node=wip_batch&task_id=42&fact=fact.production&process=old&flow=workflow.task'
    ),
    {
      changed: true,
      query:
        'view=tracking&chain=production_to_inventory&node=wip_batch&task_id=42',
    }
  )
})

test('role and selected handoff survive view changes without restoring stale technical selections', () => {
  assert.deepEqual(
    canonicalize(
      'view=chain&chain=purchase_to_inventory&flow_role=warehouse&flow_stage=incoming_quality&flow_substep=inbound&fact=fact.inventory_lot'
    ),
    {
      changed: true,
      query:
        'view=chain&chain=purchase_to_inventory&flow_role=warehouse&flow_stage=incoming_quality&flow_substep=inbound',
    }
  )
})

test('exception source, decision and selected step survive refresh and view canonicalization', () => {
  const query =
    'view=chain&chain=all&flow_role=purchase&flow_stage=cutting_quality&flow_exception=production_quality&flow_decision=scrap&flow_exception_step=execute'
  assert.deepEqual(canonicalize(`${query}&node=purchase_order&process=old`), {
    changed: true,
    query,
  })
  assert.deepEqual(canonicalize(query), { changed: false, query })
})

test('exception origin stays separate from the page return position and survives refresh', () => {
  const query =
    'view=chain&chain=all&flow_role=warehouse&flow_stage=cutting_quality&flow_exception=production_quality&flow_exception_origin=shell_quality&flow_decision=remake&flow_exception_step=count'
  assert.deepEqual(canonicalize(`${query}&node=old&process=stale`), {
    changed: true,
    query,
  })
  assert.deepEqual(canonicalize(query), { changed: false, query })
})

test('reading and instance filters survive specialist views without stale object selections', () => {
  const query =
    'view=runtime&chain=all&flow_tab=finance&finance_topic=purchase&finance_step=2&task_id=42&task_filter=pending&task_stage=shell_quality'
  assert.deepEqual(canonicalize(`${query}&fact=old`), { changed: true, query })
  assert.deepEqual(canonicalize(query), { changed: false, query })
})

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canonicalizeDevFlowStateSearchParams,
  DEV_BUSINESS_RULE_VIEWS,
  DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS,
} from './devFlowStateQuery.mjs'

import { resolveDevFlowExplorerEntry } from './devFlowExplorerNavigation.mjs'

test('规则与事实限定登记的专题，履约选择只在总图解析', () => {
  assert.deepEqual(Object.keys(DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS).sort(), [...DEV_BUSINESS_RULE_VIEWS, 'finance_records'].sort())
  const resolve = (query) => resolveDevFlowExplorerEntry(new URLSearchParams(query))
  for (const prefix of ['', 'workspace=atlas&']) {
    assert.equal(resolve(`${prefix}flow_stage=incoming_quality&flow_substep=inbound&flow_role=warehouse`).workspace, 'atlas')
  }
  for (const query of ['flow_stage=missing', 'flow_substep=inbound', 'flow_stage=sales_order&flow_substep=inbound',
    'workspace=handoffs&flow_role=warehouse', 'flow_role=x&flow_role=y', 'flow_decision=remake', 'workspace=atlas&node=x']) {
    assert.ok(resolve(query).error, query)
  }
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
  source.set('view', 'facts')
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
      'view=states&chain=all&process=production_exception_approval%2Fexception_decision_approval'
    ),
    {
      changed: true,
      query: 'view=states&chain=all',
    }
  )
})

test('dev flow state query keeps the active selection while removing inactive selections', () => {
  assert.deepEqual(
    canonicalize(
      'view=states&flow=source.production_exception_decision&state=APPROVED&chain=production_exception&fact=fact.production'
    ),
    {
      changed: true,
      query:
        'view=states&flow=source.production_exception_decision&state=APPROVED&chain=production_exception',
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
    canonicalize('view=processes&chain=all&node=retired&process=missing'),
    {
      changed: true,
      query: 'view=processes&chain=all&process=missing',
    }
  )
})

test('dev flow state query removes a stale single-chain node from the overview', () => {
  assert.deepEqual(canonicalize('view=states&chain=all&node=retired-node'), {
    changed: true,
    query: 'view=states&chain=all',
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
    canonicalize('view=states&view=facts&chain=all&process=retired'),
    {
      changed: false,
      query: 'view=states&view=facts&chain=all&process=retired',
    }
  )
})

test('role and selected handoff survive view changes without restoring stale technical selections', () => {
  assert.deepEqual(
    canonicalize(
      'view=states&chain=purchase_to_inventory&flow_role=warehouse&flow_stage=incoming_quality&flow_substep=inbound&fact=fact.inventory_lot'
    ),
    {
      changed: true,
      query:
        'view=states&chain=purchase_to_inventory&flow_role=warehouse&flow_stage=incoming_quality&flow_substep=inbound',
    }
  )
})

test('exception source, decision and selected step survive refresh and view canonicalization', () => {
  const query =
    'view=states&chain=all&flow_role=purchase&flow_stage=cutting_quality&flow_exception=production_quality&flow_decision=scrap&flow_exception_step=execute'
  assert.deepEqual(canonicalize(`${query}&node=purchase_order&process=old`), {
    changed: true,
    query,
  })
  assert.deepEqual(canonicalize(query), { changed: false, query })
})

test('exception origin stays separate from the page return position and survives refresh', () => {
  const query =
    'view=states&chain=all&flow_role=warehouse&flow_stage=cutting_quality&flow_exception=production_quality&flow_exception_origin=shell_quality&flow_decision=remake&flow_exception_step=count'
  assert.deepEqual(canonicalize(`${query}&node=old&process=stale`), {
    changed: true,
    query,
  })
  assert.deepEqual(canonicalize(query), { changed: false, query })
})

test('财务专题只归财务口径，切换视图清理步骤和情景', () => {
  const query =
    'view=finance_rules&chain=all&finance_topic=purchase&finance_step=2'
  assert.deepEqual(canonicalize('view=states&finance_topic=purchase&finance_step=2&finance_balance=short'), {
    changed: true, query: 'view=states',
  })
  assert.deepEqual(canonicalize(`${query}&fact=old`), { changed: true, query })
  assert.deepEqual(canonicalize(query), { changed: false, query })
})

test('计算公式保留专属筛选，切到决策或其他视图清除全部公式参数', () => {
  const selection = 'formula=F08&formula_domain=inventory&formula_layer=formal&formula_q=F08'
  const result = canonicalizeDevFlowStateSearchParams(`view=formulas&decision=x&flow=y&${selection}`)
  assert.equal(result.searchParams.toString(), `view=formulas&${selection}`)
  for (const view of DEV_BUSINESS_RULE_VIEWS.filter((key) => key !== 'formulas')) {
    assert.equal(canonicalizeDevFlowStateSearchParams(`view=${view}&${selection}`).searchParams.toString(), `view=${view}`)
  }
  assert.equal(canonicalizeDevFlowStateSearchParams('view=formulas&formula=F08&formula=F09').changed, false)
})

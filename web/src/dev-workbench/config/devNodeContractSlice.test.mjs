import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../scripts/test/mermaidRuntime.mjs'
import { buildBusinessChainDesignLibrary, CHAIN_DESIGN_TYPES } from './devBusinessChainDesign.mjs'
import { buildBusinessComposition, classifyBusinessNodeRole, describeBusinessNode, modelDirectoryCounts } from './devBusinessComposition.mjs'
import { directorySelection } from './devModelWorkspace.mjs'
import { archiveDetail, archiveTabs, nodeArchive, resolveArchivePane } from './devNodeArchive.mjs'
import { nodePathDiagram } from './devBusinessNodeDiagrams.mjs'
import { describeFactBoundary } from './devChainEvidenceLabels.mjs'
import { buildBusinessScenes } from './devBusinessScenes.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'

registerMermaidTestRenderer()
const library = buildBusinessChainDesignLibrary(catalog)
const scenes = buildBusinessScenes(catalog, library)
const entries = buildBusinessComposition(catalog, library, scenes)
const describe = (id) => describeBusinessNode(entries.get(id))
const inbound = 'step:purchase_accepted:posts_fact:purchase_lot'
const receipt = 'node:purchase_receipt'

test('可见目录按节点角色互斥分组，载体不继承相邻动作的契约', () => {
  const { nodes } = library
  const groups = Object.groupBy(nodes, classifyBusinessNodeRole)
  assert.deepEqual([nodes.length, groups.action.length, groups.carrier.length], [285, 132, 153])
  for (const node of nodes) {
    const { nodeRole, fiveTuple, decisionKeys } = describe(node.id)
    assert.equal(nodeRole, classifyBusinessNodeRole(node))
    if (nodeRole === 'carrier') {
      assert.equal(fiveTuple, null, node.id)
      assert.deepEqual(decisionKeys, [], node.id)
    } else {
      assert.deepEqual(Object.keys(fiveTuple), ['input', 'guard', 'execution', 'commit', 'output'])
      for (const field of Object.values(fiveTuple)) {
        assert.ok(field.length && field.every((value) => typeof value === 'string' && value.trim()), node.id)
      }
    }
  }
  assert.equal(classifyBusinessNodeRole({ type: 'system', splitInto: ['child'] }), 'carrier')
})

test('业务对象只含单据、记录与基础资料，流程环节保留结果、分组、引用和条件', () => {
  const select = (kind, filters) => directorySelection(library, { kind, ...filters })
  const { entries: kinds, roles, standard } = modelDirectoryCounts(library.nodes)
  assert.deepEqual(kinds, { object: 69, action: 87, flow: 129 })
  assert.deepEqual(select('').counts, { all: 285, standard: 118, object: 69, flow: 129 })
  const objects = select('object')
  const flow = select('flow')
  const direct = select('direct')
  assert.deepEqual([...objects.types].sort(), ['document', 'master', 'record'])
  assert.deepEqual([...flow.types].sort(), ['business_action', 'group', 'result', 'rule', 'system', 'task'])
  assert.ok(objects.rows.every((n) => !n.representedBy && !n.splitInto && !n.processNode))
  assert.ok(flow.rows.every((n) => n.processNode || n.representedBy || n.splitInto || ['group', 'result', 'rule'].includes(n.type)))
  assert.ok(flow.rows.some((n) => n.id === 'node:purchase_rejected'))
  assert.equal(flow.rows.filter((n) => n.type === 'result' && !n.processNode && !n.representedBy).length, 11)
  const partition = [...objects.rows, ...flow.rows, ...direct.rows]
  assert.equal(partition.length, roles.all)
  assert.equal(new Set(partition).size, roles.all)
  for (const [key, size] of Object.entries({ direct: 87, process: 52, group: 42, reference: 23, rule: 1, action: 132, carrier: 153 })) {
    assert.equal(select(key).rows.length, size, key)
  }
  for (const node of select('carrier').rows) {
    assert.equal(describe(node.id).standardActionKey, null)
    assert.equal(describe(node.id).fiveTuple, null)
  }
  const purchaseRefs = select('reference', { chain: 'purchase_to_inventory' })
  assert.equal(purchaseRefs.rows.length, 2)
  assert.deepEqual(select('reference', { type: 'group', search: 'node:purchase_task' }).rows.map((n) => n.id), ['node:purchase_task'])
  assert.equal(select('reference', { chain: 'sales_to_production', search: 'node:purchase_task' }).rows.length, 0)
  const all = select('standard')
  assert.equal(all.rows.length, standard)
  assert.deepEqual([...all.types].sort(), ['business_action', 'system', 'task'])
  assert.equal([...all.variants.values()].flat().length, roles.action)
  const references = select('reference', { type: 'business_action' }).rows
  assert.equal(references.length, 9)
  for (const ref of references) {
    const source = describe(ref.representedBy)
    assert.equal(describe(ref.id).standardActionKey, source.standardActionKey)
    assert.equal(describe(ref.id).fiveTuple, source.fiveTuple)
    assert.equal(entries.get(ref.id).contract.fiveTuple, null)
    assert.equal(entries.get(ref.id).contract.access, undefined)
    const { model } = detailOf(ref.id)
    assert.equal(model.node.id, ref.representedBy)
    assert.equal(model.entry.node.id, ref.id)
    assert.deepEqual(model.entry.incoming.map((edge) => edge.from),
      library.relations.filter((edge) => edge.to === ref.id).map((edge) => edge.from))
    assert.deepEqual(model.entry.outgoing.map((edge) => edge.to),
      library.relations.filter((edge) => edge.from === ref.id).map((edge) => edge.to))
    assert.ok(all.variants.get(source.standardActionKey).includes(ref))
    assert.ok(select('standard', { selectedId: ref.id }).rows.includes(ref))
    assert.deepEqual(select('standard', { search: ref.id }).rows, [ref])
  }
  assert.equal(new Set(all.rows.map((n) => describe(n.id).standardActionKey)).size, standard)
  assert.equal(all.rows.some((n) => n.representedBy || n.terminal || n.splitInto), false)
  const submit = select('standard', { search: '提交销售订单' })
  assert.equal(submit.rows.length, 1)
  const refs = select('process', { search: '提交销售订单' }).rows
  assert.equal(refs.length, 2)
  assert.deepEqual(submit.variants.get(describe(refs[0].id).standardActionKey), refs)
  assert.equal(select('standard', { selectedId: refs[1].id, search: '提交销售订单' }).rows[0].id, refs[1].id)
  assert.equal(select('standard', { search: '执行生产异常处置' }).rows.length, 1)
  assert.equal(all.rows.filter((n) => n.source.action === 'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand').length, 2)
  assert.equal(all.rows.filter((n) => entries.get(n.id).contract.boundary === 'read_only').length, 3)
  assert.equal(select('object', { search: '销售订单' }).rows.some((n) => n.id === 'node:sales_order'), true)
})

test('节点库统一清单默认每页 50 项，按角色筛选和清除时复用原有分页', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Directory } = await import('../pages/DevFlowNodeDirectory.jsx')
  const { BusinessMapNavigation } = await import('../components/flow-state/BusinessMapViewSwitch.jsx')
  let patch
  const show = async (query = {}, expected = 50) => {
    const params = new URLSearchParams({ library: 'all', ...query })
    const directory = h(Directory, {
      composition: entries, catalog, library, scenes, params, onChange: (value) => { patch = value },
    })
    const route = h(Route, { element: h(BusinessMapNavigation) }, h(Route, { index: true, element: directory }))
    await ui.render(h(MemoryRouter, null, h(Routes, null, route)))
    const rows = ui.container.querySelectorAll('tr[data-archive-id]')
    assert.equal(rows.length, expected)
    for (const row of rows) {
      const { node, uses } = entries.get(row.dataset.archiveId)
      assert.equal(row.cells[4].textContent, String(uses.length))
      assert.equal(row.cells[2].textContent, CHAIN_DESIGN_TYPES[node.type])
      if (node.representedBy) assert.match(row.cells[0].textContent, /引用/u)
      const duplicate = library.nodes.some((other) => node !== other && node.label === other.label)
      assert.equal(row.cells[0].querySelector('small')?.textContent,
        duplicate ? [node.chainLabel, node.variantLabel].filter(Boolean).join(' · ') : undefined)
    }
    if (query.kind) {
      for (const row of rows) assert.equal(describe(row.dataset.archiveId).nodeRole, query.kind)
    }
    return ui.container.querySelector('[aria-label="建模目录筛选"]')
  }
  assert.match((await show()).textContent, /业务领域.*登记类型.*全部类型.*办理岗位/su)
  assert.deepEqual([...ui.container.querySelectorAll('.erp-archive-catalog thead th')].map((x) => x.textContent), ['名称', '领域', '类型', '关联岗位', '引用'])
  assert.equal(ui.container.querySelectorAll('[data-archive-id]')[36].dataset.archiveId, inbound)
  assert.equal(ui.container.querySelector('[data-selected-node]')?.dataset.selectedNode, inbound)
  assert.equal(ui.container.querySelectorAll('.erp-model-plot [data-graph-node]').length, 8)
  assert.equal(ui.container.querySelectorAll('[aria-label="节点内容"] [role="tab"]').length, 5)
  const count = (label) => ui.container.querySelectorAll(`[aria-label="${label}"]`).length
  const archive = ui.container.querySelector('[data-selected-node]')
  assert.equal(archive.textContent.split(inbound).length - 1, 1)
  const responsibility = '仅过账已检验通过且尚未入库的行。'
  assert.equal(archive.querySelector('.erp-archive-role span').textContent, responsibility)
  // 打印时逐条列出连线条件，不能把纸面依据算成屏幕正文。
  const printed = [...archive.querySelectorAll('.erp-dev-business-flow__print-conditions dd')]
    .filter((condition) => condition.textContent.includes(responsibility))
  assert.equal(printed.length, 4)
  assert.equal(archive.textContent.split(responsibility).length - 1 - printed.length, 1)
  assert.match(archive.querySelector('[data-spoke-detail="center"]').textContent, /后续合格行可继续入库/u)
  assert.equal(count('节点库展示方式'), 0)
  assert.equal(count('建模分类'), 1)
  assert.doesNotMatch(ui.container.textContent, /档案索引|查阅范围|目录引用/u)
  const star = archive.querySelector('[data-chart="star"]')
  assert.equal(star.querySelectorAll('path[data-connection-kind="association"]').length, 7)
  assert.equal(star.querySelectorAll('[data-line-kind]').length, 1)
  assert.doesNotMatch(star.textContent, /主流程连接|异常分支|来源引用/u)
  assert.doesNotMatch(ui.container.textContent, /完整资料/u)
  assert.equal(count('输入、办理与结果'), 1)
  assert.equal(count('场景与履约引用'), 0)
  await show({ node: inbound, pane: 'states' })
  assert.equal(count('输入、办理与结果'), 0)
  assert.equal(count('质量检验状态图'), 1)
  assert.equal(count('采购入库状态图'), 1)
  assert.equal(ui.container.querySelectorAll('.erp-model-paths [data-current]').length, 2)
  await show({ node: inbound, pane: 'roles' })
  assert.equal(count('任务与单据关系图'), 1)
  assert.equal(count('场景与履约引用'), 1)
  assert.equal(ui.container.querySelectorAll('.erp-node-references__type').length, 3)
  await show({ node: 'node:sales_acceptance', pane: 'roles' })
  assert.equal(count('审批'), 1)
  assert.equal(count('采购入库状态图'), 0)
  await show({ node: 'node:sales_acceptance', pane: 'events' })
  const handoffs = ui.container.querySelector('[role="tabpanel"]')
  assert.match(handoffs.textContent, /业务事件与交接凭据/u)
  assert.match(handoffs.textContent, /审批 \+ PMC/u)
  assert.match(handoffs.textContent, /审批 \+ 工程 \+ PMC/u)
  await show({ kind: 'action' })
  assert.match(ui.container.querySelector('[aria-label="建模目录分页"]').textContent, /\/ 132/u)
  await show({ kind: 'carrier', node: receipt })
  assert.equal(ui.container.querySelectorAll('[aria-label="节点内容"] [role="tab"]').length, 2)
  assert.equal(ui.container.querySelectorAll('.erp-model-plot [data-graph-node]').length, 0)
  assert.equal(ui.container.querySelector('[aria-label="节点内容"]').textContent.includes('(0)'), false)
  const toolbar = await show({ kind: 'carrier' })
  assert.match(ui.container.querySelector('[aria-label="建模目录分页"]').textContent, /\/ 153/u)
  assert.equal(ui.container.querySelector('[aria-label="节点内容"]').textContent.includes('(0)'), false)
  const clear = [...toolbar.querySelectorAll('button')].find((button) => button.textContent === '清除筛选')
  await ui.act(() => clear.click())
  assert.deepEqual(patch, { chain: '', q: '', type: '', role: '', kind: '', page: 1, node: '' })
  await show({ node: 'node:sales_order' })
  const object = ui.container.querySelector('[data-selected-node]')
  assert.match(object.textContent, /对象与生命周期.*已生效.*销售订单余量改期.*提交销售订单/su)
  assert.equal(object.querySelector('[aria-label="关联具名验证用例"]'), null)
  assert.match(object.querySelector('[aria-label="节点内容"]').textContent, /^对象全貌/u)
  await show({ node: 'node:purchase_rejected' })
  assert.match(ui.container.querySelector('[aria-label="节点内容"]').textContent, /^环节全貌/u)
  const previous = {
    impact: ['inputs', 'actions'],
    conditions: ['pre', 'rules', 'exceptions', 'correct'],
    states: ['state', 'roles', 'tasks', 'approval', 'docs', 'events'],
    facts: ['records', 'version', 'technology'],
    uses: ['tests', 'audit'],
  }
  for (const [pane, topics] of Object.entries(previous)) {
    for (const topic of topics) assert.equal(resolveArchivePane(topic, detailOf(inbound)), pane)
    await show({ node: inbound, pane: topics.at(-1) })
    const panel = ui.container.querySelector('[role="tabpanel"]')
    assert.equal(panel.getAttribute('aria-labelledby'), `node-archive-${pane}`)
    assert.equal(panel.querySelector('[data-topic]'), null)
    if (pane === 'impact') assert.match(panel.textContent, /输入对象.*输出结果/su)
    if (pane === 'states') assert.match(panel.textContent, /业务事件与交接凭据.*首次确认.*后续确认/su)
  }
  await show({ page: '6' }, 35)
  await show({ chain: 'purchase_to_inventory', q: '采购' }, 30)
})

const detailOf = (id) => archiveDetail(catalog, library, entries, entries.get(id))
const engineering = 'step:effective_bom:calls_domain_command:material_request'

const paymentSources = [
  ['payment_order', '登记订单首款', 'order_advance_cash_without_receivable_or_payable'],
  ['finance_payment', '登记余额退款', 'separate_refund_cash_with_original_payment_reference'],
  ['open_finance_fact', '登记结算收付款', 'finance_payment_source_document'],
].map(([source, draft, boundary]) => {
  const step = `${source}:starts_process:finance_payment_process`
  return { id: `action:${step}:submit`, create: `action:${step}:create`, parent: `step:${step}`, draft, boundary }
})

test('提交收付款审批共用执行契约，单步、技术图和流程分组各自保留所属步骤的事实边界', () => {
  const definition = entries.get(paymentSources[0].id)
  for (const { id, parent, boundary } of paymentSources) {
    const { model } = detailOf(id)
    assert.equal(model.entry.contract.fiveTuple, definition.contract.fiveTuple)
    assert.equal(model.entry.contract.boundary, boundary, id)
    assert.equal(model.step, entries.get(id).node.steps[0])
    assert.equal(model.layers.find((layer) => layer.label === '业务事实与数据').sub, describeFactBoundary(boundary))
    assert.deepEqual(model.facts, [])
    const group = detailOf(parent)
    assert.deepEqual(group.actions.map((part) => part.entry.contract.boundary), [boundary, boundary], parent)
  }
})

test('切换提交收付款审批的适用流程，办理路径只连接本位置草稿、审批流程和审批任务', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Reader } = await import('../pages/modeling/NodeReader.jsx')
  const variants = paymentSources.map(({ id }) => library.byId.get(id))
  const task = 'process:finance_payment_and_reversal:finance_payment_approval/approval_post:finance_payment_approval'
  for (const { id, create, draft, boundary } of [...paymentSources, paymentSources[0]]) {
    const props = { entry: entries.get(id), composition: entries, catalog, library, variants, position: 0, total: 1 }
    await ui.render(h(MemoryRouter, null, h(Reader, props)))
    const path = ui.container.querySelector('[aria-label="输入、办理与结果"]')
    assert.equal(path.dataset.flowNodeCount, '4', id)
    assert.equal(path.dataset.flowEdgeCount, '3', id)
    const { model, ports } = detailOf(id)
    assert.deepEqual(ports[0], [draft])
    assert.equal(model.entry.incoming[0].kind, 'compatible')
    const { flow } = nodePathDiagram(library, model.entry)
    assert.deepEqual(flow.edges.map(({ from, to }) => [from, to]), [
      [create, id], [id, 'node:finance_payment_process'], [id, task],
    ])
    assert.ok(flow.edges.every((edge) => edge.condition.includes('提交不表示批准或实际收付')))
    await ui.render(h(MemoryRouter, null, h(Reader, { ...props, pane: 'facts' })))
    const facts = ui.container.querySelector('[role="tabpanel"]').textContent
    for (const source of paymentSources) {
      assert.equal(facts.includes(describeFactBoundary(source.boundary)), source.boundary === boundary, id)
    }
  }
})

test('档案按名动分离收敛为五元组 5 切片与载体 2 页签，杜绝 (0) 空壳并保留分组边界', () => {
  const all = library.nodes.map((node) => detailOf(node.id))
  const groups = all.filter((detail) => detail.members.length)
  assert.equal(groups.length, 42)
  for (const detail of all) {
    const { model, members, actions } = detail
    if (!model.action) assert.ok(model.entry === entries.get(model.node.id), model.node.id)
    const tabs = archiveTabs(detail)
    assert.deepEqual(
      tabs.map((x) => x.value),
      actions.length ? ['impact', 'conditions', 'states', 'facts', 'uses'] : ['impact', 'states']
    )
    assert.equal(tabs.some((x) => /\(0\)/u.test(x.label)), false, model.node.id)
    if (!actions.length) {
      const object = ['document', 'record', 'master'].includes(model.node.type)
      assert.deepEqual(tabs.map((x) => x.label), [object ? '对象全貌' : '环节全貌', '关联状态与分工'])
      assert.equal(model.spokes.length, 0, model.node.id)
    } else {
      assert.equal(model.spokes.length, 8, model.node.id)
    }
    assert.deepEqual(members.map((x) => x.ref.id), model.node.splitInto || [])
    for (const part of members) {
      assert.equal(part.node.id, part.ref.representedBy || part.ref.id)
      if (part.node.variantLabel) assert.ok(part.label.includes(part.node.variantLabel))
    }
    for (const key of ['tables', 'facts', 'changes', 'tests', 'rules', 'rejections']) {
      assert.ok(detail[key].every((row) => row.owners.length && row.owners.every((owner) => actions.includes(owner))))
    }
    assert.equal(new Set(detail.changes.map(({ value }) => value.uid)).size, detail.changes.length)
    if (!model.action) assert.equal(model.permissions.length + model.tests.length + model.facts.length, 0)
  }
  const receiptCount = all.find((x) => x.model.node.label === '登记采购到货实点')
  assert.equal(receiptCount.changes.length, 0)
  assert.deepEqual(receiptCount.facts.map((f) => f.value.label), ['采购入库'])
  const choice = groups.find((g) => g.model.node.label === '应收或发票草稿')
  assert.equal(choice.actions.length, 0)
  assert.equal(choice.facts.length + choice.changes.length, 0)
  assert.ok(groups.some((g) => g.members.some((m) => m.ref.representedBy)))
})

test('工程用料分组按动作区分送审、两次审批、两个退回出口和共用的九项用例', () => {
  const group = detailOf(engineering)
  const [prepare, boss, finance] = group.members
  assert.deepEqual(group.ports, [['有效 BOM 版本'], ['工程用料申请单']])
  assert.deepEqual(group.members.map((x) => x.role), ['系统处理', '老板', '财务'])
  assert.equal(prepare.step.responsibility.mode, 'system')
  assert.deepEqual(prepare.permissions, [])
  assert.equal(prepare.step.actionRefs.some((ref) => ref.kind === 'state_transition'), false)
  assert.deepEqual(boss.permissions, ['engineering.material.boss_approve'])
  assert.deepEqual(finance.permissions, ['engineering.material.finance_approve'])
  assert.deepEqual(group.tables.map(({ value, owners }) => [value.label, owners[0].node.id]),
    [['工程用料何时自动送审', prepare.node.id]])
  assert.deepEqual(group.changes.map(({ value }) => [value.start, value.end]),
    [['待老板审核', '待财务审核'], ['待财务审核', '已批准采购']])
  assert.deepEqual(group.rejections.map(({ value, owners }) => [owners[0].role, value.label, value.target.label]),
    [['老板', '老板退回用料', '已退回'], ['财务', '财务退回用料', '已退回']])
  assert.equal(group.stops.length, 5)
  assert.deepEqual(group.stops.slice(0, 4).map((x) => x.recovery), ['等待订单生效', '保留已有申请', '补齐工程资料', '核对用料汇总与问题项'])
  assert.equal(group.stops.at(-1).reason, '复核人与初审人相同')
  assert.equal(group.stops.at(-1).owners[0].node.id, finance.node.id)
  assert.equal(detailOf(boss.node.id).stops.length, 0)
  assert.equal(detailOf(prepare.node.id).rejections.length, 0)
  assert.equal(group.facts.length, 0)
  assert.equal(group.tests.length, 9)
  assert.ok(group.tests.every((row) => row.owners.length === 3))
  assert.deepEqual(group.model.states.changes, [])
})

test('可执行动作星形图引用七项节点资料，被动载体不伪造动作星图', () => {
  for (const entry of entries.values()) {
    const dossier = nodeArchive(catalog, library, entry)
    assert.equal(dossier.layers.length, 6)
    if (dossier.action) {
      assert.deepEqual(dossier.spokes.map((x) => x.key), ['roles', 'rules', 'input', 'output', 'tests', 'blocked', 'api', 'center'])
      assert.equal(dossier.spokes.at(-1).label, entry.node.label)
    } else {
      assert.deepEqual(dossier.spokes, [])
      assert.equal(dossier.permissions.length + dossier.rpc.length + dossier.tables.length + dossier.facts.length + dossier.tests.length + dossier.states.changes.length, 0, entry.node.id)
    }
  }
  const details = nodeArchive(catalog, library, entries.get(inbound))
  assert.deepEqual(details.entry.contract.decisionKeys, ['fact.purchase_receipt', 'quality.incoming'])
  assert.deepEqual(details.tables.map((t) => t.key), ['fact.purchase_receipt', 'quality.incoming', 'purchase.complete'])
  assert.equal(details.related.key, 'purchase.complete')
  assert.equal(details.states.changes.length, 2)
  assert.equal(details.tests.length, 9)
  assert.deepEqual(details.rpc, ['purchase.post_purchase_receipt'])
})

test('逐行入库只引用本行与直接质量判断，整单命令、应付与检验动作各有边界', () => {
  const { fiveTuple, decisionKeys } = describe(inbound)
  assert.deepEqual(decisionKeys, ['fact.purchase_receipt', 'quality.incoming'])
  assert.match(fiveTuple.input.join(' '), /采购入库/u)
  assert.match(fiveTuple.guard.join(' '), /warehouse\.inbound\.confirm/u)
  assert.ok(fiveTuple.execution.includes('purchase.post_purchase_receipt'))
  assert.ok(fiveTuple.commit.includes('inventory_txn_and_lot'))
  assert.match(fiveTuple.output.join(' '), /→/u)
  assert.deepEqual(describe('step:purchase_quality:posts_fact:purchase_accepted').decisionKeys, [])
  assert.deepEqual(describe('step:purchase_lot:creates_fact_draft:purchase_payable_draft').decisionKeys, ['finance.receipt'])
  assert.deepEqual(describe('step:shipment_release:posts_fact:shipped').decisionKeys, ['shipment.quality', 'fact.shipment'])
  assert.deepEqual(describe('step:shipped:reverses:shipment_cancelled').decisionKeys, [])
  const draft = 'action:shipped:creates_fact_draft:receivable_draft:'
  assert.deepEqual(describe(`${draft}receivable`).decisionKeys, ['finance.receivable'])
  assert.deepEqual(describe(`${draft}invoice`).decisionKeys, [])
})

test('审批任务不继承领域命令，创建草稿不继承发布权限与工程放行判断', () => {
  const process = 'process:sales_to_production:sales_order_acceptance/approval_pmc:'
  const approval = describe(`${process}order_approval`)
  assert.equal(approval.fiveTuple.execution[0], 'L3 流程协同')
  assert.ok(approval.fiveTuple.guard.includes('workflow.task.approve'))
  assert.deepEqual(approval.decisionKeys, [])
  assert.match(approval.fiveTuple.commit.join(' '), /任务完成不等于事实入账/u)
  const activate = describe(`${process}activate_sales_order`)
  assert.equal(activate.fiveTuple.execution[0], 'L4 领域动作')
  assert.match(activate.fiveTuple.commit.join(' '), /可重放回执/u)
  assert.ok(activate.decisionKeys.includes('source.sales_order'))
  assert.ok(!activate.decisionKeys.includes('sales.approval'))
  const source = 'action:effective_bom:creates_source:production_order:'
  const create = describe(`${source}create`)
  assert.deepEqual(create.decisionKeys, [])
  assert.doesNotMatch(JSON.stringify(create.fiveTuple), /release_production_order|ProductionOrderUsecase\.Release/u)
  assert.deepEqual(describe(`${source}release`).decisionKeys, ['source.production_order'])
})

test('节点抽屉直接展示完整决策表和验证依据，切到载体清除动作资料且全程无跳转', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('../components/flow-state/BusinessChainDesignDetails.jsx')
  const region = (name) => ui.container.querySelector(`[aria-label="${name}"]`)
  async function open(id, source = catalog) {
    await ui.render(h(MemoryRouter, null, h(Details, { key: id, catalog: source, library, entry: entries.get(id) })))
    await ui.flush()
    assert.equal(ui.container.querySelectorAll('a, [role="link"], [href], [formaction], [role="tab"]').length, 0)
    assert.ok(region('输入与输出') && region('输入、办理与结果') && region('任务与单据关系图'))
    for (const button of ui.container.querySelectorAll('button, [role="button"]')) {
      assert.doesNotMatch(button.textContent, /在图中定位|核对同一张收货单|查看对方步骤|进入目标链|按单核对/u)
    }
  }
  await open(inbound)
  assert.ok(region('状态'))
  assert.equal(region('场景与履约引用').querySelectorAll('button, [role="button"], [tabindex]').length, 0)
  assert.equal(region('五元组契约').querySelectorAll('dt').length, 5)
  assert.match(region('验证与版本边界').textContent, /purchase-inbound.*具名用例.*Git.*ActiveRevision.*ProcessInstance/su)
  for (const table of entries.get(inbound).contract.tables) {
    const element = region(`${table.label}决策表`)
    assert.equal(element.querySelector('th').textContent, 'U')
    assert.equal(element.querySelectorAll('tbody tr').length, table.rows.length)
    assert.ok(region('本步决策表').textContent.includes(table.source))
  }
  for (const id of [receipt, 'node:sales_acceptance']) {
    await open(id)
    assert.ok(region('状态') || region('载体边界'))
    for (const name of ['五元组契约', '本步决策表', '验证与版本边界']) assert.ok(!region(name))
  }
  assert.ok(region('审批'))
  await open(receipt, { ...catalog, flows: [] })
  assert.match(region('载体边界').textContent, /不直接执行写入/u)
  assert.doesNotMatch(ui.container.textContent, /未登记状态对象/u)
})

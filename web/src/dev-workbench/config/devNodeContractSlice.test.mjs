import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { contractTerms, dimensionText, scenePair, topologyPair, splitQuestions, splitVerdict } from './devModelFormulas.mjs'
import { contractGraph, dimensions } from './devContractGraph.mjs'
import { devFlowExplorerChainURL, devFlowExplorerLibraryURL } from './devRoutes.mjs'
import { resolveDevFlowExplorerEntry } from '../pages/devFlowExplorerNavigation.mjs'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../scripts/test/mermaidRuntime.mjs'
import { buildBusinessChainDesignLibrary, CHAIN_DESIGN_TYPES, emptyBusinessChainDraft } from './devBusinessChainDesign.mjs'
import { showBusinessChainWhole } from './devBusinessChainMap.mjs'
import { singleChainDrawing } from './devBusinessChainNotation.mjs'
import { buildBusinessComposition, classifyBusinessNodeRole, describeBusinessNode, modelDirectoryCounts } from './devBusinessComposition.mjs'
import { directoryCanvasLocation, directorySelection, directoryTargetPatch, directoryUseURL, groupMemberLabel } from './devModelWorkspace.mjs'
import { archiveDetail, archiveTabs, nodeArchive, resolveArchivePane, validArchivePaneParam } from './devNodeArchive.mjs'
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

test('画布归属逐项匹配各链默认节点明细，检索变体不改变画布代表', () => {
  const directory = modelDirectoryCounts(library)
  const { registered, canvasNodes, splitGroups, references, variants, canvasNodeIds } = directory
  assert.deepEqual([registered, canvasNodes, splitGroups, references, variants], [285, 213, 42, 23, 7])
  assert.equal(registered, canvasNodes + splitGroups + references + variants)
  const legacy = modelDirectoryCounts(library.nodes)
  for (const key of Object.keys(legacy)) assert.deepEqual(directory[key], legacy[key])
  const drawn = new Set()
  const firstVisible = new Map()
  const representatives = new Map()
  for (const { key } of catalog.businessChains) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, key)
    const full = singleChainDrawing(draft, library, 'all')
    for (const { id, sourceIds } of full.nodes) {
      drawn.add(id)
      for (const source of sourceIds || [id]) representatives.set(source, id)
    }
    for (const mode of ['mainline', 'exception', 'all']) {
      const graph = mode === 'all' ? full : singleChainDrawing(draft, library, mode, full)
      for (const { id } of graph.nodes) if (!firstVisible.has(id)) firstVisible.set(id, mode)
    }
  }
  assert.deepEqual(canvasNodeIds, drawn)
  for (const node of library.nodes) {
    const { target, mode } = directoryCanvasLocation(library, node, directory)
    const member = node.splitInto ? library.byId.get(node.splitInto[0]) : node
    assert.equal(target.id, representatives.get(member.representedBy || member.id), node.id)
    assert.equal(mode, firstVisible.get(target.id), node.id)
    const url = new URL(devFlowExplorerChainURL(target.chainKey, target.id, mode), 'http://localhost')
    assert.deepEqual(resolveDevFlowExplorerEntry(url.searchParams, catalog, library).entry,
      { chainKey: target.chainKey, nodeId: target.id, mode },
node.id)
    assert.deepEqual(
      detailOf(node.id).parents.map(({ id }) => id),
      library.nodes.filter((group) => group.splitInto?.includes(node.id)).map(({ id }) => id),
      node.id
    )
    if (node.representedBy) assert.ok(detailOf(node.representedBy).reusedBy.includes(node), node.id)
  }
  assert.equal(library.nodes.flatMap(({ id }) => detailOf(id).reusedBy).length, references)
  const neighbors = new Map(library.nodes.map(({ id }) => {
    const { portNodes, reusedBy } = detailOf(id)
    return [id, new Set([...portNodes.flat(), ...reusedBy].map((item) => item.id))]
  }))
  for (const { from, to } of library.relations) {
    assert.ok(neighbors.get(from).has(to), `${from} → ${to}`)
    assert.ok(neighbors.get(to).has(from), `${to} ← ${from}`)
  }
  const select = (presence, filters) => directorySelection(library, { presence, ...filters }).rows
  const canvas = select('canvas')
  const groups = select('groups')
  const related = select('related')
  assert.deepEqual(new Set(canvas.map((n) => n.id)), drawn)
  assert.deepEqual(groups, directorySelection(library, { kind: 'group' }).rows)
  assert.deepEqual(select('related', { kind: 'reference' }), directorySelection(library, { kind: 'reference' }).rows)
  assert.deepEqual([canvas.length, groups.length, related.length], [canvasNodes, splitGroups, references + variants])
  assert.equal(new Set([...canvas, ...groups, ...related]).size, registered)
  const folded = related.filter((n) => !n.representedBy)
  for (const item of folded) {
    assert.ok(item.processNode)
    assert.deepEqual(select('related', { search: item.id, kind: 'process' }), [item])
    assert.equal(select('canvas', { search: item.id }).length, 0)
  }
  const reduced = modelDirectoryCounts({ ...library, nodes: library.nodes.filter((n) => n !== folded[0]) })
  assert.deepEqual([reduced.registered, reduced.variants, reduced.canvasNodes], [registered - 1, variants - 1, canvasNodes])
  assert.equal(groupMemberLabel(library.byId.get('node:receivable_draft'), library), '2 个子节点')
  assert.equal(groupMemberLabel({ type: 'group' }, library), '')
})

test('成员切换只清除排斥目标的条件并按保留范围计算页码', () => {
  const target = library.byId.get(library.byId.get(engineering).splitInto[0])
  const params = new URLSearchParams({
    library: 'all',
presence: 'groups',
kind: 'group',
q: engineering,
type: 'group',
    chain: target.chainKey,
domain: target.domain,
pane: 'uses',
  })
  const { rows } = directorySelection(library, { chain: target.chainKey, domain: target.domain })
  assert.deepEqual(directoryTargetPatch(library, params, target.id, 10), {
    node: target.id, pane: '', presence: '', kind: '', q: '', type: '', page: Math.floor(rows.indexOf(target) / 10) + 1,
  })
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
    if (rows.length) {
      const heading = ui.container.querySelector('.erp-archive-heading').textContent
      assert.equal(heading, ui.container.querySelector('.erp-archive-heading h2').textContent)
      assert.doesNotMatch(heading, /全库登记|标准概念|节点明细/u)
    }
    assert.equal(rows.length, expected)
    for (const row of rows) {
      const { node, uses } = entries.get(row.dataset.archiveId)
      assert.equal(row.cells[4].textContent, String(uses.length))
      assert.equal(row.cells[2].textContent, CHAIN_DESIGN_TYPES[node.type])
      if (node.representedBy) assert.match(row.cells[0].textContent, /引用/u)
      const duplicate = library.nodes.some((other) => node !== other && node.label === other.label)
      assert.equal(row.cells[0].querySelector('small:not([data-canvas-role])')?.textContent,
        duplicate ? [...new Set([node.chainLabel, node.variantLabel].filter((text) => text && text !== node.label))].join(' · ') || undefined : undefined)
    }
    if (query.kind) {
      for (const row of rows) assert.equal(describe(row.dataset.archiveId).nodeRole, query.kind)
    }
    return ui.container.querySelector('[aria-label="建模目录筛选"]')
  }
  const initialFilters = await show()
  assert.deepEqual([...initialFilters.querySelectorAll('[aria-haspopup="dialog"]')].map((button) => button.getAttribute('aria-label')),
    ['建模分类：全部', '画布归属：全部登记', '领域：全部', '类型：全部', '岗位：全部', '业务范围：全部'])
  const checkStatistics = async () => {
    const trigger = ui.container.querySelector('.erp-archive-presence [aria-label="查看统计口径说明"]')
    await ui.act(() => trigger.click())
    const content = document.getElementById(trigger.getAttribute('aria-controls'))
    const defined = library.nodes.filter((item) => !item.representedBy)
    assert.ok(content.closest('.ant-popover').textContent.includes(`全库登记 ${library.nodes.length} 项`))
    assert.deepEqual([...content.querySelectorAll('tbody tr')].map((row) => [row.cells[0].textContent, row.cells[1].textContent]), [
      ['上画布节点', '213'], ['聚合分组', '42'], ['引用', '23'], ['流程变体', '7'],
    ])
    assert.ok(content.textContent.includes(`排除 ${library.nodes.length - defined.length} 个引用后剩 ${defined.length} 项`))
    assert.ok(content.textContent.includes(`共 ${new Set(defined.map((item) => item.conceptKey || item.id)).size} 个标准概念`))
    await ui.act(() => trigger.click())
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  }
  await checkStatistics()
  assert.equal(patch, undefined)
  assert.deepEqual([...ui.container.querySelectorAll('.erp-archive-catalog thead th')].map((x) => x.textContent), ['名称', '领域', '类型', '关联岗位', '引用'])
  assert.equal(ui.container.querySelectorAll('[data-archive-id]')[36].dataset.archiveId, inbound)
  const checkArchiveIdentity = (id) => {
    const archives = ui.container.querySelectorAll('[data-selected-node]')
    assert.deepEqual([...archives].map((item) => item.dataset.selectedNode), [id])
    assert.deepEqual([...archives[0].querySelectorAll('.erp-archive-role code')].map((code) => code.textContent), [id])
  }
  checkArchiveIdentity(inbound)
  assert.equal(ui.container.querySelectorAll('.erp-model-plot [data-graph-node]').length, 5)
  assert.equal(ui.container.querySelectorAll('[aria-label="节点内容"] [role="tab"]').length, 6)
  const count = (label) => ui.container.querySelectorAll(`[aria-label="${label}"]`).length
  const archive = ui.container.querySelector('[data-selected-node]')
  assert.deepEqual([...archive.querySelectorAll('.erp-node-references a')].map((link) => link.getAttribute('href')),
    entries.get(inbound).uses.map(directoryUseURL))
  assert.equal(archive.querySelectorAll('[data-erp-link-state="coordinate-only"] a').length, 0)
  const input = archive.querySelector('[data-contract-detail="input"] [data-node-target]')
  await ui.act(() => input.click())
  assert.equal(patch.node, entries.get(inbound).incoming[0].from)
  assert.equal(archive.querySelector('[aria-label="控制台建模契约"] .erp-model-bridge__code').textContent, inbound)
  const responsibility = '仅过账已检验通过且尚未入库的行。'
  assert.equal(archive.querySelector('.erp-archive-role span').textContent, responsibility)
  assert.equal(archive.querySelectorAll('[data-business-flow]').length, 0)
  assert.equal(archive.querySelectorAll('svg.erp-model-plot').length, 1)
  assert.match(archive.querySelector('[data-contract-detail="input"]').textContent, /后续合格行可继续入库/u)
  assert.equal(count('节点库展示方式'), 0)
  assert.equal(ui.container.querySelectorAll('button[aria-label^="建模分类："]').length, 1)
  assert.doesNotMatch(ui.container.textContent, /档案索引|查阅范围|目录引用/u)
  assert.equal(archive.querySelector('[data-part]'), null)
  assert.equal(archive.querySelectorAll('button[data-model-topic]').length, 1)
  const tupleBadge = archive.querySelector('button[data-model-topic="tuple"]')
  assert.equal(tupleBadge.textContent, '五元组公式')
  await ui.act(() => tupleBadge.click())
  const tupleCard = document.getElementById(tupleBadge.getAttribute('aria-controls'))
  assert.match(tupleCard.textContent, /Node = ⟨In, Guard, Exec, Commit, Out⟩.*五问切分律/su)
  await ui.act(() => tupleBadge.click())
  const graph = archive.querySelector('[data-chart="contract"]')
  assert.equal(graph.querySelectorAll('path[data-connection-kind="main"]').length, 6)
  assert.equal(graph.querySelectorAll('[data-line-kind]').length, 1)
  assert.doesNotMatch(graph.textContent, /主流程连接|异常分支|来源引用/u)
  assert.equal(count('输入、办理与结果'), 0)
  assert.equal(count('节点查阅方式'), 0)
  assert.match(archive.querySelector('[aria-label="节点内容"]').textContent, /准入规则 \(2\).*状态跃迁 \(2\)/su)
  assert.match(archive.textContent, /ERP 系统 1:1 对应落点.*输入与输出/su)
  for (const { key } of dimensions) {
    await ui.act(() => graph.querySelector(`[data-graph-node="${key}"]`).dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
    assert.ok(archive.querySelector(`[data-contract-detail="${key}"][aria-live="polite"]`))
    assert.ok(graph.querySelector(`[data-graph-node="${key}"][aria-pressed="true"]`))
    assert.equal(archive.querySelectorAll('[data-chart="layers"]').length, key === 'execution' ? 1 : 0)
    if (key === 'guard') assert.match(archive.textContent, /阻断与退回见「准入规则」，9 项依据见「验证依据」。/u)
    assert.equal(document.querySelector('[data-point], [role="dialog"][data-topic]'), null)
  }
  assert.equal(archive.querySelectorAll('svg.erp-model-plot').length, 1)
  assert.ok(archive.querySelector('.erp-model-bridge'))
  const bindingSwitch = archive.querySelector('[aria-label="ERP 1:1 对应视图"]')
  await ui.act(() => [...bindingSwitch.querySelectorAll('button')].find((b) => b.textContent === '六维落点明细表').click())
  assert.equal(archive.querySelectorAll('[aria-label="ERP 系统对应落点"] tbody tr').length, 6)
  assert.ok(archive.querySelector('[data-contract-detail="output"]'))
  await show({ node: inbound, pane: 'conditions' })
  const admission = ui.container.querySelector('[role="tabpanel"]')
  assert.match(admission.textContent, /正式 DMN 决策表.*准入条件.*阻断与退回/su)
  assert.doesNotMatch(admission.textContent, /关联整单命令/u)
  for (const table of entries.get(inbound).contract.tables) {
    const toggle = [...admission.querySelectorAll('button')].find((button) => button.textContent === table.label)
    await ui.act(() => toggle.click())
    assert.equal(new URL(admission.querySelector('a[href*="view=decisions"]').href).searchParams.get('decision'), table.key)
    const element = admission.querySelector(`[aria-label="${table.label}决策表"]`)
    assert.equal(element.querySelector('th').textContent, 'U')
    assert.equal(element.querySelectorAll('tbody tr').length, table.rows.length)
    assert.ok(admission.textContent.includes(table.source))
  }
  await show({ node: inbound, pane: 'uses' })
  const evidence = () => ui.container.querySelectorAll('[aria-label="关联具名验证用例"] tbody tr')
  assert.equal(evidence().length, 9)
  const gates = [...ui.container.querySelectorAll('[aria-label="按证据层筛选"] button')]
  assert.deepEqual(gates.map((b) => b.querySelector('.erp-filter-chip__count').textContent).sort(), ['1', '3', '5', '9'])
  for (const gate of gates.slice(1)) {
    await ui.act(() => gate.click())
    assert.equal(evidence().length, Number(gate.querySelector('.erp-filter-chip__count').textContent))
  }
  assert.match(ui.container.querySelector('[role="tabpanel"]').textContent, /验证范围与审计/u)
  assert.equal(count('节点查阅方式'), 0)
  await ui.act(() => ui.container.querySelector('[aria-label="按证据层筛选"] button').click())
  assert.equal(evidence().length, 9)
  assert.equal(count('场景与履约引用'), 0)
  await show({ node: inbound, pane: 'states' })
  assert.equal(count('输入、办理与结果'), 0)
  assert.equal(count('质量检验状态图'), 0)
  assert.equal(count('采购入库状态图'), 0)
  assert.equal(ui.container.querySelectorAll('.erp-model-paths [data-current]').length, 2)
  const stateTarget = () => new URL(ui.container.querySelector('a[href*="transition="]').href).searchParams
  assert.equal(stateTarget().get('flow'), 'fact.purchase_receipt')
  assert.equal(stateTarget().get('transition'), 'DRAFT->POSTED')
  await ui.act(() => [...ui.container.querySelectorAll('.erp-model-trigger')].at(-1)
    .dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
  assert.equal(stateTarget().get('transition'), 'POSTED->POSTED')
  assert.equal(count('节点查阅方式'), 0)
  assert.match(ui.container.querySelector('[role="tabpanel"]').textContent, /局部状态切片.*规则与事实 · 状态流转.*业务事件与交接凭据/su)
  await show({ node: inbound, pane: 'roles' })
  assert.equal(count('场景与履约引用'), 1)
  assert.equal(ui.container.querySelectorAll('.erp-node-references__type').length, 3)
  assert.doesNotMatch(ui.container.querySelector('[role="tabpanel"]').textContent, /warehouse\.inbound\.confirm|所需权限/u)
  assert.equal(count('任务与单据关系图'), 1)
  await show({ node: 'node:sales_acceptance', pane: 'roles' })
  assert.equal(count('审批'), 0)
  assert.match(ui.container.querySelector('[role="tabpanel"]').textContent, /关联审批定义.*规则与事实 · 审批流程/su)
  const approvals = [...ui.container.querySelectorAll('a[href*="view=processes"]')].map((link) => new URL(link.href).searchParams)
  assert.deepEqual(approvals.map((p) => p.get('process')), ['sales_order_acceptance/approval_pmc', 'sales_order_acceptance/approval_engineering_pmc'])
  assert.ok(approvals.every((p) => p.get('process_node') === 'submit_sales_order'))
  assert.equal(count('采购入库状态图'), 0)
  await show({ node: 'node:sales_acceptance', pane: 'events' })
  const handoffs = ui.container.querySelector('[role="tabpanel"]')
  assert.match(handoffs.textContent, /业务事件与交接凭据/u)
  assert.match(handoffs.textContent, /审批 \+ PMC/u)
  assert.match(handoffs.textContent, /审批 \+ 工程 \+ PMC/u)
  await show({ kind: 'action' })
  const pager = ui.container.querySelector('[aria-label="建模目录分页"]')
  assert.equal(pager.querySelectorAll('[role="status"]').length, 1)
  assert.match(pager.querySelector('[role="status"]').textContent, /\/ 共 132 条/u)
  await show({ node: 'node:purchase_lot' })
  const payable = ui.container.querySelector('.erp-archive-note [data-node-target="step:purchase_lot:creates_fact_draft:purchase_payable_draft"]')
  assert.equal(payable?.textContent.trim(), '生成采购应付草稿')
  await show({ kind: 'carrier', node: receipt })
  const carrierBadge = ui.container.querySelector('button[data-model-topic="carrier"]')
  assert.equal(carrierBadge.textContent, '只读红线')
  assert.equal(ui.container.querySelectorAll('button[data-model-topic]').length, 1)
  await ui.act(() => carrierBadge.click())
  const carrierCard = document.getElementById(carrierBadge.getAttribute('aria-controls'))
  assert.match(carrierCard.textContent, /V_carrier ∩ Write = ∅/u)
  assert.equal(carrierCard.querySelector('a[href]'), null)
  await ui.act(() => carrierBadge.click())
  assert.equal(ui.container.querySelectorAll('[data-part]').length, 0)
  assert.equal(ui.container.querySelectorAll('[aria-label="节点内容"] [role="tab"]').length, 2)
  assert.equal(ui.container.querySelectorAll('[data-chart="carrier"] [data-graph-node]').length, 3)
  assert.equal(ui.container.querySelector('[aria-label="节点内容"]').textContent.includes('(0)'), false)
  const toolbar = await show({ kind: 'carrier' })
  assert.match(ui.container.querySelector('[aria-label="建模目录分页"]').textContent, /\/ 共 153 条/u)
  assert.equal(ui.container.querySelector('[aria-label="节点内容"]').textContent.includes('(0)'), false)
  const clear = [...toolbar.querySelectorAll('button')].find((button) => button.textContent === '清除筛选')
  await ui.act(() => clear.click())
  assert.deepEqual(patch, { chain: '', q: '', type: '', role: '', kind: '', page: 1, node: '' })
  await show({ node: 'node:sales_order' })
  const object = ui.container.querySelector('[data-selected-node]')
  assert.match(object.textContent, /对象与生命周期.*已生效.*销售订单余量改期.*提交销售订单/su)
  assert.equal(object.querySelector('[aria-label="关联具名验证用例"]'), null)
  assert.match(object.querySelector('[aria-label="节点内容"]').textContent, /^对象全貌/u)
  await show({ node: 'node:sales_order', pane: 'states' })
  const lifecycle = ui.container.querySelector('[role="tabpanel"]')
  assert.match(lifecycle.textContent, /对象与生命周期.*已生效.*岗位与任务分工/su)
  assert.equal(count('任务与单据关系图'), 1)
  assert.equal(count('状态'), 0)
  await show({ node: 'node:purchase_rejected' })
  checkArchiveIdentity('node:purchase_rejected')
  assert.match(ui.container.querySelector('[aria-label="节点内容"]').textContent, /^环节全貌/u)
  await show({ node: inbound, pane: 'version' })
  checkArchiveIdentity(inbound)
  assert.ok(ui.container.querySelector('[data-contract-detail="execution"] [data-chart="layers"]'))
  await show({ node: inbound, pane: 'inputs' })
  assert.match(ui.container.querySelector('[role="tabpanel"]').textContent, /输入对象.*输出结果/su)
  assert.equal(ui.container.querySelector('[data-chart="layers"]'), null)
  const previous = {
    impact: ['inputs', 'actions', 'version', 'technology'],
    conditions: ['pre', 'rules', 'exceptions'],
    states: ['state', 'events'],
    collaboration: ['roles', 'tasks', 'approval', 'docs'],
    facts: ['records', 'correct'],
    uses: ['tests', 'audit'],
  }
  for (const [pane, topics] of Object.entries(previous)) {
    for (const topic of topics) {
      assert.ok(validArchivePaneParam(topic))
      assert.equal(resolveArchivePane(topic, detailOf(inbound)), pane)
    }
    await show({ node: inbound, pane: topics.at(-1) })
    const panel = ui.container.querySelector('[role="tabpanel"]')
    assert.equal(panel.getAttribute('aria-labelledby'), `node-archive-${pane}`)
    assert.equal(panel.querySelector('[data-topic], [data-node-view], [aria-label="节点查阅方式"]'), null)
    if (pane === 'impact') {
      assert.match(panel.textContent, /输入对象.*输出结果/su)
      assert.equal(panel.querySelectorAll('[data-contract-detail="execution"] [data-chart="layers"] [data-graph-node]').length, 6)
    }
    if (pane === 'conditions') {
      assert.doesNotMatch(panel.textContent, /事后纠正/u)
    }
    if (pane === 'facts') {
      assert.match(panel.textContent, /发生条件.*核对凭据.*防止重复.*事后纠正/su)
      assert.equal(panel.querySelector('[data-chart="layers"]'), null)
    }
    if (pane === 'states') {
      assert.match(panel.textContent, /业务事件与交接凭据.*首次确认.*后续确认/su)
    }
  }
  await show({ page: '6' }, 35)
  await show({ chain: 'purchase_to_inventory', q: '采购' }, 30)
  await show({ presence: 'groups', node: engineering }, 42)
  assert.equal(ui.container.querySelector('.erp-archive-heading').textContent, '建模清单（42）')
  await checkStatistics()
  checkArchiveIdentity(engineering)
  const parent = ui.container.querySelector('tr[aria-selected="true"]')
  assert.match(parent.cells[0].textContent, /· 聚合分组（含 3 个子动作 · 画布已拆解）/u)
  assert.ok(parent.cells[2].querySelector('.ant-tag-purple'))
  const members = ui.container.querySelector('[aria-label="包含节点"]')
  assert.match(members.textContent, /父级聚合分组.*L1 节点拓扑.*3 个子动作.*不重复绘制父框/su)
  assert.equal(members.querySelectorAll('button').length, 3)
  assert.equal(ui.container.querySelector('[data-canvas-target] a').textContent, '在节点拓扑定位拆解节点')
  await ui.act(() => members.querySelectorAll('button')[1].click())
  assert.equal(patch.node, library.byId.get(engineering).splitInto[1])
  assert.equal(patch.presence, '')
  await show({ node: patch.node })
  const parentLinks = ui.container.querySelector('[aria-label="所属分组"]')
  await ui.act(() => parentLinks.querySelector(`[data-node-target="${engineering}"]`).click())
  assert.equal(patch.node, engineering)
  const ref = library.byId.get('node:purchase_task')
  await show({ presence: 'related', node: ref.id }, 30)
  assert.ok(ui.container.querySelector('[data-canvas-role="variants"]').textContent.includes('流程变体'))
  assert.equal(ui.container.querySelector('tr[aria-selected="true"] .ant-tag-purple'), null)
  assert.match(ui.container.querySelector('[aria-label="标准定义"]').textContent, /跨处复用引用.*不重复绘制独立框/u)
  assert.equal(ui.container.querySelector('[data-canvas-target] a').textContent, '在节点拓扑定位代表节点')
  await ui.act(() => ui.container.querySelector('[aria-label="标准定义"] button').click())
  assert.equal(patch.node, ref.representedBy)
  await show({ node: patch.node })
  const reuse = ui.container.querySelector('[aria-label="复用本定义的引用条目"]')
  assert.match(reuse.textContent, /被以下引用条目复用（1 处）/u)
  await ui.act(() => reuse.querySelector('button').click())
  assert.equal(patch.node, ref.id)
  const { canvasNodeIds } = modelDirectoryCounts(library)
  const variant = library.nodes.find((n) => n.processNode && !canvasNodeIds.has(n.id))
  await show({ node: variant.id })
  const folded = ui.container.querySelector('[data-canvas-target]')
  assert.match(folded.textContent, /默认单链画布中合并到/u)
  assert.notEqual(folded.dataset.canvasTarget, variant.id)
  assert.equal(new URL(folded.querySelector('a').href).searchParams.get('node'), folded.dataset.canvasTarget)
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
  const submissions = detailOf('node:finance_payment_process').portNodes[0].filter((item) => item.label === '提交收付款审批')
  assert.deepEqual(new Set(submissions.map((item) => item.id)), new Set(paymentSources.map((item) => item.id)))
  assert.equal(new Set(submissions.map((item) => item.parentLabel)).size, 3)
  for (const { id, create, parent, boundary } of paymentSources) {
    assert.ok(detailOf(create).portNodes[1].some((node) => node.id === id), create)
    assert.deepEqual(detailOf(id).portNodes[0].map((node) => node.id), [create])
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
  const directory = modelDirectoryCounts(library)
  const variants = paymentSources.map(({ id }) => library.byId.get(id))
  const task = 'process:finance_payment_and_reversal:finance_payment_approval/approval_post:finance_payment_approval'
  for (const { id, create, draft, boundary } of [...paymentSources, paymentSources[0]]) {
    const props = { entry: entries.get(id), detail: detailOf(id), catalog, library, directory, variants, position: 0, total: 1 }
    await ui.render(h(MemoryRouter, null, h(Reader, props)))
    assert.equal(ui.container.querySelectorAll('[data-chart="contract"] [data-graph-node]').length, 5, id)
    assert.equal(ui.container.querySelectorAll('[aria-label="输入、办理与结果"]').length, 0, id)
    assert.ok(ui.container.querySelector('[data-contract-detail="input"]').textContent.includes(draft), id)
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

test('档案按名动分离收敛为动作 6 页签与载体 2 页签，杜绝 (0) 空壳并保留分组边界', () => {
  const all = library.nodes.map((node) => detailOf(node.id))
  const groups = all.filter((detail) => detail.members.length)
  assert.equal(groups.length, 42)
  for (const detail of all) {
    const { model, members, actions } = detail
    if (!model.action) {
      assert.ok(model.entry === entries.get(model.node.id), model.node.id)
    }
    const tabs = archiveTabs(detail)
    assert.deepEqual(
      tabs.map((x) => x.value),
      actions.length ? ['impact', 'conditions', 'states', 'collaboration', 'facts', 'uses'] : ['impact', 'states']
    )
    assert.equal(tabs.some((x) => /与|\(0\)/u.test(x.label)), false, model.node.id)
    if (!actions.length) {
      const object = ['document', 'record', 'master'].includes(model.node.type)
      assert.deepEqual(tabs.map((x) => x.label), [object ? '对象全貌' : '环节全貌', object ? '生命周期' : '协同引用'])
      for (const pane of ['collaboration', 'roles', 'tasks', 'approval', 'docs']) {
        assert.equal(resolveArchivePane(pane, detail), 'states', model.node.id)
      }
      assert.equal(model.entry.contract.fiveTuple, null, model.node.id)
    } else {
      assert.ok(validArchivePaneParam('collaboration'))
      const labels = ['契约全貌', '准入规则', '状态跃迁', '协同分工', '账本事实', '验证依据']
      const counts = [0, detail.tables.length, detail.changes.length, 0, detail.facts.length, detail.tests.length]
      assert.deepEqual(
        tabs.map((tab) => tab.label),
        labels.map((label, i) => counts[i] ? `${label} (${counts[i]})` : label),
        model.node.id
      )
      assert.ok(actions.every((part) => part.entry.contract.fiveTuple), model.node.id)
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

test('动作公式使用原图的五项维度，引用位置的来源、提交边界仍由原档案说明', () => {
  assert.deepEqual(contractTerms.map(({ key }) => key), dimensions.map(({ key }) => key))
  assert.deepEqual(contractTerms.map(({ symbol }) => symbol), ['In', 'Guard', 'Exec', 'Commit', 'Out'])
  assert.equal(contractTerms.flatMap((term) => term.fields).length, 18)
  assert.equal(new Set(contractTerms.flatMap((term) => term.tabs)).size, 6)
  assert.equal(new Set(contractTerms.flatMap((term) => term.bindings)).size, 6)
  for (const { id, draft, boundary } of paymentSources) {
    const detail = detailOf(id)
    assert.deepEqual(detail.ports[0], [draft])
    const commit = dimensionText(detail.actions[0].entry.contract, 'commit')
    assert.ok(commit.includes(describeFactBoundary(boundary)))
    assert.doesNotMatch(commit, /入库/u)
  }
})

test('五问切分律的全部组合仅全否合并', () => {
  assert.equal(splitQuestions.length, 5)
  for (let mask = 0; mask < 32; mask++) {
    const flags = splitQuestions.map((_, index) => Math.floor(mask / 2 ** index) % 2 === 1)
    assert.equal(splitVerdict(flags), mask ? '拆分为独立节点' : '5 问全否必须合并为同一节点')
  }
})

test('各链的交接使用本场景步骤和实际连线，缺少登记不能断言可直连', () => {
  for (const scene of scenes) {
    for (const section of scene.sections) {
      for (const row of section.rows) {
        const pair = scenePair(entries, scene, section, row)
        assert.ok([pair.from.label, pair.to?.label].includes(row.label), row.id)
      }
    }
  }
  const chain = catalog.businessChains.find((item) => item.key === 'production_to_inventory')
  const production = scenes.find((item) => item.key === chain.key)
  const section = production.sections.find((item) => item.key === 'release')
  const pair = scenePair(entries, production, section, section.rows[0])
  assert.doesNotMatch(JSON.stringify(pair), /来料检验/u)
  const edge = { from: 'release', to: 'prepare', label: '查可领量与缺口' }
  const switched = scenePair(entries, production, section, section.rows[0], edge)
  assert.equal(switched.reason, edge.label)
  assert.match(switched.to.label, /齐套/u)
  assert.notDeepEqual(switched, pair)
  assert.equal(scenePair(entries, production, section, section.rows[0], { ...edge, to: 'missing' }), null)
  for (const entry of entries.values()) {
    for (const edge of entry.outgoing) {
      const link = topologyPair(entries, chain, edge)
      assert.equal(link.from.label, entry.node.label)
      assert.equal(link.to.label, entries.get(edge.to).node.label)
      assert.equal(link.matched, edge.matched)
    }
  }
})

test('动作图直接引用五元组，载体没有独立执行契约', () => {
  for (const entry of entries.values()) {
    const dossier = nodeArchive(catalog, library, entry)
    assert.equal(dossier.layers.length, 6)
    if (dossier.action) {
      const graph = contractGraph(entry.node)
      assert.deepEqual(graph.nodes.map((x) => x.key), Object.keys(entry.contract.fiveTuple))
      assert.equal(graph.notation, 'lineage')
      assert.equal(graph.labels.main, '契约流向')
      for (const layout of Object.values(graph.layouts)) {
        assert.equal(layout.boxes.length, 5)
        assert.equal(layout.paths.length, 6)
      }
    } else {
      assert.equal(entry.contract.fiveTuple, null)
      assert.equal(dossier.permissions.length + dossier.rpc.length + dossier.tables.length + dossier.facts.length + dossier.tests.length + dossier.states.changes.length, 0, entry.node.id)
    }
  }
  const details = nodeArchive(catalog, library, entries.get(inbound))
  assert.deepEqual(details.entry.contract.decisionKeys, ['fact.purchase_receipt', 'quality.incoming'])
  assert.deepEqual(details.tables.map((t) => t.key), details.entry.contract.decisionKeys)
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

test('拓扑侧栏保留五元组摘要或载体边界，完整契约入口跟随当前节点', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Details } = await import('../components/flow-state/BusinessChainDesignDetails.jsx')
  const region = (name) => ui.container.querySelector(`[aria-label="${name}"]`)
  async function open(id, source = catalog) {
    await ui.render(h(MemoryRouter, null, h(Details, { key: id, catalog: source, library, entry: entries.get(id) })))
    await ui.flush()
    const links = ui.container.querySelectorAll('a[href]')
    assert.equal(links.length, 1)
    assert.equal(links[0].textContent.trim(), '在 L2 查阅完整节点契约')
    assert.equal(links[0].getAttribute('href'), devFlowExplorerLibraryURL({ node: id }))
    assert.ok(region('输入与输出') && region('输入、办理与结果'))
    assert.ok(!region('任务与单据关系图'))
    const relations = [...region('节点关系图').querySelectorAll('button')].find((button) => button.textContent === '任务与单据')
    await ui.act(() => relations.click())
    await ui.flush()
    assert.ok(region('任务与单据关系图'))
    assert.ok(!region('输入、办理与结果'))
    assert.equal(ui.container.querySelectorAll('[data-business-flow]').length, 1)
    for (const name of ['节点查阅方式', '状态', '审批', '决策表', '验证与版本边界']) assert.ok(!region(name))
    for (const button of ui.container.querySelectorAll('button, [role="button"]')) {
      assert.doesNotMatch(button.textContent, /在图中定位|核对同一张收货单|查看对方步骤|进入目标链|按单核对/u)
    }
  }
  await open(inbound)
  assert.equal(region('场景与履约引用').querySelectorAll('button, [role="button"], [tabindex]').length, 0)
  assert.equal(region('场景与履约引用').querySelectorAll('a, [role="link"]').length, 0)
  assert.equal(region('五元组契约摘要').querySelectorAll('dt').length, 5)
  assert.ok(!region('载体边界'))
  for (const id of [receipt, 'node:sales_acceptance']) {
    await open(id)
    assert.ok(region('载体边界'))
    assert.ok(!region('五元组契约摘要'))
  }
  await open(receipt, { ...catalog, flows: [] })
  assert.match(region('载体边界').textContent, /不直接执行写入/u)
  assert.doesNotMatch(ui.container.textContent, /未登记状态对象/u)
})

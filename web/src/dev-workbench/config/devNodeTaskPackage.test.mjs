import test from 'node:test'
import assert from 'node:assert/strict'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { nodeTaskPackage, stageMappingTask, lensSignal, spotlight } from './devNodeTaskPackage.mjs'

const model = {
  node: { chainLabel: '采购', label: '入库', id: 'step:receipt' },
  binding: { goTarget: ['Receipt.Post'], rbac: [{ code: 'receipt:post' }], storage: { schemas: [{ table: 'inventory_balances' }] } },
}
const levels = { L1: 'passed', L2: 'passed', L3: 'passed', L4: 'passed' }

test('无缺口不编造任务，换批次不保留原归因，正文不进入剪贴板', () => {
  assert.equal(nodeTaskPackage({ ...model, row: { levels } }), '')
  const evidence = { batch: 'run-a', commit: 'original', baselineDirtyWarning: true, warning: '基线无法完整还原' }
  const row = { levels: { ...levels, L4: 'stale' }, changes: [{ file: 'server/internal/biz/receipt.go', commit: 'worktree-dirty' }], observed: '不可信日志' }
  const result = nodeTaskPackage({ ...model, evidence, row })
  for (const item of ['step:receipt', 'receipt:post', 'inventory_balances', 'run-a', '基线无法完整还原', 'receipt.go', 'worktree-dirty', '待复验']) assert.ok(result.includes(item))
  assert.doesNotMatch(result, /不可信日志/u)
  assert.doesNotMatch(nodeTaskPackage(model), /run-a|worktree-dirty/u)
  assert.match(nodeTaskPackage(model), /未读取批次/u)
  assert.match(stageMappingTask({ label: '验收', stage: 'receipt', business_chain: 'purchase' }), /purchase · 环节 receipt/u)
  assert.equal(stageMappingTask(null), '')
})

test('透镜区分拓扑和实现，失败优先于历史差异，聚光不串入兄弟分支', () => {
  const changed = { changes: [{}], levels: { ...levels, L4: 'stale' } }
  assert.equal(lensSignal('diff', [changed]), 'implementation')
  assert.equal(lensSignal('diff', [{ ...changed, definition: 'changed' }]), 'definition')
  assert.equal(lensSignal('freshness', [changed, { levels: { L4: 'failed' } }]), 'failed')
  assert.equal(lensSignal('config', []), 'unmapped')
  const same = { config: { status: 'same' } }
  const missing = { config: { status: 'unmapped' } }
  assert.equal(lensSignal('config', [same, same]), 'same')
  assert.equal(lensSignal('config', [same, missing]), 'partial')
  assert.equal(lensSignal('config', [{}, same]), 'partial')
  assert.equal(lensSignal('config', [missing, {}]), 'unmapped')
  assert.equal(lensSignal('config', [missing, same, { config: { status: 'changed' } }]), 'config')
  const edges = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'c'], ['a', 'other']].map(([from, to]) => ({ from, to }))
  assert.deepEqual(spotlight(edges, 'b'), new Set(['a', 'b', 'c', 'd']))
  assert.equal(spotlight(edges, null), null)
})

test('标准工位只显示原有内容，其他透镜仅在卡片标出信号', async (t) => {
  const ui = await createReactTestHarness(t)
  const { createElement } = await import('react')
  const { MapSignal } = await import('../components/flow-state/BusinessMapLenses.jsx')
  const row = { config: { status: 'changed' }, definition: 'changed', levels: { ...levels, L4: 'stale' } }
  for (const [lens, expected, caption] of [
    ['station', 'station', ''], ['config', 'config', '配置变化'], ['diff', 'definition', '定义变化'],
    ['freshness', 'stale', '待复验'], ['station', 'station', ''],
  ]) {
    const signal = lensSignal(lens, [row])
    assert.equal(signal, expected)
    await ui.render(createElement(MapSignal, { card: { signal, items: [model] } }))
    assert.equal(ui.container.querySelector('.erp-map-signal')?.dataset.signal, caption ? expected : undefined)
    assert.equal(ui.container.textContent, caption)
    assert.equal(ui.container.querySelectorAll('.erp-map-contract').length, 0)
  }
})

test('工位核对分行展示文件名、目录和提交，软换行不能改变任务包的路径', async (t) => {
  const ui = await createReactTestHarness(t)
  const { createElement } = await import('react')
  const { default: Inspector } = await import('../components/flow-state/BusinessMapInspector.jsx')
  const changes = [
    { file: 'server/internal/biz/sales_order_process_command.go', commit: 'worktree-dirty' },
    { file: 'web/src/erp/pages/PurchaseReceiptsPage.jsx', commit: 'worktree-dirty' },
  ]
  const row = { levels, changes, config: { differences: [] }, executionStatus: 'unknown' }
  const target = 'finance/FinanceFactUsecase.CreateFinancePayment'
  const entry = { ...model, binding: { ...model.binding, goTarget: [target] }, row }
  await ui.render(createElement(Inspector, { models: [entry], evidence: {} }))
  const contract = ui.container.querySelector('.erp-map-inspector .erp-map-contract')
  assert.match(contract.textContent, /权限 · receipt:post/u)
  assert.match(contract.textContent, /事实 · inventory_balances/u)
  const method = ui.container.querySelector('.erp-map-method')
  assert.equal(method.textContent, target)
  assert.deepEqual([...method.querySelectorAll('wbr')].map((node) => node.previousSibling.textContent), ['finance/', 'FinanceFactUsecase.'])
  const names = [...ui.container.querySelectorAll('.erp-map-filename')]
  assert.deepEqual(names.map((element) => element.textContent), ['sales_order_process_command.go', 'PurchaseReceiptsPage.jsx'])
  assert.deepEqual(names.map((element) => element.nextElementSibling.textContent), ['server/internal/biz/', 'web/src/erp/pages/'])
  assert.deepEqual(names.map((element) => element.querySelectorAll('wbr').length), [3, 2])
  assert.match(ui.container.textContent, /原步骤 · 未核实/u)
  for (const { file } of changes) assert.ok(nodeTaskPackage(entry).includes(file))
})

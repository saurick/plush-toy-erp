import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createReactTestHarness } from './reactRuntime.mjs'
import { componentUsagePlugin } from '../../vite.component-usage.mjs'
import { buildFigureUsage, checkFigureBindings } from '../../src/dev-workbench/config/devFigureUsage.mjs'
import { readVisualizationEntries, filterVisualizationEntries } from '../../src/dev-workbench/config/devVisualization.mjs'
import { VISUALIZATION_DOCUMENT } from '../../src/dev-workbench/config/devWorkspaceDocumentViews.mjs'
import { statisticsQueryFromURL } from '../../src/erp/utils/businessStatistics.mjs'
import { diagramSites } from '../style-l1/diagramGeometrySources.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const entries = readVisualizationEntries(readFileSync(path.join(root, '..', VISUALIZATION_DOCUMENT), 'utf8'))

test('正式图形逐项绑定可达实现，主入口、辅助链接、文档和演示分开核对', () => {
  const plugin = componentUsagePlugin()
  plugin.configResolved({ root })
  const { code } = plugin.load(plugin.resolveId('virtual:plush-figure-usage'))
  assert(!code.includes(root))
  const inventory = JSON.parse(code.slice('export default '.length))
  const rows = buildFigureUsage(entries, inventory)
  assert.deepEqual(checkFigureBindings(entries, rows), [])
  assert.equal(rows.filter((row) => row.links.length && row.forms).length, entries.length)
  const catalog = rows.filter((row) => row.task !== '绘图位置')
  assert.deepEqual([...new Set(catalog.map((row) => row.kind))].sort(),
    ['流程图', '决策图表', '状态图', '关系图', '架构与拓扑图', '时序与进度图', '统计图表', '矩阵与对照表', '层级图'].sort())
  assert.equal(rows.find((row) => row.id === 'batch').kind, '时序与进度图')
  assert.equal(rows.find((row) => row.id === 'release').kind, '决策图表')
  assert.equal(rows.find((row) => row.id === 'decisions').status, 'workbench')
  assert(rows.filter((row) => row.task === '绘图位置').every((row) => row.kind === null))
  const invalid = rows.map((row) => row.id === 'map' ? { ...row, kind: undefined } : row)
  assert(checkFigureBindings(entries, invalid).includes('未登记图形种类：业务地图'))
  const purchase = rows.find((row) => row.id === 'purchase')
  assert.equal(purchase.links.length, 4)
  assert.equal(purchase.sources.length, 1)
  assert(purchase.sources[0].scenarios.includes('dev-diagram-geometry'))
  assert(purchase.sources[0].line > 0)
  assert(purchase.sources[0].callers.length > 0)
  for (const { file, line, scope } of purchase.sources[0].callers) {
    assert.equal(scope, 'workbench')
    assert(file.startsWith('src/') && line > 0)
    assert(filterVisualizationEntries(rows, '', file).includes(purchase))
  }
  const shared = filterVisualizationEntries(rows, '', 'BusinessChainDesigner.jsx')
  assert.deepEqual(shared.filter((r) => r.status === 'workbench').map((r) => r.id), ['map', 'purchase', 'corrections'])
  assert(shared.some((r) => r.status === 'unknown' && r.id === 'flow-state/BusinessChainDesignCanvas#svg'))
  const reports = filterVisualizationEntries(rows, '', 'useBusinessStatistics.jsx')
  assert.deepEqual(reports.map((row) => row.id), ['delivery', 'receivables', 'share'])
  assert.deepEqual(reports.map((row) => row.status), ['erp', 'erp', 'erp'])
  for (const report of reports.filter((row) => row.id !== 'share')) {
    const { pathname, searchParams } = new URL(report.links[0].to, 'https://erp.local')
    assert.equal(pathname, '/erp/dashboard')
    assert.equal(searchParams.get('summary'), 'statistics')
    assert.equal(searchParams.get('display'), 'chart')
    assert.equal(statisticsQueryFromURL(searchParams).report, report.id)
  }
  for (const [id, caller] of [['share', 'useBusinessStatistics'], ['shortage', 'ProductionMaterialShortage'], ['document-topology', 'OrderLineage'], ['delivery-change', 'DeliverySignals']]) {
    const item = rows.find((row) => row.id === id)
    assert.equal(item.status, 'erp')
    assert.equal(item.sources.length, 1)
    const { callers } = item.sources[0]
    assert(callers.some((call) => call.scope === 'erp' && call.file.endsWith(`/${caller}.jsx`)))
    assert(callers.some((call) => call.scope === 'workbench' && call.file.endsWith('/DevFigureSample.jsx')))
  }
  const share = rows.find((row) => row.id === 'share')
  assert(share.sources[0].callers.some((call) => call.scope === 'erp' && call.file.endsWith('/WorkflowExceptionBoard.jsx')))
  for (const [id, view] of [['workflow-steps', 'flow'], ['workflow-exceptions', 'exceptions']]) {
    const row = rows.find((entry) => entry.id === id)
    assert.equal(row.status, 'erp')
    assert.equal(row.links[0].to, `/erp/task-board?view=${view}`)
    assert.equal(row.sources.length, 1)
  }
  assert.deepEqual(share.links.map(({ to }) => {
    const { pathname, searchParams } = new URL(to, 'https://erp.local')
    assert.equal(pathname, '/erp/dashboard')
    assert.equal(searchParams.get('scale'), 'share')
    assert.equal(searchParams.get('display'), 'chart')
    return statisticsQueryFromURL(searchParams).report
  }), ['delivery', 'receivables'])
  assert.equal(rows.find((row) => row.id === 'shortage').links[0].to, '/erp/production/orders')
  assert.equal(catalog.filter((row) => row.status === 'demo').length, 0)
  const docs = rows.filter((row) => row.status === 'document')
  assert.equal(docs.length, 2)
  for (const { doc } of docs) {
    assert(readFileSync(path.join(root, '..', doc.path), 'utf8').includes(`id="${doc.anchor}"`))
  }
  const batch = rows.find((row) => row.id === 'batch')
  assert.equal(batch.status, 'erp')
  assert.equal(batch.links[0].to, '/erp/business-dashboard?view=production')
  assert.equal(batch.sources.length, 1)
  assert.equal(rows.filter((row) => row.status === 'outside').length, 0, 'ERP 交付进度图形均应正式纳管绑定，不留目录外使用')
  for (const id of ['batch', 'order-milestones', 'progress-list', 'production-stages']) {
    const entry = rows.find((row) => row.id === id)
    assert.equal(entry?.status, 'erp', `${id} should be bound as erp`)
    assert.ok(entry.sources.length > 0, `${id} should resolve AST source`)
    assert.match(entry.links[0].to, /^\/erp\/business-dashboard\?view=/u)
  }
  assert(checkFigureBindings(entries, [...rows, purchase]).some((message) => message.includes('重复图形标识')))
  const missing = buildFigureUsage(entries, inventory.filter((site) => site.site !== purchase.sources[0].site))
  assert(checkFigureBindings(entries, missing).includes('绘图实现缺失：采购链路图'))
  assert(checkFigureBindings(entries.slice(1), rows).includes('目录绑定失效：业务地图'))
  const wrong = rows.map((r) => r === docs[0] ? { ...r, links: docs[1].links } : r)
  assert(checkFigureBindings(entries, wrong).some((message) => message.includes('专题图错联')))
})

test('反查绘图位置区分未收录、演示、文件未引用与待核对，注释不构成调用', () => {
  const cases = []
  diagramSites('erp/New.jsx', '// <div role="progressbar" />\nconst a = <div role="progressbar" />', (row) => cases.push(row))
  assert.equal(cases.length, 1)
  assert.equal(cases[0].line, 2)
  for (const [scope, status] of [['erp', 'outside'], ['demo', 'demo'], ['unused', 'unused'], ['unknown', 'unknown']]) {
    const rows = buildFigureUsage([], [{ ...cases[0], scope, scenarios: [], callers: [] }])
    assert.equal(rows.at(-1).status, status)
    assert.deepEqual(rows.at(-1).links, [])
  }
})

test('旧索引缺少引用时仍可打开图形、搜索和恢复，生成检查拒绝缺项', async (t) => {
  const ui = await createReactTestHarness(t)
  document.fonts ??= new window.EventTarget()
  const { createElement: h } = await import('react')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: Library } = await import('../../src/dev-workbench/components/DevFigureLibrary.jsx')
  const source = {
    site: 'flow-state/BusinessChainDesigner#BusinessChainDesignCanvas',
    file: 'dev-workbench/components/flow-state/BusinessChainDesigner.jsx',
    line: 10,
    scope: 'workbench',
    scenarios: ['dev-diagram-geometry'],
  }
  const caller = { file: 'src/pages/Example.jsx', line: 5 }
  const render = async (sources, query = '') => {
    const rows = buildFigureUsage(entries, sources)
    const library = h(Library, { rows, query, onChange() {} })
    await ui.render(h(MemoryRouter, { initialEntries: ['/__dev/visualization?topic=bpmn'] }, library))
    const detail = ui.container.querySelector('.erp-figure-detail')
    assert(detail)
    assert.match(detail.textContent, /业务地图/u)
    assert.match(detail.textContent, /BusinessChainDesigner\.jsx/u)
    return detail.textContent
  }
  const incomplete = buildFigureUsage(entries, [source])
  assert(checkFigureBindings(entries, incomplete).includes('绘图引用索引不完整：业务地图'))
  assert.match(await render([source]), /引用信息不完整/u)
  const mixed = await render([{ ...source, callers: null, scenarios: null }, { ...source, callers: [caller] }], 'Example.jsx')
  assert.match(mixed, /引用信息不完整/u)
  assert.match(mixed, /验证场景信息不完整/u)
  assert.match(mixed, /Example\.jsx:5/u)
  assert.doesNotMatch(mixed, /处引入|未关联场景/u)
  assert.doesNotMatch(await render([{ ...source, callers: [] }]), /信息不完整|处引入/u)
  const recovered = await render([{ ...source, callers: [caller, caller] }], 'dev-diagram-geometry')
  assert.match(recovered, /1 处引入/u)
  assert.doesNotMatch(recovered, /信息不完整/u)
})

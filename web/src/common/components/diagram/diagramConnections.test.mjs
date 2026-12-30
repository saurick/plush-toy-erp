import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, createRef, useState } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { ERP_LIGHT_PALETTE, ERP_DARK_PALETTE } from '../../theme/erpThemePalette.mjs'
import { diagramNotations } from './diagramNotation.mjs'
import { buildBusinessFlowMermaid } from './mermaidGraph.mjs'
import {
  CONNECTIONS,
  bpmnPathTypes,
  connectionIndex,
  connectionLegendSections,
  connectionStyle,
  viewerConnectionLegend,
} from './diagramConnections.mjs'

registerMermaidTestRenderer()

const nodes = ['甲', '乙', '丙'].map((label, index) => ({
  label,
  key: String(index),
  terminal: index === 2,
}))
const edges = [
  { key: 'a', from: '0', to: '1', kind: 'condition' },
  { key: 'b', from: '1', to: '0', kind: 'return' },
  { key: 'c', from: '1', to: '2', kind: 'exception' },
]
test('数据供给、来源引用和过账后纠正共享关系色，线型和端点独立保留', () => {
  const kinds = ['supply', 'reference', 'correction']
  assert.deepEqual(kinds.map((kind) => CONNECTIONS[kind].tone), ['relation', 'relation', 'relation'])
  assert.deepEqual(kinds.map((kind) => connectionStyle(kind).strokeDasharray), ['7 3', '3 3', '9 3 2 3'])
  assert.deepEqual(kinds.map((kind) => Boolean(CONNECTIONS[kind].open)), [false, true, false])
  for (const palette of [ERP_LIGHT_PALETTE, ERP_DARK_PALETTE]) {
    assert.match(palette.relation, /^#[0-9a-f]{6}$/u)
    assert.equal(new Set([palette.relation, palette.info, palette.success, palette.warning, palette.danger, palette.textMuted]).size, 6)
  }
})

test('依赖图的连线按用途分开登记，异常与普通分支去色后仍可区分', () => {
  assert.deepEqual(
    Object.keys(CONNECTIONS).filter((key) => CONNECTIONS[key].undirected),
    ['association', 'pending']
  )
  const normal = connectionStyle('condition')
  const exception = connectionStyle('exception')
  assert.notEqual(normal.color, exception.color)
  assert.notEqual(normal.strokeDasharray, exception.strokeDasharray)
  const index = connectionIndex({ nodes, edges })
  assert.equal(index.groups.size, 3)
  assert.deepEqual(index.kinds, ['condition', 'exception', 'return'])
  assert.ok(!Object.hasOwn(index, 'unusedKinds'))
  for (const extra of [
    edges[0],
    { ...edges[0], key: 'x', from: 'missing' },
    { ...edges[0], key: 'x', kind: 'typo' },
  ]) {
    assert.throws(
      () => connectionIndex({ nodes, edges: [...edges, extra] }),
      /Invalid diagram connection/u
    )
  }
})

test('漏接图例、缺边或错误配对会在查看器入口报错，静态和打印图不要求交互', () => {
  const graph = buildBusinessFlowMermaid({ nodes, edges })
  assert.throws(() => viewerConnectionLegend({ graph: { nodes, edges } }), /全部连线/u)
  assert.throws(() => viewerConnectionLegend({ interactiveEdges: edges, connectionLegend: { nodes, edges: edges.slice(1) } }), /全部连线/u)
  assert.throws(() => viewerConnectionLegend({ graph, interactiveEdges: graph.edges.toReversed() }), /标识或顺序/u)
  assert.equal(viewerConnectionLegend({ graph: { chart: 'flowchart LR' } }), undefined)
  assert.equal(viewerConnectionLegend({ graph, printSize: true }), undefined)
})

test('自定义画布按用途校验，非连线声明不能绕过真实图源', () => {
  const renderer = () => null
  const graph = buildBusinessFlowMermaid({ nodes, edges })
  assert.throws(() => viewerConnectionLegend({ renderer }), /自定义图形/u)
  assert.throws(() => viewerConnectionLegend({ renderer, diagramKind: 'flow' }), /自定义图形/u)
  assert.throws(() => viewerConnectionLegend({ renderer, diagram: { legend: ' ' } }), /专用图例/u)
  assert.throws(() => viewerConnectionLegend({ renderer, diagram: { legend: '虚线为返回消息' } }), /结构化专用图例/u)
  assert.equal(viewerConnectionLegend({ renderer, graph: { edges: [] } }), undefined)
  assert.equal(viewerConnectionLegend({ renderer, printSize: true }), undefined)
  assert.throws(() => viewerConnectionLegend({ renderer, printSize: 'false' }), /布尔值/u)
  assert.throws(() => viewerConnectionLegend({ renderer, connectionLegend: false }), /缺少连线清单/u)
  assert.throws(() => viewerConnectionLegend({ renderer, connectionLegend: { edges: [], mode: 'hidden' } }), /选线/u)
  for (const diagramKind of ['illustration', 'mindmap', 'gallery', 'editor']) {
    assert.equal(viewerConnectionLegend({ renderer, diagramKind }), undefined)
    assert.throws(() => viewerConnectionLegend({ renderer, diagramKind, graph: { edges } }), /全部连线/u)
  }
  for (const mode of ['hidden', 'readonly']) {
    assert.throws(() => viewerConnectionLegend({ renderer, connectionLegend: { nodes, edges, mode } }), /选线/u)
  }
  for (const delta of [{ key: 'wrong' }, { from: '2' }, { to: '0' }, { connectionKind: 'unknown' }]) {
    const changed = [{ ...graph.edges[0], ...delta }, ...graph.edges.slice(1)]
    assert.throws(() => viewerConnectionLegend({ graph: { ...graph, edges: changed } }), /不一致/u)
  }
})

test('自定义渲染器只传数据但不挂载图例时拒绝显示', async (t) => {
  const harness = await createReactTestHarness(t)
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const renderer = () => h('svg')
  await assert.rejects(async () => harness.render(h(DiagramViewer, {
    renderer,
    notation: 'dependency',
    connectionLegend: { nodes, edges },
  })), /工具栏和图例画布/u)
})

function legendTools(ViewControls, props = {}) {
  return h(ViewControls, {
    label: '金额',
    readingCanvas: createRef(),
    readingViewport: createRef(),
    zoom: 1,
    fixedLayoutReason: '步骤顺序',
    onFit: () => {},
    exportAction: { onClick: () => {} },
    ...props,
  })
}

test('自绘图必须使用同一查看器的唯一图例区和开关', async (t) => {
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const { ConnectionSurface, DiagramLegendLayout } = await import('./DiagramConnections.jsx')
  const panel = () => h(ConnectionSurface, { legendItems: [{ label: '结余' }] }, h('svg'))
  const paired = /工具栏和图例画布/u
  const duplicate = /只能挂载一个/u
  for (const [name, draw, error] of [
    ['全部漏接', () => h('svg'), paired],
    ['漏接开关', panel, paired],
    ['漏接图例区', legendTools, paired],
    ['手工仿造图例区', (tools) => h('div', null, legendTools(tools), h('aside', { 'data-diagram-legend-target': true }, '结余')), paired],
    ['重复开关', (tools) => h('div', null, legendTools(tools), legendTools(tools), panel()), duplicate],
    ['重复图例区', (tools) => h('div', null, legendTools(tools), panel(), panel()), duplicate],
    ['开关改绑', (tools) => legendTools(tools, { legendId: 'other' }), /不能指定外部目标/u],
    ['指定图例区标识', () => h(DiagramLegendLayout, { legendId: 'other' }), /统一分配/u],
  ]) {
    await t.test(name, async (subtest) => {
      const harness = await createReactTestHarness(subtest)
      const renderer = ({ ViewControls }) => draw(ViewControls)
      await assert.rejects(async () => harness.render(h(DiagramViewer, { renderer, diagramKind: 'illustration' })), error)
    })
  }
})

test('同页独立画布各自显隐，子画布自行移除图例区也会被拦截', async (t) => {
  const harness = await createReactTestHarness(t)
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const { ConnectionSurface } = await import('./DiagramConnections.jsx')
  function Canvas({ ViewControls }) {
    const [mounted, setMounted] = useState(true)
    return h(
      'section',
      null,
      legendTools(ViewControls),
      mounted && h(ConnectionSurface, { legendItems: [{ label: '增加' }] }, h('svg')),
      h('button', { onClick: () => setMounted(false) }, '移除')
    )
  }
  const viewer = () => h(DiagramViewer, { renderer: Canvas, diagramKind: 'illustration' })
  await harness.render(h('div', null, viewer(), viewer()))
  const toggles = [...harness.container.querySelectorAll('[data-diagram-legend-action]')]
  const panels = [...harness.container.querySelectorAll('[data-diagram-legend-target]')]
  assert.equal(panels.length, 2)
  assert.notEqual(panels[0].id, panels[1].id)
  assert.deepEqual(toggles.map((item) => item.getAttribute('aria-controls')), panels.map((item) => item.id))
  await harness.act(() => toggles[0].click())
  assert.deepEqual(panels.map((item) => item.hidden), [true, false])
  const remove = harness.container.querySelector('section > button')
  await assert.rejects(async () => harness.act(async () => remove.click()), /工具栏和图例画布/u)
})

test('原生路径和独立标签只能接入所在画布登记的边', async (t) => {
  const { ConnectionProvider, ConnectionSurface, ConnectionPath, ConnectionTarget } = await import('./DiagramConnections.jsx')
  const plot = (child) => h(ConnectionProvider, { legend: { nodes, edges, notation: 'dependency' } }, h(ConnectionSurface, null, h('svg', null, child)))
  for (const [name, content, error] of [
    ['孤立路径', h('svg', null, h(ConnectionPath, { edge: edges[0] })), /ConnectionSurface/u],
    ['绕开画布', h(ConnectionProvider, { legend: { nodes, edges, notation: 'dependency' } }, h('svg', null, h(ConnectionTarget, { edgeKey: 'a' }))), /ConnectionSurface/u],
    ['错配的标签', plot(h(ConnectionTarget, { edgeKey: 'missing' })), /未在当前图例登记/u],
    ['错配的端点', plot(h(ConnectionPath, { edge: { ...edges[0], from: '2' } })), /端点或线型/u],
  ]) {
    await t.test(name, async (subtest) => {
      const harness = await createReactTestHarness(subtest)
      await assert.rejects(async () => harness.render(content), error)
    })
  }
})

test('自绘实例只提供图源和几何，点分离标签、按原线和取消选择共用图例状态', async (t) => {
  const harness = await createReactTestHarness(t)
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const { ConnectionPath, ConnectionSurface, ConnectionTarget } = await import('./DiagramConnections.jsx')
  const readingCanvas = createRef()
  const readingViewport = createRef()
  const renderer = ({ ViewControls }) => h(
    'section',
    { ref: readingViewport, tabIndex: -1 },
    h(ViewControls, { label: '审核', zoom: 1, readingCanvas, readingViewport, fixedLayoutReason: '固定横向', exportAction: { onClick: () => {} } }),
    h(
      ConnectionSurface,
      null,
      h(
        'svg',
        { ref: readingCanvas },
        h(ConnectionPath, { edge: edges[0], d: 'M0 0H100' }),
        h(ConnectionTarget, { edgeKey: 'a' }, h('text', null, '批准'))
      )
    )
  )
  await harness.render(h(DiagramViewer, {
    renderer,
    notation: 'dependency',
    connectionLegend: { nodes, edges: [edges[0]] },
  }))
  const find = (selector) => harness.container.querySelector(selector)
  const label = find('g[data-graph-edge="a"]')
  const path = find('path[role="button"]')
  assert.equal(label.hasAttribute('tabindex'), false)
  assert.equal(path.tabIndex, 0)
  await harness.act(() => label.querySelector('text').dispatchEvent(new harness.runtimeWindow.MouseEvent('click', { bubbles: true })))
  assert.equal(path.dataset.connectionFocus, 'lit')
  assert.equal(label.dataset.connectionFocus, 'lit')
  assert.equal(find('[data-line-kind="condition"]').dataset.related, 'true')
  await harness.act(() => path.dispatchEvent(new harness.runtimeWindow.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  assert.equal(find('[data-connection-focus]'), null)
})

test('图形查看器直接接收业务图即可选线，部分节点开放操作时仍高亮完整端点，打印不挂操作，无边图保留节点图例', async (t) => {
  const harness = await createReactTestHarness(t)
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const graph = buildBusinessFlowMermaid({
    nodes,
    edges: [{ ...edges[0], label: '通过', branch: true }, { ...edges[2], label: '驳回', warning: true }],
  })
  const render = (props) => harness.render(h(DiagramViewer, { label: '审批', graph, ...props }))
  const find = (selector) => harness.container.querySelector(selector)
  const count = (selector) => harness.container.querySelectorAll(selector).length
  await render({})
  assert.equal(count('[aria-label="画布图例"]'), 1)
  const trigger = find('[data-diagram-legend-action]')
  const legend = find('[aria-label="画布图例"]')
  assert.equal(trigger.getAttribute('aria-controls'), legend.id)
  const checkLegend = (visible) => {
    assert.equal(trigger.getAttribute('aria-label'), visible ? '隐藏图例' : '显示图例')
    assert.equal(trigger.getAttribute('aria-pressed'), String(visible))
    assert.equal(legend.hidden, !visible)
  }
  checkLegend(true)
  assert.equal(count('path[data-graph-wire][tabindex="0"]'), 2)
  assert.equal(count('.erp-connections__hit'), 2)
  assert.equal(count('[data-line-kind]'), 2)
  await render({ nodeLegend: h('span', null, '本图节点') })
  assert.equal(count('[data-diagram-legend-target]'), 1)
  assert.equal(legend.textContent.includes('本图节点'), true)
  const actions = []
  await render({ interactiveNodes: graph.nodes.slice(1), onNodeSelect: (id) => actions.push(id) })
  const source = find('[data-graph-node="0"]')
  assert.equal(source.hasAttribute('tabindex'), false)
  await harness.act(() => find('[data-line-kind="condition"]').click())
  await harness.act(() => trigger.click())
  checkLegend(false)
  assert.equal(find('.erp-connections').dataset.splitLayout, 'inactive')
  assert.equal(find('[data-graph-node="0"]') === source, true)
  assert.equal(source.dataset.connectionFocus, 'lit')
  await harness.act(() => trigger.click())
  checkLegend(true)
  assert.equal(find('[data-line-kind="condition"]').getAttribute('aria-pressed'), 'true')
  assert.equal(source.dataset.connectionFocus, 'lit')
  assert.equal(find('[data-graph-node="2"]').dataset.connectionFocus, 'muted')
  await harness.act(() => find('path[data-graph-wire="c"]').dispatchEvent(
    new harness.runtimeWindow.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
  ))
  assert.equal(find('[data-graph-node="2"]').dataset.connectionFocus, 'lit')
  assert.equal(actions.length, 0)
  await harness.act(() => find('[data-graph-node="2"]').dispatchEvent(
    new harness.runtimeWindow.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
  ))
  assert.equal(count('[data-wire-selected], [data-connection-focus]'), 0)
  assert.deepEqual(actions, [graph.nodes[2].id])
  await render({ printSize: true })
  assert.equal(count('[data-diagram-legend-action]'), 0)
  assert.equal(count('[aria-label="画布图例"], .erp-connections__hit, path[tabindex]'), 0)
  const noEdges = buildBusinessFlowMermaid({ nodes, edges: [] })
  await render({ graph: noEdges, nodeLegend: h('span', null, '节点图例') })
  const nodeTarget = find('[data-diagram-legend-target]')
  assert.equal(nodeTarget.textContent, '图例节点图例')
  assert.ok(nodeTarget.matches('.erp-connections > aside.erp-connections__legend'))
  assert.equal(find('[data-diagram-legend-action]').getAttribute('aria-controls'), nodeTarget.id)
  await harness.act(() => find('[data-diagram-legend-action]').click())
  assert.equal(nodeTarget.hidden, true)
  await render({ graph: noEdges })
  assert.equal(count('[data-diagram-legend-action]'), 1)
  assert.equal(count('[data-diagram-legend-target]'), 1)
  assert.equal(find('[data-diagram-legend-target]').hidden, true)
  await harness.act(() => find('[data-diagram-legend-action]').click())
  assert.match(find('[data-diagram-legend-target]').textContent, /独立节点/u)
  assert.equal(find('[data-diagram-legend-target]').hidden, false)
})

test('独立图例在画布分栏内随算例换项，隐藏后换图仍能从同一个按钮恢复', async (t) => {
  const harness = await createReactTestHarness(t)
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const readingCanvas = createRef()
  const readingViewport = createRef()
  const { ConnectionSurface } = await import('./DiagramConnections.jsx')
  const renderer = ({ ViewControls, legendItems }) => h(
    'div',
    { ref: readingViewport },
    h(ViewControls, {
      label: '结余',
      readingCanvas,
      readingViewport,
      zoom: 1,
      fixedLayoutReason: '固定顺序',
      onFit: () => {},
      exportAction: { onClick: () => {} },
    }),
    h(ConnectionSurface, { legendItems }, h('svg', { ref: readingCanvas }))
  )
  const show = (labels) => harness.render(h(DiagramViewer, {
    renderer, diagramKind: 'illustration', notation: 'waterfall', legendItems: labels.map((label) => ({ label })),
  }))
  await show(['增加', '减少', '结余'])
  const toggle = harness.container.querySelector('[data-diagram-legend-action]')
  const target = harness.container.querySelector('[data-diagram-legend-target]')
  assert.equal(toggle.getAttribute('aria-controls'), target.id)
  assert.equal(target.hidden, false)
  assert.ok(target.matches('.erp-connections > aside.erp-connections__legend'))
  assert.equal(target.closest('.erp-diagram-view-controls'), null)
  assert.ok(target.parentElement.querySelector('.erp-connections__plot svg'))
  assert.equal(target.textContent, '图例增加减少结余')
  await harness.act(() => toggle.click())
  await show(['增加', '结余'])
  assert.equal(target.hidden, true)
  await harness.act(() => toggle.click())
  assert.equal(target.hidden, false)
  assert.equal(target.textContent, '图例增加结余')
  assert.equal(harness.container.querySelectorAll('[data-diagram-legend-target]').length, 1)
})

test('独立图例必须声明非空且不重复的实际含义', async (t) => {
  const { DiagramViewer } = await import('./DiagramViewer.jsx')
  const { ConnectionSurface } = await import('./DiagramConnections.jsx')
  const renderer = ({ legendItems }) => h(ConnectionSurface, { legendItems }, h('svg'))
  for (const legendItems of [undefined, [], [{ label: ' ' }], [{ label: '无' }], [{ label: '增加' }, { label: '增加' }]]) {
    await t.test(JSON.stringify(legendItems) ?? '缺少图例', async (subtest) => {
      const harness = await createReactTestHarness(subtest)
      await assert.rejects(async () => harness.render(h(DiagramViewer, {
        diagramKind: 'illustration', renderer, legendItems,
      })), /有效图例/u)
    })
  }
})

async function fixture(t) {
  const harness = await createReactTestHarness(t)
  const {
    ConnectionProvider,
    ConnectionPath,
    ConnectionSurface,
    ConnectionToolbar,
  } = await import('./DiagramConnections.jsx')
  const render = (legend, surface) =>
    harness.render(
      h(
        ConnectionProvider,
        { legend },
        h(ConnectionToolbar, null, '缩放'),
        h(
          ConnectionSurface,
          surface,
          h(
            'svg',
            null,
            legend.edges.map((edge, i) =>
              h(ConnectionPath, { key: edge.key, edge, d: `M0 ${i}h40` })
            )
          )
        )
      )
    )
  const get = (selector) => harness.container.querySelector(selector)
  const click = (selector) =>
    harness.act(() =>
      get(selector).dispatchEvent(
        new harness.runtimeWindow.MouseEvent('click', { bubbles: true })
      )
    )
  return {
    act: harness.act,
    press: (selector, key, options = {}) => harness.act(() => {
      get(selector).dispatchEvent(new harness.runtimeWindow.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true, ...options,
      }))
    }),
    render,
    get,
    click,
    all: (selector) => harness.container.querySelectorAll(selector),
  }
}

test('按图种区分业务用途，同名连线不跨图种推断，缺项不生成空分类', () => {
  assert.deepEqual(connectionLegendSections([], 'bpmn'), [])
  assert.throws(() => connectionLegendSections(['unregistered'], 'lineage'), /未登记/u)
  const titles = {
    bpmn: '推进流',
    state: '状态转换',
    sequence: '消息交互',
    entities: '实体关系',
    drd: '决策依赖',
    lineage: '数据与账据流',
    dependency: '依赖关系',
    topology: '网络连接',
    association: '对象关联',
    structure: '结构关系',
    flowchart: '流程连接',
    tree: '决策分支',
    mindmap: '主题分支',
    c4Container: '系统交互',
    c4Deployment: '部署连接',
  }
  for (const notation of Object.keys(diagramNotations)) {
    if (['bars', 'waterfall', 'distribution', 'decision'].includes(notation)) {
      assert.throws(() => connectionLegendSections(['main'], notation), /图种分类/u)
      continue
    }
    assert.ok(titles[notation], notation)
    assert.deepEqual(connectionLegendSections(['main'], notation), [{ label: titles[notation], kinds: ['main'] }])
  }
  for (const notation of [undefined, 'unknown', 'toString']) {
    assert.throws(() => connectionLegendSections(['main'], notation), /图种分类/u)
  }
  assert.throws(() => connectionLegendSections(['association'], 'bpmn'), /未登记/u)
  assert.deepEqual(connectionLegendSections(['main', 'correction'], 'state'), [
    { label: '状态转换', kinds: ['main', 'correction'] },
  ])
  const sections = connectionLegendSections(['main', 'reference', 'supply', 'correction'], 'dependency')
  assert.deepEqual(sections.find(({ label }) => label === '数据与账据流').kinds, ['supply', 'correction'])
  assert.equal(sections.some(({ label }) => label === '推进流'), false)
})

test('画布按当前连线分组，换图清除分类和高亮，普通关联不充当账据', async (t) => {
  const { render, get, all, click } = await fixture(t)
  const titles = () => Array.from(all('.erp-connections__keys > strong'), (item) => item.textContent)
  const progress = {
    notation: 'bpmn',
    nodes: nodes.map((node, i) => ({ ...node, kind: i === 2 ? 'object' : 'user' })),
    edges: [{ ...edges[0], kind: 'main' }, { ...edges[2], kind: 'dataAssociation' }],
  }
  await render(progress)
  assert.deepEqual(titles(), ['推进流', 'BPMN 关联'])
  assert.equal(get('[aria-label="推进流"] [data-line-kind]').dataset.lineKind, 'main')
  await click('[data-line-kind="main"]')
  await render({ nodes, notation: 'lineage', edges: ['supply', 'reference', 'correction'].map((kind, i) => ({ ...edges[i], kind })) })
  assert.deepEqual(titles(), ['数据与账据流'])
  assert.equal(all('[aria-label="数据与账据流"] [data-line-kind]').length, 3)
  assert.equal(all('[data-line-kind][aria-pressed="true"]').length, 0)
  await render({ nodes, notation: 'sequence', edges: [{ ...edges[0], kind: 'reference' }] })
  assert.deepEqual(titles(), ['消息交互'])
  await render({ ...progress, edges: [] })
  assert.equal(all('.erp-connections__keys').length, 0)
})

test('图例按原图和阅读下限分栏，临界宽度切换保留高亮', async (t) => {
  const { render, act, get, click } = await fixture(t)
  const original = globalThis.ResizeObserver
  let observe
  globalThis.ResizeObserver = class {
    constructor(callback) { observe = callback }

    observe() {}

    disconnect() {}
  }
  t.after(() => { globalThis.ResizeObserver = original })
  const resize = (width) => act(() => observe([{ contentRect: { width } }]))
  const layout = () => get('.erp-connections').dataset.splitLayout
  const legend = { scope: 'reading', notation: 'dependency', nodes, edges }
  const checkBoundary = async (options, plot, model = legend) => {
    await render(model, options)
    await resize(plot + 12 + 184)
    assert.equal(layout(), 'stack')
    assert.equal(get('[role="slider"]'), null)
    await resize(plot + 12 + 185)
    assert.equal(layout(), 'right')
    assert.equal(get('[role="slider"]').getAttribute('aria-valuemax'), '185')
  }
  await checkBoundary({}, 640)
  await click('[data-line-kind="condition"]')
  await checkBoundary({ intrinsicWidth: 359.67 }, 392)
  await resize(608)
  assert.equal(get('[role="slider"]').getAttribute('aria-valuenow'), '204')
  await resize(636)
  assert.equal(get('[role="slider"]').getAttribute('aria-valuenow'), '232')
  await render(legend, { intrinsicWidth: 1000 })
  assert.equal(layout(), 'stack')
  await checkBoundary({ intrinsicWidth: 1000 }, 640)
  await checkBoundary({ intrinsicWidth: 1000, preserveNaturalWidth: true }, 1032)
  await checkBoundary({ intrinsicWidth: 360, preserveNaturalWidth: true }, 392)
  await checkBoundary({ intrinsicWidth: 0 }, 640)
  await checkBoundary({ intrinsicWidth: NaN }, 640)
  await checkBoundary({ intrinsicWidth: 360 }, 520, { ...legend, minPlotWidth: 520 })
  await resize(960)
  assert.equal(layout(), 'right')
  assert.equal(get('[data-line-kind="condition"]').getAttribute('aria-pressed'), 'true')
})

test('同一条顺序流支持按路径和符号预览与多选，换分支清掉旧选择', async (t) => {
  const { render, get, all, click, press } = await fixture(t)
  const legend = {
    notation: 'bpmn',
    nodes: nodes.map((node) => ({ ...node, kind: 'user' })),
    edges: edges.slice(0, 2).map((edge, i) => ({ ...edge, kind: 'main', tone: i ? 'idle' : 'exception' })),
    pathTypes: bpmnPathTypes,
    symbolTypes: { user: { name: '用户任务', sample: h('svg') } },
  }
  const rejected = '[data-path-meaning="exception"]'
  const main = '[data-line-kind="main"]'
  const user = '[data-symbol-kind="user"]'
  await render(legend)
  assert.equal(get('.erp-connections__other'), null)
  assert.equal(get(main).textContent, '顺序流 2')
  assert.equal(get(rejected).textContent, '异常分支 1')
  assert.equal(get('[role="status"]').textContent, '点选高亮 · 可多选')
  assert.equal(get(user).textContent, '用户任务 3')
  await click(rejected)
  assert.equal(get('[role="status"]').textContent, '已选 1 条')
  await click(main)
  assert.equal(get('[role="status"]').textContent, '已选 2 条')
  await click(user)
  assert.equal(get('[role="status"]').textContent, '已选 2 条 · 3 个节点')
  await press(rejected, 'ArrowRight')
  assert.equal(get('[role="status"]').textContent, '单条高亮')
  await press(rejected, 'Escape')
  assert.equal(get(user).getAttribute('aria-pressed'), 'true')
  await render({ ...legend, edges: legend.edges.map((edge) => ({ ...edge, tone: 'idle' })) })
  assert.equal(get(rejected), null)
  assert.equal(all('[aria-pressed="true"], [data-connection-focus]').length, 0)
  assert.throws(() => connectionIndex({ ...legend, pathTypes: {} }), /路径含义/u)
  assert.throws(() => connectionIndex({ ...legend, symbolTypes: {} }), /节点符号/u)
})

test('画布图例只列已登记的线型，不显示无关示例', async (t) => {
  const { render, get, all } = await fixture(t)
  const legend = {
    scope: 'line-only',
    notation: 'dependency',
    nodes: [{ ...nodes[0], kind: 'initial' }, { ...nodes[1], kind: 'terminal' }, nodes[2]],
    edges,
  }
  for (const mode of ['readonly', 'interactive']) {
    await render({ ...legend, mode })
    assert.deepEqual(
      Array.from(all('[data-line-kind]'), (item) => item.dataset.lineKind),
      ['condition', 'exception', 'return']
    )
    assert.equal(get('.erp-connections__other'), null)
    assert.equal(get('.erp-connections__example'), null)
  }
  await render({
    ...legend,
    edges: Object.keys(CONNECTIONS).map((kind) => ({ ...edges[0], key: kind, kind })),
  })
  assert.equal(all('[data-line-kind]').length, Object.keys(CONNECTIONS).length)
  assert.equal(get('.erp-connections__other'), null)
})

test('就地多选、单线、恢复与换源互不污染', async (t) => {
  const { render, get, click, all } = await fixture(t)
  await render({ scope: 'test', notation: 'dependency', nodes, edges })
  const lit = () =>
    all('path[data-connection-kind][data-connection-focus="lit"]').length
  await click('[data-line-kind="condition"]')
  await click('[data-line-kind="return"]')
  assert.equal(lit(), 2)
  assert.equal(get('.erp-connections__other'), null)
  assert.equal(get('.erp-connections__detail'), null)
  await click('path[data-connection-kind="exception"]')
  assert.equal(lit(), 1)
  assert.equal(
    get('[data-line-kind="exception"]').getAttribute('aria-pressed'),
    'false'
  )
  assert.equal(get('[data-line-kind="exception"]').dataset.related, 'true')
  await click('.erp-connections__detail > button')
  assert.equal(lit(), 2)
  const panel = get('aside')
  panel.focus()
  assert.equal(panel.ownerDocument.activeElement === panel, true)
  assert.equal(lit(), 2)
  await render({ scope: 'next', notation: 'dependency', nodes, edges: edges.slice(0, 1) })
  assert.equal(lit(), 0)
  assert.equal(get('[data-line-kind="return"]'), null)
  assert.equal(all('[data-line-kind]').length, 1)
  assert.equal(get('.erp-connections__detail'), null)
})

test('外部选中、切换和恢复转换同步图例单线，不丢失原有多选', async (t) => {
  const { render, get, click, all } = await fixture(t)
  const legend = { scope: 'transitions', notation: 'dependency', nodes, edges }
  const lit = () => Array.from(all('path[data-connection-kind][data-connection-focus="lit"]'), (path) => path.dataset.graphEdge)
  await render(legend)
  await click('[data-line-kind="condition"]')
  await click('[data-line-kind="return"]')
  const chosen = lit()
  assert.equal(chosen.length, 2)
  await render(legend, { selectedEdgeKey: 'a' })
  assert.deepEqual(lit(), ['a'])
  await render(legend, { selectedEdgeKey: 'b' })
  assert.deepEqual(lit(), ['b'])
  await render(legend)
  assert.deepEqual(lit(), chosen)
  assert.equal(get('.erp-connections__detail'), null)
})

test('方向键在图例内按线型循环，在画布按登记顺序选线，Esc 恢复原多选', async (t) => {
  const { render, get, click, press, all, act } = await fixture(t)
  const legend = { scope: 'keys', notation: 'dependency', nodes, edges: [...edges, { ...edges[0], key: 'd', label: '再次核对' }] }
  const group = '[data-line-kind="condition"]'
  const wire = (key) => `path[data-connection-kind][data-graph-edge="${key}"]`
  const lit = () => Array.from(all('path[data-connection-kind][data-connection-focus="lit"]'), (p) => p.dataset.graphEdge)
  await render(legend)
  await click(group)
  await click('[data-line-kind="return"]')
  assert.equal(get('.erp-connections__detail'), null)
  await press(group, 'ArrowRight', { altKey: true })
  assert.deepEqual(lit(), ['a', 'b', 'd'])
  await press(group, 'ArrowLeft')
  assert.deepEqual(lit(), ['d'])
  assert.match(get('.erp-connections__detail').textContent, /再次核对/u)
  assert.equal(get('.erp-connections__example'), null)
  await press(group, 'ArrowRight')
  assert.deepEqual(lit(), ['a'])
  await press(wire('a'), 'ArrowRight')
  assert.deepEqual(lit(), ['b'])
  await press(wire('b'), 'Escape')
  assert.deepEqual(lit(), ['a', 'b', 'd'])
  await act(() => get('aside').focus())
  await press(wire('a'), 'ArrowLeft')
  assert.deepEqual(lit(), ['d'])
  assert.equal(get('[data-line-kind="condition"]').dataset.related, 'true')
  await render({ ...legend, mode: 'readonly' })
  await press(group, 'ArrowRight')
  assert.deepEqual(lit(), [])
})

test('双向、单向依赖和无向层级端点按声明绘制，只读与隐藏模式不产生高亮', async (t) => {
  const { render, get, click, all } = await fixture(t)
  const demo = {
    scope: 'directions',
    notation: 'dependency',
    nodes,
    edges: [
      { ...edges[0], kind: 'main', bidirectional: true },
      { ...edges[1], kind: 'reference', label: '依赖' },
      { ...edges[2], kind: 'association', label: '层级归属' },
    ],
  }
  await render({ ...demo, mode: 'readonly' })
  const path = (kind) => get(`path[data-connection-kind="${kind}"]`)
  assert.ok(
    path('main').hasAttribute('marker-start') &&
      path('main').hasAttribute('marker-end')
  )
  assert.ok(
    !path('reference').hasAttribute('marker-start') &&
      path('reference').hasAttribute('marker-end')
  )
  assert.ok(
    !path('association').hasAttribute('marker-start') &&
      !path('association').hasAttribute('marker-end')
  )
  await click('[data-line-kind="reference"]')
  assert.equal(all('[data-connection-focus]').length, 0)
  assert.match(get('.erp-connections__detail').textContent, /来源引用/u)
  await render({ ...demo, mode: 'hidden' })
  assert.equal(get('.erp-connections__toolbar'), null)
  assert.equal(get('.erp-connections__legend'), null)
  assert.equal(get('.app-split-layout'), null)
  await render({ ...demo, edges: [] })
  assert.equal(get('.app-split-layout'), null)
  assert.equal(get('.erp-connections__toolbar'), null)
})

test('连线图的刷新边界只导出组件，方向键选择仍能从任一端开始并循环', async (t) => {
  await createReactTestHarness(t)
  const components = await import('./DiagramConnections.jsx')
  const { nextDiagramWire } = await import('./diagramConnections.mjs')
  for (const [key, value] of Object.entries(components)) {
    assert.match(key, /^[A-Z]/u)
    assert.equal(typeof value, 'function')
  }
  assert.equal(nextDiagramWire([], undefined, 1), null)
  assert.equal(nextDiagramWire(['a', 'b'], undefined, -1), 'b')
  assert.equal(nextDiagramWire(['a', 'b'], undefined, 1), 'a')
  assert.equal(nextDiagramWire(['a', 'b'], 'b', 1), 'a')
})

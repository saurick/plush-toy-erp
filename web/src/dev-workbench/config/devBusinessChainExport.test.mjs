import test from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { CONNECTIONS } from '../../common/components/diagram/diagramConnections.mjs'
import { ERP_LIGHT_PALETTE } from '../../common/theme/erpThemePalette.mjs'
import { businessChainPngSize, renderBusinessChainExport } from './devBusinessChainExport.mjs'

const node = (id, x, y, domain = 'sales') => ({
  id,
x,
y,
width: 176,
height: 88,
type: 'document',
domain,
icons: [],
  texts: [{ x: x + 12, y: y + 25, size: 14, width: 125, text: '订单 <规格> & 数量', weight: '600' }],
})
const nodes = [node('a', -520, -100), node('b', 920, 1600, 'purchase')]
const snapshot = {
  nodes,
lanes: [],
  edges: [{ from: 'a', to: 'b', kind: 'pending', d: 'M -344 -56 H -300 V 1900 H 880 V 1644 H 920', title: '订单 → 采购', texts: [] }],
  bounds: [...nodes, { x: -344, y: -56, width: 1264, height: 1956 }],
}
const options = { title: '销售 & 采购 <讨论>', context: '局部 · 全部已载入节点', exportedAt: '2026/11/17 10:00:00' }
const measure = (text, size) => [...text].length * size
const parse = (svg) => new Window().document.createRange().createContextualFragment(svg)

test('导出泳道保留画布采集的领域底色和边框', () => {
  const lane = { x: -540, y: -130, width: 1700, height: 300, domain: 'sales', fill: 'rgb(233, 243, 249)', border: 'rgb(173, 208, 230)', texts: [] }
  const input = { ...snapshot, lanes: [lane], bounds: [...snapshot.bounds, lane] }
  const doc = parse(renderBusinessChainExport(input, options, measure).svg)
  const rects = [...doc.querySelectorAll('[data-export-lane="sales"] rect')]
  assert.equal(rects.length, 1)
  assert.equal(rects[0].getAttribute('fill'), lane.fill)
  assert.equal(rects[0].getAttribute('stroke'), lane.border)
})

test('完整图含负坐标、屏幕外节点与绕行线，导出不改变原排布', () => {
  const before = structuredClone(snapshot)
  const result = renderBusinessChainExport(snapshot, options, measure)
  const doc = parse(result.svg)
  assert.equal(doc.querySelectorAll('[data-export-node]').length, 2)
  assert.equal(doc.querySelector('[data-export-node="a"] rect').getAttribute('x'), '-520')
  assert.equal(doc.querySelector('[data-export-node="b"] rect').getAttribute('y'), '1600')
  assert.equal(doc.querySelector('[data-export-edge] path').getAttribute('d'), snapshot.edges[0].d)
  assert(result.width >= 1096 - (-520) + 56)
  assert(result.height > 1900 - (-100) + 56)
  assert.deepEqual(snapshot, before)
})

test('默认图例仅说明图中类型，静态输出安全保留中文和完整文本', () => {
  const result = renderBusinessChainExport(snapshot, options, measure)
  const doc = parse(result.svg)
  const text = doc.textContent
  assert(text.includes('销售 & 采购 <讨论>'))
  assert(text.includes('订单 <规格> & 数量'))
  assert(text.includes('图例'))
  assert(text.includes('操作说明（在流程探索页面使用）'))
  assert(text.includes('待核对关系'))
  assert(!text.includes('异常分支'))
  assert(!text.includes('品质'))
  assert.equal(doc.querySelectorAll('foreignObject, script, image, a').length, 0)
  assert.equal(doc.querySelector('[data-export-edge] path').hasAttribute('marker-end'), false)
})

test('图例和操作说明可独立关闭，图内容及坐标不变', () => {
  for (const [includeLegend, includeOperations] of [[false, true], [true, false], [false, false]]) {
    const doc = parse(renderBusinessChainExport(snapshot, { ...options, includeLegend, includeOperations }, measure).svg)
    assert.equal(doc.textContent.includes('图例'), includeLegend)
    assert.equal(doc.textContent.includes('操作说明（在流程探索页面使用）'), includeOperations)
    assert.equal(doc.querySelectorAll('[data-export-node]').length, 2)
    assert.equal(doc.querySelector('[data-export-node="a"] rect').getAttribute('x'), '-520')
  }
})

test('系统节点与图例使用四角浅切，异常系统节点沿切角保留虚线', () => {
  const system = { ...node('system', 0, 0, 'purchase'), type: 'system' }
  const exception = { ...node('rejected', 240, 0, 'purchase'), type: 'system', exception: true }
  const input = { ...snapshot, nodes: [system, exception], edges: [], bounds: [system, exception] }
  const doc = parse(renderBusinessChainExport(input, options, measure).svg)
  const shape = doc.querySelector('[data-export-node="system"] > path')
  const rejection = doc.querySelector('[data-export-node="rejected"] > path')
  const legend = doc.querySelector('[data-export-legend-outline="shallow-cut"] > path')
  const corners = (path) => path.match(/ L /gu).length + Number(path.endsWith(' Z'))
  assert.equal(shape.getAttribute('d'), 'M 12.5 1.5 H 163.5 L 174.5 12.5 V 75.5 L 163.5 86.5 H 12.5 L 1.5 75.5 V 12.5 Z')
  assert.equal(shape.hasAttribute('stroke-dasharray'), false)
  assert.equal(corners(rejection.getAttribute('d')), 4)
  assert.equal(rejection.getAttribute('stroke-dasharray'), '9 6')
  assert.equal(corners(legend.getAttribute('d')), 4)
  assert.equal(doc.querySelectorAll('[data-export-node] > rect').length, 0)
})

test('链路图导出按节点类型分开图标，保留四种外框和当前范围', () => {
  const examples = ['task', 'document', 'business_action', 'record', 'system'].map((type, index) => ({ ...node(type, index * 230, 0), type }))
  const input = { ...snapshot, nodes: examples, edges: [], bounds: examples }
  const doc = parse(renderBusinessChainExport(input, options, measure).svg)
  const samples = [...doc.querySelectorAll('[data-export-legend-outline]')]
  assert.deepEqual(samples.map((sample) => sample.getAttribute('data-export-legend-outline')), ['rectangular', 'rectangular', 'rounded', 'double', 'shallow-cut'])
  assert.deepEqual(samples.map((sample) => sample.nextElementSibling.textContent), [
    '直角 · 协同任务',
    '直角 · 业务单据',
    '圆角 · 业务动作',
    '双边框 · 业务记录',
    '四角浅切 · 系统处理',
  ])
  assert.equal(samples[0].querySelector('rect').getAttribute('rx'), '1')
  assert.equal(samples[1].querySelector('rect').getAttribute('rx'), '1')
  assert.equal(samples[2].querySelector('rect').getAttribute('rx'), '5.25')
  assert.equal(samples[3].querySelectorAll('rect').length, 2)
  assert.equal(samples[3].querySelectorAll('circle').length, 0)
  assert.equal(samples[4].querySelectorAll(':scope > path').length, 1)
  assert.deepEqual(samples.map((sample) => sample.querySelector('svg')?.getAttribute('data-notation-mark')),
    ['user', 'object', 'activity', undefined, 'service'])
})

test('终点结果用胶囊，终止记录同时保留异常虚框和记录内框', () => {
  const nodes = [
    { ...node('result', 0, 0), type: 'result' },
    { ...node('end', 240, 0), type: 'result', terminal: true },
    { ...node('scrap', 480, 0), type: 'record', terminal: true, exception: true },
  ]
  const doc = parse(renderBusinessChainExport({ ...snapshot, nodes, edges: [], bounds: nodes }, options, measure).svg)
  assert.equal(doc.querySelector('[data-export-node="result"] > rect').getAttribute('rx'), '4')
  assert.equal(doc.querySelector('[data-export-node="end"] > rect').getAttribute('rx'), '44')
  const frames = [...doc.querySelectorAll('[data-export-node="scrap"] > rect')]
  assert.equal(frames.length, 2)
  assert.equal(frames[0].getAttribute('stroke-dasharray'), '9 6')
  assert.equal(frames[1].hasAttribute('stroke-dasharray'), false)
  assert(doc.querySelector('[data-export-legend-outline="capsule"]'))
  assert(doc.textContent.includes('业务记录 · 本次流程结束'))
  assert.doesNotMatch(doc.textContent, /附加标记|连线条件|同号圆标/u)
  const legend = doc.querySelector('[data-export-legend-outline="double"]')
  const inner = legend.querySelectorAll('rect')[1]
  const circles = [...legend.querySelectorAll('circle')]
  assert.equal(circles.length, 2)
  const attr = (element, key) => Number(element.getAttribute(key))
  for (const circle of circles) {
    assert.equal(attr(circle, 'cx'), attr(inner, 'x') + attr(inner, 'width') / 2)
    assert.equal(attr(circle, 'cy'), attr(inner, 'y') + attr(inner, 'height') / 2)
  }
  const [ring, dot] = circles
  assert.equal(ring.getAttribute('fill'), 'none')
  assert.equal(dot.getAttribute('fill'), ring.getAttribute('stroke'))
  assert(attr(dot, 'r') < attr(ring, 'r') - attr(ring, 'stroke-width') / 2)
  assert(2 * attr(ring, 'r') + attr(ring, 'stroke-width') < attr(inner, 'height') - 1)
  assert(!doc.textContent.includes('出口条件'))
})

test('PNG 固定 2 倍采样，尺寸或像素预算超限时明确拒绝而非缩小', () => {
  assert.deepEqual(businessChainPngSize({ width: 2000, height: 3000 }), { width: 4000, height: 6000 })
  for (const size of [{ width: 8193, height: 100 }, { width: 100, height: 8193 }, { width: 3000, height: 3000 }]) {
    assert.throws(() => businessChainPngSize(size), /导出 SVG/u)
  }
  const large = { ...snapshot, bounds: [...snapshot.bounds, { x: 0, y: 40000, width: 100, height: 88 }] }
  assert(renderBusinessChainExport(large, options, measure).height > 40000, 'SVG 不受位图尺寸预算影响')
})

test('链路依赖和来源导出时沿用画布的端点、方向和图例', () => {
  const edges = Object.keys(CONNECTIONS).map((kind) => ({ ...snapshot.edges[0], kind, continuation: 'A', ports: [{ x: 0, y: 0, width: 22, height: 22 }] }))
  const doc = parse(renderBusinessChainExport({ ...snapshot, edges }, options, measure).svg)
  assert.equal(doc.querySelectorAll('[data-export-legend-edge]').length, edges.length)
  assert.doesNotMatch(doc.textContent, /同号圆标|连线条件|点选任一端/u)
  assert.equal(doc.querySelector('[data-export-edge="main"] text').textContent, 'A')
  for (const [kind, type] of Object.entries(CONNECTIONS)) {
    const edge = doc.querySelector(`[data-export-edge="${kind}"] path`)
    const sample = doc.querySelector(`[data-export-legend-edge="${kind}"]`)
    assert.equal(sample.nextElementSibling.textContent, type.name)
    for (const path of [edge, sample]) {
      assert.equal(path.getAttribute('stroke'), ERP_LIGHT_PALETTE[type.tone])
      assert.equal(path.getAttribute('stroke-dasharray'), type.dash || 'none')
      assert.equal(path.getAttribute('marker-end'), type.undirected ? null : `url(#export-arrow-${kind})`)
    }
    const arrow = doc.querySelector(`#export-arrow-${kind} path`)
    if (type.undirected) assert.equal(arrow, null)
    else assert.equal(arrow.getAttribute('fill'), type.open ? 'none' : ERP_LIGHT_PALETTE[type.tone])
  }
})

test('标准标记共用画布与导出路径，普通结果、接入条件和记录不冒充结束或决策', async () => {
  const { chainMark, notationMarks } = await import('./devChainSymbols.mjs')
  assert.equal(chainMark('result', false), undefined)
  assert.equal(chainMark('rule', false), undefined)
  assert.equal(chainMark('record', true), undefined)
  const types = ['task', 'document', 'master', 'business_action', 'group', 'system', 'result']
  const examples = types.map((type, i) => ({
    ...node(type, i * 205, 0),
    type,
    terminal: type === 'result',
    icons: [{ x: i * 205, y: 5, width: 16, height: 16, viewBox: '0 0 20 20', mark: chainMark(type, true) }],
  }))
  const doc = parse(renderBusinessChainExport({ ...snapshot, nodes: examples, edges: [], bounds: examples }, options, measure).svg)
  for (const kind of ['user', 'object', 'store', 'activity', 'group', 'service', 'end']) {
    const marks = [...doc.querySelectorAll(`svg[data-notation-mark="${kind}"]`)]
    assert.equal(marks.length, 2, kind)
    for (const mark of marks) {
      assert.equal(mark.getAttribute('stroke-dasharray'), notationMarks[kind].dash || 'none')
      assert.equal(mark.getAttribute('stroke-width'), String(notationMarks[kind].width ?? 1.5))
      assert.equal(mark.querySelector('path').getAttribute('d'), notationMarks[kind].d)
    }
  }
})

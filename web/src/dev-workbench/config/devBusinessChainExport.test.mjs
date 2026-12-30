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
  notation: 'dependency',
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
  assert.match(doc.querySelector('[data-export-node="a"] path').getAttribute('d'), /^M -518.5 -98.5 H/u)
  assert.match(doc.querySelector('[data-export-node="b"] path').getAttribute('d'), /^M 921.5 1601.5 H/u)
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
  assert(text.includes('放大后在图内滚动查看'))
  assert.doesNotMatch(text, /平移|拖动/u)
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
    assert.match(doc.querySelector('[data-export-node="a"] path').getAttribute('d'), /^M -518.5 -98.5 H/u)
  }
})

test('活动用圆角实框，数据对象有折角，数据存储使用柱形，只有明确结束的结果使用结束事件', () => {
  const examples = ['task', 'document', 'business_action', 'record', 'system', 'result', 'master'].map((type, i) =>
    ({ ...node(type, i * 220, 0), type }))
  examples.push({ ...node('scrap', 0, 140), type: 'record', terminal: true, exception: true },
    { ...node('end', 220, 140), type: 'result', terminal: true },
    { ...node('reject', 440, 140), type: 'system', exception: true })
  const doc = parse(renderBusinessChainExport({ ...snapshot, nodes: examples, edges: [], bounds: examples }, options, measure).svg)
  const frame = (id) => doc.querySelector(`[data-export-node="${id}"]`)
  for (const id of ['task', 'business_action', 'system', 'reject']) {
    const rect = frame(id).querySelector('rect')
    assert.equal(rect.getAttribute('rx'), '22')
    assert.equal(rect.getAttribute('ry'), '22')
    assert.equal(rect.hasAttribute('stroke-dasharray'), false)
  }
  assert.equal(frame('reject').querySelector('rect').getAttribute('stroke'), ERP_LIGHT_PALETTE.danger)
  assert.equal(frame('scrap').querySelector('path').getAttribute('stroke'), ERP_LIGHT_PALETTE.danger)
  for (const id of ['task', 'document', 'master']) {
    const outline = frame(id).querySelector('rect, path')
    assert.equal(outline.getAttribute('stroke'), ERP_LIGHT_PALETTE.fieldBorder)
    assert.equal(outline.getAttribute('fill'), ERP_LIGHT_PALETTE.surface)
  }
  for (const id of ['document', 'record', 'result', 'scrap']) {
    assert.match(frame(id).querySelector('path').getAttribute('d'), / L .* Z M .* V .* H /u)
    assert.equal(frame(id).querySelectorAll('rect').length, 0)
  }
  assert.equal(frame('master').querySelector('path').getAttribute('d').match(/ A /gu).length, 5)
  assert.equal(frame('end').querySelectorAll('rect').length, 0)
  const samples = [...doc.querySelectorAll('[data-export-legend-outline]')]
  assert.deepEqual(samples.map((sample) => sample.getAttribute('data-export-legend-outline')), [
    'rounded', 'rounded', 'rounded', 'object', 'object', 'object', 'object', 'store', 'end',
  ])
  assert.deepEqual(samples.map((sample) => sample.querySelector('svg').getAttribute('data-notation-mark')), [
    'user', 'user', 'service', 'object', 'object', 'object', 'object', 'store', 'end',
  ])
  assert(doc.textContent.includes('数据对象 · 业务记录 · 本次流程结束'))
  assert(doc.textContent.includes('结束事件 · 业务结果 · 本次流程结束'))
  assert(!doc.textContent.includes('出口条件'))
})

test('导出分开表达路径含义和连线，条件顺序流实线、关联点线，节点引用不充当顺序流', () => {
  const edges = [
    { ...snapshot.edges[0], kind: 'main', pathKind: 'condition', flowOrigin: 'conditional' },
    { ...snapshot.edges[0], kind: 'main', pathKind: 'exception', flowOrigin: 'conditional' },
    { ...snapshot.edges[0], kind: 'dataAssociation', pathKind: 'correction' },
  ]
  const doc = parse(renderBusinessChainExport({ ...snapshot, edges, notation: 'bpmn' }, options, measure).svg)
  const labels = (root) => [...root.querySelectorAll('text')].map((item) => item.textContent)
    .filter((text) => ['推进流', '数据与账据流'].includes(text))
  assert.deepEqual(labels(doc), ['推进流', '数据与账据流'])
  for (const [subset, expected] of [
    [edges.slice(0, 2), ['推进流']],
    [edges.slice(2), ['数据与账据流']],
    [[{ ...edges[2], pathKind: undefined }], []],
  ]) {
    const sample = { ...snapshot, edges: subset, notation: 'bpmn' }
    assert.deepEqual(labels(parse(renderBusinessChainExport(sample, options, measure).svg)), expected)
    assert.deepEqual(labels(parse(renderBusinessChainExport(sample, { ...options, includeLegend: false }, measure).svg)), [])
  }
  const sampleBranch = doc.querySelector('[data-export-meaning-key="condition"] path')
  assert.equal(sampleBranch.getAttribute('marker-start'), 'url(#export-conditional)')
  assert.equal(sampleBranch.getAttribute('marker-end'), 'url(#export-arrow-main-condition)')
  const correction = doc.querySelector('[data-export-meaning-key="correction"] path')
  assert.equal(correction.getAttribute('stroke-dasharray'), '1 4')
  assert.equal(correction.getAttribute('marker-end'), 'url(#export-arrow-dataAssociation-correction)')
  assert.equal(doc.querySelectorAll('[data-export-meaning-key] rect').length, 0)
  const conditional = doc.querySelector('[data-export-meaning="condition"] path')
  assert.equal(conditional.getAttribute('marker-start'), 'url(#export-conditional)')
  assert.equal(conditional.getAttribute('stroke-dasharray'), 'none')
  assert.equal(doc.querySelectorAll('[data-export-meaning-key="condition"]').length, 1)
  assert(doc.textContent.includes('条件分支'))
  const branch = doc.querySelector('[data-export-meaning="exception"] path')
  assert.equal(branch.getAttribute('marker-start'), 'url(#export-conditional)')
  assert.equal(branch.getAttribute('stroke-dasharray'), 'none')
  assert.equal(branch.getAttribute('stroke'), ERP_LIGHT_PALETTE.danger)
  assert.equal(doc.querySelector('#export-arrow-main-exception path').getAttribute('fill'), ERP_LIGHT_PALETTE.danger)
  const link = doc.querySelector('[data-export-meaning="correction"] path')
  assert.equal(link.getAttribute('stroke-dasharray'), '1 4')
  assert.equal(link.getAttribute('marker-start'), null)
  const marker = doc.querySelector('#export-arrow-dataAssociation-correction path')
  assert.equal(marker.getAttribute('fill'), 'none')
  assert.equal(marker.getAttribute('stroke'), ERP_LIGHT_PALETTE.relation)
  for (const label of ['顺序流', '数据关联', '异常分支', '过账后纠正']) assert(doc.textContent.includes(label))
})

test('同一含义只合并相同线样，条件、普通顺序、关联分别展示', () => {
  const edges = [
    { kind: 'main', flowOrigin: 'conditional' }, { kind: 'main' },
    { kind: 'directedAssociation' }, { kind: 'dataAssociation' },
  ].map((edge) => ({ ...snapshot.edges[0], ...edge, pathKind: 'exception' }))
  const doc = parse(renderBusinessChainExport({ ...snapshot, edges, notation: 'bpmn' }, options, measure).svg)
  const samples = doc.querySelectorAll('[data-export-meaning-key="exception"] path')
  assert.equal(samples.length, 3)
  assert.equal([...samples].filter((path) => path.hasAttribute('marker-start')).length, 1)
  assert.equal([...samples].filter((path) => path.getAttribute('stroke-dasharray') === '1 4').length, 1)
  assert.equal(doc.querySelectorAll('[data-export-meaning="exception"]').length, 4)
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
  assert.equal(chainMark('result', false), 'object')
  assert.equal(chainMark('rule', false), 'annotation')
  assert.throws(() => chainMark('unregistered'), /记法/u)
  assert.equal(chainMark('record', true), 'object')
  const types = ['task', 'document', 'master', 'business_action', 'group', 'system', 'result', 'rule']
  const examples = types.map((type, i) => ({
    ...node(type, i * 205, 0),
    type,
    terminal: type === 'result',
    exception: type === 'result',
    icons: [{ x: i * 205, y: 5, width: 16, height: 16, viewBox: '0 0 20 20', mark: chainMark(type, true) }],
  }))
  const doc = parse(renderBusinessChainExport({ ...snapshot, nodes: examples, edges: [], bounds: examples }, options, measure).svg)
  assert.equal(doc.querySelector('[data-export-node="result"] [data-notation-mark="end"]').getAttribute('stroke'), ERP_LIGHT_PALETTE.danger)
  assert.equal(doc.querySelectorAll('[data-export-node] svg > rect[stroke="none"]').length, types.length)
  for (const kind of ['user', 'object', 'store', 'group', 'service', 'end', 'annotation']) {
    const marks = [...doc.querySelectorAll(`svg[data-notation-mark="${kind}"]`)]
    assert.equal(marks.length, kind === 'user' ? 4 : 2, kind)
    for (const mark of marks) {
      assert.equal(mark.getAttribute('stroke-dasharray'), notationMarks[kind].dash || 'none')
      assert.equal(mark.getAttribute('stroke-width'), String(notationMarks[kind].width ?? 1.5))
      assert.equal(mark.querySelector('path').getAttribute('d'), notationMarks[kind].d)
    }
  }
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createReactTestHarness, registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { legendTopics, filterVisualizationEntries, readBpmnSymbols, readVisualizationChoices, readVisualizationEntries, readVisualizationGuideIntro, readVisualizationGuideSection, readVisualizationWireTypes } from './devVisualization.mjs'
import { diagramNotations } from '../../common/components/diagram/diagramNotation.mjs'
import { connectionLegendSections, REGISTERED_LEGEND_NOTATIONS } from '../../common/components/diagram/diagramConnections.mjs'
import { architectureKeys, associationKeys, decisionKeys, materialReview, messageKeys, stateKeys, transitionExample } from './devLegendExamples.mjs'
import { DEV_PAGE_TITLE_BY_ROUTE } from './devRoutes.mjs'

const source = readFileSync(new URL('../../../../docs/design/可视化表达规范.md', import.meta.url), 'utf8')

test('BPMN 符号来自独立的规范表，缺失、重复或未知符号不展示为完整图例', () => {
  assert.deepEqual(readBpmnSymbols(source).map(({ kind, label }) => [kind, label]), [
    ['start', '开始事件'], ['intermediate', '中间事件'], ['end', '结束事件'], ['task', '任务'],
    ['exclusive', '排他网关'], ['parallel', '并行网关'], ['sequence', '顺序流'], ['message', '消息流'],
    ['pool', '泳池'], ['lane', '泳道'],
    ['user', '用户任务'], ['service', '服务任务'], ['manual', '手工任务'], ['subprocess', '折叠子流程'],
    ['timer', '定时事件'], ['messageevent', '消息事件'], ['boundary', '边界事件'], ['inclusive', '包容网关'],
    ['object', '数据对象'], ['store', '数据存储'], ['dataassociation', '数据关联'], ['association', '有向关联'], ['conditional', '条件顺序流'], ['annotation', '文本注释'],
  ])
  for (const key of ['bpmn-start', 'bpmn-unknown', 'visual-wire-main']) {
    const broken = source.replace('bpmn-message', key)
    assert.deepEqual(readBpmnSymbols(broken), [])
    assert.equal(readVisualizationWireTypes(broken).length, 3)
  }
  assert.deepEqual(readBpmnSymbols(source.replace('空心圆起点、虚线、开口箭头', '')), [])
})

test('基础线型按可视化规范读取，漏项、重复或未知类型不能展示为完整图例', () => {
  const types = readVisualizationWireTypes(source)
  assert.deepEqual(types.map(({ label }) => label), [
    '数据供给', '来源引用', '过账后纠正',
  ])
  assert.deepEqual(readVisualizationWireTypes(source.replace('</a>来源引用 |', '</a>其他分支 |')), [])
  assert.deepEqual(readVisualizationWireTypes(source.replace(/^.*visual-wire-reference.*$/mu, '')), [])
  for (const name of ['supply', 'condition', 'unknown']) {
    assert.deepEqual(readVisualizationWireTypes(source.replace('visual-wire-reference', `visual-wire-${name}`)), [])
  }
})

test('visualization choices come from the documented reader questions and limits', () => {
  const choices = readVisualizationChoices(source)
  assert.deepEqual(choices.map(({ value, label }) => [value, label]), [
    ['flow', '流程规则'],
    ['relations', '结构关系'],
    ['progress', '办理进度'],
    ['planning', '计划安排'],
    ['steps', '操作步骤'],
    ['annotations', '区域标注'],
    ['interaction', '交互演示'],
    ['charts', '统计图表'],
    ['tables', '表格对照'],
  ])
  assert.match(choices.find(({ value }) => value === 'planning').rule, /计划起止时间/u)
  assert.match(choices.find(({ value }) => value === 'progress').rule, /并行时长不能相加/u)
  assert.match(choices.find(({ value }) => value === 'relations').rule, /实体关系保留一对多和可选关联/u)
})

test('a missing choice chapter or a duplicate category is rejected instead of inventing rules', () => {
  assert.deepEqual(readVisualizationChoices(source.replace('选择表达 / Choosing A View', '其他说明')), [])
  assert.deepEqual(readVisualizationChoices(source.replace('visual-form-relations', 'visual-form-flow')), [])
})

test('visualization guide tabs render their own chapters from the original specification', () => {
  const semantics = readVisualizationGuideSection(source, 'visual-semantics')
  const interactions = readVisualizationGuideSection(source, 'visual-interaction')
  assert.match(semantics, /^<a id="visual-semantics"><\/a>\s+## 图标、颜色与线型/u)
  assert.doesNotMatch(semantics, /## 图形与交互/u)
  assert.match(interactions, /^<a id="visual-interaction"><\/a>\s+## 图形与交互/u)
  assert.doesNotMatch(interactions, /## 同源维护/u)
  assert.equal(readVisualizationGuideSection(source, 'unavailable'), '')
})

test('formal catalog uses the documented question order, reading tasks, routes and rule sources', () => {
  const entries = readVisualizationEntries(source)
  assert.deepEqual(entries.map(({ question }) => question), [
    'ERP 能力范围', '业务计算与节点切分', '订单履约全程', '节点连接关系', '采购到货与入库交接', '系统分层职责与扩展边界', 'ERP 接口与数据流向', '采购入库办理入口', '数据表关联关系', '业务数据来源', '前后端请求路径',
    '决策条件与结果', '对象状态转换', '岗位任务与责任', '审批流转路径', '异常分支与主链回接', '已过账记录纠正', '节点变更影响范围',
    '业务测试覆盖范围', '测试执行进度', '本机验证范围', '发布准入条件', '发布结果分布', '故障恢复核验', '网络与存储依赖', '部署结构', '数据库升级失败与恢复', '代码与文档分类', '客户配置差异',
  ])
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(entries, ({ task }) => task))
    .map(([task, rows]) => [task, rows.length])), {
    业务结构: 10,
    数据与架构: 7,
    责任与治理: 4,
    测试与执行: 7,
    资源组织: 1,
  })
  const document = new URL('../../../../docs/design/可视化表达规范.md', import.meta.url)
  for (const { interaction, links, forms, workbench } of entries) {
    assert.match(links[0].to, /^\/__dev(?:[/?#]|$)/u)
    assert.ok(interaction && workbench.tool && workbench.view)
    for (const { to } of links) {
      if (/^\/__dev(?:[/?#]|$)/u.test(to)) assert.ok(Object.hasOwn(DEV_PAGE_TITLE_BY_ROUTE, to.split(/[?#]/u)[0]), to)
      else assert.doesNotThrow(() => readFileSync(new URL(to, document)))
    }
    assert.ok(forms.length > 0 && forms.every(({ rule }) => rule))
  }
  assert.deepEqual(entries.find(({ label }) => label === 'ERD 实体关系图').links.map(({ name }) => name), ['接口与数据 · ERD 实体关系', '数据库说明'])
  assert.deepEqual(entries.find(({ label }) => label === '数据血缘图').links.map(({ name }) => name), ['接口与数据 · 数据血缘', '业务字段来源'])
  const figureRoutes = entries.filter(({ links }) => links[0].to.startsWith('/__dev/visualization?'))
    .map(({ label, links }) => [label, links[0].to])
  assert.deepEqual(figureRoutes, [
    ['ERP 六层职责图', '/__dev/visualization?figure=erp-layers'],
    ['采购入库节点图', '/__dev/visualization?figure=purchase-inbound'],
  ])
  assert.deepEqual(entries.filter(({ presentation }) => presentation).map(({ label, presentation, links }) => [
    label, presentation.variant, links[1].to,
  ]), [
    ['ERP 六层职责图', '分层', '../architecture/README.md#six-layers'],
    ['采购入库节点图', '节点', '../architecture/业务节点驱动规范.md#node-input-execution-output'],
  ])
  const map = entries.find(({ label }) => label === '业务地图')
  assert.ok(map.links.some(({ to }) => to === '/__dev/flow-explorer?workspace=handoffs'))
  const fulfillment = entries.find(({ label }) => label === '订单履约总图')
  assert.deepEqual(fulfillment.workbench, { tool: '建模工作台', view: 'L0 订单履约全景' })
  const formulas = entries.filter(({ label }) => label === '公式体系')
  assert.equal(formulas.length, 1)
  assert.equal(formulas[0].links[0].to, '/__dev/business-rules?view=formulas')
  assert.deepEqual(formulas[0].workbench, { tool: '规则与事实', view: '公式体系' })
  const recovery = entries.find(({ question }) => question === '故障恢复核验')
  assert.equal(recovery.links[0].to, '/__dev/drill-recovery')
  assert.deepEqual(recovery.workbench, { tool: '安全与恢复', view: '安全核验' })
  assert.equal(recovery.label, '成套备份与隔离恢复核验闭环')
  const topology = entries.find(({ label }) => label === '部署拓扑图')
  assert.equal(topology.links[0].to, '/__dev/version-center?view=topology')
  assert.ok(topology.links.some(({ to }) => to === '/__dev/delivery?view=environments'))
  assert.deepEqual(topology.workbench, { tool: '版本与发布', view: '部署拓扑' })
  const neighbors = entries.find(({ label }) => label === '节点上下游关系图')
  assert.equal(neighbors.links[0].to, '/__dev/flow-explorer?library=all&node=step%3Amaterial_request%3Acreates_source%3Agenerated_purchase_order')
  assert.deepEqual(neighbors.workbench, { tool: '建模工作台', view: 'L2 节点契约字典 (285)' })
  const purchaseChain = entries.find(({ label }) => label === '采购链路图')
  assert.equal(purchaseChain.links[0].to, '/__dev/flow-explorer?chain=purchase_to_inventory')
  assert.equal(purchaseChain.links[1].to, '/__dev/visualization?view=semantics')
  assert.match(purchaseChain.interaction, /任务路线/u)
  assert.ok(purchaseChain.links.some(({ to }) => to === '/__dev/visualization?view=semantics&legend=symbols'))
  const migration = entries.find(({ label }) => label === '迁移事务与恢复图')
  assert.equal(migration.links[0].to, '/__dev/database-migration#database-migration-recovery')
  const system = entries.find(({ label }) => label === '接口系统关系图')
  assert.equal(system.links[0].to, '/__dev/integration?view=architecture&architectureTab=system')
  const impact = entries.find(({ label }) => label === '依赖传播图')
  assert.equal(impact.links[0].to, '/__dev/customer-config?view=import')
  assert.deepEqual(impact.workbench, { tool: '客户配置', view: '整包校验' })
  const categories = entries.find(({ label }) => label === '树状图、脑图')
  assert.ok(categories.links.some(({ to }) => to === '/__dev/integration?view=architecture&architectureTab=relationships'))
  assert.deepEqual(categories.workbench, { tool: '文档与规范', view: '项目文档' })
  assert.deepEqual(readVisualizationEntries(source.replace('业务数据来源', '数据表关联关系')), [])
  assert.deepEqual(readVisualizationEntries(source.replace('[办理进度](#visual-form-progress)', '[办理进度](#missing)')), [])
  assert.deepEqual(readVisualizationEntries(source.replace('[节点](#visual-presentation-card)', '[节点](#missing)')), [])
  assert.deepEqual(readVisualizationEntries(source.replace('[结构关系](#visual-form-relations) | [分层]', '[流程规则](#visual-form-flow) | [分层]')), [])
})

test('formal catalog combines the reading task with normalized search across questions, forms and links', () => {
  const entries = readVisualizationEntries(source)
  const select = (task, query) => filterVisualizationEntries(entries, task, query).map(({ label }) => label)
  assert.deepEqual(select('', '订单履约全程'), ['订单履约总图'])
  assert.deepEqual(select('', '业务覆盖矩阵'), ['业务覆盖矩阵'])
  assert.deepEqual(select('', '数据库说明 ＥＲＤ'), ['ERD 实体关系图'])
  assert.deepEqual(select('责任与治理', '配置关系'), ['关系差异图、精确对照表'])
  assert.deepEqual(select('资源组织', '文档与规范'), ['树状图、脑图'])
  assert.deepEqual(select('业务结构', '配置关系'), [])
  for (const alias of ['卡片', '卡片式', '结构化卡片式示意图', 'Card-based Diagram']) {
    assert.deepEqual(select('', alias), ['ERP 六层职责图', '采购入库节点图'])
    assert.deepEqual(select('数据与架构', alias), ['ERP 六层职责图'])
    assert.deepEqual(select('业务结构', alias), ['采购入库节点图'])
    assert.deepEqual(select('责任与治理', alias), [])
  }
  assert.deepEqual(select('', 'ERP 六层职责图'), ['ERP 六层职责图'])
  assert.deepEqual(select('', '采购入库节点图'), ['采购入库节点图'])
  assert.ok(select('业务结构', ' ').includes('采购链路图'))
  assert.equal(select('业务结构', ' ').length, 10)
  assert.equal(select('', '').length, 29)
  assert.deepEqual(select('', '决策图表'), ['DMN 决策表与决策需求图', '发布条件分支图'])
  assert.deepEqual(select('', '责任与治理 流程图'), ['审批流程图'])
  assert.deepEqual(select('测试与执行', '决策图表'), ['发布条件分支图'])
  assert.equal(entries.find(({ label }) => label === 'DMN 决策表与决策需求图').links[0].to, '/__dev/business-rules?view=decisions')
})

test('formal catalog drawer reads its guides from the specification', () => {
  assert.match(readVisualizationGuideIntro(source, 'diagram-direction'), /^先沿主线读输入/u)
  assert.match(readVisualizationGuideIntro(source, 'visual-semantics'), /^分层图写明职责阅读方向/u)
  assert.match(readVisualizationGuideIntro(source, 'visual-interaction'), /^点按或聚焦图形/u)
  assert.match(readVisualizationGuideIntro(source, 'visual-validation'), /核对证据/u)
})

test('每个图例主题明确标注项目约定的范围，示例统一使用业务示例标签', async () => {
  registerJSXTestLoader()
  const { createElement: h } = await import('react')
  const { renderToStaticMarkup: render } = await import('react-dom/server')
  const { ExampleHeading, LegendGuideHeading, ProjectConvention } = await import('../components/LegendPurpose.jsx')
  for (const topic of legendTopics) {
    assert.ok(topic.convention, topic.value)
    const heading = topic.value === 'bpmn' ? h(ProjectConvention, null, topic.convention)
      : h(LegendGuideHeading, { topic, notation: topic.value })
    const html = render(heading)
    assert.ok(html.includes(`项目约定 · ${topic.convention}`))
    assert.doesNotMatch(html, /业务示例/u)
  }
  assert.throws(() => render(h(ProjectConvention)), /缺少项目约定/u)
  const example = render(h(ExampleHeading, null, '工程用料审批'))
  assert.match(example, /业务示例.*工程用料审批/u)
  assert.doesNotMatch(example, /标准图例|项目约定/u)
})

test('图例与交互覆盖每一种已登记的连线记法', async () => {
  registerJSXTestLoader()
  const { examplesFor } = await import('../components/DevLegendExamples.jsx')
  const wires = readVisualizationWireTypes(source)
  const examples = legendTopics.flatMap(({ value }) => examplesFor(value, wires))
  const covered = new Set(examples.map(({ notation }) => notation))
  assert.deepEqual(REGISTERED_LEGEND_NOTATIONS.filter((notation) => !covered.has(notation)), [])
})

test('横排图例保留旧入口，覆盖所有可登记连线的图种', () => {
  assert.deepEqual(legendTopics.map(({ value }) => value),
    ['bpmn', 'lineage', 'state', 'drd', 'sequence', 'entities', 'system', 'symbols'])
  const categories = new Map(readVisualizationEntries(source).map(({ label, kind }) => [label, kind]))
  for (const [topic, figure] of Object.entries({
    bpmn: '审批流程图',
    drd: 'DMN 决策表与决策需求图',
    state: '状态机',
    lineage: '数据血缘图',
    entities: 'ERD 实体关系图',
    sequence: '请求时序图',
    system: '网络与存储拓扑图',
  })) {
    assert.ok(categories.get(figure))
    assert.equal(legendTopics.find(({ value }) => value === topic).kind, categories.get(figure))
  }
  const documented = new Set([...source.matchAll(/view=semantics&legend=([a-z]+)/gu)].map((match) => match[1]))
  for (const { value } of legendTopics.slice(1)) assert(documented.has(value), value)
  const kinds = new Set(legendTopics.map(({ value }) => value))
  for (const item of [...architectureKeys, ...associationKeys, ...decisionKeys()]) {
    assert(item.from && item.to && item.action && item.hint, item.key)
    kinds.add(item.notation)
  }
  for (const key of Object.keys(diagramNotations)) {
    if (['bars', 'waterfall', 'distribution', 'decision'].includes(key)) {
      assert.throws(() => connectionLegendSections(['main'], key), /图种分类/u)
      continue
    }
    assert(kinds.has(key), key)
    assert(connectionLegendSections(['main'], key)[0].label)
  }
  assert.deepEqual(messageKeys.map(({ from, to, kind }) => [from, to, kind]), [
    ['仓库页面', '共享 API / RPC', 'main'], ['共享 API / RPC', '仓库页面', 'reference'],
  ])
})

test('状态图例的五种线与正式图源对应，审批示例不增加重开或冲正', () => {
  assert.deepEqual(stateKeys.map(({ kind }) => kind), ['main', 'condition', 'exception', 'return', 'correction'])
  assert.deepEqual(materialReview.nodes.map(({ key }) => key), ['SUBMITTED', 'BOSS_APPROVED', 'APPROVED', 'REJECTED'])
  assert.deepEqual(materialReview.edges.map(({ key, kind }) => [key, kind]), [
    ['SUBMITTED->BOSS_APPROVED', 'main'], ['SUBMITTED->REJECTED', 'exception'],
    ['BOSS_APPROVED->APPROVED', 'main'], ['BOSS_APPROVED->REJECTED', 'exception'],
  ])
  for (const kind of ['condition', 'correction', 'return']) {
    const sample = transitionExample(kind)
    assert(sample.from && sample.to && sample.detail && sample.action && sample.source)
  }
  assert.match(transitionExample('condition').detail, /返工/u)
  assert.equal(transitionExample('correction').to, '已冲正')
  assert.equal(transitionExample('return').from, '已结清')
})

test('八个图例专题预览不提交，移出恢复锁定，重复点击和 Escape 恢复全览', async (t) => {
  const ui = await createReactTestHarness(t)
  document.fonts ??= new window.EventTarget()
  const { createElement: h } = await import('react')
  const { MemoryRouter } = await import('react-router-dom')
  const { Simulate } = await import('react-dom/test-utils')
  const { default: Examples } = await import('../components/DevLegendExamples.jsx')
  const wires = readVisualizationWireTypes(source)
  const root = ui.container
  const all = (query) => [...root.querySelectorAll(query)]
  const click = (button) => ui.act(() => button.click())
  const hover = (button, pointerType = 'mouse') => ui.act(() => Simulate.pointerEnter(button, { pointerType }))
  const leave = (button) => ui.act(() => Simulate.pointerLeave(button))
  const escape = (button) => ui.act(() => Simulate.keyDown(button, { key: 'Escape' }))
  for (const topic of legendTopics) {
    await ui.render(h(MemoryRouter, null, h(Examples, { key: topic.value, topic, wires })))
    const keys = all('button[data-legend-key]')
    assert(keys.length >= 2, topic.value)
    if (topic.value === 'bpmn') assert.equal(keys.length, 24)
    if (topic.value === 'system') {
      const heading = () => root.querySelector('.erp-legend-panel h3').textContent
      for (const [key, kind] of [['mindmap', '层级图'], ['flowchart', '流程图'], ['dependency', '关系图']]) {
        const option = keys.find((button) => button.dataset.legendKey === key)
        await hover(option)
        assert.equal(heading(), kind)
        await leave(option)
        assert.equal(heading(), '架构与拓扑图')
      }
    }
    const [first, second] = keys
    const example = () => root.querySelector('.erp-legend-example')
    const overview = example()?.dataset.exampleKey
    await hover(first, 'touch')
    assert.equal(example()?.dataset.preview, undefined)
    await hover(first)
    assert.equal(example().dataset.preview, first.dataset.legendKey)
    assert.equal(first.getAttribute('aria-pressed'), 'false')
    await click(first)
    assert.equal(example().dataset.locked, first.dataset.legendKey)
    const locked = example().dataset.exampleKey
    await hover(second)
    assert.equal(example().dataset.preview, second.dataset.legendKey)
    assert.equal(first.getAttribute('aria-pressed'), 'true')
    await leave(second)
    assert.equal(example().dataset.exampleKey, locked)
    await click(first)
    assert.equal(example()?.dataset.exampleKey, overview)
    assert.equal(all('[data-legend-key][aria-pressed="true"]').length, 0)
    await click(second)
    await escape(second)
    assert.equal(example()?.dataset.exampleKey, overview)
    assert.equal(all('[data-legend-key][aria-pressed="true"]').length, 0)
    if (topic.value === 'state') {
      const filters = all('[data-state-filter]')
      assert.equal(filters.length, 5)
      for (const button of filters) {
        const kind = button.dataset.stateFilter
        await hover(button)
        assert.equal(example().dataset.preview, kind)
        if (['main', 'exception'].includes(kind)) assert.equal(all('.erp-legend-conditions button').length, 2)
        else assert.equal(example().dataset.exampleKey, kind)
        await leave(button)
        assert.equal(all('.erp-legend-conditions button').length, 4)
      }
    }
  }
  const reference = root.querySelector('[data-complete-legend]')
  assert.deepEqual([...reference.querySelectorAll('[data-legend-route]')].map((item) => item.dataset.legendRoute).sort(),
    ['blocking_branch', 'exception_route', 'mainline', 'non_blocking_branch'])
  assert(root.querySelector('a[href$="#task-route-boundaries"]'))
  for (const hint of ['推进正常履约', '须完成并回到指定关口', '退回、纠正、恢复或终止', '独立办理，余料退仓不阻塞合格批次发货']) {
    assert(reference.textContent.includes(hint), hint)
  }
  const lit = () => all('[data-example-node][data-related="true"]')
  const buttons = [...reference.querySelectorAll('button[data-legend-kind]')]
  assert.equal(buttons.length, 4 + 8 + 11)
  for (const button of buttons) {
    const count = Number(button.dataset.count)
    assert(count > 0, button.dataset.legendKind)
    await hover(button)
    assert.equal(lit().length, count)
    await leave(button)
    assert.equal(lit().length, 0)
    await click(button)
    assert.equal(lit().length, count)
    await escape(button)
    assert.equal(lit().length, 0)
  }
})

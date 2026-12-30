import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { auditBusinessFormulasAgainstDoc, businessFormulas, formulaDomains, formulaLayers } from './devBusinessFormulas.mjs'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../scripts/test/mermaidRuntime.mjs'
import { exampleReadings, formulaParts } from '../components/flow-state/formulaParts.mjs'
import { formulaExamples, sum } from '../components/flow-state/formulaExamples.mjs'

const source = readFileSync(new URL('../../../../docs/business/业务公式与计算口径.md', import.meta.url), 'utf8')

test('公式定义与禁止推导逐项对账，引用不重复计数', () => {
  assert.deepEqual(auditBusinessFormulasAgainstDoc(source), {
    formulasVerified: 35,
    formulasTotal: 35,
    forbiddenDerivations: 6,
    formal: 25,
    preview: 6,
    task: 4,
    drift: 0,
    problems: [],
  })
  assert.deepEqual(formulaLayers.map((layer) => layer.rows.length), [35, 25, 6, 4, 6])
  assert.deepEqual(businessFormulas.filter((row) => row.authority.endsWith('Pending')).map((row) => row.code), ['F06', 'F19'])
  for (const row of businessFormulas) {
    assert.ok(formulaDomains[row.domain] && row.expression && row.granularity && row.roundingAndBoundary && row.relatedObjects.length)
    assert.ok(Object.hasOwn(formulaExamples, row.visualGroup), row.code)
  }
})

test('漏号、额外编号、重复定义、错名及禁止推导缺项均阻断', () => {
  for (const changed of [
    source.replace('公式 F25', '公式 F99'),
    `${source}\n### 未登记（公式 F26）`,
    `${source}\n### 行金额（公式 F01）`,
    source.replace('#### 行金额（公式 F01）', '#### 错名（公式 F01）'),
    source.replace('进度看板 |', '缺项 |'),
  ]) assert.ok(auditBusinessFormulasAgainstDoc(changed).problems.length)
})

test('公式按编号绑定具体算例，避免同领域或默认价格算例串用', () => {
  const group = (code) => businessFormulas.find((row) => row.code === code).visualGroup
  assert.equal(group('F08'), 'available')
  assert.equal(group('F10'), 'inventory_free')
  assert.equal(group('F22'), 'net_weight')
  assert.equal(group('F01'), 'line_price')
  assert.equal(group('F02'), 'receipt_capacity')
  assert.equal(group('F16'), 'batch_split')
  for (const code of ['W01', 'W02', 'W03', 'W04']) assert.equal(group(code), 'task_conservation')
})

test('总表各算例按登记图形完整展示，分段无越界，瀑布结余与标题对齐', () => {
  assert.deepEqual(new Set(businessFormulas.map((row) => row.visualGroup)), new Set(Object.keys(formulaExamples)))
  for (const { code, visualGroup } of businessFormulas) {
    const [title, choices, generate] = formulaExamples[visualGroup]
    assert.ok(title && new Set(choices).size === choices.length)
    for (let i = 0; i < Math.max(choices.length, 1); i++) {
      const example = generate(i, code)
      assert.ok(example.note)
      assert.equal(['tracks', 'steps', 'changes', 'limits'].filter((key) => example[key]?.length).length, 1, code)
      for (const { segments, max } of example.tracks || []) {
        assert.ok(max > 0 && segments.length)
        let total = 0
        for (const segment of segments) {
          assert.ok(segment.value >= 0 && segment.color && segment.label)
          assert.equal(total, segment.offset)
          total += segment.value
        }
        assert.ok(total <= max, code)
      }
      if (example.changes) {
        assert.equal(example.changes.length + 1, example.labels.length)
        assert.ok(sum(example.changes) >= 0)
      }
    }
  }
})

test('预留双上限、净重缺值、盘点零差异与未结冲回各自独立', () => {
  const sample = (code, index) => formulaExamples[businessFormulas.find((row) => row.code === code).visualGroup][2](index, code)
  for (const code of ['F09', 'P02']) {
    const limits = [0, 1, 2].map((i) => sample(code, i))
    assert.deepEqual(limits.map(({ limit }) => limit), [30, 10, 15])
    assert.deepEqual(limits.map(({ limits }) => limits.map((row) => row[2])), [[30, 30], [10, 30], [30, 15]])
    assert.deepEqual(limits.map(({ note }) => note), ['两项同时满足', '订单余量不足，差 10 件', '库存不足，差 5 件'])
  }
  assert.match(sample('F21', 2).steps.at(-1)[1], /缺失/u)
  assert.match(sample('F22', 1).note, /不能把首行/u)
  assert.match(sample('P03', 1).note, /600 克/u)
  assert.deepEqual(sample('F13', 2).changes, [100, 0])
  assert.equal(sum(sample('F24', 0).changes), 550)
  assert.equal(sum(sample('F25', 1).changes), 1000)
})

test('每个编号及其全部算例可从原式定位，也能从每个图元反查，关联条件不篡改原式', () => {
  for (const row of businessFormulas) {
    const [, choices, generate] = formulaExamples[row.visualGroup]
    for (let i = 0; i < Math.max(1, choices.length); i++) {
      const example = generate(i, row.code)
      const readings = exampleReadings(example)
      const { fragments, extra } = formulaParts(row, readings)
      assert.equal(fragments.map(({ text }) => text).join(''), row.expression)
      assert.ok(fragments.some(({ labels }) => labels?.length), row.code)
      const linked = [...fragments, ...extra].flatMap((part) => part.labels || [])
      assert.deepEqual(new Set(linked), new Set(readings.keys()), row.code)
      assert.ok([...readings.values()].every(Boolean))
    }
  }
  const sample = formulaExamples.available[2]
  assert.match(sample(0).note, /剩余 70 件，余 10 件/u)
  assert.match(sample(1).note, /剩余 40 件，缺 20 件/u)
})

test('35 条原式和算例共用全屏容器，点击双向定位，换编号清除选择', async (t) => {
  registerMermaidTestRenderer()
  const ui = await createReactTestHarness(t)
  document.fonts ??= new window.EventTarget()
  const { createElement: h } = await import('react')
  const { FormulaChart } = await import('../components/flow-state/BusinessFormulaCharts.jsx')
  const click = (el) => ui.act(() => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
  for (const row of businessFormulas) {
    await ui.render(h(FormulaChart, { key: row.code, row }))
    const surface = ui.container.querySelector('.erp-dev-visualization__figure')
    assert.equal(surface.querySelectorAll('.erp-diagram-view-controls').length, 1)
    assert.equal(surface.querySelector('[data-expression]').textContent, row.expression)
    assert.equal(surface.querySelectorAll('[data-formula-term][aria-pressed="true"]').length, 0)
    const [, , generate] = formulaExamples[row.visualGroup]
    const example = generate(row.visualGroup === 'reservation_limit' ? 2 : row.code === 'F25' ? 1 : 0, row.code)
    const { fragments, extra } = formulaParts(row, exampleReadings(example))
    const target = fragments.find((part) => part.labels)
    await click(surface.querySelector('[data-expression] button'))
    const names = [...surface.querySelectorAll('[data-measure][aria-pressed="true"]')].map((item) => item.dataset.measure)
    assert.deepEqual(names, target.labels, row.code)
    const last = [...surface.querySelectorAll('[data-measure]')].at(-1)
    await click(last)
    assert.equal(last.getAttribute('aria-pressed'), 'true')
    const linked = [...fragments, ...extra].filter((part) => part.labels?.includes(last.dataset.measure))
    assert.deepEqual(
      [...surface.querySelectorAll('[data-formula-term][aria-pressed="true"]')].map((el) => el.textContent),
      linked.map(({ text }) => text),
      row.code
    )
    assert.ok(surface.querySelector('.erp-formula-reading').textContent.includes(row.roundingAndBoundary))
  }
})

test('公式体系共用一个操作区，四个建模主题支持点图、双向核对与原位返回', async (t) => {
  registerMermaidTestRenderer()
  const ui = await createReactTestHarness(t)
  document.fonts ??= new window.EventTarget()
  const { createElement: h } = await import('react')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: View } = await import('../components/flow-state/BusinessFormulasView.jsx')
  const { contractTerms } = await import('./devModelFormulas.mjs')
  const params = new URLSearchParams('view=formulas&formula=F08')
  const root = ui.container
  const find = (selector) => root.querySelector(selector)
  const click = async (element) => {
    assert.ok(element)
    await ui.act(() => {
      element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    await ui.flush()
  }
  const choose = (text) => {
    const control = [...root.querySelectorAll('label, button')].find((el) => el.textContent.trim() === text)
    assert.ok(control, text)
    return ui.act(() => control.click())
  }
  const chart = (size) => {
    assert.equal(root.querySelectorAll('[data-workbench-area="operations"]').length, 1)
    assert.equal(root.querySelectorAll('[data-workbench-area="operations"] [role="tablist"]').length, 1)
    assert.equal(root.querySelectorAll('[data-workbench-area="content"]').length, 1)
    assert.equal(root.querySelectorAll('.erp-diagram-view-controls').length, 1)
    assert.equal(root.querySelectorAll('svg.erp-model-plot [data-graph-node]').length, size)
  }
  const business = () => {
    const toolbar = find('[aria-label="公式体系操作"]')
    assert.match(toolbar.textContent, /业务计算 \(35\).*建模架构/su)
    assert.equal(toolbar.querySelectorAll('button[data-picker="fixed"]').length, 2)
    assert.ok(toolbar.querySelector('button[aria-label="公式层级：全部 (35)"]'))
    assert.equal(root.querySelectorAll('[aria-label="业务计算公式清单"] tbody tr').length, 35)
    assert.match(find('tr[aria-selected="true"]').textContent, /F08/u)
    assert.equal(find('[data-expression]').textContent, businessFormulas.find(({ code }) => code === 'F08').expression)
  }
  await ui.render(h(MemoryRouter, null, h(View, { params, onChange: () => assert.fail('页内切换不应修改书签') })))
  business()
  await choose('建模架构')
  chart(5)
  await click(find('[data-graph-node="Verify"]'))
  assert.ok(find('[data-workbench-area="content"] a[href="/__dev/quality"]'))
  await choose('层级与场景')
  chart(3)
  await click(find('[data-graph-node="L1"]'))
  assert.match(root.textContent, /算例在链内/u)
  await click(find('.erp-model-term'))
  assert.match(root.textContent, /跨链横查/u)
  await choose('节点契约')
  chart(8)
  const graph = find('svg.erp-model-plot')
  assert.equal(graph.querySelectorAll('path[role="button"][data-graph-edge]').length, 7)
  assert.match(graph.textContent, /285 项登记.*132 项动作登记.*118 个标准动作.*153 项只读载体.*V_carrier ∩ Write = ∅/su)
  for (const { key, fields, tabs, bindings } of contractTerms) {
    const slot = find(`[data-graph-node="${key}"]`)
    await click(slot)
    assert.equal(find(`[data-part="${key}"]`).getAttribute('aria-pressed'), 'true')
    const detail = find(`[data-contract-detail="${key}"]`)
    for (const name of [...fields, ...tabs, ...bindings, 'Φ(N)']) {
      assert.ok(detail.textContent.includes(name), name)
    }
  }
  await click(find('[data-part="commit"]'))
  assert.equal(find('[data-graph-node="commit"]').getAttribute('aria-pressed'), 'true')
  assert.equal(find('a[href*="view=formulas"]'), null)
  await choose('35 条计算公式总表')
  business()
  await choose('建模架构')
  await choose('五问切分律')
  chart(7)
  const questions = root.querySelectorAll('[data-workbench-area="content"] input[type="checkbox"]')
  assert.equal(questions.length, 5)
  const verdict = () => find('[data-verdict="true"]').textContent
  assert.match(verdict(), /必须合并为同一节点/u)
  assert.equal(root.querySelectorAll('path[data-route-active="true"]').length, 5)
  await ui.act(() => questions[3].click())
  assert.equal(find('[data-graph-node="q4"]').getAttribute('aria-pressed'), 'true')
  await click(find('[data-graph-node="q2"]'))
  assert.ok(questions[1].checked && questions[3].checked)
  assert.match(verdict(), /拆分为独立节点/u)
  assert.deepEqual([...root.querySelectorAll('path[data-route-active="true"][data-connection-kind="condition"]')]
    .map((edge) => edge.dataset.graphEdge), ['q2-yes', 'q4-yes'])
  await click(find('[data-graph-node="q4"]'))
  assert.equal(questions[3].checked, false)
  assert.match(verdict(), /拆分为独立节点/u)
  await choose('清空自测')
  assert.ok([...questions].every((question) => !question.checked))
  assert.match(verdict(), /必须合并为同一节点/u)
})

test('公式引用延时预览，移入卡片保留，钉住、外部点击、再次点击及 Escape 均不导航', async (t) => {
  const ui = await createReactTestHarness(t)
  const { createElement: h } = await import('react')
  const { default: Badge } = await import('../components/FormulaRefBadge.jsx')
  const { modelFormulas } = await import('./devModelFormulas.mjs')
  const url = window.location.href
  const press = (el) => ui.act(() => el.click())
  const mouse = (el, type) => ui.act(() => {
    el.dispatchEvent(new window.MouseEvent(type, { bubbles: true }))
  })
  const card = (button) => document.getElementById(button.getAttribute('aria-controls'))
  await ui.render(h(Badge, { code: 'F04' }))
  const button = ui.container.querySelector('button[data-formula-code="F04"]')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const tick = (ms) => ui.act(() => t.mock.timers.tick(ms))
  await mouse(button, 'mouseover')
  await tick(250)
  assert.equal(button.getAttribute('aria-expanded'), 'false', '退出全屏时指针未移动，不误开公式')
  await mouse(button, 'mousemove')
  await tick(150)
  await mouse(button, 'mousemove')
  await tick(49)
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  await tick(1)
  const row = businessFormulas.find(({ code }) => code === 'F04')
  const preview = card(button)
  assert.equal(preview.querySelector('.erp-formula-ref__expression').textContent, row.expression)
  assert.ok(preview.textContent.includes(row.authorityLabel) && preview.textContent.includes(row.roundingAndBoundary))
  assert.equal(preview.querySelector('a'), null)
  assert.match(preview.querySelector('svg').textContent, /算例示意.*应付/su)
  await mouse(button, 'mouseout')
  await tick(149)
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  await mouse(preview, 'mouseover')
  await tick(150)
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  await mouse(preview, 'mouseout')
  await tick(150)
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  await mouse(button, 'mouseover')
  await mouse(button, 'mousemove')
  await tick(200)
  await press(button)
  await mouse(button, 'mouseout')
  await tick(500)
  assert.equal(button.getAttribute('aria-pressed'), 'true')
  assert.match(card(button).textContent, /已钉住 · 关闭/u)
  await ui.act(() => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  await press(button)
  await press(document.body)
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  await press(button)
  await press(button)
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  t.mock.timers.reset()
  for (const modelTopic of ['split', 'levels', 'handoff', 'tuple', 'carrier', 'atlas', 'versions', 'effective-capability']) {
    await ui.render(h(Badge, { modelTopic }))
    const ref = ui.container.querySelector('button')
    await press(ref)
    const panel = card(ref)
    assert.ok(panel.textContent.includes(modelFormulas[modelTopic].expression))
    assert.equal(panel.querySelector('a[href]'), null)
    assert.equal(panel.querySelectorAll('svg.erp-formula-mini-svg').length, 1)
    assert.equal(panel.querySelector('svg [data-mini-kind]').getAttribute('data-mini-kind'), modelTopic)
    await press(panel.querySelector('button'))
    assert.equal(ref.getAttribute('aria-expanded'), 'false')
  }
  assert.equal(window.location.href, url)
})

test('聚合徽章跟随期间和交接变化，切换来源清除原口径', async (t) => {
  const ui = await createReactTestHarness(t)
  const { createElement: h } = await import('react')
  const { default: Badge } = await import('../components/FormulaRefBadge.jsx')
  const show = (props) => ui.render(h(Badge, props))
  const statement = { label: '口径公式', codes: ['F24', 'F25'] }
  await show({ ...statement, context: { periodLabel: '九月', equation: '70 + 10 = 80' } })
  const trigger = ui.container.querySelector('button')
  await ui.act(() => trigger.click())
  const card = () => document.getElementById(trigger.getAttribute('aria-controls'))
  assert.equal(ui.container.querySelectorAll('button').length, 1)
  assert.equal(trigger.textContent, '口径公式')
  assert.match(card().textContent, /九月.*70 \+ 10 = 80/su)
  assert.equal(card().querySelectorAll('svg [data-mini-kind="changes"]').length, 2)
  for (const code of statement.codes) {
    const row = businessFormulas.find((item) => item.code === code)
    const item = card().querySelector(`[data-ref-code="${code}"]`)
    for (const value of [row.expression, row.granularity, row.roundingAndBoundary]) {
      assert.ok(item.textContent.includes(value))
    }
  }
  await show({ ...statement, context: { periodLabel: '十月', equation: '无发生额 = 0' } })
  assert.match(card().textContent, /十月.*无发生额 = 0/su)
  assert.doesNotMatch(card().textContent, /九月|70 \+ 10/u)
  const handoff = { label: '衔接公式', modelTopic: 'handoff', extraTopics: ['split'] }
  const pair = {
    from: { label: '起草', port: '待确认草稿' },
    to: { label: '发布', port: '已核对草稿' },
    matched: true,
    reason: '草稿已确认',
  }
  await show({ ...handoff, context: { chain: '生产', pair } })
  assert.equal(card().querySelectorAll('svg.erp-formula-mini-svg').length, 2)
  const handoffImage = () => card().querySelector('[data-ref-topic="handoff"] svg')
  assert.match(handoffImage().getAttribute('aria-label'), /起草.*非空可接.*发布/u)
  assert.match(handoffImage().textContent, /非空可接.*起草.*发布/su)
  assert.match(card().textContent, /生产.*已登记.*待确认草稿.*已核对草稿.*五问切分律/su)
  assert.equal(card().querySelector('[data-ref-code], a[href]'), null)
  await show({ ...handoff, context: { chain: '生产', pair: { ...pair, matched: false, reason: '仅相邻' } } })
  const current = card().querySelector('[aria-live="polite"]')
  assert.match(current.textContent, /待核交集.*待核对.*仅相邻/su)
  assert.doesNotMatch(handoffImage().textContent, /非空可接/u)
  assert.doesNotMatch(current.textContent, /≠ ∅|已登记/u)
  await show({ ...handoff, context: { chain: '采购', pair: null } })
  assert.match(card().textContent, /采购.*请选择本链步骤或连线/su)
  assert.doesNotMatch(card().textContent, /草稿已确认|待确认草稿|起草/u)
  assert.equal(trigger.getAttribute('aria-pressed'), 'true')
})

test('微缩图共用只读 SVG，覆盖八种建模规则和全部 35 个编号的首组算例', async (t) => {
  const ui = await createReactTestHarness(t)
  const { createElement: h } = await import('react')
  const { default: Diagram } = await import('../components/FormulaMiniDiagram.jsx')
  const { modelFormulas } = await import('./devModelFormulas.mjs')
  const render = async (props, kind, title) => {
    await ui.render(h(Diagram, props))
    assert.equal(ui.container.querySelectorAll('svg').length, 1)
    const image = ui.container.querySelector('svg.erp-formula-mini-svg[role="img"]')
    assert.ok(image.getAttribute('aria-label').includes(title), title)
    assert.ok(image.querySelector('path, rect, line'))
    assert.equal(image.querySelector('[role="button"], [tabindex], a'), null)
    assert.equal(image.querySelector('[data-mini-kind]').getAttribute('data-mini-kind'), kind)
    assert.doesNotMatch(image.outerHTML, /NaN|Infinity|undefined/u)
    const labels = [...image.querySelectorAll('text')]
    assert.ok(labels.length >= 3 && labels.every((text) => text.textContent.trim() && Number(text.getAttribute('font-size')) >= 12))
    return image
  }
  const topics = {
    carrier: /产出动作.*只读载体.*消费动作.*写入账本 Write.*无独立写入口/su,
    handoff: /待核交集.*Out\(上游\).*In\(下游\)/su,
    tuple: /In 输入.*Out 产出.*Guard 准入.*Exec 执行.*Commit 提交/su,
    split: /全否.*合并.*换权.*等待.*重试.*跨账.*外接.*任一是.*拆分为独立节点/su,
    atlas: /共 11 链.*ERP.*17 环节履约全景/su,
    levels: /L0 全景.*L1 单链 \(11\).*L2 节点 \(285\).*横向全表/su,
    versions: /在途实例.*冻结版 v1.*新实例.*生效版 v2/su,
    'effective-capability': /角色权限.*仓库范围.*前置守卫.*责任池.*四项同时满足.*允许办理/su,
  }
  assert.deepEqual(new Set(Object.keys(topics)), new Set(Object.keys(modelFormulas)))
  for (const [modelTopic, reading] of Object.entries(topics)) {
    const image = await render({ modelTopic }, modelTopic, modelFormulas[modelTopic].title)
    assert.match(image.textContent, reading)
  }
  const kinds = new Set()
  assert.equal(businessFormulas.length, 35)
  for (const row of businessFormulas) {
    const sample = formulaExamples[row.visualGroup][2](0, row.code)
    const data = sample.mini ?? sample
    const kind = ['changes', 'limits', 'steps', 'tracks'].find((key) => data[key]?.length)
    kinds.add(kind)
    const image = await render({ row }, kind, row.title)
    assert.ok(image.textContent.includes('算例示意'))
    if (data.changes) {
      assert.ok(image.querySelector('line[stroke-dasharray]'))
      assert.ok(image.textContent.includes(String(sum(data.changes))))
    } else if (data.limits) {
      assert.ok(image.textContent.includes(`需求 ${data.request} 件`))
      for (const [, label, value] of data.limits) {
        assert.ok(image.textContent.includes(label) && image.textContent.includes(String(value)))
      }
    } else if (data.steps) {
      assert.equal(image.querySelectorAll('circle').length, data.steps.length)
      for (const [label, value] of data.steps) {
        assert.ok(image.textContent.includes(label) && image.textContent.includes(value))
      }
    } else {
      for (const track of data.tracks) {
        assert.ok(image.textContent.includes(track.title))
        for (const segment of track.segments) {
          assert.ok(image.textContent.includes(`${segment.label} ${segment.value}`))
        }
      }
    }
  }
  assert.deepEqual(kinds, new Set(['changes', 'limits', 'steps', 'tracks']))
  const codes = ['F08', 'F09', 'F10', 'P02']
  for (const code of codes) {
    const row = businessFormulas.find((item) => item.code === code)
    await render({ row }, 'limits', code)
  }
})

test('四项任务公式钉住后按编号就地切换，卡片始终只有一个图解', async (t) => {
  const ui = await createReactTestHarness(t)
  const { createElement: h } = await import('react')
  const { default: Badge } = await import('../components/FormulaRefBadge.jsx')
  const codes = ['W01', 'W02', 'W03', 'W04']
  await ui.render(h(Badge, { codes, label: '守恒公式' }))
  const trigger = ui.container.querySelector('button')
  await ui.act(() => trigger.click())
  const panel = document.getElementById(trigger.getAttribute('aria-controls'))
  const options = panel.querySelectorAll('[aria-label="切换公式图解"] label')
  assert.equal(options.length, codes.length)
  for (const [i, code] of codes.entries()) {
    await ui.act(() => options[i].click())
    assert.equal(trigger.getAttribute('aria-pressed'), 'true')
    assert.equal(panel.querySelectorAll('svg.erp-formula-mini-svg').length, 1)
    assert.equal(panel.querySelector('[data-ref-code]').dataset.refCode, code)
    assert.ok(panel.querySelector('svg').getAttribute('aria-label').includes(code))
    const row = businessFormulas.find((item) => item.code === code)
    assert.equal(panel.querySelector('.erp-formula-ref__expression').textContent, row.expression)
    assert.ok(panel.textContent.includes(row.roundingAndBoundary))
  }
  assert.equal(panel.querySelector('a[href]'), null)
})

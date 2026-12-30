import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement } from 'react'
import { installTestDOM, registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { parseDevDocsDiagram } from './devDocsDiagram.mjs'

registerJSXTestLoader()

const architecture = {
  kind: 'architecture',
  title: '职责图',
  layers: [{ title: '业务能力', summary: '调用领域用例', emphasis: true }],
  crosscutting: ['审计'],
}

const groupedArchitecture = {
  ...architecture,
  layers: [
    { title: '交互', summary: '查看可办入口', group: 'interaction' },
    { title: '岗位', summary: '提交办理或审批', group: 'interaction' },
    { title: '业务协同', summary: '交接任务', group: 'operation' },
    { ...architecture.layers[0], group: 'operation', extension: '校验规则', examples: ['检验判定', '确认入库'], boundary: '所属领域确认正式结果' },
    { title: '持久化', summary: '保存正式结果', group: 'data' },
  ],
  integration: {
    title: '系统接入边界',
    paths: {
      direct: { title: '合同直连', from: '合作方人员', through: '遵守正式契约', note: '只读授权数据', status: '已有只读合同', state: 'existing' },
      adapter: { title: '按需翻译', from: '外部系统', through: '字段与语义转换', note: '业务规则由所属领域核验', status: '按需适配 · 未接入', state: 'example' },
    },
    client: { direct: '直接调用 API', sdk: '调用方 SDK', status: '可选 · 按需提取' },
    entry: { title: 'ERP 受控接口', summary: '身份、授权与对象范围' },
    usecase: { title: 'ERP 领域用例', summary: '核验正式结果' },
    targetLayer: '业务能力',
    evidence: [
      { title: '已有实现', summary: '合作方订单只读' },
      { title: '模拟验证', summary: '隔离库回归' },
      { title: '未来接入', summary: 'QMS 待实施' },
    ],
  },
}

const node = {
  kind: 'node',
  title: '入库图',
  input: ['来源单据'],
  node: {
    title: '收货',
    entries: [
      { type: 'human', title: '仓库操作', summary: '<img src="/unsafe">' },
      { type: 'system', title: '登记命令', summary: '显式命令' },
    ],
    rules: ['可办状态'],
    actions: ['产生流水'],
    transaction: '事务保存回执',
  },
  output: ['流水与回执'],
  related: ['相关检验'],
}

const { output: commonOutput, ...entryPaths } = structuredClone(node)
entryPaths.node.entries[0].path = {
  rules: ['只办可入库行'], actions: ['写该行库存流水'], blocked: ['待检行继续等待'], output: ['本行库存流水'],
}
entryPaths.node.entries[1].path = {
  rules: ['核对整单条件'], actions: ['写入库流水与回执'], blocked: ['整单留在本节点'], output: ['整单命令回执'],
}

test('structured diagrams validate both known types and reject unsupported declarations', () => {
  assert.deepEqual(parseDevDocsDiagram(JSON.stringify(architecture)), architecture)
  assert.deepEqual(parseDevDocsDiagram(JSON.stringify(groupedArchitecture)), groupedArchitecture)
  assert.deepEqual(parseDevDocsDiagram(JSON.stringify(node)), node)
  assert.deepEqual(parseDevDocsDiagram(JSON.stringify(entryPaths)), entryPaths)
  const reject = (value, error) => assert.throws(() => parseDevDocsDiagram(JSON.stringify(value)), error)
  assert.throws(() => parseDevDocsDiagram('{bad-json'), /合法 JSON/u)
  assert.throws(() => parseDevDocsDiagram(' '.repeat(16_001)), /16000/u)
  reject({ kind: 'unknown', title: 'test' }, /kind/u)
  reject({ ...architecture, source: { ref: 'https://example.invalid/data' } }, /专用视图链接/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], emphasis: 'false' }] }, /layers\[0\].emphasis/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], group: 'red' }] }, /layers\[0\].group/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], examples: Array(4).fill('动作') }] }, /layers\[0\]\.examples.*最多 3 项/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], examples: [{ href: '/erp' }] }] }, /layers\[0\]\.examples\[0\].*非空文本/u)
  reject({ ...groupedArchitecture, layers: [...groupedArchitecture.layers, architecture.layers[0]] }, /每一层都需声明 group/u)
  reject({ ...groupedArchitecture, layers: [...groupedArchitecture.layers, groupedArchitecture.layers[0]] }, /同组各层须连续排列/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], url: 'local.md' }] }, /未登记字段/u)
  reject({ ...architecture, crosscutting: Array(13).fill('事项') }, /12 项/u)
  reject({ ...architecture, integration: null }, /integration.*需要对象/u)
  const { integration } = groupedArchitecture
  reject({ ...groupedArchitecture, integration: { ...integration, client: { ...integration.client, status: ' ' } } }, /integration\.client\.status.*非空文本/u)
  reject({ ...groupedArchitecture, integration: { ...integration, paths: { direct: integration.paths.direct } } }, /integration\.paths\.adapter.*必填/u)
  reject({ ...groupedArchitecture, integration: { ...integration, paths: { ...integration.paths, adapter: { ...integration.paths.adapter, state: 'approved' } } } }, /integration\.paths\.adapter\.state/u)
  reject({ ...groupedArchitecture, integration: { ...integration, entry: { ...integration.entry, title: '' } } }, /integration\.entry\.title.*非空文本/u)
  reject({ ...groupedArchitecture, integration: { ...integration, usecase: null } }, /integration\.usecase.*需要对象/u)
  reject({ ...groupedArchitecture, integration: { ...integration, evidence: [] } }, /integration\.evidence.*至少一项/u)
  reject({ ...groupedArchitecture, integration: { ...integration, path: '旧的摘要路径' } }, /integration.*未登记字段/u)
  reject({ ...groupedArchitecture, integration: { ...groupedArchitecture.integration, targetLayer: '未知职责' } }, /integration\.targetLayer.*职责名称/u)
  reject({ ...groupedArchitecture, layers: groupedArchitecture.layers.flatMap((layer) => layer.title === integration.targetLayer ? [layer, layer] : [layer]) }, /integration\.targetLayer.*职责名称/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], boundary: ' ' }] }, /layers\[0\]\.boundary.*非空文本/u)
  reject({ ...architecture, layers: [{ ...architecture.layers[0], extension: ' ' }] }, /layers\[0\]\.extension.*非空文本/u)
  reject({ ...node, integration: groupedArchitecture.integration }, /业务节点图.*未登记字段/u)
  reject({ ...node, input: [] }, /input/u)
  reject({ ...node, output: ['字'.repeat(241)] }, /240 字符/u)
  reject({ ...node, node: { ...node.node, entries: [{ ...node.node.entries[0], type: 'arbitrary' }] } }, /node.entries\[0\].type/u)
  reject({ ...entryPaths, output: commonOutput }, /分路节点的结果归各入口/u)
  reject({ ...entryPaths, node: { ...entryPaths.node, entries: [entryPaths.node.entries[0], node.node.entries[1]] } }, /各入口均需声明完整/u)
  const missingOutput = structuredClone(entryPaths)
  delete missingOutput.node.entries[1].path.output
  reject(missingOutput, /node.entries\[1\].path.output 是必填字段/u)
})

test('workbench reading renders diagrams and formal examples without exposing implementation files', async (t) => {
  const dom = installTestDOM()
  const [{ createRoot }, { Markdown }, { DevDocsDiagram }, { default: WorkbenchMarkdown }] = await Promise.all([
    import('react-dom/client'),
    import('../../common/components/markdown/index.jsx'),
    import('./DevDocsDiagram.jsx'),
    import('./WorkbenchMarkdown.jsx'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    dom.restore()
  })
  const textFence = (language, source) => [`\`\`\`${language}`, source, '```'].join('\n')
  const malformed = '{"kind":"other","title":"<script>"}'
  const source = [
    textFence('erp-diagram', JSON.stringify(architecture)),
    textFence('erp-diagram', JSON.stringify(groupedArchitecture)),
    textFence('erp-diagram', JSON.stringify(node)),
    textFence('erp-diagram', JSON.stringify(entryPaths)),
    textFence('erp-diagram', malformed),
    textFence('json', '{ "normal": true }'),
    textFence('go', 'func internalExample() {}'),
    '    hiddenImplementation()',
    '[核对接口约束](../../server/internal/service/implementation.go#L42) · [查看规则](rules.md#conditions)',
    '[查看详情](/__dev/docs?path=server%2Finternal%2Fservice%2Fimplementation%2Ego#L42)',
    '[查看原始详情](https://git.example.com/p/-/%72aw/main/docs/README.md?inline=false)',
    '- [源码：`implementation.go`](../../server/internal/service/implementation.go)',
    '## 下文',
  ].join('\n\n')

  await act(async () => root.render(createElement(Markdown, { source })))
  assert.equal(container.querySelectorAll('figure').length, 0)
  assert.equal(container.querySelectorAll('pre').length, 7)
  assert.match(container.textContent, /hiddenImplementation/u)

  await act(async () => root.render(createElement(WorkbenchMarkdown, { source })))
  assert.equal(container.querySelectorAll('.erp-diagram-view-controls').length, 4)
  for (const drawing of container.querySelectorAll('figure[data-doc-diagram]')) {
    const canvas = drawing.closest('[data-layout="inline"]')
    assert.equal(canvas.querySelectorAll('.erp-diagram-view-controls').length, 1)
    assert.equal(canvas.querySelectorAll('.erp-diagram-view-controls__actions button').length, 9)
    assert.equal(canvas.querySelectorAll('.erp-diagram-view-controls button').length, 10)
    const legend = canvas.querySelector('[data-diagram-legend-target]')
    assert.ok(legend.textContent.trim())
    assert.equal(canvas.querySelector('[data-diagram-legend-action]').getAttribute('aria-controls'), legend.id)
    assert.equal(canvas.querySelector('[data-diagram-layout-action]').disabled, false)
    assert.ok(canvas.querySelector('[data-diagram-export-action]'))
    assert.equal(canvas.querySelector('[role="region"]').getAttribute('aria-label'), `${drawing.getAttribute('aria-label')}画布`)
  }
  const [flat, grouped] = container.querySelectorAll('figure[data-doc-diagram="architecture"]')
  assert.equal(flat.querySelectorAll('[data-emphasis="true"]').length, 1)
  assert.equal(flat.querySelectorAll('[data-layer-group]').length, 0)
  assert.equal(flat.querySelectorAll('[data-layer-extension]').length, 0)
  assert.equal(flat.querySelectorAll('[aria-label="系统接入边界"]').length, 0)
  assert.deepEqual([...grouped.querySelectorAll('.erp-doc-diagram__group-title')].map(({ textContent }) => textContent), [
    '交互与岗位', '协同与业务能力', '数据与持久化',
  ])
  assert.deepEqual([...grouped.querySelectorAll('.erp-doc-diagram__layer > strong')].map(({ textContent }) => textContent), groupedArchitecture.layers.map(({ title }) => title))
  assert.deepEqual([...grouped.querySelectorAll('[data-emphasis] .erp-doc-diagram__layer-examples li')].map(({ textContent }) => textContent), ['检验判定', '确认入库'])
  assert.match(grouped.querySelector('.erp-doc-diagram__layer-order').textContent, /职责阅读顺序.*从上到下/u)
  const constraints = grouped.querySelector('[aria-label="贯穿各层"]')
  const integration = grouped.querySelector('[aria-label="系统接入边界"]')
  assert.match(constraints.textContent, /适用于全部职责层.*审计/su)
  assert.equal(integration?.nextElementSibling === constraints, true)
  assert.equal(integration.querySelectorAll('button').length, 0)
  const assertExchange = (diagram) => {
    assert.equal(diagram.querySelectorAll('[data-layer-extension]').length, 1)
    assert.equal(diagram.querySelector('[data-exchange-target] [data-layer-extension]').textContent, '可扩展 · 校验规则')
    const { paths, client, entry, usecase, targetLayer, evidence } = groupedArchitecture.integration
    assert.ok(diagram.querySelector('.erp-doc-diagram__exchange .erp-doc-diagram__scope').textContent.includes('L4 业务能力'))
    const modes = diagram.querySelector('[aria-label="调用方式"]')
    assert.deepEqual([...modes.children].map((item) => item.textContent), [client.direct, '或', client.sdk + client.status])
    assert.ok(modes.nextElementSibling.classList.contains('erp-doc-diagram__exchange-join'))
    assert.deepEqual([...diagram.querySelectorAll('[data-exchange-path]')].map(({ dataset }) => dataset.exchangePath), ['direct', 'adapter'])
    for (const [key, details] of Object.entries(paths)) {
      const path = diagram.querySelector(`[data-exchange-path="${key}"]`)
      for (const text of [details.title, details.from, details.through, details.status]) assert.ok(path.textContent.includes(text))
    }
    assert.ok(diagram.querySelector('.erp-doc-diagram__exchange-join').textContent.includes('任一路径均经受控入口'))
    assert.ok(diagram.querySelector('.erp-doc-diagram__controlled-interface').textContent.includes(entry.title))
    assert.ok(diagram.querySelector('[data-exchange-source]').textContent.includes(usecase.title))
    assert.ok(diagram.querySelector('[data-exchange-target]').textContent.includes(targetLayer))
    assert.ok(diagram.querySelector('.erp-doc-diagram__exchange-target').textContent.includes(targetLayer))
    assert.deepEqual([...diagram.querySelectorAll('.erp-doc-diagram__exchange-evidence dt')].map(({ textContent }) => textContent), evidence.map(({ title }) => title))
    assert.equal(diagram.querySelectorAll('.erp-doc-diagram__exchange-connector').length, 1)
  }
  assertExchange(grouped)
  assert.equal(grouped.querySelectorAll('.erp-doc-diagram__next').length, 0)
  const figure = container.querySelector('figure[data-doc-diagram="node"]')
  assert.equal(figure.querySelectorAll('ol > li .erp-doc-diagram__entry').length, 2)
  assert.deepEqual([...figure.querySelectorAll('[data-node-stage]')].map(({ dataset }) => dataset.nodeStage), ['input', 'operation', 'output'])
  assert.deepEqual([...figure.querySelectorAll('[data-entry-type]')].map(({ dataset }) => dataset.entryType), ['human', 'system'])
  assert.match(figure.textContent, /输入.*人工办理.*受控系统.*规则.*动作.*输出.*关联对象/su)
  assert.match(figure.textContent, /<img src="\/unsafe">/u)
  const lanes = container.querySelector('[data-entry-paths] [data-entry-path-count="2"]')
  assert.match(lanes.parentElement.previousElementSibling.textContent, /可办状态.*产生流水/su)
  const [human, system] = lanes.querySelectorAll('.erp-doc-diagram__entry-path')
  assert.deepEqual([...human.querySelectorAll('dt')].map((term) => term.textContent), ['条件', '办理', '未满足时', '读回结果'])
  assert.equal(human.lastElementChild.querySelector('dd')?.textContent, '本行库存流水')
  assert.equal(system.lastElementChild.querySelector('dd')?.textContent, '整单命令回执')
  assert.equal(container.querySelectorAll('img, script').length, 0)
  assert.equal(container.querySelector('.erp-doc-diagram--invalid').textContent, '图示无法显示，请查阅本节说明。')
  assert.deepEqual([...container.querySelectorAll('pre code')].map(({ textContent }) => textContent.trim()), ['{ "normal": true }'])
  assert.deepEqual([...container.querySelectorAll('a')].map((item) => item.getAttribute('href')), ['rules.md#conditions'])
  assert.match(container.textContent, /核对接口约束/u)
  assert.doesNotMatch(container.textContent, /internalExample|hiddenImplementation|implementation\.go/u)
  assert.equal([...container.querySelectorAll('h2')].at(-1).id, '下文')

  let changedPath
  await act(async () => root.render(createElement(DevDocsDiagram, {
    source: JSON.stringify(groupedArchitecture),
    activePath: 'direct',
    onPathChange: (path) => { changedPath = path },
    onSelectLayer: () => {},
  })))
  const interactive = container.querySelector('figure')
  assertExchange(interactive)
  assert.equal(interactive.querySelector('button[data-exchange-path="direct"]')?.getAttribute('aria-pressed'), 'true')
  await act(async () => interactive.querySelector('button[data-exchange-path="adapter"]').click())
  assert.equal(changedPath, 'adapter')
})

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('../../', import.meta.url))

function files(directory, extensions) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'archive') return []
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return files(file, extensions)
    return entry.isFile() && extensions.includes(path.extname(file)) ? [file] : []
  })
}

test('图例分类名称和画布连线入口只由共享组件维护', () => {
  const base = path.join(root, 'web/src')
  const violations = []
  for (const file of files(base, ['.jsx', '.js', '.mjs', '.tsx', '.ts'])) {
    if (/\.test\./u.test(file)) continue
    const name = path.relative(base, file)
    const source = readFileSync(file, 'utf8')
    if (name !== 'common/components/diagram/diagramConnections.mjs' &&
        /['"`>](?:推进流|数据与账据流)(?:['"`<]| · )/u.test(source)) violations.push(name)
    if (name !== 'common/components/diagram/DiagramConnections.jsx' &&
        /\bdata-line-kind\s*=|aria-label=["']画布图例["']|className=["']erp-connections__keys\b/u.test(source)) violations.push(name)
  }
  assert.deepEqual(violations, [], '业务分类复用 FLOW_LABELS，画布连线通过 ConnectionLegendPanel 展示')
})

test('任务标签、阶段、岗位动作与原位图例使用同一组明暗主题路线色', () => {
  const postcss = createRequire(path.join(root, 'web/package.json'))('postcss')
  const read = (file) => readFileSync(path.join(root, 'web/src', file), 'utf8')
  const flow = 'dev-workbench/components/flow-state'
  const task = 'erp/components/workflow'
  const colors = {
    mainline: 'primary-strong', blocking_branch: 'warning-text',
    exception_route: 'visual-danger-text', non_blocking_branch: 'visual-success-text',
  }
  const tags = postcss.parse(read(`${task}/workflowTaskStatusTag.css`))
  const designer = postcss.parse(read(`${flow}/businessChainDesigner.css`))
  const scene = postcss.parse(read(`${flow}/businessScenarioMap.css`))
  function values(sheet, selector, property) {
    const found = []
    sheet.walkRules((rule) => {
      if (rule.selectors.includes(selector)) rule.walkDecls(property, (decl) => found.push(decl.value))
    })
    return found
  }
  for (const [sheet, prefix, attribute, variable] of [
    [designer, '.erp-chain-design__node', 'data-route-role', '--chain-route-color'],
    [designer, '.erp-chain-route__sample', 'data-route-role', '--chain-route-color'],
    [designer, '.erp-chain-route__row ', 'data-route-role', '--chain-route-color'],
    [tags, '.erp-task-status-tag', 'data-route-role', '--task-route-color'],
    [scene, '.erp-scene__stage', 'data-route-role', '--scene-route-color'],
    [scene, '.erp-scene__lanes ', 'data-route-role', '--scene-route-color'],
    [scene, '.erp-scene__drawing ', 'data-node-category', '--scene-route-color'],
  ]) {
    const tones = new Set()
    for (const [role, token] of Object.entries(colors)) {
      const selector = `${prefix}[${attribute}="${role}"]`
      const declarations = values(sheet, selector, variable)
      assert.deepEqual(declarations, [`var(--erp-${token})`], selector)
      tones.add(declarations[0])
    }
    assert.equal(tones.size, 4, prefix)
  }
  assert.deepEqual(values(tags, '.erp-task-status-tag.ant-tag[data-route-role]', 'color'), ['var(--task-route-color)'])
  assert.deepEqual(values(scene, '.erp-scene__hint b', 'color'), ['var(--scene-route-color)'])
  assert.deepEqual(values(scene, '.erp-scene__lanes button', 'color'), ['var(--scene-route-color)'])
  assert.match(values(scene, '.erp-scene__route .erp-scene__stage', 'border').join(''), /var\(--scene-route-color\)/u)
  for (const file of ['BusinessScenarioMap', 'BusinessSceneLanes']) {
    assert.match(read(`${flow}/${file}.jsx`), /data-route-role=\{item\.routeRole\}/u)
  }
  for (const file of ['WorkflowTaskHandlingChain', 'WorkflowBusinessChain', 'TrackingRelatedWork']) {
    assert.match(read(`${task}/${file}.jsx`), /<WorkflowTaskRouteTag\b/u)
  }
  assert.match(read(`${task}/WorkflowTaskRouteTag.jsx`), /data-route-role=\{key\}/u)
  const legend = read(`${flow}/BusinessChainLegend.jsx`)
  assert.match(legend, /WorkflowTaskDiscoveryCatalog\.route_roles/u)
  assert.match(legend, /<RouteLegend controls=\{controls\}/u)
  assert.match(legend, /<RouteExample controls=\{controls\}/u)
  assert.match(read('dev-workbench/components/DevLegendExamples.jsx'), /type === 'symbols' && <BusinessChainLegendReference/u)
  assert.match(read(`${flow}/BusinessChainDesignCanvas.jsx`), /data-route-role=\{readingSingleChain \? node\.routeRole : undefined\}/u)
  for (const [selector, prop] of [
    ['.erp-chain-route__sample', 'border'],
    ['.erp-chain-design__node[data-route-lit]', 'outline'],
    ['.erp-chain-route__row [data-example-node][data-related="true"]', 'outline'],
  ]) assert.deepEqual(values(designer, selector, prop), ['1px solid var(--chain-route-color)'])
  const map = read(`${flow}/BusinessScenarioMap.jsx`)
  assert.match(map, /label: '任务路线'/u)
  assert.match(map, /category:\s*routeRole\b/u)
  assert.match(map, /connectionLegend=\{connections\}/u)
  assert.match(read('common/components/diagram/DiagramConnections.jsx'), /data-node-category=\{category && type\}/u)
})

test('状态机、决策与公式、节点血缘和单次审批泳道保留各自记法', () => {
  const base = path.join(root, 'web/src/dev-workbench')
  for (const file of [
    'components/flow-state/StateRulesView.jsx',
    'components/flow-state/DecisionRulesView.jsx',
    'components/flow-state/BusinessFormulasView.jsx',
    'pages/modeling/NodeReader.jsx',
    'components/flow-state/RuntimeView.jsx',
    'components/flow-state/TaskSwimlanes.jsx',
  ]) {
    assert.doesNotMatch(readFileSync(path.join(base, file), 'utf8'), /WorkflowTaskRouteTag|data-route-role|nodeCategories/u, file)
  }
})

test('current documentation and workbench guidance keep diagrams valid and bounded', async () => {
  const requireFromWeb = createRequire(path.join(root, 'web/package.json'))
  const { Window } = requireFromWeb('happy-dom')
  const window = new Window()
  Object.assign(globalThis, { window, document: window.document, Element: window.Element, SVGElement: window.SVGElement })
  try {
    const { default: mermaid } = await import(pathToFileURL(requireFromWeb.resolve('mermaid')).href)
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
    const diagrams = files(path.join(root, 'docs'), ['.md']).flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return [...source.matchAll(/```mermaid[^\n]*\n([\s\S]*?)```/gu)].map((match) => ({
        name: `${path.relative(root, file)}:${source.slice(0, match.index).split('\n').length}`,
        source: match[1].trim(),
      }))
    })
    // Literal guidance is checked without evaluating page modules or generated runtime graphs.
    for (const file of files(path.join(root, 'web/src/dev-workbench'), ['.jsx', '.mjs'])) {
      if (file.endsWith('.test.mjs')) continue
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/`((?:flowchart|graph|sequenceDiagram|stateDiagram-v2)\b[^`]*?)`/gu)) {
        if (match[1].includes('${')) continue
        diagrams.push({ name: path.relative(root, file), source: match[1] })
      }
    }
    assert(diagrams.length > 0, 'no diagrams checked')
    for (const diagram of diagrams) {
      await assert.doesNotReject(() => mermaid.parse(diagram.source), diagram.name)
      if (!/^(?:flowchart|graph)\b/u.test(diagram.source)) continue
      const parsed = await mermaid.mermaidAPI.getDiagramFromText(diagram.source)
      const nodes = parsed.db.getVertices().size
      const edges = parsed.db.getEdges().length
      assert(nodes > 0 && nodes <= 12, `${diagram.name}: ${nodes} nodes; split into overview and focused topics (max 12)`)
      assert(edges <= 18, `${diagram.name}: ${edges} edges; split independent questions (max 18)`)
    }
  } finally {
    await window.happyDOM.close()
  }
})

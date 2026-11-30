import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fitNativeDiagramZoom } from '../../common/components/diagram/mermaidViewport.mjs'
import { projectGraphPreviewHeight } from './devProjectGraphLayout.mjs'
import {
  DEV_DEVELOPMENT_RESOURCES_VIEWS,
  DEV_PROJECT_GRAPH_EXAMPLES,
  DEV_PROJECT_GRAPH_GROUPS,
  DEV_PROJECT_GRAPH_MODELS,
  DEV_PROJECT_GRAPH_READING,
  DEV_PROJECT_GRAPH_TOPIC_GROUPS,
} from './devRelationshipPerspectives.mjs'
import { DEV_SECONDARY_NAV_ITEMS } from './devRoutes.mjs'
import {
  DEV_SYSTEM_ARCHITECTURE_FULL,
  DEV_SYSTEM_ARCHITECTURE_SECTIONS,
  DEV_SYSTEM_ARCHITECTURE_SOURCES,
} from './devSystemArchitecture.mjs'

test('project graph catalogue distinguishes direction and hierarchy and assigns every example once', () => {
  assert.deepEqual(DEV_DEVELOPMENT_RESOURCES_VIEWS, [
    { value: 'tools', label: '工具清单' },
    { value: 'relationships', label: '项目关系图' },
  ])
  assert.deepEqual(DEV_PROJECT_GRAPH_GROUPS.map(({ label, models }) => [label, models]), [
    ['有向图', ['dag', 'cycle']], ['无向图', ['undirected']], ['层级结构', ['tree']],
  ])
  const examples = Object.values(DEV_PROJECT_GRAPH_MODELS).flatMap((model) => model.examples)
  assert.equal(new Set(examples).size, examples.length)
  assert.deepEqual(examples.toSorted(), Object.keys(DEV_PROJECT_GRAPH_EXAMPLES).toSorted())
  assert.deepEqual(Object.keys(DEV_PROJECT_GRAPH_READING).toSorted(), examples.toSorted())
  const topics = DEV_PROJECT_GRAPH_TOPIC_GROUPS.flatMap((group) => group.examples)
  assert.equal(new Set(topics).size, topics.length)
  assert.deepEqual(topics.toSorted(), examples.toSorted(), '主题目录覆盖全部既有图例，名称与内容仍读取同一登记')
  assert.match(DEV_PROJECT_GRAPH_MODELS.tree.definition, /DAG 的特例/u)
})

test('project graph examples keep stable nodes, valid links and bounded topology', () => {
  const routes = new Set(DEV_SECONDARY_NAV_ITEMS.map(({ route }) => route))
  for (const example of Object.values(DEV_PROJECT_GRAPH_EXAMPLES)) {
    const ids = new Set(example.nodes.map(({ id }) => id))
    assert.equal(ids.size, example.nodes.length)
    assert(example.nodes.length > 0 && example.nodes.length <= 12)
    assert(example.edges.length + Number(Boolean(example.referenceEdge)) <= 18)
    for (const node of example.nodes) {
      assert.match(node.id, /^[A-Za-z][A-Za-z0-9_]*$/u)
      assert(node.label && node.description)
    }
    for (const edge of [...example.edges, ...example.referenceEdge ? [example.referenceEdge] : []]) {
      assert(ids.has(edge.from) && ids.has(edge.to))
    }
    for (const destination of example.destinations) {
      const url = new URL(destination.route, 'https://workbench.local')
      assert(routes.has(url.pathname), destination.route)
      const path = url.searchParams.get('path')
      if (path) assert(existsSync(new URL(`../../../../${path}`, import.meta.url)), path)
    }
  }
})

test('project graph examples keep workflow, permission and evidence boundaries visible', () => {
  const description = (key) => DEV_PROJECT_GRAPH_EXAMPLES[key].nodes.map((node) => node.description).join('\n')
  assert.match(description('business'), /任务 done 不等于事实 posted/u)
  assert.match(description('access'), /后端权限与单据状态/u)
  assert.match(DEV_PROJECT_GRAPH_EXAMPLES.ci.caption, /以当前流水线为准/u)
  assert.match(DEV_PROJECT_GRAPH_EXAMPLES.delivery.caption, /不表示.*部署或验收/u)
  assert.match(DEV_PROJECT_GRAPH_EXAMPLES.association.caption, /不据此推断先后或后端授权/u)
  assert.match(DEV_PROJECT_GRAPH_EXAMPLES.integration.caption, /尚未开放.*不代表测试通过/u)
  assert.match(description('integration'), /actor 取已验证身份/u)
  assert.match(description('integration'), /request_id 不作为幂等凭据/u)
})

test('complete system architecture keeps valid sections, evidence and separate workflow and fact nodes', () => {
  const routes = new Set(DEV_SECONDARY_NAV_ITEMS.map(({ route }) => route))
  const fullIds = new Set(DEV_SYSTEM_ARCHITECTURE_FULL.nodes.map(({ id }) => id))
  assert.equal(fullIds.size, DEV_SYSTEM_ARCHITECTURE_FULL.nodes.length)
  assert.deepEqual(DEV_SYSTEM_ARCHITECTURE_SECTIONS.map(({ id }) => id), ['entry', 'application', 'domains', 'storage', 'delivery'])
  for (const section of DEV_SYSTEM_ARCHITECTURE_SECTIONS) {
    const ids = new Set(section.nodes.map(({ id }) => id))
    assert(section.nodes.length <= 12)
    assert(section.edges.length <= 18)
    assert(section.edges.every(({ from, to }) => ids.has(from) && ids.has(to)))
  }
  const usedSources = new Set()
  for (const node of [...DEV_SYSTEM_ARCHITECTURE_FULL.nodes, ...DEV_PROJECT_GRAPH_EXAMPLES.architecture.nodes]) {
    assert(node.sources.length > 0, node.id)
    for (const key of node.sources) {
      assert(DEV_SYSTEM_ARCHITECTURE_SOURCES[key], key)
      usedSources.add(key)
    }
  }
  for (const [key, source] of Object.entries(DEV_SYSTEM_ARCHITECTURE_SOURCES)) {
    assert(usedSources.has(key), key)
    if (source.path) assert(existsSync(new URL(`../../../../${source.path}`, import.meta.url)), source.path)
    if (source.route) assert(routes.has(source.route), source.route)
  }
  const { edges } = DEV_SYSTEM_ARCHITECTURE_FULL
  assert(edges.every(({ from, to }) => fullIds.has(from) && fullIds.has(to)))
  assert.deepEqual(edges.filter(({ from }) => from === 'workflow').map(({ to }) => to), ['reporting'])
  assert(!DEV_PROJECT_GRAPH_EXAMPLES.architecture.edges.some(({ from, to }) => from === 'workbench' || to === 'workbench'))
})

test('project graph design preview uses the same catalogue, examples and registered node identities', () => {
  const source = readFileSync(new URL('../../../../docs/product/ui-design/index.html', import.meta.url), 'utf8')
  const snapshot = (name) => {
    const match = source.match(new RegExp(`const ${name} = ([^\\n]+);\\n`, 'u'))
    assert(match, `设计稿缺少 ${name}`)
    return JSON.parse(match[1])
  }
  assert.deepEqual(snapshot('devProjectGraphModels'), DEV_PROJECT_GRAPH_MODELS)
  assert.deepEqual(snapshot('devProjectGraphExamples'), DEV_PROJECT_GRAPH_EXAMPLES)
  assert.deepEqual(snapshot('devProjectGraphReading'), DEV_PROJECT_GRAPH_READING)
  assert.deepEqual(snapshot('devProjectGraphGroups'), DEV_PROJECT_GRAPH_GROUPS)
  assert.deepEqual(snapshot('devProjectGraphTopicGroups'), DEV_PROJECT_GRAPH_TOPIC_GROUPS)
  assert.deepEqual(snapshot('devSystemArchitectureSections'), DEV_SYSTEM_ARCHITECTURE_SECTIONS)
  assert.deepEqual(snapshot('devSystemArchitectureFull'), DEV_SYSTEM_ARCHITECTURE_FULL)
  assert.deepEqual(snapshot('devSystemArchitectureSources'), DEV_SYSTEM_ARCHITECTURE_SOURCES)
  const positions = snapshot('devProjectGraphPositions')
  for (const [key, example] of Object.entries(DEV_PROJECT_GRAPH_EXAMPLES)) {
    assert.deepEqual(Object.keys(positions[key]).toSorted(), example.nodes.map(({ id }) => id).toSorted())
    assert(Object.values(positions[key]).every((point) => point.length === 4 && point.every((coordinate) => coordinate >= 0 && coordinate <= 1)))
  }
  assert.match(source, /项目关系主题/u)
  assert.match(source, /data-dev-project-example/u)
  assert.match(source, /data-action="dev-project-graph-node"/u)
  assert.match(source, /data-action="dev-project-reading"/u)
  assert.match(source, /data-dev-project-search/u)
  for (const helper of [projectGraphPreviewHeight, fitNativeDiagramZoom]) {
    const snapshot = helper.toString().split('\n').map((line) => `    ${line}`).join('\n')
    assert(source.includes(snapshot), `独立交互稿应同步正式画布计算 ${helper.name}`)
  }
  assert.match(source, /\.dev-project-models \{ display:grid; grid-template-columns:200px minmax\(0,1fr\)/u)
})

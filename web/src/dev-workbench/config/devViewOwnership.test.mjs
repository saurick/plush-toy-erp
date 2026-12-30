import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { buildBusinessChainDesignLibrary } from './devBusinessChainDesign.mjs'
import { buildBusinessComposition, modelEntryKind } from './devBusinessComposition.mjs'
import { buildBusinessScenes, PRODUCTION_SCENE } from './devBusinessScenes.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { archiveDetail, archiveTabs } from './devNodeArchive.mjs'
import { sceneActionMapping } from './devSceneActionMapping.mjs'
import { businessChainActionFacts } from './devBusinessChainProjection.mjs'
import { viewOwnershipIssues } from './devViewOwnership.mjs'

test('控制台完整视图只在指定入口挂载', () => {
  const root = new URL('../', import.meta.url)
  const files = readdirSync(root, { recursive: true })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => /\.(?:jsx?|mjs)$/u.test(path) && !path.includes('.test.') && path !== 'config/devViewOwnership.mjs')
  assert.ok(files.includes('pages/modeling/NodeReader.jsx'))
  assert.deepEqual(files.flatMap((path) => viewOwnershipIssues(path, readFileSync(new URL(path, root), 'utf8'))), [])
})

test('重命名导入和直接挂载均受限，注释和普通说明不触发', () => {
  const reader = 'pages/modeling/NodeReader.jsx'
  for (const source of [
    "import { buildDevFlowStateRuleGraph as draw } from './graph.mjs'",
    "import Switcher from '../../components/WorkbenchReadingViews.jsx'",
    '<TaskFulfillmentGuide />',
    '<SceneActionMapping />',
    "import Review from './SceneActionMapping.jsx'",
    "const view = import('./SceneActionMapping.jsx')",
    '<FulfillmentChainCanvas />',
    '<FinanceRelationshipsView />',
    '<ChainApprovalDetails />',
    '<Rules.DecisionTable />',
  ]) {
    assert.equal(viewOwnershipIssues(reader, source).length, 1, source)
  }
  const flow = 'components/flow-state/'
  assert.deepEqual(viewOwnershipIssues(`${flow}BusinessScenarioMap.jsx`, '<SceneActionMapping />'), [])
  assert.equal(viewOwnershipIssues(`${flow}BusinessChainDesigner.jsx`, '<SceneActionMapping />').length, 1)
  assert.deepEqual(viewOwnershipIssues(reader, "// DecisionTable\n'ChainApprovalDetails'"), [])
  assert.deepEqual(viewOwnershipIssues('pages/modeling/NodeArchivePanes.jsx', '<DecisionTable />'), [])
})

test('全库档案按动作和载体归位，准入计数只取直接绑定的决策表', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const entries = buildBusinessComposition(catalog, library, buildBusinessScenes(catalog, library))
  assert.ok(library.nodes.length)
  for (const node of library.nodes) {
    const entry = entries.get(node.id)
    const detail = archiveDetail(catalog, library, entries, entry)
    const labels = detail.actions.length
      ? ['契约全貌', '准入规则', '状态跃迁', '协同分工', '账本事实', '验证依据']
      : modelEntryKind(node) === 'object' ? ['对象全貌', '生命周期'] : ['环节全貌', '协同引用']
    const tabs = archiveTabs(detail)
    assert.deepEqual(tabs.map(({ label }) => label.replace(/ \([1-9]\d*\)$/u, '')), labels, node.id)
    if (!detail.actions.length) continue
    // 引用沿用正式动作契约，分组只合并成员直接绑定的表。
    const sources = detail.members.length ? detail.actions.map((part) => part.entry) : [entry.actionSource || entry]
    const keys = sources.flatMap((item) => item.contract.tables.map((table) => table.key))
    const expected = detail.members.length ? [...new Set(keys)] : keys
    assert.deepEqual(detail.tables.map((item) => item.value.key), expected, node.id)
    assert.equal(tabs[1].label, expected.length ? `准入规则 (${expected.length})` : '准入规则', node.id)
  }
})

test('L1 全部业务链都有可走线的阶段，分支不占用同一格', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const scenes = buildBusinessScenes(catalog, library)
  assert.equal(scenes.length, 11)
  for (const scene of scenes) {
    const keys = new Set(scene.routes.map((item) => item.key))
    assert.equal(keys.size, scene.routes.length)
    assert.ok(keys.size >= 2 && keys.size <= 6, scene.key)
    const slots = new Set()
    for (const { branch } of scene.branches) {
      assert.ok(keys.has(branch.at), scene.key)
      assert.ok(['above', 'below'].includes(branch.side))
      if (branch.next) assert.ok(keys.has(branch.next), scene.key)
      const slot = `${branch.at}:${branch.side}`
      assert.ok(!slots.has(slot), slot)
      slots.add(slot)
    }
    assert.ok(scene.sections.every((item) => item.title && item.hint && item.rows.length))
    if (scene.key !== PRODUCTION_SCENE) {
      const { steps } = library.chainDefinitions.get(scene.key)
      const actualSteps = scene.sections.flatMap((item) => item.rows.map((row) => row.stepKey)).sort()
      const expectedSteps = steps.map((step) => step.key).sort()
      assert.deepEqual(actualSteps, expectedSteps, scene.key)
    }
  }
})

test('动作对应表覆盖每条链的登记动作，接续按对象匹配，状态按对象分组', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const scenes = buildBusinessScenes(catalog, library)
  const composition = buildBusinessComposition(catalog, library, scenes)
  for (const scene of scenes) {
    const mappings = sceneActionMapping(scene, composition, catalog)
    const keys = new Set([...mappings.values()].flatMap(({ steps }) =>
      steps.filter(({ chain }) => chain === scene.key).map(({ key }) => key)))
    const chain = library.chainDefinitions.get(scene.key)
    assert.deepEqual(keys, new Set(chain.steps.map(({ key }) => key)), chain.key)
    for (const step of chain.steps) {
      const facts = businessChainActionFacts(catalog, chain, step)
      assert.deepEqual(facts.successors, chain.steps.filter((item) => item !== step && item.fromNodeKey === step.toNodeKey))
      if (step.key === 'effective_bom:calls_domain_command:material_request') {
        assert.deepEqual(facts.before, ['工程用料审批 · 待老板审核、待财务审核', '销售订单 · 已生效', 'BOM 版本 · 生效'])
        assert.deepEqual(facts.after, ['工程用料审批 · 待财务审核、已批准采购'])
      }
    }
  }
})

test('阶段路线不嵌入固定玩具样例', () => {
  for (const path of ['./devBusinessScenes.mjs', '../components/flow-state/BusinessScenarioMap.jsx']) {
    assert.doesNotMatch(readFileSync(new URL(path, import.meta.url), 'utf8'), /100 只熊|(?:97|100) 只/u)
  }
})

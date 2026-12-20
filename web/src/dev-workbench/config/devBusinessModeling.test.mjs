import assert from 'node:assert/strict'
import test from 'node:test'
import { checkBusinessPath } from './devBusinessComposition.mjs'
import { buildBusinessChainDesignLibrary } from './devBusinessChainDesign.mjs'
import { buildBusinessScenes } from './devBusinessScenes.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { DEV_FLOW_MODEL_DEFAULT_CHAIN, devFlowModelURL } from './devRoutes.mjs'
import { compareModelPaths, modelSubprocesses, registeredModelReference } from './devBusinessModeling.mjs'
import { resolveDevFlowExplorerEntry } from '../pages/devFlowExplorerNavigation.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const chain = library.chainDefinitions.get(DEV_FLOW_MODEL_DEFAULT_CHAIN)
const scenes = buildBusinessScenes(catalog, library)
const reference = (key) => registeredModelReference(library.chainDefinitions.get(key), library, scenes.find((scene) => scene.key === key))
const { path } = reference(chain.key)
const processes = modelSubprocesses(chain, library)

test('采购组合沿登记的正常验收路径，审批继续使用正式子流程', () => {
  assert.equal(path.length, 6)
  assert.equal(path[0], 'step:purchase_approval:creates_fact_draft:purchase_receipt')
  assert.equal(path.at(-1), 'step:purchase_payable_draft:posts_fact:purchase_payable')
  assert.equal(checkBusinessPath(library, path).matched, true)
  assert.equal(processes.length, 1)
  assert.equal(processes[0].key, 'material_supply/purchase_order_approval')
  assert.ok(processes[0].edges.some(({ branchLabel }) => /驳回/u.test(branchLabel)))
  assert.equal(reference(chain.key).source.key, 'happy_path')
  assert.match(reference(chain.key).scope, /待检及拒收/u)
})

test('生产参考取收仓环节的草稿与过账，质检及返工仍沿原登记分支查阅', () => {
  const production = reference('production_to_inventory')
  assert.equal(production.source.key, 'receive')
  assert.deepEqual(production.path, production.source.rows.slice(0, 2).map(({ nodeID }) => nodeID))
  assert.match(production.scope, /包装移交须核对收仓与质量放行/u)
  assert.equal(checkBusinessPath(library, production.path).matched, true)
  assert.equal(reference('purchase_quality_disposition'), null)
})

test('从界面带入具体定义，错误场景、分组与混合实例参数拒绝打开', () => {
  const params = new URL(devFlowModelURL(chain.key, path[2]), 'https://workbench.invalid').searchParams
  const result = resolveDevFlowExplorerEntry(params, catalog, library)
  assert.equal(result.modeling.chain, chain)
  assert.equal(result.modeling.ref, path[2])
  for (const [key, value] of [
    ['model', 'invalid'],
    ['ref', 'step:purchase_order:starts_process:purchase_approval'],
    ['ref', 'node:purchase_order'],
    ['task_id', '1'],
  ]) {
    const invalid = new URLSearchParams(params)
    invalid.set(key, value)
    assert.match(resolveDevFlowExplorerEntry(invalid, catalog, library).error, /组合入口已失效/u)
  }
})

test('只读对照得出具体动作与位置，拒绝无登记的候选或基线', () => {
  const result = compareModelPaths(library, path, path.slice(0, -1))
  assert.equal(result.check.matched, true)
  assert.deepEqual(result.changes, [{ position: 6, before: path[5], after: undefined }])
  assert.match(compareModelPaths(library, path, ['unregistered']).error, /未登记的具体动作/u)
  assert.match(compareModelPaths(library, ['node:purchase_order'], path).error, /未登记的具体动作/u)
})

test('候选跳过入库或复用同一节点时保留未匹配结果', () => {
  const skipped = compareModelPaths(library, path, [path[2], path[4]])
  assert.equal(skipped.check.matched, false)
  const repeated = compareModelPaths(library, path, [path[2], path[3], path[2]])
  assert.equal(repeated.check.matched, false)
  assert.match(repeated.check.issue, /重复节点/u)
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PURCHASE_RECEIPT_STEPS } from '../../common/consts/purchaseReceiptSteps.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { buildBusinessScenes } from './devBusinessScenes.mjs'
import { layoutScenarioRoute } from '../components/flow-state/businessScenarioMapLayout.mjs'
import { buildBusinessChainDesignLibrary } from './devBusinessChainDesign.mjs'
import { checkBusinessPath, inspectConnection } from './devBusinessComposition.mjs'
import { BUSINESS_CONNECTION_RULES_PATH, checkBusinessConnectionRule, readBusinessConnectionRules } from './devBusinessConnectionRules.mjs'

const markdown = readFileSync(new URL(`../../../../${BUSINESS_CONNECTION_RULES_PATH}`, import.meta.url), 'utf8')
const rules = readBusinessConnectionRules(markdown)
const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)

test('九类规则及核对项从正式文档同源读取，登记表不完整时不接受部分规则', () => {
  assert.deepEqual([...rules.values()].map(({ label }) => label), [
    '顺序连接', '条件分支', '并行连接', '汇合连接', '循环连接', '异常回接', '数据供给', '引用关系', '过账后纠正',
  ])
  assert.deepEqual(rules.get('join').fields.map(({ key }) => key), ['condition', 'inputs', 'basis'])
  assert.equal(readBusinessConnectionRules(markdown.replace('node-connection-loop', 'node-connection-unknown')).size, 0)
  assert.equal(readBusinessConnectionRules(markdown.replace('condition,target,exit,basis', 'condition,target,typo,basis')).size, 0)
})

test('示例从规范读取方向、分流与回路，缺少条件、错误回接或假汇合必须报缺', () => {
  const changed = (before, after) => readBusinessConnectionRules(markdown.replace(before, after))
  assert.equal(changed('（按实收行）→', '（按收货行）→').get('sequence').paths[0].label, '按收货行')
  assert.equal(changed('来料检验（拒收）', '来料检验（）').size, 0)
  assert.equal(changed('来料检验（拒收）', '来料检验（合格）').size, 0)
  assert.equal(changed('生产下达（分别办理）→ 包材确认', '其他起点（分别办理）→ 包材确认').size, 0)
  assert.equal(changed('收仓已过账（条件齐备）→ 包装开工', '收仓已过账（条件齐备）→ 移交包装').size, 0)
  assert.equal(changed('补料入库（复查）→ 核对齐套', '补料入库（复查）→ 领料').size, 0)
  assert.equal(changed('（可领）→ 领料。', '').size, 0)
  assert.deepEqual(rules.get('reference').paths, [{ from: '到货记录', label: '追溯来源', to: '原采购订单' }])
  assert.deepEqual(rules.get('supply').paths.map(({ to }) => to), ['齐套核对'])
  assert.deepEqual(rules.get('correction').paths.map(({ from }) => from), ['已过账入库'])
  const inputs = rules.get('join').paths
  assert.deepEqual(rules.get('parallel').paths.map(({ to }, i) => [to, inputs[i].from]), [
    ['先检后入库', '收仓已过账'], ['包材确认', '包材已确认'],
  ])
})

test('异常回接只返回原检验环节，报废终点与正常出口分开，缺路或错误回接拒绝整表', () => {
  const example = rules.get('exception-return')
  assert.deepEqual(example.paths, [
    { from: '成品检验', label: '合格', to: '待入库' },
    { from: '成品检验', label: '不合格', to: '异常处置' },
    { from: '异常处置', label: '返工后', to: '成品检验' },
    { from: '异常处置', label: '报废', to: '原批终止' },
  ])
  const parse = (text) => readBusinessConnectionRules(markdown.replace(example.example, text))
  for (const wrong of [
    '异常处置（返工后）→ 重新检验。异常处置（报废）→ 原批终止。',
    example.example.replace('成品检验（不合格）→ 异常处置。', ''),
    example.example.replace('不合格', '合格'),
    example.example.replace('异常处置（返工后）', '其他处置（返工后）'),
    example.example.replace('返工后）→ 成品检验', '返工后）→ 重新检验'),
    example.example.replace('报废', '返工后'),
    example.example.replace('原批终止', '待入库'),
    example.example.replace('原批终止', '成品检验'),
    `${example.example}原批终止（继续）→ 成品检验。`,
  ]) assert.equal(parse(wrong).size, 0, wrong)
  const renamed = parse(example.example.replaceAll('成品检验', '质量检验')).get('exception-return')
  assert.equal(renamed.paths[2].to, renamed.paths[0].from)
})

test('采购正常接续、引用与跨链分支按定义解释，未登记的动作不生成规则通过结论', () => {
  const arrival = 'step:purchase_approval:creates_fact_draft:purchase_receipt'
  const inspection = 'step:purchase_receipt:creates_fact_draft:purchase_quality'
  const accepted = 'step:purchase_quality:posts_fact:purchase_accepted'
  const { edges } = checkBusinessPath(library, [arrival, inspection, accepted], rules)
  assert.equal(edges[0].matched, true)
  const { condition } = PURCHASE_RECEIPT_STEPS.inspect
  assert.equal(edges[0].ruleCheck.checks.find(({ key }) => key === 'condition').value, condition)
  assert.deepEqual(edges[0].ruleCheck.missing.map(({ label }) => label), condition ? [] : ['接续条件'])
  const missing = checkBusinessConnectionRule(rules, library, {
    relation: { from: arrival, to: inspection, evidence: { via: '采购到货实点记录', step: { label: '逐行待检', sourceRefs: ['fixture'] } } },
  })
  assert.deepEqual(missing.missing.map(({ label }) => label), ['接续条件'])
  assert.equal(edges[0].ruleCheck.checks.find(({ key }) => key === 'result').value, '采购到货实点记录')
  assert.deepEqual(edges[1].ruleCheck.missing, [])
  assert.equal(inspectConnection(library, 'node:purchase_receipt', inspection, undefined, rules).ruleCheck.rule.key, 'reference')
  assert.equal(inspectConnection(library, arrival, 'not-registered', undefined, rules).ruleCheck, null)

  for (const [kind, key] of Object.entries({ branches_to: 'branch', returns_to: 'exception-return', supplies: 'supply', corrects: 'correction' })) {
    const overview = library.overview.relations.find((item) => item.fromChainKey.includes('purchase') && item.kind === kind)
    const check = checkBusinessConnectionRule(rules, library, { overview })
    assert.equal(check.rule.key, key)
    assert(check.checks.find(({ key: field }) => field === 'basis').value)
  }
})

test('质检按序办理，包装汇合沿已登记的两路取证，组合列出缺少引用的前置结果和循环出口', () => {
  const join = 'step:finished_goods_lot:requires:packaging_execution'
  const receipt = 'step:production_completion:posts_fact:finished_goods_lot'
  const quality = 'step:wip_batch:requires:finished_quality'
  const joinRule = inspectConnection(library, 'node:finished_goods_lot', join, undefined, rules).ruleCheck
  assert.equal(joinRule.rule.key, 'join')
  assert.match(joinRule.checks.find(({ key }) => key === 'condition').value, /同一手工批.*已过账/u)
  assert.equal(joinRule.checks.find(({ key }) => key === 'inputs').value, '正式成品库存、成品检验结果')
  assert.deepEqual(joinRule.missing, [])
  assert.deepEqual(checkBusinessPath(library, [receipt, join], rules).unlistedJoinInputs, [{ index: 1, missing: ['成品检验结果'] }])
  assert.deepEqual(checkBusinessPath(library, [quality, join], rules).unlistedJoinInputs, [{ index: 1, missing: ['正式成品库存'] }])
  assert.deepEqual(checkBusinessPath(library, [receipt, quality, join], rules).unlistedJoinInputs, [])
  const processAction = library.nodes.find((node) => node.processNode && node.source.ports?.outputs?.length)
  assert.deepEqual(checkBusinessPath(library, [processAction.id, join], rules).unlistedJoinInputs, [{ index: 1, missing: ['正式成品库存', '成品检验结果'] }])
  assert.equal(inspectConnection(library, 'node:wip_batch', quality, undefined, rules).ruleCheck.rule.key, 'sequence')

  const returnStep = 'step:production_plan_adjustment:returns:production_preparation'
  const loopRule = inspectConnection(library, 'node:production_plan_adjustment', returnStep, undefined, rules).ruleCheck
  assert.equal(loopRule.rule.key, 'loop')
  assert.match(loopRule.checks.find(({ key }) => key === 'exit').value, /登记普通领料/u)
})

test('生产异常沿原阶段分流，横竖图各出口连续且互不相交', () => {
  const scene = buildBusinessScenes(DEV_FLOW_STATE_CATALOG, library).find((item) => item.key === 'production_exception')
  for (const vertical of [false, true]) {
    const cards = {}
    const slots = new Set()
    for (const { key, branch } of scene.sections) {
      const index = scene.routes.findIndex((item) => item.key === (branch?.at || key))
      const side = branch ? (branch.side === 'above' ? -1 : 1) : 0
      const slot = [index, side].join()
      assert(index >= 0 && !slots.has(slot))
      slots.add(slot)
      const [x, y] = (vertical ? [side + 1, index] : [index, side + 1]).map((n) => 100 + 200 * n)
      cards[key] = { x, y, left: x - 72, right: x + 72, top: y - 54, bottom: y + 54 }
    }
    const { wires } = layoutScenarioRoute(scene, cards, {}, { width: 1400, height: 1400 }, vertical)
    assert.equal(wires.length, scene.sections.length - 1)
    const boxes = []
    for (const wire of wires) {
      assert.equal(wire.d.match(/M/gu).length, 1)
      assert.equal(wire.segments.length, 1)
      const [[[x, y], [u, v]]] = wire.segments
      const box = { left: Math.min(x, u), right: Math.max(x, u), top: Math.min(y, v), bottom: Math.max(y, v) }
      for (const other of boxes) {
        assert(box.left > other.right || box.right < other.left || box.top > other.bottom || box.bottom < other.top, wire.d)
      }
      boxes.push(box)
    }
  }
})

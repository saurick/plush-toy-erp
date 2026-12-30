import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readModelingGuide } from './devModeling.mjs'
import { readReceiptCases } from './devReceiptConsistency.mjs'
import { receiptLaneDiagram } from './devTaskSwimlanes.mjs'
import { TASK_HANDLING_ROWS, validateTaskHandlingSearch } from './devTaskHandling.mjs'
import { buildFulfillmentSubflow } from './devFulfillmentSubflow.mjs'
import { canonicalizeDevFlowStateSearchParams } from '../pages/devFlowStateQuery.mjs'

const docs = (file) => readFileSync(new URL(`../../../../docs/${file}.md`, import.meta.url), 'utf8')
const source = docs('business/warehouse/仓库与品质业务')
const guide = docs('architecture/业务节点驱动规范')

test('建模规范只读六项分工和核对边界，不绑定业务操作或实例地址', () => {
  const topics = readModelingGuide(guide)
  assert.deepEqual(topics.map(({ value }) => value), ['bpmn', 'dmn', 'state', 'access', 'data', 'fact'])
  assert.deepEqual(topics.map(({ label, method }) => [label, method]), [
    ['流程与交接', 'BPMN 流程图'],
    ['条件与决策', 'DMN 决策表'],
    ['状态与生命周期', 'UML 状态机'],
    ['岗位与权限', 'RBAC、权限矩阵'],
    ['数据关系与来源', 'ERD、数据血缘'],
    ['执行结果与追溯', '事实记录、事件轨迹'],
  ])
  for (const item of topics) {
    assert.deepEqual(Object.keys(item).sort(), ['basis', 'label', 'limit', 'method', 'question', 'use', 'value'])
    assert.ok(Object.values(item).every((field) => field.trim()))
  }
  assert.deepEqual(readModelingGuide(guide.replace('流程与交接 | BPMN 流程图 |', '流程与交接 |')), [])
  assert.deepEqual(readModelingGuide(guide.replace('model-bpmn', 'model-dmn')), [])
  assert.deepEqual(readModelingGuide(guide.replace('model-access', 'model-other')), [])
  assert.deepEqual(readModelingGuide(guide.replace(/^.*model-fact.*$/mu, '')), [])
  assert.deepEqual(readModelingGuide(guide.replace(/(model-state.*?\|)[^|]+\|/u, '$1 |')), [])
})

test('决策表唯一命中，当前两行示例校验仓库逐行与整单命令边界，缺项或重叠均不可用', () => {
  const cases = readReceiptCases(source)
  assert.deepEqual(cases.map((item) => [item.key, item.label, item.result, item.owner, item.available, item.command]), [
    ['pass', '合格', '可入库', '仓库', 'A、B 两行', '满足行条件'],
    ['waiver', '获准让步', '可入库', '仓库', 'A、B 两行', '满足行条件'],
    ['wait', '待检', '暂缓', '品质', '仅 A 行', '暂缓交接'],
    ['reject', '拒收未处置', '暂缓', '采购', '仅 A 行', '暂缓交接'],
  ])
  assert.match(cases[2].after, /B 留在原单待检/u)
  for (const broken of [
    source.replace('receipt-case-pass', 'receipt-case-wait'),
    source.replace('receipt-case-pass', 'receipt-case-unknown'),
    source.replace('</a>待检 | 暂缓', '</a>合格 | 暂缓'),
    source.replace('A 已入库，B 等待拒收处置 |', ' |'),
    source.replace(/^.*receipt-case-waiver.*$/mu, ''),
  ]) assert.deepEqual(readReceiptCases(broken), [])
})

test('决策目录与状态流转分别保留本页选择，任务流拒绝已移除的模拟参数', () => {
  const canonical = (query) => canonicalizeDevFlowStateSearchParams(query).searchParams.toString()
  const scope = 'decision=fact.purchase_receipt&decision_domain=purchase&decision_search=IQC'
  assert.equal(canonical(`view=decisions&flow=workflow.task&state=done&${scope}`), `view=decisions&${scope}`)
  assert.equal(canonical(`view=states&${scope}`), 'view=states')
  const route = 'stage=material_inbound&view=flow'
  assert.equal(validateTaskHandlingSearch(new URLSearchParams(route)), '')
  assert.ok(validateTaskHandlingSearch(new URLSearchParams(`${route}&receipt_case=pass`)))
})

test('两种布局按登记节点分流，待检不进入后继，缺少正式出口时不画路径', () => {
  const step = TASK_HANDLING_ROWS.find((row) => row.key === 'material_inbound').flows.find((item) => item.stage === 'incoming_quality')
  const flow = buildFulfillmentSubflow(step)
  for (const vertical of [false, true]) {
    for (const key of ['inspect', 'exception', 'inbound']) {
      const model = receiptLaneDiagram(flow, key, vertical)
      const active = model.edges.filter((edge) => edge.tone !== 'idle')
      assert.deepEqual(active.map((edge) => edge.to), key === 'inspect' ? [] : ['result', key, `${key}-end`])
      assert.equal(model.nodes.find((item) => item.key === key).label, flow.nodes.find((item) => item.key === key).label)
      assert.ok(model.edges.every((edge) => edge.kind === 'main'))
    }
    assert.equal(receiptLaneDiagram({ ...flow, edges: [] }, 'inspect', vertical), null)
  }
})

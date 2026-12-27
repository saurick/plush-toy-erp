import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeApprovalCondition } from '../../common/utils/approvalCondition.mjs'
import { compareNumeric20Scale6Units, numeric20Scale6Units } from '../../common/utils/numeric20Scale6.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { buildDecisionCatalog, decisionDomains, filterDecisionCatalog, inspectDecision } from './devDecisionCatalog.mjs'
import { decisionTables } from './devDecisionDefinitions.mjs'
import { decisionRequirements } from './devDecisionRequirements.mjs'
import { resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'

const entries = buildDecisionCatalog(catalog)
const byKey = (key) => entries.find((entry) => entry.key === key)
const source = (file) => readFileSync(new URL(`../../../../server/internal/${file}`, import.meta.url), 'utf8')

test('九个模块只登记有独立输入与输出的决策，每项回查领域函数和原页签', () => {
  assert.deepEqual(decisionDomains.map((group) => group.label),
    ['销售', '工程', '采购', '品质', '库存', '生产', '委外', '出货', '财务'])
  assert.deepEqual(decisionDomains.map(({ value }) => filterDecisionCatalog(entries, value, '').length),
    [5, 2, 4, 2, 2, 3, 3, 2, 3])
  assert.equal(entries.length, decisionTables.length)
  assert.doesNotMatch(JSON.stringify(entries), /模拟|示例|A 行|B 行|receipt_case|"sections"/u)
  for (const entry of entries) {
    assert.ok(entry.inputs.length >= 2)
    assert.equal(entry.check.valid, true, entry.label)
    assert.ok(entry.check.count >= entry.rows.length)
    const [file, name] = entry.source.split('#')
    assert.ok(source(file).split('\n').some((line) => line.startsWith('func ') && line.includes(` ${name}(`)), entry.source)
    for (const link of entry.links) {
      const url = new URL(link.to, 'http://localhost')
      assert.ok(resolveDevWorkspaceTool(url.pathname, url.search)?.tool, link.to)
    }
  }
  assert.equal(byKey('sales.approval').links.filter(({ to }) => to.includes('view=processes')).length, 2)
  assert.ok(byKey('fact.purchase_receipt').links.some(({ to }) => to.includes('view=facts&fact=')))
  assert.deepEqual(buildDecisionCatalog(catalog, [...decisionTables, decisionTables[0]]), [])
  assert.deepEqual(buildDecisionCatalog({ ...catalog, flows: [] }), [])
})

test('搜索按完整问题返回，不能只留下符合检索词的规则行', () => {
  assert.deepEqual(filterDecisionCatalog(entries, 'purchase', '采购收货行 已处置'), [byKey('fact.purchase_receipt')])
  assert.deepEqual(filterDecisionCatalog(entries, 'sales', '未决行'), [])
  assert.deepEqual(filterDecisionCatalog(entries, 'engineering', 'ＢＯＭ 启用'), [byKey('master.bom')])
  assert.deepEqual(filterDecisionCatalog(entries, '', '  '), entries)
})

test('唯一命中检查区分空白、同结果重叠、冲突、不能单独命中和取值越界', () => {
  const entry = byKey('sales.tax')
  const inspect = (...rows) => inspectDecision({ ...entry, rows })
  const [first, ...rest] = entry.rows
  assert.equal(inspect(...rest).gaps, 2)
  const duplicate = inspect(first, ...rest, first)
  assert.equal(duplicate.overlaps, 2)
  assert.equal(duplicate.conflicts, 0)
  assert.deepEqual(duplicate.unreachable, [1, 5])
  assert.equal(inspect(first, ...rest, ['未填', '是', '齐全', '冲突']).conflicts, 1)
  assert.match(inspect(['未知', '*', '缺项', '越界']).error, /无效/u)
  assert.match(inspect(['未填']).error, /无效/u)
  assert.match(inspectDecision({ ...entry, policy: 'F' }).error, /命中策略/u)
})

test('直接依赖与表头同源，不能缺失、循环引用或使用上游未提供的结果', () => {
  for (const entry of entries) {
    for (const direction of ['LR', 'TB']) {
      const { nodes, edges } = decisionRequirements(entry, direction)
      assert.equal(nodes.length, entry.inputs.length + 1)
      assert.equal(edges.length, entry.inputs.length)
      for (const [i, input] of entry.inputs.entries()) {
        assert.equal(edges[i].from, nodes[i].key)
        assert.equal(edges[i].to, entry.key)
        assert.equal(nodes[i].symbol, input.decision ? 'decision' : 'input')
        if (input.decision) assert.deepEqual(input.values, [...new Set(byKey(input.decision).rows.map((row) => row.at(-2)))])
      }
    }
  }
  const receipt = decisionTables.find((item) => item.key === 'fact.purchase_receipt')
  const quality = decisionTables.find((item) => item.key === 'quality.incoming')
  const check = (...tables) => buildDecisionCatalog(catalog, tables).find((item) => item.key === receipt.key).check
  assert.match(check(receipt).error, /上游/u)
  assert.match(check(receipt, { ...quality, inputs: [{ label: '反向依赖', decision: receipt.key }] }).error, /循环/u)
  assert.match(check(receipt, { ...quality, rows: quality.rows.map((row) => [...row.slice(0, -2), '其他', '已变更']) }).error, /无效/u)
})

// 仅用于对照边界预期，产品页不提供计算单据的入口。
function matchRow(key, values) {
  const entry = byKey(key)
  assert.equal(entry.inputs.length, values.length)
  for (const [i, value] of values.entries()) assert(entry.inputs[i].values.includes(value), `${key} 输入无效：${value}`)
  const hits = entry.rows.filter((row) => values.every((value, i) =>
    row[i] === '*' || [row[i]].flat().includes(value)))
  assert.equal(hits.length, 1, `${key} · ${values.join(' / ')}`)
  return hits[0]
}

const result = (key, ...values) => matchRow(key, values).at(-2)
const yesNo = (value) => value ? '是' : '否'

// 多行可输出同一个“需要”或“未就绪”。逐行核对 Go 原因，并要求每行都有实际向量命中。
function checkVectors(file, tables, check) {
  const cases = JSON.parse(source(file))
  assert.equal(new Set(cases.map(({ key }) => key)).size, cases.length, file)
  const unseen = new Set(tables.flatMap((key) => byKey(key).rows))
  const causes = new Map()
  for (const item of cases) {
    check(item, (key, inputs, expected, cause) => {
      const row = matchRow(key, inputs)
      unseen.delete(row)
      if (causes.has(row)) assert.equal(causes.get(row), cause, `${key} · ${item.key}`)
      causes.set(row, cause)
      assert.equal(row.at(-2), expected, `${key} · ${item.key}`)
      return row.at(-2)
    })
  }
  assert.deepEqual([...unseen], [], file)
}

test('同 Go 提交入口核对销售和采购审批条件、币种与六位小数门槛', () => {
  for (const domain of ['sales', 'purchase']) {
    const key = `${domain}.approval`
    checkVectors('biz/testdata/order-approval.json', [key], (item, verify) => {
      const normalize = () => normalizeApprovalCondition(`${domain}_order`, item.rule)
      if (item.reason === 'invalid_condition') {
        assert.throws(normalize, /非负金额/u, item.key)
        return
      }
      const rule = normalize()
      const amount = numeric20Scale6Units(item.amount)
      const threshold = numeric20Scale6Units(rule.amount)
      const comparison = amount == null ? '缺失或负数'
        : threshold != null && compareNumeric20Scale6Units(amount, threshold) < 0 ? '低于' : '等于或高于'
      const inputs = [rule.mode === 'all' ? '全部审批' : '金额门槛', comparison, yesNo(item.currency === rule.currency)]
      verify(key, inputs, item.required ? '需要' : '免审', item.reason)
    })
  }
})

test('同 Go 商业资料向量核对税务、运费及上游结果传递，区分报零与未填', () => {
  const tables = ['sales.tax', 'sales.freight', 'source.sales_order']
  checkVectors('data/testdata/sales-order-commercial.json', tables, (item, verify) => {
    const { taxMode, taxRate, freightTerms, quotedFreightAmount, items, goodsAmount, taxAmount, orderTotal, missing } = item
    const taxGap = missing.find((field) => field === 'tax_mode' || field === 'tax_rate')
    const freightGap = missing.find((field) => field === 'freight_terms' || field === 'quoted_freight_amount')
    const tax = verify('sales.tax', [
      taxMode == null ? '未填' : taxMode === 'NONE' ? '不计税' : '计税', yesNo(taxRate != null),
    ], taxGap ? '缺项' : '齐全', taxGap)
    const freight = verify('sales.freight', [
      freightTerms == null ? '未填' : freightTerms === 'EXCLUDED' ? '另计' : '其他已定条款', yesNo(quotedFreightAmount != null),
    ], freightGap ? '缺项' : '齐全', freightGap)
    const open = items.filter(({ status }) => status === 'open')
    const lines = !open.length ? '没有' : open.some(({ unitPrice, amount }) =>
      unitPrice == null || amount == null) ? '缺单价或金额' : '价格齐全'
    const totals = yesNo([goodsAmount, taxAmount, orderTotal].every((value) => value != null))
    const cause = taxGap ? 'tax' : freightGap ? 'freight' : missing[0]
    verify('source.sales_order', [tax, freight, lines, totals], missing.length ? '未就绪' : '已就绪', cause)
  })
})

test('审批身份、可见库存及应付待办的关键边界', () => {
  assert.equal(result('inventory.review', '盘点或人工调整', '是', '是'), '阻断')
  assert.equal(result('production.preparation', '是', '否', '否'), '无法判断')
  assert.equal(result('finance.payable', '已闭合', '是', '无', '是', '否'), '受阻')
  assert.equal(result('finance.payable', '已闭合', '是', '草稿', '否', '否'), '可办理')
})

test('同 Go 收货向量核对放行，已入库、已处置、整单交接和应付资格分开判断', () => {
  const inputs = { pass: ['否', '否', '是', '是'], waiver: ['否', '否', '是', '是'], wait: ['否', '是', '否', '是'], reject: ['是', '是', '否', '是'] }
  const gates = { READY: '可入库', PENDING: '待检', REJECTED: '待处置' }
  for (const { key, gate } of JSON.parse(source('data/testdata/receipt-gates.json'))) {
    const quality = result('quality.incoming', ...inputs[key])
    assert.equal(result('fact.purchase_receipt', '否', '是', quality, '否'), gates[gate])
  }
  assert.equal(result('fact.purchase_receipt', '是', '是', '放行', '否'), '不重复入库')
  assert.equal(result('fact.purchase_receipt', '否', '是', '拒收', '是'), '已处置')
  assert.equal(result('purchase.complete', '是', '否', '是', '是'), '通过')
  assert.equal(result('finance.receipt', '是', '是', '是'), '未闭合')
})

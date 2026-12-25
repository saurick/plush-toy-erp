import { DEV_BUSINESS_RULES_ROUTE } from './devRoutes.mjs'
import { decisionTables } from './devDecisionDefinitions.mjs'
import { approvalDefinitionURL, stateRuleURL } from '../pages/devFlowStateQuery.mjs'
import { findDevFlowApprovalState } from '../pages/devFlowStateRulePresentation.mjs'

export const decisionDomains = [
  ['sales', '销售'], ['engineering', '工程'], ['purchase', '采购'], ['quality', '品质'],
  ['inventory', '库存'], ['production', '生产'], ['outsourcing', '委外'], ['shipping', '出货'], ['finance', '财务'],
].map(([value, label]) => ({ value, label }))

const distinct = (values) => new Set(values).size === values.length
const text = (value) => typeof value === 'string' && value.trim() !== ''
const choices = (cell) => Array.isArray(cell) ? cell : [cell]

// 只核对表中声明的有限取值，不加载单据，也不推断数据库中哪些组合实际可达。
export function inspectDecision({ inputs, rows, policy }) {
  const fields = inputs.map((item) => item.label)
  if (policy !== 'U' || !fields.length || !distinct(fields) || !fields.every(text) ||
      inputs.some(({ values }) => !values?.length || !distinct(values) || values.some((v) => !text(v) || v === '*'))) {
    return { error: '请核对输入列、取值和命中策略' }
  }
  const invalid = rows.findIndex((row) => row.length !== fields.length + 2 || !row.slice(-2).every(text) ||
    inputs.some(({ values }, i) => {
      if (row[i] === '*') return false
      const options = choices(row[i])
      return !options.length || !distinct(options) || options.some((v) => !values.includes(v))
    }))
  if (invalid >= 0) return { error: `第 ${invalid + 1} 条规则的条件、结果或依据无效` }

  const count = inputs.reduce((size, item) => size * item.values.length, 1)
  if (count > 4096) return { error: '条件组合过多，请拆分上游决策后再核对' }
  const unique = new Set()
  const issues = []
  let gaps = 0
  let overlaps = 0
  let conflicts = 0
  function visit(index, candidates, values) {
    if (index < fields.length) {
      for (const value of inputs[index].values) {
        const hits = candidates.filter((id) => rows[id][index] === '*' || choices(rows[id][index]).includes(value))
        visit(index + 1, hits, [...values, value])
      }
      return
    }
    if (candidates.length === 1) {
      unique.add(candidates[0])
      return
    }
    const conflict = new Set(candidates.map((id) => rows[id].at(-2))).size > 1
    if (!candidates.length) gaps += 1
    else overlaps += 1
    if (conflict) conflicts += 1
    if (issues.length < 5) {
      const result = candidates.length ? `第 ${candidates.map((id) => id + 1).join('、')} 条${conflict ? '输出冲突' : '重叠'}` : '缺少规则'
      issues.push(`${values.map((value, i) => `${fields[i]}为${value}`).join('，')}，${result}`)
    }
  }
  visit(0, rows.map((_, i) => i), [])
  const unreachable = rows.flatMap((_, i) => unique.has(i) ? [] : [i + 1])
  if (unreachable.length) issues.push(`第 ${unreachable.join('、')} 条无法单独命中`)
  return { count, gaps, overlaps, conflicts, unreachable, issues, valid: !issues.length }
}

function relatedLinks(catalog, flow) {
  const links = [{ label: '查看状态流转', to: stateRuleURL(flow) }]
  for (const definition of catalog.processDefinitions) {
    if (!definition.previewOnly && findDevFlowApprovalState(catalog.flows, definition)?.key === flow) {
      links.push({ label: definition.label, to: approvalDefinitionURL(definition) })
    }
  }
  for (const fact of catalog.factDefinitions) {
    if (!fact.previewOnly && fact.machineKey === flow) {
      links.push({ label: '查看业务事实', to: `${DEV_BUSINESS_RULES_ROUTE}?${new URLSearchParams({ view: 'facts', fact: fact.factKey })}` })
    }
  }
  return links
}

export function buildDecisionCatalog(catalog, definitions = decisionTables) {
  const byKey = new Map(definitions.map((entry) => [entry.key, entry]))
  if (byKey.size !== definitions.length || !distinct(definitions.map((entry) => entry.label))) return []
  const flows = new Set(catalog.flows.filter((item) => !item.previewOnly && item.kind !== 'projection').map((item) => item.key))
  const entries = new Map()
  const visiting = new Set()
  function resolve(key) {
    if (entries.has(key)) return entries.get(key)
    const table = byKey.get(key)
    if (!table || visiting.has(key)) return null
    visiting.add(key)
    const inputs = table.inputs.map((input) => {
      if (!input.decision) return input
      const upstream = resolve(input.decision)
      if (!upstream?.check.valid || input.values) return { ...input, error: '上游决策缺失、循环引用或未通过校验' }
      return { ...input, title: upstream.label, values: [...new Set(upstream.rows.map((row) => row.at(-2)))] }
    })
    visiting.delete(key)
    const error = inputs.find((input) => input.error)?.error
    const check = error ? { error } : inspectDecision({ ...table, inputs })
    const entry = { ...table, value: key, inputs, check, links: relatedLinks(catalog, table.flow) }
    entries.set(key, entry)
    return entry
  }
  if (definitions.some((item) => ![item.key, item.label, item.output, item.source, item.scope].every(text) ||
      !flows.has(item.flow) || !decisionDomains.some((domain) => domain.value === item.domain))) return []
  return decisionDomains.flatMap(({ value }) => definitions.filter((item) => item.domain === value).map((item) => resolve(item.key)))
}

export function filterDecisionCatalog(entries, domain, query) {
  const terms = query.normalize('NFKC').trim().toLowerCase().split(/\s+/u)
    .filter(Boolean)
  return entries.filter((entry) => {
    if (domain && entry.domain !== domain) return false
    const content = [entry.label, entry.scope, entry.output,
      ...entry.inputs.flatMap((item) => [item.label, item.title, item.values]), ...entry.rows].flat(2).join(' ').normalize('NFKC').toLowerCase()
    return terms.every((term) => content.includes(term))
  })
}

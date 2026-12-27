import { LINEAGE_LINKS } from '../../common/components/diagram/diagramConnections.mjs'
import { readVisualizationGuideSection, readVisualizationRows } from './devVisualization.mjs'

export const BUSINESS_CONNECTION_RULES_PATH = 'docs/architecture/业务节点驱动规范.md'
export const BUSINESS_CONNECTION_RULES_ANCHOR = 'node-connections'

const identities = new Set([
  'sequence', 'branch', 'parallel', 'join', 'loop', 'exception-return', ...Object.keys(LINEAGE_LINKS),
])
const fields = new Set(['condition', 'result', 'basis', 'target', 'branches', 'inputs', 'exit', 'source'])
const crossChainRules = {
  continues: 'sequence',
  branches_to: 'branch',
  supplies: 'supply',
  cross_cuts: 'reference',
  returns_to: 'exception-return',
  reworks: 'exception-return',
  corrects: 'correction',
}

// The example is a readable list of directed paths in the same row as the rule.
function readExamplePaths(key, example) {
  const paths = []
  for (const sentence of example.replace(/。$/u, '').split('。')) {
    const match = /^([^（）→]+)（([^（）→]+)）→\s*([^（）→]+)$/u.exec(sentence)
    if (!match) return null
    const [, from, label, to] = match.map((part) => part.trim())
    if (!from || !label || !to || from === to) return null
    paths.push({ from, label, to })
  }
  const [first, second, back, stop] = paths
  if (key === 'loop') {
    if (paths.length !== 3 || back.from !== second.to || back.to !== first.from) return null
  } else if (key === 'exception-return') {
    // 两次判断分别是检验、处置。回接复用起点，正常去向与终止事件不能混用。
    if (paths.length !== 4 || back.from !== second.to || stop.from !== second.to ||
        back.to !== first.from || new Set([first.from, first.to, second.to, stop.to]).size !== 4 ||
        new Set(paths.map((path) => path.label)).size !== 4) return null
  } else if (key === 'join') {
    return paths.length === 2 && first.from !== second.from && first.to === second.to &&
      first.label === second.label ? paths : null
  } else if (['branch', 'parallel'].includes(key)) {
    if (paths.length !== 2) return null
  } else {
    return paths.length === 1 ? paths : null
  }
  if (first.from !== second.from || first.to === second.to) return null
  return (first.label === second.label) === (key === 'parallel') ? paths : null
}

export function readBusinessConnectionRules(source) {
  const section = readVisualizationGuideSection(source, BUSINESS_CONNECTION_RULES_ANCHOR)
  const rows = readVisualizationRows(section, '连接、分支与纠正 / Connections And Corrections')
  const declarations = [...section.matchAll(/^<!-- connection-fields: ([a-z-]+) ([a-z,]+) -->$/gmu)]
  const fieldsByRule = new Map(declarations.map(([, key, keys]) => [key, keys.split(',')]))
  if (declarations.length !== identities.size || fieldsByRule.size !== identities.size) return new Map()
  const rules = new Map()
  for (const [identity, description, checks, example] of rows) {
    const match = /^<a id="(node-connection-([a-z-]+))"><\/a>(.+)$/u.exec(identity)
    const keys = fieldsByRule.get(match?.[2]) || []
    const labels = checks?.split('、') || []
    if (!match || !identities.has(match[2]) || rules.has(match[2]) || !description || !example ||
        !keys.length || keys.length !== labels.length || new Set(keys).size !== keys.length ||
        keys.some((key) => !fields.has(key)) || labels.some((label) => !label.trim())) return new Map()
    const [, anchor, key, label] = match
    const paths = readExamplePaths(key, example)
    if (!paths) return new Map()
    rules.set(key, { key, label, anchor, description, example, paths, fields: keys.map((field, i) => ({ key: field, label: labels[i] })) })
  }
  return rules.size === identities.size ? rules : new Map()
}

const joinValues = (values) => [...new Set(values.filter(Boolean))].join('、')
const chainNodeLabel = (library, key) => key && library.byId.get(`node:${key}`)?.label

function connectionGroup(chain, edge, rule, endpoint) {
  return chain.edges.filter((item) => item.connectionRule === rule && item[endpoint] === edge[endpoint])
}

function crossChainConnection(library, relation) {
  const source = chainNodeLabel(library, relation.fromNodeKey)
  const target = chainNodeLabel(library, relation.toNodeKey)
  return {
    rule: crossChainRules[relation.kind],
    source,
    target,
    condition: relation.label,
    result: relation.kind === 'continues' ? relation.readingLabel : '',
    basis: library.overview.sourceRefs?.length ? '业务全流程地图登记的链路衔接' : '',
  }
}

function registeredConnection(library, relation, kind) {
  const from = library.byId.get(relation.from)
  const to = library.byId.get(relation.to)
  const chain = library.chainDefinitions.get(to?.chainKey || from?.chainKey)
  const evidence = relation.evidence || {}
  const { step } = evidence
  const edge = chain?.edges.find(({ key }) => key === (step?.edgeKey || step?.key))
  const process = library.processDefinitions.find(({ key }) => key === to?.processNode?.definitionKey)
  const rule = edge?.connectionRule || (
    relation.kind === 'correction' ? 'correction' :
      relation.branchLabel ? 'branch' :
        relation.kind === 'exception' ? 'exception-return' :
          edge?.kind === 'derives' ? 'supply' :
            relation.dependency || kind === 'reference' ? 'reference' : 'sequence'
  )

  const condition = [relation.branchLabel, step?.condition || edge?.condition || (!process && evidence.condition),
    ...(to?.atomicEvidence?.guards || [])]
  const siblings = rule === 'parallel' || rule === 'join'
    ? connectionGroup(chain, edge, rule, rule === 'join' ? 'to' : 'from')
      .map((item) => rule === 'join' ? chainNodeLabel(library, item.from) : item.label)
      .filter(Boolean)
    : []
  const exit = edge?.connectionExit && chain.edges.find(({ key }) => key === edge.connectionExit)
  return {
    rule,
    source: chainNodeLabel(library, edge?.from) || from?.label,
    target: rule === 'branch' ? to?.label : chainNodeLabel(library, edge?.to) || to?.label,
    condition: joinValues(condition),
    result: rule === 'sequence'
      ? evidence.via || from?.output || chainNodeLabel(library, edge?.to) || joinValues(evidence.results || [])
      : joinValues(evidence.results || []) || chainNodeLabel(library, edge?.to),
    basis: process?.label || ((step?.sourceRefs?.length || edge?.sourceRefs?.length) ? step?.label || edge.label : ''),
    branches: rule === 'parallel' && siblings.length >= 2 ? joinValues(siblings) : '',
    inputs: rule === 'join' && siblings.length >= 2 ? joinValues(siblings) : '',
    exit: exit?.condition ? `${exit.label} · ${exit.condition}` : '',
  }
}

export function checkBusinessConnectionRule(rules, library, { relation, overview, kind }) {
  if (!rules.size || (!relation && !overview)) return null
  const values = overview ? crossChainConnection(library, overview) : registeredConnection(library, relation, kind)
  const rule = rules.get(values.rule)
  if (!rule) return null
  const checks = rule.fields.map((field) => ({ ...field, value: values[field.key] || '' }))
  return { rule, checks, missing: checks.filter(({ value }) => !value) }
}

export function findUnlistedJoinInputs(rules, library, path) {
  if (!rules.get('join')?.fields.some(({ key }) => key === 'inputs')) return []
  const listed = new Set()
  return path.flatMap((id, index) => {
    const node = library.byId.get(id)
    const step = node?.connectionStep || node?.source
    const chain = library.chainDefinitions.get(node?.chainKey)
    const edge = chain?.edges.find(({ key }) => key === step?.edgeKey)
    const missing = edge?.connectionRule === 'join'
      ? connectionGroup(chain, edge, 'join', 'to')
        .filter(({ from }) => !listed.has(from))
        .map(({ from }) => chainNodeLabel(library, from))
      : []
    const output = step?.ports?.output?.objectKey
    if (output) listed.add(output)
    return missing.length ? [{ index, missing: [...new Set(missing)] }] : []
  })
}

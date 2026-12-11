import chainEvidence from './devIntegrationChainEvidence.json' with { type: 'json' }
import { databaseDictionaryTable, readDocumentedForeignKeys, readDocumentedTableFields } from './devDatabaseDictionary.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { integrationLabelWidth as labelWidth, withIntegrationLayouts } from './devIntegrationDiagramLayout.mjs'

const chains = new Map(DEV_FLOW_STATE_CATALOG.businessChains.map((chain) => [chain.key, chain]))
export const PURCHASE_INTEGRATION_CHAIN = 'purchase_to_inventory'
export const integrationChainOptions = DEV_FLOW_STATE_CATALOG.businessChainOverview.lanes.map(({ label, chainKeys }) => ({
  label,
  options: chainKeys.map((value) => ({ value, label: chains.get(value).label })),
}))

const catalogReference = 'web/src/dev-workbench/config/devBusinessChainCatalog.mjs'
const stepReference = 'web/src/dev-workbench/config/devBusinessChainStepContracts.mjs'
const purchaseReference = 'web/src/dev-workbench/config/devIntegrationArchitecture.mjs'
const dictionary = 'server/docs/database/'

export const INTEGRATION_PURCHASE_GRAPH_SOURCES = {
  entities: {
    description: '字段、类型、可空性和 Ent 关联来自生成字典。逻辑来源来自后端业务用例。',
    references: [purchaseReference, ...['销售与采购.md', '库存与质检.md', '出货与财务.md'].map((file) => dictionary + file)],
  },
  lineage: {
    description: '沿正式采购入库、库存读回和财务独立过账查采购数据血缘。',
    references: [purchaseReference, 'server/internal/data/operational_fact_finance_business_source_repo.go', 'server/internal/data/operational_fact_finance_repo.go'],
  },
}

const domainTone = {
  'master-data-bom': 'source',
  'sales-purchase': 'source',
  'production-outsourcing': 'source',
  'inventory-quality': 'inventory',
  'shipment-finance': 'finance',
  'process-runtime': 'quality',
  'account-access-config': 'quality',
}
const layerStyle = {
  source_document: ['来源单据', 'source'],
  masterdata_lifecycle: ['主数据', 'source'],
  process_runtime: ['流程运行时', 'quality'],
  workflow_task: ['协作任务', 'quality'],
  fact_ledger: ['领域对象', 'inventory'],
  derived_result: ['派生读回', 'finance'],
}
const relationNames = {
  starts_process: '启动流程',
  creates_task: '登记任务',
  calls_domain_command: '受控命令',
  requires: '核对门禁',
  creates_source: '形成来源单',
  creates_fact_draft: '形成事实草稿',
  posts_fact: '正式过账',
  derives: '按正式记录读回',
  reverses: '冲正原影响',
  returns: '回接或结束',
  reworks: '返回补办',
}
const dataRelationships = new Set(['posts_fact', 'creates_source', 'creates_fact_draft', 'derives', 'reverses'])

export function resolveIntegrationArchitecture(params) {
  const requestedChain = params.get('chain')
  const chain = chains.has(requestedChain) ? requestedChain : PURCHASE_INTEGRATION_CHAIN
  const graph = params.get('architecture')
  const isPurchaseSequence = graph === 'sequence' && chain === PURCHASE_INTEGRATION_CHAIN
  return {
    tab: params.get('architectureTab') === 'system' ? 'system' : 'chains',
    chain,
    graph: graph === 'lineage' || isPurchaseSequence ? graph : 'entities',
  }
}

function shortLabel(value, width) {
  if (labelWidth(value) <= width) return value
  let shortened = ''
  for (const character of value) {
    if (labelWidth(shortened + character) + 14 > width) break
    shortened += character
  }
  return `${shortened}…`
}

function readTable(name, documents) {
  const table = databaseDictionaryTable(name)
  const source = documents[table.document]
  const fields = source && readDocumentedTableFields(source, table)
  const foreignKeys = source && readDocumentedForeignKeys(source, table)
  if (!fields?.length || !foreignKeys) throw new Error(`缺少数据字典 ${name}`)
  const foreignByColumn = new Map(foreignKeys.map((field) => [field.column, field]))
  return {
    ...table,
    foreignKeys,
    fields: fields.map((field) => ({
      ...field,
      type: field.entType === 'time.Time' ? 'time' : (
        ['other', 'json.RawMessage'].includes(field.entType) ? field.postgresType : field.entType
      ),
      foreign: foreignByColumn.get(field.name),
    })),
  }
}

function pickFields(table, selection) {
  return selection.split(' ').map((name) => {
    const field = table.fields.find((column) => column.name === name)
    if (!field) throw new Error(`数据字典缺少 ${table.name}.${name}`)
    return field
  })
}

function entityDiagram(chain, evidence, table) {
  const selections = new Map(Object.entries(evidence.tables))
  for (const { from, to } of evidence.logical) {
    for (const name of [from, to]) {
      if (selections.has(name)) continue
      const entry = Object.values(evidence.nodes).find(({ fields }) => fields[name])
      if (!entry) throw new Error(`缺少实体字段 ${name}`)
      selections.set(name, entry.fields[name])
    }
  }
  const nodes = [...selections].map(([name, selection]) => {
    const definition = table(name)
    const visibleFields = pickFields(definition, selection)
    return {
      key: name,
      label: definition.title,
      tone: domainTone[definition.domain] ?? 'source',
      detail: definition.purpose,
      document: definition.document,
      anchor: definition.anchor,
      sourceTitle: definition.title,
      sources: [definition.document],
      visibleFields,
      allFields: definition.fields,
      width: Math.ceil(Math.max(294, ...visibleFields.map((field) => (field.name.length + field.type.length + 10) * 7.5 + 18))),
      height: Math.max(168, 57 + visibleFields.length * 23),
    }
  })
  const foreignKeys = nodes.flatMap(({ key, sources }) => table(key).foreignKeys
    .filter(({ parent }) => selections.has(parent))
    .map(({ column, parent, nullable, unique }) => ({
      key: `${key}.${column}`,
      from: parent,
      to: key,
      label: `${nullable ? '0..1' : '1'} : ${unique ? '0..1' : '0..N'}`,
      tone: 'schema',
      detail: `${key}.${column} → ${parent}.id。Ent 字典登记，${nullable ? '可空' : '必填'}。`,
      sources,
    })))
  const logical = evidence.logical.map(({ from, to, label, note, refs }, index) => ({
    key: `source-${index}`, from, to, label, detail: note, sources: refs, tone: 'finance', dashed: true,
  }))
  return withIntegrationLayouts({
    key: 'entities',
    title: `${chain.label} · ERD 实体关系`,
    description: `${nodes.length} 个实体 · ${foreignKeys.length} 条 Ent 关联${logical.length ? ` · ${logical.length} 条逻辑关系` : ''}`,
    legend: 'PK 主键　FK Ent 字典关联　? 可空　实线 Schema 关联　虚线 逻辑来源或领域派生',
    sourceInfo: {
      description: '字段、类型、可空性和 Ent 关联读取生成字典。展开图中实体可以查完整字段与约束。',
      references: [...new Set(nodes.map(({ document }) => document))],
    },
    nodes,
    relations: [...foreignKeys, ...logical],
  }, { ranksep: 108 })
}

function lineageDiagram(chain, evidence, table) {
  const nodes = chain.nodes.map(({ key, label, layer }) => {
    const proof = evidence.nodes[key]
    const [layerLabel, tone] = layerStyle[layer]
    const fields = Object.entries(proof.fields).map(([name, selection]) => ({
      table: name,
      label: table(name).title,
      fields: pickFields(table(name), selection).map(({ name: field }) => field),
    }))
    const field = fields[0]?.fields.find((name) => name !== 'id')
    const copy = shortLabel(field ? `${layerLabel} · ${field}` : layerLabel, 368)
    const displayLabel = shortLabel(label, 370)
    return {
      key,
      label: displayLabel,
      name: label,
      copy,
      tone,
      detail: proof.note,
      fieldGroups: fields,
      sources: proof.refs,
      width: Math.max(226, labelWidth(displayLabel) + 27, labelWidth(copy) + 24),
      height: 68,
    }
  })
  const steps = new Map(chain.steps.map((step) => [step.key, step]))
  const layers = new Map(chain.nodes.map(({ key, layer }) => [key, layer]))
  const relations = chain.edges.map((edge) => {
    const step = steps.get(edge.stepKey)
    const proof = evidence.steps[step.key]
    const kind = relationNames[edge.kind]
    const feedback = ['returns', 'reworks', 'reverses'].includes(edge.kind) ||
      (layers.get(edge.from) === 'workflow_task' && layers.get(edge.to) === 'process_runtime')
    return {
      key: edge.key,
      from: edge.from,
      to: edge.to,
      label: labelWidth(edge.label) <= 174 ? edge.label : kind,
      fullLabel: edge.label,
      detail: proof.note || edge.condition,
      actionKeys: [...new Set([edge.action, ...step.actionRefs.map(({ key }) => key)].filter(Boolean))],
      transitions: step.stateTransitionRefs.map(({ from, to }) => `${from} → ${to}`),
      outcomes: step.resultStateRefs.map(({ stateKey }) => stateKey),
      sources: proof.refs,
      tone: ['creates_task', 'starts_process'].includes(edge.kind) ? 'quality' : 'inventory',
      dashed: !dataRelationships.has(edge.kind),
      // Lay out the forward chain first and route feedback back to its original target.
      weight: feedback ? 1 : 3,
    }
  })
  return withIntegrationLayouts({
    key: 'lineage',
    title: `${chain.label} · 数据血缘`,
    description: `${nodes.length} 个节点 · ${relations.length} 条关系`,
    legend: '实线 正式数据流向　虚线 流程、任务或门禁　节点与关系可查看字段和后端依据',
    sourceInfo: {
      description: '节点、步骤和分支来自业务链路登记。点击节点或关系可核对字段、动作和实际后端依据。',
      references: [catalogReference, stepReference],
    },
    nodes,
    relations,
  }, { ranksep: 52, verticalRanksep: chain.key === 'production_to_inventory' ? 56 : 64 })
}

export function buildIntegrationChainDiagram(chainKey, graph, documents) {
  const cache = new Map()
  const table = (name) => {
    if (!cache.has(name)) cache.set(name, readTable(name, documents))
    return cache.get(name)
  }
  const chain = chains.get(chainKey)
  return graph === 'entities'
    ? entityDiagram(chain, chainEvidence[chainKey], table)
    : lineageDiagram(chain, chainEvidence[chainKey], table)
}

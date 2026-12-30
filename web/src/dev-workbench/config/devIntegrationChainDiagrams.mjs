import { operationsForChain } from './devIntegrationOperations.mjs'
import chainEvidence from './devIntegrationChainEvidence.json' with { type: 'json' }
import { databaseDictionaryTable, readDocumentedForeignKeys, readDocumentedTableFields } from './devDatabaseDictionary.mjs'
import { BUSINESS_CHAIN_GROUPS, DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { isPurchaseTable, PURCHASE_LINEAGE, resolveIntegrationLineageNode } from './devIntegrationArchitecture.mjs'
import { PURCHASE_CHAIN_KEY } from './devPurchaseChainContracts.mjs'
import { integrationLabelWidth as labelWidth, withIntegrationLayouts, withLineageLayouts } from './devIntegrationDiagramLayout.mjs'

const chains = new Map(DEV_FLOW_STATE_CATALOG.businessChains.map((chain) => [chain.key, chain]))
export const PURCHASE_INTEGRATION_CHAIN = PURCHASE_CHAIN_KEY
const defaultIntegrationChain = BUSINESS_CHAIN_GROUPS[0].options[0].value

const catalogReference = 'web/src/dev-workbench/config/devBusinessChainCatalog.mjs'
const stepReference = 'web/src/dev-workbench/config/devBusinessChainStepContracts.mjs'
const purchaseReference = 'web/src/dev-workbench/config/devIntegrationArchitecture.mjs'
const dictionary = 'server/docs/database/'

export const INTEGRATION_PURCHASE_ERD_SOURCE = {
  description: '字段、类型、可空性和 Ent 关联来自生成字典。逻辑来源来自后端业务用例。',
  references: [purchaseReference, ...['销售与采购.md', '库存与质检.md', '出货与财务.md'].map((file) => dictionary + file)],
}

const domainTone = {
  'master-data-bom': 'source',
  'sales-purchase': 'source',
  'production-outsourcing': 'source',
  'inventory-quality': 'inventory',
  'shipping-finance': 'finance',
  'workflow-runtime': 'quality',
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
const dataRelationships = new Set(['posts_fact', 'creates_source', 'creates_fact_draft', 'derives', 'reverses'])

export function resolveIntegrationArchitecture(params) {
  const requestedChain = params.get('chain')
  const graph = params.get('architecture')
  // Older purchase links selected a table, a lineage node, or the purchase-only sequence without a chain.
  const legacyNode = resolveIntegrationLineageNode(params.get('lineage'))
  const purchaseEntry = graph === 'sequence' || (graph === 'lineage'
    ? PURCHASE_LINEAGE.nodes.some(({ key }) => key === legacyNode)
    : isPurchaseTable(params.get('table')))
  const fallback = !requestedChain && purchaseEntry ? PURCHASE_INTEGRATION_CHAIN : defaultIntegrationChain
  const chain = chains.has(requestedChain) ? requestedChain : fallback
  const operations = operationsForChain(chain)
  const requested = params.getAll('operation')
  const operation = requested.length ? operations.find((item) => requested.length === 1 && item.rpc === requested[0]) : operations[0]
  const sequence = graph === 'sequence' && operation && (!requestedChain || chains.has(requestedChain)) && params.getAll('chain').length <= 1 && params.getAll('architecture').length === 1
  return {
    tab: ['system', 'relationships'].includes(params.get('architectureTab')) ? params.get('architectureTab') : 'chains',
    chain,
    graph: graph === 'lineage' || sequence ? graph : 'entities',
    ...(sequence ? { operation } : {}),
  }
}

// 切换链路只保留可用的图形和来源，不沿用旧链的操作、节点或定位。
export function integrationChainPatch(params, chain) {
  const { graph } = resolveIntegrationArchitecture(params)
  const from = params.get('sequenceFrom') === 'lineage' ? 'lineage' : 'entities'
  const next = graph === 'sequence' && operationsForChain(chain)[0]
  return {
    chain,
    architecture: graph === 'sequence' && !next ? from : graph,
    sequenceFrom: next ? from : '',
    operation: next ? next.rpc : '',
    table: '',
    locate: '',
    lineage: '',
  }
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
    if (!Object.hasOwn(domainTone, definition.domain)) throw new Error(`实体关系图缺少字典分组 ${definition.domain}`)
    return {
      key: name,
      label: definition.title,
      domain: definition.domain,
      domainTitle: definition.domainTitle,
      tone: domainTone[definition.domain],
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
      detail: `${key}.${column} → ${parent}.id。Ent 字典登记，${nullable ? '可空' : '必填'}。`,
      sources,
    })))
  const logical = evidence.logical.map(({ from, to, label, note, refs }, index) => ({
    key: `source-${index}`, from, to, label, detail: note, sources: refs, dashed: true,
  }))
  return withIntegrationLayouts({
    key: 'entities',
    title: `${chain.label} · ERD 实体关系`,
    subject: chain.label,
    sourceInfo: {
      description: '字段、类型、可空性和 Ent 关联读取生成字典。展开图中实体可以查完整字段与约束。',
      references: [...new Set(nodes.map(({ document }) => document))],
    },
    nodes,
    relations: [...foreignKeys, ...logical],
  }, { ranksep: 108 })
}

function catalogLineage(chain, evidence, table) {
  const nodes = chain.nodes.map(({ key, label, layer }) => {
    const proof = evidence.nodes[key]
    const [layerLabel, tone] = layerStyle[layer]
    const fields = Object.entries(proof.fields).map(([name, selection]) => ({
      table: name,
      label: table(name).title,
      fields: pickFields(table(name), selection).map(({ name: field }) => field),
    }))
    const field = fields[0]?.fields.find((name) => name !== 'id' && labelWidth(`${layerLabel} · ${name}`) <= 190)
    return {
      key,
      label,
      copy: field ? `${layerLabel} · ${field}` : layerLabel,
      tone,
      detail: proof.note,
      fieldGroups: fields,
      sources: proof.refs,
    }
  })
  const steps = new Map(chain.steps.map((step) => [step.key, step]))
  const relations = chain.edges.map((edge) => {
    const step = steps.get(edge.stepKey)
    const proof = evidence.steps[step.key]
    return {
      key: edge.key,
      from: edge.from,
      to: edge.to,
      label: proof.caption || edge.label,
      fullLabel: edge.label,
      detail: proof.note || edge.condition,
      actionKeys: [...new Set([edge.action, ...step.actionRefs.map(({ key }) => key)].filter(Boolean))],
      transitions: step.stateTransitionRefs.map(({ from, to }) => `${from} → ${to}`),
      outcomes: step.resultStateRefs.map(({ stateKey }) => stateKey),
      sources: proof.refs,
      kind: edge.kind,
      connectionKind: edge.kind === 'reverses' ? 'correction' : undefined,
      dashed: !dataRelationships.has(edge.kind),
    }
  })
  return {
    stages: evidence.stages,
    sourceInfo: {
      description: '节点、步骤和分支来自业务链路登记。点击节点或关系可核对字段、动作和实际后端依据。',
      references: [catalogReference, stepReference],
    },
    nodes,
    relations,
  }
}

// 采购专图将办理动作和过账结果分开画，办理条件、动作标识沿用正式链路。
function purchaseLineage(chain) {
  const nodes = PURCHASE_LINEAGE.nodes.map((node) => {
    if (!node.step) return node
    const step = chain.steps.find(({ key }) => key === node.step)
    if (!step) throw new Error(`采购血缘缺少对应办理步骤 ${node.step}`)
    return { ...node, detail: node.detail + step.condition }
  })
  return { ...PURCHASE_LINEAGE, nodes }
}

function lineageDiagram(chain, { stages, nodes, relations, sourceInfo, nodeNames }) {
  return withLineageLayouts({
    key: 'lineage',
    nodeNames,
    title: `${chain.label} · 数据血缘`,
    subject: chain.label,
    sourceInfo,
    nodes,
    relations,
  }, stages)
}

export function buildIntegrationChainDiagram(chainKey, graph, documents) {
  const cache = new Map()
  const table = (name) => {
    if (!cache.has(name)) cache.set(name, readTable(name, documents))
    return cache.get(name)
  }
  const chain = chains.get(chainKey)
  if (graph === 'entities') return entityDiagram(chain, chainEvidence[chainKey], table)
  const lineage = chainKey === PURCHASE_INTEGRATION_CHAIN ? purchaseLineage(chain) : catalogLineage(chain, chainEvidence[chainKey], table)
  return lineageDiagram(chain, lineage)
}

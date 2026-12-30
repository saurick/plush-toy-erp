import { PermissionCode, PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { SourceActionReadPermissions } from '../../common/consts/sourceActionPermissions.generated.mjs'
import { BUSINESS_PAGE_AVAILABILITY, businessPageFlowDefinitions } from '../../erp/config/businessPageLineage.mjs'
import { getBusinessPagePresentation } from '../../erp/config/businessUsabilityCatalog.mjs'
import { RpcInspection } from './rpcInspection.generated.mjs?model-calls'
import {
  commandRequest,
  purchaseRequest,
  processStart,
  registeredCommandRequests,
} from './devBusinessCommandBindings.mjs'
import { businessNodeRuleIds, modelEntryKind, standardActionKey } from './devBusinessComposition.mjs'
import { BUSINESS_RULES, businessTestKey } from './devBusinessRules.mjs'
import { buildBusinessScenes } from './devBusinessScenes.mjs'
import { sceneActionMapping } from './devSceneActionMapping.mjs'
import { dimensions } from './devContractGraph.mjs'

const unique = (values) => [...new Set(values.filter(Boolean))]
const permissionCodes = new Set(Object.values(PermissionCode))
const rpcKeys = new Set(
  Object.entries(RpcMethod).flatMap(([domain, group]) =>
    Object.values(group).map((method) => `${domain}.${method}`)
  )
)

const chainPages = {
  sales_to_production: 'sales-orders',
  purchase_to_inventory: 'accessories-purchase',
  production_to_inventory: 'production-orders',
  outsourcing_to_inventory: 'processing-contracts',
  delivery_to_settlement: 'shipments',
  finance_payment_and_reversal: 'finance-payments',
  inventory_adjustment: 'inventory',
  production_exception: 'production-progress',
  purchase_quality_disposition: 'quality-inspections',
  outsourcing_quality_disposition: 'quality-inspections',
  purchase_posting_corrections: 'inbound',
}
const machinePages = {
  'source.sales_order': 'sales-orders',
  'source.sales_order_delivery_change': 'sales-orders',
  'source.engineering_material_request': 'sales-orders',
  'source.production_order': 'production-orders',
  'source.purchase_order': 'accessories-purchase',
  'source.outsourcing_order': 'processing-contracts',
  'source.production_exception_decision': 'production-progress',
  'source.production_exception_execution': 'production-progress',
  'master.bom': 'material-bom',
  'workflow.task': 'task-board',
  'fact.stock_reservation': 'inventory',
  'fact.purchase_receipt': 'inbound',
  'fact.purchase_return': 'inbound',
  'fact.purchase_receipt_adjustment': 'inbound',
  'fact.quality_inspection': 'quality-inspections',
  'fact.purchase_rejection_disposition': 'quality-inspections',
  'fact.outsourcing_return_disposition': 'quality-inspections',
  'fact.inventory_operation': 'inventory',
  'fact.inventory_lot': 'inventory',
  'fact.production': 'production-progress',
  'fact.production_wip_batch': 'production-progress',
  'fact.production_packaging_confirmation': 'production-orders',
  'fact.outsourcing': 'inbound',
  'fact.shipment': 'shipments',
  'fact.shipment_finance_release': 'shipments',
  'fact.finance_payment': 'finance-payments',
  'fact.finance_allocation': 'finance-payments',
}

// 同一账本有不同的办理入口，按登记分支判定，不能从中文显示名推断。
const documentPages = {
  production_plan_request: 'production-orders',
  production_plan_adjustment: 'production-orders',
  production_preparation: 'production-orders',
  production_material_issue: 'outbound',
  issued_material: 'outbound',
  production_material_return: 'production-progress',
  production_completion: 'inbound',
  outsourcing_issue: 'outbound',
  outsourcing_stage: 'production-progress',
  packaging_execution: 'inbound',
  purchase_payable: 'payables',
  purchase_payable_draft: 'payables',
  corrected_purchase_finance: 'payables',
  outsourcing_payable: 'payables',
  outsourcing_payable_draft: 'payables',
  receivable: 'receivables',
  receivable_draft: 'receivables',
  invoice: 'invoices',
}
function page(key) {
  const item = getBusinessPagePresentation(key)
  return item && { key, ...item }
}

// 不跨页的生产查询、新建以及工作流任务动作不产生页面间血缘。
const localActions = {
  'production_order.get_production_order_preparation': 'production-orders',
  'production_order.create_production_order': 'production-orders',
  'workflow.complete_task_action': 'task-board',
  'workflow.reject_task_action': 'task-board',
}

function actionPages(rpc, node) {
  return unique(
    rpc.flatMap((key) => {
      if (Object.hasOwn(localActions, key)) return [localActions[key]]
      const method = key.split('.')[1]
      const flows = businessPageFlowDefinitions.filter(
        (flow) => flow.availability === BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED && flow.action === method
      )
      if (node && key === 'operational_fact.post_finance_fact') {
        const document = node.id.split(':').at(-1)
        return flows
          .filter((flow) => flow.fromPageKey === documentPages[document])
          .map((flow) => flow.fromPageKey)
      }
      return flows.map((flow) => flow.fromPageKey)
    })
  )
}

function carrierPages(node) {
  const { id, machineKeys, chainKey } = node
  const step = node.steps[0]
  const key = id.split(':')[1]
  if (node.processNode) return [node.type === 'task' ? 'task-board' : chainPages[chainKey]]
  if (id.startsWith('document:')) return [documentPages[key]]
  if (id.startsWith('node:')) {
    if (documentPages[key]) return [documentPages[key]]
    if (machineKeys.some((key) => ['fact.finance', 'fact.finance_credit_note'].includes(key))) return ['receivables', 'payables']
    return machineKeys.map((value) => machinePages[value])
  }
  if (id.endsWith(':invoice')) return ['invoices']
  if (id.endsWith(':receivable')) return ['receivables']
  const docs = [step?.toNodeKey, step?.fromNodeKey].map((k) => documentPages[k]).filter(Boolean)
  return [...docs, ...machineKeys.map((value) => machinePages[value])]
}

const schemaRoot = 'server/internal/data/model/schema/'
function storageOf(nodes, catalog, facts) {
  const machineKeys = unique(nodes.flatMap((n) => n.machineKeys))
  const paths = machineKeys.flatMap((key) => {
    const flow = catalog.flows.find((f) => f.key === key)
    const ref = flow?.contractRef
    if (!ref) return []
    if (ref.kind === 'ent_check_agreement') {
      return ref.refs
        .map((r) => r.path)
        .filter(
          (path) =>
            key !== 'source.order_item' ||
            machineKeys.some((machine) => path === `${schemaRoot}${machine.split('.')[1]}_item.go`)
        )
    }
    return ref.kind === 'ent_check' ? [ref.path] : flow.schemaStatusRefs.map((r) => r.path)
  })
  for (const node of nodes) {
    if (node.processNode) paths.push(`${schemaRoot}process_instance.go`, `${schemaRoot}process_node_instance.go`)
    if (
      ['node:production_plan_request', 'node:production_preparation', 'node:production_plan_adjustment'].includes(
        node.id
      )
    ) {
      paths.push(`${schemaRoot}production_order.go`)
      if (node.id === 'node:production_plan_adjustment') paths.push(`${schemaRoot}production_order_event.go`)
    }
  }
  const schemas = unique(paths).map((path) => {
    const name = path.split('/').at(-1).slice(0, -3)
    return { path, table: name === 'production_wip_batch' ? 'production_wip_batches' : `${name}s` }
  })
  const factKeys = unique([
    ...facts,
    ...machineKeys.filter((key) => catalog.factDefinitions.some((f) => f.factKey === key)),
  ])
  return { machineKeys, factKeys, schemas }
}

// 系统步骤只指出触发它的正式入口，不把关联 RPC 当作第二个写入口。
const automatic = {
  'step:material_request:creates_source:generated_purchase_order': 'finance_review_engineering_material_request',
  'step:purchase_receipt:creates_fact_draft:purchase_quality': 'receipt',
  'step:released_production_order:posts_fact:wip_batch': 'ProductionOrderUsecase.Release',
  'step:finished_quality:requires:packaging_execution':
    'ProductionWIPUsecase.TransferProductionWIPToNextOperation',
  'step:replacement_receipt:creates_fact_draft:replacement_quality':
    'InventoryUsecase.PostPurchaseRejectionDisposition',
  'action:effective_bom:calls_domain_command:material_request:prepare':
    'SalesOrderUsecase.SaveSalesOrderEngineering (complete=true)',
}

function requestsFor(node, contract, catalog) {
  const trigger = automatic[node.id]
  if (trigger) {
    return {
      trigger: node.definition,
      requests: [trigger === 'receipt' ? purchaseRequest(trigger) : commandRequest(trigger)],
    }
  }
  if (node.processNode) {
    const { type, key, ports } = node.source
    if (type === 'approval' || type === 'human_task') {
      const requests = [commandRequest('complete_task_action')]
      if (type === 'approval') requests.push(commandRequest('reject_task_action'))
      return { requests, trigger: '服务端核对当前任务、责任岗位、指派人与办理权限' }
    }
    const direct = commandRequest(key)
    if (direct) {
      const start = ports.input.kind === 'business_source' && processStart(node.processNode.processKey)
      return { requests: start ? [start, direct] : [direct] }
    }
    const process = catalog.processDefinitions.find((item) => item.key === node.processNode.definitionKey)
    const approval = process?.nodes.find(
      (part) =>
        part.type === 'approval' &&
        part.ports.outputs.some((out) => out.to === key && out.evidence === ports.input.evidence)
    )
    if (!approval || type !== 'domain_command') return { requests: [] }
    const rejected = node.source.permission.includes(PermissionCode.WORKFLOW_TASK_REJECT)
    return {
      requests: [commandRequest(rejected ? 'reject_task_action' : 'complete_task_action')],
      upstreamPermissions: approval.permission,
      trigger: `审批联动 · ${ports.input.evidence} → ${key}`,
      internal: 'ProcessRuntimeUsecase.ExecuteDomainCommandNode',
    }
  }
  const step = node.steps[0]
  const requests = contract.actions.map(commandRequest).filter(Boolean)
  if (node.id.startsWith('step:')) requests.push(...step.sourceActionKeys.map(purchaseRequest))
  if (step.ports.outcomeKind === 'starts_process' && step.processNodeRefs.length) {
    requests.push(processStart(step.processNodeRefs[0].processKey))
  }
  return { requests }
}

function inspection(key) {
  const [domain, method] = key.split('.')
  return rpcKeys.has(key) && RpcInspection[domain]?.[method]
}

export function requestMatches({ key, target }) {
  return Boolean(inspection(key)?.sequence?.calls.some((call) => call.target === target))
}

function verificationOf(ids) {
  const rules = BUSINESS_RULES.filter((r) => ids.includes(r.id))
  const tests = [...new Map(rules.flatMap((rule) => rule.tests.map((t) => [businessTestKey(t), t]))).values()]
  return { ruleIds: ids, count: tests.length, examples: tests.slice(0, 3).map((t) => t.name) }
}

function bindRequests(requests, permissions, internal = []) {
  const rpc = unique(requests.map((r) => r.key))
  const rbac = unique([...permissions, ...requests.map((r) => r.permission)]).map((code) => ({
    code,
    label: PermissionLabel[code],
    verified: permissionCodes.has(code) && Boolean(PermissionLabel[code]),
  }))
  return { requests, rpc, rbac, goTarget: unique([...requests.map((r) => r.target), ...internal]) }
}

export function resolveNodeErpBinding(entry, catalog, library) {
  const { node } = entry
  const definition = entry.actionSource || entry
  const { contract } = definition
  const action = contract.nodeRole === 'action'
  const members = (node.splitInto || []).map((id) => library.byId.get(id))
  const nodes = unique([node, definition.node, ...members])
  const {
    requests,
    trigger,
    internal,
    upstreamPermissions = [],
  } = action ? requestsFor(definition.node, contract, catalog) : { requests: [] }
  const access = contract.access || []
  const permissions = [
    ...(contract.permissions || []),
    ...upstreamPermissions,
    action &&
      definition.node.processNode &&
      definition.node.source.type === 'approval' &&
      PermissionCode.WORKFLOW_TASK_REJECT,
    ...access.flatMap((a) => [...a.anyOf, ...a.required, ...a.sourcePermissions, a.additionalRead?.permission]),
    ...requests.flatMap(({ key }) =>
      (SourceActionReadPermissions[key] || []).filter((r) => !r.condition).map((r) => r.permission)
    ),
  ]
  const binding = bindRequests(requests, permissions, [internal])
  const storage = storageOf(nodes, catalog, contract.facts || [])
  // 派生结果归入所代表的载体，只查原单，不继承写入能力。
  const carrier = node.type === 'result' && node.representedBy && library.byId.get(node.representedBy)
  const pages = action
    ? actionPages(binding.rpc, definition.node)
    : (carrier ? [carrier] : nodes).flatMap(carrierPages)
  const erpEntry = unique(pages).map(page)
  const ids = unique(nodes.flatMap(businessNodeRuleIds))
  const related =
    !ids.length && node.processNode
      ? unique(
          library.nodes
            .filter((item) => item.processNode?.definitionKey === node.processNode.definitionKey)
            .flatMap(businessNodeRuleIds)
        )
      : []
  const sourceRefs = unique([
    'web/src/erp/router.jsx',
    'web/src/erp/config/businessModules.mjs',
    action && 'web/src/erp/config/businessPageLineage.mjs',
    ...nodes.flatMap((n) => n.sourceRefs || []),
    ...binding.rpc.map((key) => inspection(key)?.entry.path),
    ...storage.schemas.map((s) => s.path),
  ])
  return {
    id: node.id,
    action,
    readOnly: Boolean(action && contract.boundary === 'read_only'),
    erpEntry,
    ...binding,
    storage,
    sourceRefs,
    trigger,
    access,
    verification: { ...verificationOf(ids), relatedProcess: related.length ? verificationOf(related) : null },
    standard: standardActionKey(node, library.byId),
    complete:
      action &&
      dimensions.every(({ key }) => contract.fiveTuple?.[key]?.length > 0) &&
      (binding.rbac.length || trigger) &&
      binding.rpc.length > 0 &&
      binding.goTarget.length > 0 &&
      access.every((a) => binding.rpc.includes(a.action)) &&
      contract.actions.filter((key) => /^[a-z_]+\./u.test(key)).every((key) => binding.rpc.includes(key)),
  }
}

// 整单算例也包含未独立登记为目录动作的履约工序，沿原场景的工序映射核对。
export function stageErpBinding(mapping, catalog, row) {
  const requests = mapping.interfaces.flatMap(({ key, targets }) => targets.map((target) => ({ key, target })))
  const permissions = [...mapping.permissions, ...mapping.processPermissions, ...mapping.conditionalReads]
  const erpEntry = actionPages(requests.map((item) => item.key)).map(page)
  const bound = bindRequests(requests, permissions)
  const storage = storageOf([{ machineKeys: ['fact.production_wip_batch'] }], catalog, [])
  const stageId = row?.id || (row?.stageKey
    ? `stage:${row.stageKey}${row.substepKey ? `/${row.substepKey}` : ''}`
    : 'stage:fulfillment')
  return {
    id: stageId,
    action: true,
    stage: true,
    readOnly: false,
    erpEntry,
    ...bound,
    storage,
    verification: verificationOf(mapping.rules.map((rule) => rule.id)),
    trigger: mapping.commands.join('、'),
    complete: Boolean(erpEntry.length && bound.rpc.length && bound.goTarget.length && storage.schemas.length),
  }
}

export function bindingReferences(b) {
  return unique([
    ...b.erpEntry.map((r) => r?.path),
    ...b.rpc,
    ...b.goTarget,
    ...b.rbac.map((p) => p.code),
    ...b.storage.schemas.map((s) => s.table),
    ...b.storage.machineKeys,
    ...b.storage.factKeys,
    ...b.verification.ruleIds,
  ])
}

export function summarizeModelErpParity(
  catalog,
  library,
  composition,
  scenes = buildBusinessScenes(catalog, library)
) {
  const problems = []
  const reverse = new Map()
  const add = (key, id) => {
    if (!reverse.has(key)) reverse.set(key, new Set())
    reverse.get(key).add(id)
  }
  const validPage = (item) => item?.title && item.path?.startsWith('/erp/') && page(item.key)?.path === item.path
  const chains = catalog.businessChains.map(({ key }) => ({ key, erpEntry: page(chainPages[key]) }))
  const bindings = []
  const standards = new Map()
  const unresolvedChains = new Set()
  let objectsMapped = 0
  for (const node of library.nodes) {
    const entry = composition.get(node.id)
    if (!entry || entry.node.id !== node.id || entry.node.chainKey !== node.chainKey) {
      problems.push(`登记身份缺失或已变化：${node.id}`)
      continue
    }
    const b = resolveNodeErpBinding(entry, catalog, library)
    bindings.push(b)
    const valid =
      b.erpEntry.length &&
      b.erpEntry.every(validPage) &&
      b.storage.schemas.length &&
      library.chainDefinitions.has(node.chainKey) &&
      b.storage.machineKeys.every((key) => catalog.flows.some((f) => f.key === key)) &&
      b.storage.factKeys.every((key) => catalog.factDefinitions.some((f) => f.factKey === key)) &&
      b.verification.ruleIds.every((id) => BUSINESS_RULES.some((rule) => rule.id === id))
    if (!valid) problems.push(`页面、存储或验证依据缺失：${node.id}`)
    if (b.standard) {
      const complete = Boolean(
        valid && b.complete && b.requests.every(requestMatches) && b.rbac.every((p) => p.verified)
      )
      standards.set(b.standard, complete && standards.get(b.standard) !== false)
      if (!complete) problems.push(`动作契约或执行落点缺失：${node.id}`)
    } else if (b.rpc.length || b.goTarget.length || b.action) problems.push(`载体越界：${node.id}`)
    if (modelEntryKind(node) === 'object' && valid) objectsMapped++
    for (const key of bindingReferences(b)) add(key, b.id)
  }
  for (const { key, erpEntry } of chains) {
    if (erpEntry) add(erpEntry.path, `chain:${key}`)
    if (!validPage(erpEntry) || !bindings.some((b) => library.byId.get(b.id).chainKey === key)) {
      unresolvedChains.add(key)
      problems.push(`业务链未映射：${key}`)
    }
  }
  if (
    composition.size !== library.nodes.length ||
    new Set(bindings.map((b) => b.id)).size !== library.nodes.length
  ) {
    problems.push('登记数量或编号不一致')
  }
  // 订单履约工序和分支可另有入口。反查指向场景行，不能附会到相邻节点。
  const stageRequests = []
  const stagePermissions = new Set()
  for (const scene of scenes) {
    for (const [row, mapping] of sceneActionMapping(scene, composition, catalog)) {
      const position = `scene:${scene.key}:${row.id}`
      problems.push(...mapping.issues.map((issue) => `${position} · ${issue}`))
      for (const code of [...mapping.permissions, ...mapping.processPermissions, ...mapping.conditionalReads]) {
        add(code, position)
        stagePermissions.add(code)
      }
      for (const { key, targets } of mapping.interfaces) {
        add(key, position)
        for (const target of targets) {
          add(target, position)
          stageRequests.push({ key, target })
        }
      }
    }
  }
  const requests = [...registeredCommandRequests(), ...stageRequests, ...bindings.flatMap((b) => b.requests)]
  const rpc = unique(requests.map((r) => r.key))
  const permissions = unique([
    ...stagePermissions,
    ...bindings.flatMap((b) => b.rbac.map((p) => p.code)),
    ...requests.map((r) => r.permission),
  ])
  const invalidRPC = unique(requests.filter((r) => !requestMatches(r)).map((r) => r.key))
  const invalidPermissions = permissions.filter((p) => !permissionCodes.has(p) || !PermissionLabel[p])
  for (const key of [...rpc, ...permissions, ...unique(requests.map((r) => r.target))]) {
    if (!reverse.has(key)) problems.push(`真源没有登记引用：${key}`)
  }
  problems.push(
    ...invalidRPC.map((k) => `接口或分发目标失效：${k}`),
    ...invalidPermissions.map((k) => `权限失效：${k}`)
  )
  return {
    chainsMapped: chains.length - unresolvedChains.size,
    chainsTotal: chains.length,
    standardActionsMapped: [...standards.values()].filter(Boolean).length,
    standardActionsTotal: standards.size,
    objectsMapped,
    objectsTotal: library.nodes.filter((n) => modelEntryKind(n) === 'object').length,
    rpcVerified: rpc.length - invalidRPC.length,
    rpcTotal: rpc.length,
    permissionsVerified: permissions.length - invalidPermissions.length,
    permissionsTotal: permissions.length,
    nodes: bindings.length,
    actions: bindings.filter((b) => b.action).length,
    problems,
    reverse: Object.fromEntries([...reverse].map(([k, ids]) => [k, [...ids]])),
    bindings,
    chains,
  }
}

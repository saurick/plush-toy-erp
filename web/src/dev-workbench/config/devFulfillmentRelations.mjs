import { WorkflowTaskDiscoveryCatalog as tasks } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { PermissionCode, PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { businessChainRoleLabel } from './devBusinessChainNodeCatalog.mjs'
import { buildDevBusinessChainProjection } from './devBusinessChainProjection.mjs'

const chainStep = (chainKey, stepKey) => ({ chainKey, stepKey })
const transition = (machineKey, transitionKey) => ({
  machineKey,
  transitionKey,
})
const sales = (key) => chainStep('sales_to_production', key)
const purchase = (key) => chainStep('purchase_to_inventory', key)
const production = (key) => chainStep('production_to_inventory', key)
const delivery = (key) => chainStep('delivery_to_settlement', key)
const finance = (key) => chainStep('finance_payment_and_reversal', key)
const productionChecks = Object.freeze(['production-completion'])
const wip = (key) => ({ ...transition('fact.production_wip_batch', key), verificationRuleIds: productionChecks })
export const CUTTING_START = Object.freeze({
  ...wip('PLANNED->OUTSOURCED'),
  permissionKeys: [PermissionCode.OUTSOURCING_MATERIAL_ISSUE_CREATE],
})
const quality = (key) => transition('fact.quality_inspection', key)
const advance = {
  register: [finance('payment_order:starts_process:finance_payment_process')],
  actual: [
    finance('finance_payment_process:calls_domain_command:finance_payment'),
  ],
  balance: [finance('finance_payment:posts_fact:finance_allocation')],
}
// Assignment and maintaining an arrival date leave the current lifecycle
// state intact. Keep their actual commands separate from state transitions.
const assignment = {
  verificationRuleIds: productionChecks,
  command: 'execute_production_wip_action:ASSIGN_EXECUTION',
  machineKey: 'fact.production_wip_batch',
  roleKeys: ['production'],
  permissionKeys: [PermissionCode.PRODUCTION_WIP_ASSIGN],
  input: '未分派的在制批次',
  result: '本批已确定加工方式和责任方，尚未开工',
  condition: '按冻结路线选择本厂或外发，外发时核对合同和用料。',
  sourceRefs: ['server/internal/service/jsonrpc_production_wip.go', 'server/internal/data/production_wip_repo.go'],
}
// The warehouse issues materials. Starting the operation is a separate production action.
const issueMaterials = {
  command: 'create_outsourcing_material_issue_from_order',
  machineKey: 'fact.outsourcing',
  verificationRuleIds: ['outsourcing-source-handoff'],
  permissionKeys: [PermissionCode.OUTSOURCING_MATERIAL_ISSUE_CREATE],
  input: '已确认的加工合同与待发材料',
  result: '加工发料记录',
  condition: '按加工合同和仓库范围核对发料，不代表工序已开工。',
  sourceRefs: ['server/internal/biz/fulfillment_tasks.go'],
}
const assignmentWithOutsourcing = { ...assignment, sourceCondition: 'outsourced_execution' }
const processing = {
  route: [assignmentWithOutsourcing],
  internal: [
    wip('PLANNED->IN_PROGRESS'),
    wip('IN_PROGRESS->WAITING_QUALITY'),
    wip('IN_PROGRESS->ACCEPTED'),
  ],
  issue: [issueMaterials],
  return: [wip('OUTSOURCED->WAITING_QUALITY'), wip('OUTSOURCED->ACCEPTED')],
}
const inspection = {
  continue: [{
    command: 'execute_production_wip_action:TRANSFER_TO_NEXT_OPERATION',
    verificationRuleIds: productionChecks,
    machineKey: 'fact.production_wip_batch',
roleKeys: ['production'],
    permissionKeys: [PermissionCode.PRODUCTION_WIP_EXECUTE],
    input: '已验收批次、剩余可移交量',
result: '下道工序的待安排批次',
    condition: '核对冻结工序路线和原批次可移交量，按实际数量移交。',
    sourceRefs: assignment.sourceRefs,
  }],
  inspect: [
    { ...quality('SUBMITTED->PASSED'), verificationRuleIds: productionChecks },
    { ...quality('SUBMITTED->REJECTED'), verificationRuleIds: productionChecks },
    wip('WAITING_QUALITY->ACCEPTED'),
    wip('WAITING_QUALITY->REJECTED'),
  ],
}

// Reading references only: labels, guards, states and permissions resolve from
// the existing contracts. These bindings do not assign work or authorize actions.
export const FULFILLMENT_RELATION_REFS = Object.freeze({
  sales_order: {
    prepare: [sales('sales_order:starts_process:sales_acceptance')],
    order_approval: [
      sales('sales_tasks:calls_domain_command:sales_acceptance'),
    ],
    engineering: [sales('sales_acceptance:requires:effective_bom')],
    ready: [sales('sales_acceptance:requires:effective_bom')],
    boss_review: [
      transition('source.engineering_material_request', 'SUBMITTED->BOSS_APPROVED'),
      transition('source.engineering_material_request', 'SUBMITTED->REJECTED'),
    ],
    finance_review: [
      transition('source.engineering_material_request', 'BOSS_APPROVED->APPROVED'),
      transition('source.engineering_material_request', 'BOSS_APPROVED->REJECTED'),
    ],
    material_submit: [
      sales('effective_bom:calls_domain_command:material_request'),
    ],
    purchase: [
      sales('material_request:creates_source:generated_purchase_order'),
    ],
    reject_order: [sales('sales_tasks:returns:sales_order')],
  },
  customer_advance: advance,
  purchasing: {
    source: [purchase('purchase_order:starts_process:purchase_approval')],
    follow: [{
      command: 'update_purchase_order_delivery',
      verificationRuleIds: ['purchase-source-order'],
      machineKey: 'source.purchase_order',
      permissionKeys: [PermissionCode.PURCHASE_ORDER_READ, PermissionCode.PURCHASE_ORDER_UPDATE],
      input: '对应供应商、物料和单位的采购行',
      result: '该采购行的预计到货日期',
      condition: '按用料来源核对采购行。交期只供跟进，合格入库后再查可领量。',
      sourceRefs: ['server/internal/service/jsonrpc_purchase_order_terms.go', 'server/internal/data/purchase_order_terms_repo.go'],
    }],
    approval: [
      purchase('purchase_task:calls_domain_command:purchase_approval'),
    ],
    rejected: [purchase('purchase_task:returns:purchase_rejected')],
  },
  supplier_advance: advance,
  purchase_count: {
    '': [
      purchase('purchase_approval:creates_fact_draft:purchase_receipt'),
      purchase('purchase_order:creates_fact_draft:purchase_receipt'),
      purchase('purchase_receipt:creates_fact_draft:purchase_quality'),
    ],
  },
  incoming_quality: {
    inspect: [
      purchase('purchase_quality:posts_fact:purchase_accepted'),
      quality('SUBMITTED->REJECTED'),
    ],
    inbound: [purchase('purchase_accepted:posts_fact:purchase_lot')],
    exception: [
      chainStep(
        'purchase_quality_disposition',
        'purchase_disposition:returns:vendor_return_result'
      ),
      chainStep(
        'purchase_quality_disposition',
        'purchase_disposition:creates_fact_draft:replacement_receipt'
      ),
    ],
  },
  cutting_issue: {
    create: [sales('effective_bom:creates_source:production_order')],
    release: [production('released_production_order:posts_fact:wip_batch')],
    plan: [assignmentWithOutsourcing],
    contract: [chainStep('outsourcing_to_inventory', 'outsourcing_order:posts_fact:outsourcing_issue')],
    issue: [issueMaterials],
  },
  cutting_return: {
    '': [wip('OUTSOURCED->WAITING_QUALITY'), wip('OUTSOURCED->ACCEPTED')],
  },
  cutting_quality: inspection,
  sewing_execute: processing,
  shell_quality: inspection,
  handwork_execute: processing,
  finished_inbound: {
    inbound: [production('wip_batch:posts_fact:production_completion')],
    gate: [production('production_completion:posts_fact:finished_goods_lot')],
  },
  finished_quality: {
    quality: [
      production('wip_batch:requires:finished_quality'),
      quality('SUBMITTED->REJECTED'),
    ],
    sampling: inspection.inspect.slice(0, 2),
    customer: inspection.inspect.slice(0, 2),
    passed: [wip('WAITING_QUALITY->ACCEPTED')],
  },
  packaging: {
    version: [production('released_production_order:requires:packaging_confirmation')],
    pack: [{
      ...assignment,
roleKeys: ['warehouse'],
permissionKeys: [PermissionCode.WAREHOUSE_PACKAGING_EXECUTE],
      input: '按收仓单移交的包装批次',
result: '已分派至本厂的包装批次',
      condition: '仓库把已绑定收仓单的包装批安排为本厂办理。安排后仍待开工，开始包装时核对同一生产行的包材确认。',
      sourceRefs: [...assignment.sourceRefs, 'server/internal/biz/production_wip.go'],
    }, production('packaging_confirmation:posts_fact:packaging_execution')],
  },
  shipment: {
    prepare: [
      delivery('shipment_draft:starts_process:shipment_release_process'),
    ],
    approval: [
      delivery('shipment_release_task:calls_domain_command:shipment_release'),
    ],
    actual: [delivery('shipment_release:posts_fact:shipped')],
    blocked: [delivery('shipment_release_task:returns:shipment_rejected')],
  },
  financial_settlement: {
    fact: [
      purchase('purchase_payable_draft:posts_fact:purchase_payable'),
      delivery('receivable_draft:posts_fact:receivable'),
    ],
    offset: [finance('finance_payment:posts_fact:finance_allocation')],
    approval: [
      finance('open_finance_fact:starts_process:finance_payment_process'),
    ],
    actual: [
      finance('finance_payment_process:calls_domain_command:finance_payment'),
    ],
    balance: [finance('finance_allocation:derives:open_finance_fact')],
    settled: [finance('finance_allocation:derives:settled_finance_fact')],
    exception: [
      finance('finance_payment:reverses:open_finance_fact'),
      finance('finance_allocation:reverses:finance_payment'),
    ],
  },
})

const unique = (items) => [...new Set(items.filter(Boolean))]
const requireValue = (value, key) => {
  if (!value) throw new Error(`Unknown fulfillment relation: ${key}`)
  return value
}
// A stage can be a command or a state transition with no independent
// business-chain step. Resolve its checks from the same fulfillment binding.
export function fulfillmentStageRuleIds({ stageKey, substepKey }) {
  const bindings = FULFILLMENT_RELATION_REFS[stageKey]?.[substepKey || ''] || []
  return [...new Set(bindings.flatMap((ref) => ref.verificationRuleIds || []))]
}

export const EMPTY_RELATION_FILTERS = Object.freeze({
  role: 'all',
  machine: 'all',
  permission: 'all',
})
export const relationFiltersActive = (filters) =>
  Object.values(filters).some((value) => value && value !== 'all')

export function buildChainActionRelations(catalog, chain) {
  return chain.steps.map((step) => {
    const input = requireValue(
      chain.nodes.find((node) => node.key === step.fromNodeKey),
      step.key
    )
    const result = requireValue(
      chain.nodes.find((node) => node.key === step.toNodeKey),
      step.key
    )
    const changedMachines = unique(
      step.stateTransitionRefs.map((ref) => ref.machineKey)
    )
    const resultMachines = unique(
      step.resultStateRefs.map((ref) => ref.machineKey)
    )
    return {
      key: `${chain.key}/${step.key}`,
      label: step.label,
      chainKey: chain.key,
      step,
      input: input.label,
      result: result.label,
      nodeKeys: [input.key, result.key],
      roleKeys: step.responsibility.ownerPoolKeys,
      responsibilityMode: step.responsibility.mode,
      // A shared fact transition may cover unrelated commands (inbound and rework).
      permissionKeys: step.actionAccess.length
        ? [...new Set(step.actionAccess.flatMap(({ anyOf, required }) => [...anyOf, ...required]))]
        : step.responsibility.capabilityKeys,
      // Object filtering refers to the action's changed/result object, not an
      // upstream prerequisite belonging to a different action in the stage.
      machineKeys: changedMachines.length
        ? changedMachines
        : resultMachines.length
          ? resultMachines
          : result.machineKeys,
      relatedMachineKeys: unique([
        ...input.machineKeys,
        ...result.machineKeys,
        ...step.preconditionStateRefs.map((ref) => ref.machineKey),
        ...step.resultStateRefs.map((ref) => ref.machineKey),
        ...changedMachines,
      ]),
      transitions: step.stateTransitionRefs.map((ref) => ({
        flow: requireValue(
          catalog.flows.find((flow) => flow.key === ref.machineKey),
          ref.machineKey
        ),
        transition: requireValue(
          catalog.flows
            .find((flow) => flow.key === ref.machineKey)
            ?.transitions.find((item) => item.key === ref.transitionKey),
          `${ref.machineKey}/${ref.transitionKey}`
        ),
      })),
      condition: step.condition,
      sourceRefs: step.sourceRefs,
    }
  })
}

export function buildFulfillmentRelations(catalog) {
  const actions = new Map(
    catalog.businessChains
      .flatMap((chain) => buildChainActionRelations(catalog, chain))
      .map((action) => [action.key, action])
  )
  return tasks.fulfillment_flow.map((stage) => {
    const refs = requireValue(
      FULFILLMENT_RELATION_REFS[stage.stage],
      stage.stage
    )
    return {
      stage,
      actions: Object.entries(refs).flatMap(([substepKey, bindings]) => {
        const substep = substepKey
          ? requireValue(
              stage.subflow?.nodes.find((node) => node.key === substepKey),
              `${stage.stage}/${substepKey}`
            )
          : stage
        return bindings.map((ref) => {
          let action
          if (ref.command) {
            const flow = requireValue(catalog.flows.find((item) => item.key === ref.machineKey), ref.machineKey)
            action = {
              ...ref,
              key: ref.command,
              label: substep.label,
              chainKey: stage.business_chain,
              roleKeys: ref.roleKeys || substep.role_keys,
              responsibilityMode: 'human',
              machineKeys: [flow.key],
              relatedMachineKeys: [flow.key],
              transitions: [],
            }
          } else if (ref.chainKey) {
            action = requireValue(
              actions.get(`${ref.chainKey}/${ref.stepKey}`),
              `${ref.chainKey}/${ref.stepKey}`
            )
          } else {
            const flow = requireValue(
              catalog.flows.find((item) => item.key === ref.machineKey),
              ref.machineKey
            )
            const rule = requireValue(
              flow.transitions.find((item) => item.key === ref.transitionKey),
              ref.transitionKey
            )
            const stateLabel = (key) =>
              requireValue(
                flow.states.find((item) => item.key === key),
                key
              ).label
            action = {
              key: `${flow.key}/${rule.key}`,
              label: `${substep.label} · ${stateLabel(rule.to)}`,
              chainKey: stage.business_chain,
              input: `${flow.label} · ${stateLabel(rule.from)}`,
              result: `${flow.label} · ${stateLabel(rule.to)}`,
              roleKeys: substep.role_keys || [],
              responsibilityMode: rule.responsibilityMode,
              permissionKeys: rule.permission,
              machineKeys: [flow.key],
              relatedMachineKeys: [flow.key],
              transitions: [{ flow, transition: rule }],
              condition: '',
              sourceRefs: rule.sourceRefs,
            }
          }
          return {
            ...action,
            key: `${stage.stage}/${substepKey}/${action.key}`,
            stageKey: stage.stage,
            substepKey,
          }
        })
      }),
    }
  })
}

export function relationMatches(action, filters = EMPTY_RELATION_FILTERS) {
  const access = action.step?.actionAccess
  if (access?.length && filters.role && filters.role !== 'all' &&
      filters.permission && filters.permission !== 'all') {
    const matchesAction = access.some(({ roles, anyOf, required }) =>
      roles.includes(filters.role) &&
      (anyOf.includes(filters.permission) || required.includes(filters.permission))
    )
    if (!matchesAction) return false
  }
  return (
    (!filters.role ||
      filters.role === 'all' ||
      action.roleKeys.includes(filters.role)) &&
    (!filters.machine ||
      filters.machine === 'all' ||
      action.machineKeys.includes(filters.machine)) &&
    (!filters.permission ||
      filters.permission === 'all' ||
      action.permissionKeys.includes(filters.permission))
  )
}

export function relationFilterLabel(catalog, actions, dimension, key) {
  if (dimension === 'role') {
    return actions.some((action) => action.roleKeys.includes(key))
      ? businessChainRoleLabel(catalog, key)
      : getRoleDisplayName(key, '未登记岗位')
  }
  if (dimension === 'machine') return catalog.flows.find((flow) => flow.key === key)?.label || key
  if (dimension === 'permission') return PermissionLabel[key] || key
  throw new Error(`Unknown relation filter: ${dimension}`)
}

export function projectFulfillmentRelations(
  catalog,
  relation,
  filters,
  actionKey
) {
  const matches = relation.actions.filter((action) =>
    relationMatches(action, filters)
  )
  const chosen = actionKey
    ? matches.filter((action) => action.key === actionKey)
    : matches
  const base = buildDevBusinessChainProjection({
    catalog,
    chainKey: relation.stage.business_chain,
  })
  return projectActions(catalog, base, chosen, relation.stage.label)
}

export function projectChainRelations(catalog, chainKey, nodeKey, filters, actionKey) {
  const base = buildDevBusinessChainProjection({ catalog, chainKey, nodeKey })
  if (!relationFiltersActive(filters) && !actionKey) return base
  const chosen = buildChainActionRelations(catalog, base.chain).filter(
    (action) =>
      (!actionKey || action.key === actionKey) &&
      (!nodeKey || action.nodeKeys.includes(nodeKey)) &&
      relationMatches(action, filters)
  )
  return projectActions(catalog, base, chosen)
}

export function projectAllActionRelations(catalog, actions, filters) {
  if (!relationFiltersActive(filters)) return null
  return projectActions(
    catalog,
    { chain: null, node: null, readOnly: true, allowsActionExecution: false },
    actions.filter((action) => relationMatches(action, filters)),
    '全部关联动作'
  )
}

function projectActions(catalog, base, chosen, contextLabel) {
  const machineKeys = unique(
    chosen.flatMap((action) => action.relatedMachineKeys)
  )
  const processDefinitionKeys = unique(
    chosen.flatMap(
      (action) =>
        action.step?.processNodeRefs.map((ref) => ref.processDefinitionKey) ||
        []
    )
  )
  const factKeys = unique(
    [
      ...chosen.flatMap((action) => action.step?.factKeys || []),
      ...catalog.factDefinitions
        .filter((fact) => machineKeys.includes(fact.machineKey))
        .map((fact) => fact.factKey),
    ]
  )
  return {
    ...base,
    contextLabel,
    steps: chosen.flatMap((action) => (action.step ? [action.step] : [])),
    machineKeys,
    processDefinitionKeys,
    factKeys,
    flows: catalog.flows.filter((flow) => machineKeys.includes(flow.key)),
    processDefinitions: catalog.processDefinitions.filter((definition) =>
      processDefinitionKeys.includes(definition.key)
    ),
    factDefinitions: catalog.factDefinitions.filter((fact) =>
      factKeys.includes(fact.factKey)
    ),
    responsibility: {
      modes: unique(chosen.map((action) => action.responsibilityMode)),
      ownerPoolKeys: unique(chosen.flatMap((action) => action.roleKeys)),
      capabilityKeys: unique(chosen.flatMap((action) => action.permissionKeys)),
    },
  }
}

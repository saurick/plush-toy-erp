import { DEV_FLOW_DEFAULT_SCENE as PRODUCTION_SCENE, DEV_FLOW_EXPLORER_ROUTE } from './devRoutes.mjs'
import { buildFulfillmentSubflow } from './devFulfillmentSubflow.mjs'
import { buildFulfillmentRelations, CUTTING_START } from './devFulfillmentRelations.mjs'
import { businessChainRoleLabel } from './devBusinessChainNodeCatalog.mjs'
import { routeRoleLabel } from '../../common/utils/workflowRouteRole.mjs'
import { WorkflowTaskDiscoveryCatalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'

export { PRODUCTION_SCENE }
export const ACTION_MAPPING_PANEL = { value: 'mapping', label: '动作对应表' }
export const SCENE_PANELS = [
  { value: 'roles', label: '岗位分工' },
  { value: 'model', label: '全部步骤' },
  ACTION_MAPPING_PANEL,
]
const unique = (items) => [...new Set(items)]
const objectSectionKey = (nodeKey) => `source-${nodeKey}`
const stockIn = 'wip_batch:posts_fact:production_completion'
const inspect = 'wip_batch:requires:finished_quality'
const pack = 'packaging_confirmation:posts_fact:packaging_execution'
const release = 'effective_bom:creates_source:production_order'
const contract = 'outsourcing_order:posts_fact:outsourcing_issue'

export const CUTTING_START_ID = `transition:${CUTTING_START.machineKey}/${CUTTING_START.transitionKey}`

// 订单履约里的实际发料由加工合同处理。确认外发裁片则是独立的在制批次开工转换。
function cuttingStart(catalog) {
  const { machineKey, transitionKey } = CUTTING_START
  const flow = catalog.flows.find((item) => item.key === machineKey)
  const rule = flow.transitions.find((item) => item.key === transitionKey)
  const state = (key) => flow.states.find((item) => item.key === key).label
  return {
    id: CUTTING_START_ID,
    label: '确认外发裁片',
    source: flow.label,
    chainKey: PRODUCTION_SCENE,
    roles: [businessChainRoleLabel(catalog, 'warehouse')],
    input: state(rule.from),
    result: state(rule.to),
    condition: rule.guard,
    action: rule.action,
    sourceRefs: rule.sourceRefs,
    transition: CUTTING_START,
  }
}

function productionSections(node, stage, catalog) {
  const step = (key, label) => node(`step:${key}`, label)
  const part = (key, substep) => node(`action:${key}:${substep}`)
  const incoming = () => [
    part(stockIn, 'create'),
    part(stockIn, 'post'),
    step('production_completion:posts_fact:finished_goods_lot'),
  ]
  const quality = () => [
    { ...step(inspect), stageKey: 'finished_quality', substepKey: 'quality' },
    stage('finished_quality', 'sampling'),
    stage('finished_quality', 'customer', '按订单要求验货'),
  ]
  const section = (key, title, hint, rows, branch) => ({ key, title, hint, rows, branch })
  return [
    section('release', '下达生产', '同步生成根批和排程', [
      part(release, 'create'),
      part(release, 'release'),
      step('released_production_order:posts_fact:wip_batch', '发布时自动生成首工序根批'),
    ]),
    section('prepare', '核对齐套', '按需查可领量与缺口', [
      step('released_production_order:derives:production_preparation', '按需核对物料齐套'),
    ]),
    section('make', '领料与加工', '主布和辅料分开', [
      step('production_preparation:creates_fact_draft:production_material_issue'),
      step('production_material_issue:posts_fact:issued_material'),
      part(contract, 'confirm'),
      part(contract, 'create'),
      part(contract, 'post'),
      stage('cutting_issue', 'plan'),
      cuttingStart(catalog),
      stage('cutting_return'),
      stage('cutting_quality', 'inspect', '裁片检验'),
      stage('cutting_quality', 'continue', '裁片合格后移交车缝'),
      stage('sewing_execute', 'route'),
      stage('sewing_execute', 'internal', '本厂车缝与交接'),
      stage('shell_quality', 'inspect', '皮套检验'),
      stage('shell_quality', 'continue', '皮套合格后移交手工'),
    ]),
    section('hand', '手工完工', '产出仍待检', [
      stage('handwork_execute', 'route'),
      stage('handwork_execute', 'internal', '本厂手工与交接'),
    ]),
    section('receive', '质检与入库', '手工批已接收且无未反转异常', [...quality(), ...incoming()]),
    section('pack', '查货包装', '按已过账收仓单扣减余额', [
      step('finished_quality:requires:packaging_execution'),
      step('finished_goods_lot:requires:packaging_execution'),
      step('released_production_order:requires:packaging_confirmation'),
      stage('packaging', 'pack', '安排本厂包装'),
      part(pack, 'start'),
      part(pack, 'complete'),
    ]),
    section(
      'change',
      '改量或换料',
      '未分派、未开工',
      [
        step('production_preparation:creates_source:production_plan_adjustment'),
        step('production_plan_adjustment:returns:production_preparation'),
      ],
      { at: 'release', side: 'above', next: 'prepare', outcome: '可按新版本复查' }
    ),
    section(
      'replan',
      '在制变更',
      '只调未投入余量',
      [
        step('released_production_order:creates_source:production_plan_request'),
        step('production_plan_request:calls_domain_command:production_plan_adjustment'),
        step('production_plan_adjustment:returns:production_preparation', '批准后复查齐套'),
        step('production_plan_request:returns:production_plan_unchanged', '未批准时保留原计划'),
      ],
      { at: 'make', side: 'above', next: 'prepare', outcome: '批准后按余量复查' }
    ),
    section(
      'short',
      '补料再复查',
      '缺料时',
      [
        stage('purchasing', 'follow', '核对采购行与预计交期'),
        step('purchase_order:creates_fact_draft:purchase_receipt'),
        step('purchase_receipt:creates_fact_draft:purchase_quality'),
        step('purchase_quality:posts_fact:purchase_accepted'),
        step('purchase_accepted:posts_fact:purchase_lot'),
        step('released_production_order:derives:production_preparation'),
      ],
      { at: 'prepare', side: 'below', next: 'prepare', outcome: '入库过账后重算齐套' }
    ),
    section(
      'return',
      '余料退仓',
      '全行手工完成',
      [
        step('wip_batch:creates_fact_draft:production_material_return'),
        step('production_material_return:posts_fact:returned_material_stock'),
        step('returned_material_stock:reverses:production_material_return', '退仓有误时冲正'),
      ],
      { at: 'hand', side: 'below', outcome: '退回原仓原批，与成品收仓分别办理，不阻塞合格批次发货' }
    ),
    section(
      'rework',
      '返工与复检',
      '验收后按量返工',
      [
        step('finished_goods_lot:creates_fact_draft:production_rework'),
        step('production_rework:calls_domain_command:verified_production_rework'),
        step('verified_production_rework:reworks:wip_batch'),
        stage('handwork_execute', 'route', '安排补制批'),
        stage('handwork_execute', 'internal', '补制完工'),
        ...quality(),
        ...incoming(),
      ],
      { at: 'receive', side: 'below', next: 'pack', handoff: true, outcome: '按补制收仓单移交' }
    ),
    section(
      'exception',
      '整批异常处置',
      '检验不合格',
      [
        {
          ...step(
            'production_exception_decision:starts_process:production_exception_process',
            '业务提出整批处置方案'
          ),
          roles: ['业务'],
        },
        step('production_exception_process:creates_task:production_exception_task', '老板审核异常申请'),
        step(
          'production_exception_task:creates_task:production_exception_execution_task',
          '批准后按收仓情况分派'
        ),
        step('production_exception_execution_task:calls_domain_command:production_exception_execution'),
        step('production_exception_execution:reworks:affected_wip', '返工重做用新批，让步核原批'),
      ],
      { at: 'receive', side: 'above', exception: true, next: 'hand', outcome: '手工返工后重新检验' }
    ),
  ]
}

// 生产阶段按业务键登记。自动分层的阶段核对全部并列来源，分支核对完整步骤，不能由中轴位置推断路线。
const sceneRoles = {
  [PRODUCTION_SCENE]: {
    mainline: ['release', 'prepare', 'make', 'hand', 'receive', 'pack'],
    blocking_branch: ['change', 'replan', 'short'],
    non_blocking_branch: ['return'],
    exception_route: ['rework', 'exception'],
  },
  sales_to_production: {
    mainline: ['sales_order', 'sales_acceptance+sales_tasks', 'effective_bom'],
    blocking_branch: ['material_request'],
    non_blocking_branch: ['branch-sales_order:posts_fact:stock_reservation'],
    exception_route: ['branch-sales_tasks:returns:sales_order'],
  },
  purchase_to_inventory: {
    mainline: [
      'purchase_order', 'purchase_receipt', 'purchase_quality', 'purchase_accepted',
      'purchase_lot+purchase_payable_draft', 'branch-purchase_order:creates_fact_draft:purchase_receipt',
    ],
    blocking_branch: ['purchase_approval+purchase_task'],
    exception_route: [
      'branch-purchase_quality:creates_fact_draft:purchase_quality_correction',
      'branch-purchase_task:returns:purchase_rejected',
    ],
  },
  outsourcing_to_inventory: {
    mainline: [
      'outsourcing_order', 'outsourcing_issue', 'outsourcing_return',
      'outsourcing_quality', 'outsourcing_lot', 'outsourcing_payable_draft',
    ],
    blocking_branch: ['branch-outsourcing_order:posts_fact:outsourcing_stage'],
  },
  delivery_to_settlement: {
    mainline: ['shipment_draft', 'shipment_release', 'shipped', 'receivable_draft'],
    blocking_branch: ['shipment_release_process', 'shipment_release_task'],
    exception_route: ['branch-shipped:reverses:shipment_cancelled', 'branch-shipment_release_task:returns:shipment_rejected'],
  },
  finance_payment_and_reversal: {
    mainline: [
      'payment_order+open_finance_fact', 'finance_payment', 'finance_allocation',
      'branch-finance_allocation:derives:open_finance_fact',
    ],
    blocking_branch: ['finance_payment_process'],
    exception_route: [
      'branch-finance_payment:starts_process:finance_payment_process',
      'branch-finance_allocation:reverses:finance_payment', 'branch-finance_payment:reverses:open_finance_fact',
      'branch-open_finance_fact:posts_fact:finance_credit_note', 'branch-finance_credit_note:reverses:open_finance_fact',
    ],
  },
  inventory_adjustment: {
    exception_route: [
      'inventory_operation', 'inventory_adjustment_process+inventory_adjustment_task',
      'branch-inventory_operation:posts_fact:adjusted_inventory_lot',
      'branch-adjusted_inventory_lot:reverses:inventory_operation',
      'branch-inventory_adjustment_task:returns:inventory_operation',
    ],
  },
  production_exception: {
    exception_route: [
      'production_exception_decision', 'production_exception_process', 'production_exception_task',
      'production_exception_execution_task', 'production_exception_execution', 'affected_wip',
      'branch-production_exception_task:returns:production_exception_rejected',
      'branch-production_exception_task:returns:production_exception_over_issue',
      'branch-production_exception_execution:reworks:scrapped_wip',
    ],
  },
  purchase_quality_disposition: {
    exception_route: [
      'rejected_purchase_quality', 'purchase_disposition', 'replacement_receipt',
      'branch-purchase_disposition:returns:vendor_return_result',
    ],
  },
  outsourcing_quality_disposition: {
    exception_route: ['rejected_outsourcing_quality', 'outsourcing_disposition', 'outsourcing_correction'],
  },
  purchase_posting_corrections: {
    exception_route: [
      'posted_purchase_receipt', 'purchase_return_correction+purchase_adjustment_correction',
      'corrected_purchase_inventory', 'purchase_finance_adjustment',
      'branch-purchase_return_correction:reverses:posted_purchase_receipt',
      'branch-purchase_adjustment_correction:reverses:posted_purchase_receipt',
    ],
  },
}

function sectionRole(chain, section) {
  const key = section.sources ? section.sources.join('+') : section.key
  const matches = Object.entries(sceneRoles[chain.key] ?? {}).filter(([, keys]) => keys.includes(key))
  if (matches.length !== 1 || !routeRoleLabel(matches[0][0])) {
    throw new Error(`阶段路线缺失、重复或无效：${chain.key}/${key}`)
  }
  return matches[0][0]
}

// 只标注已有步骤的去向，不把审批终点或执行岗位另挂成生产阶段。
const exceptionOutcomes = {
  production_exception_rejected: { end: 'rejected_end', caption: '拒绝或取消', hint: '申请结束，不执行处置' },
  production_exception_over_issue: { end: 'over_issue_end', caption: '超领批准', hint: '仅核定额度，领料另办' },
  affected_wip: { caption: '返工或让步', hint: '返工重做新批复检，让步原批核对其余关口' },
  scrapped_wip: { caption: '报废执行', hint: '原批终止，不再复检' },
}

const dispatch = '未收仓由车间生产经理执行，已收仓由仓库核实库存后执行。审批和接收任务均不代替执行。'

function describeSection(chain, section) {
  const routeRole = sectionRole(chain, section)
  const role = { routeRole, routeLabel: routeRoleLabel(routeRole) }
  if (chain.key !== 'production_exception') return { ...section, ...role }
  const { target } = section.rows[0]
  const outcome = exceptionOutcomes[target]
  if (outcome) return { ...section, ...role, outcome, hint: outcome.hint }
  if (target === 'production_exception_execution_task') {
    return { ...section, ...role, hint: '未收仓交车间，已收仓交仓库' }
  }
  return { ...section, ...role }
}

// 回货、退货建单和获批返工本身推进专项链。只沿登记的分支对象收集后续步骤。
const continuingOutcomes = new Set(['outsourcing_return', 'outsourcing_correction', 'purchase_return_correction', 'affected_wip'])
const conditionalTargets = new Set([
  'stock_reservation', 'purchase_quality_correction', 'outsourcing_stage', 'finance_credit_note',
  'production_exception_over_issue',
])

function isBranch(step) {
  const { fromNodeKey: from, toNodeKey: to, ports } = step
  if (continuingOutcomes.has(to)) return false
  return conditionalTargets.has(to) ||
    ['returns', 'reverses', 'reworks'].includes(ports.outcomeKind) ||
    (from === 'finance_payment' && to === 'finance_payment_process') ||
    (from === 'inventory_operation' && to === 'adjusted_inventory_lot') ||
    (from === 'purchase_order' && to === 'purchase_receipt') ||
    (from === 'finance_allocation' && to === 'open_finance_fact')
}

// 任务回写归入发起审批的阶段。并列来源按同一层展示，长链末端的相邻过账合并阅读。
function stageGroups(steps) {
  const parent = new Map()
  for (const step of steps) {
    if (step.ports.outcomeKind === 'creates_task' && steps.some((other) =>
      other.fromNodeKey === step.toNodeKey && other.toNodeKey === step.fromNodeKey
    )) parent.set(step.toNodeKey, step.fromNodeKey)
  }
  const group = (key) => parent.get(key) || key
  const pending = Map.groupBy(steps, (step) => group(step.fromNodeKey))
  const groups = []
  while (pending.size) {
    const ready = [...pending.keys()].filter((key) => !steps.some((step) =>
      group(step.toNodeKey) === key && group(step.fromNodeKey) !== key && pending.has(group(step.fromNodeKey))
    ))
    if (!ready.length) throw new Error(`阶段存在未分类回路：${[...pending.keys()].join('、')}`)
    const level = ready.flatMap((key) => pending.get(key))
    if (groups.length < 6) groups.push(level)
    else groups.at(-1).push(...level)
    ready.forEach((key) => pending.delete(key))
  }
  return groups
}

function chainSections(chain, node) {
  const labels = new Map(chain.nodes.map((item) => [item.key, item.label]))
  const rows = (steps) => steps.map((step) => node(`step:${step.key}`))
  const main = chain.steps.filter((step) => !isBranch(step) && !conditionalTargets.has(step.fromNodeKey))
  const routes = stageGroups(main).map((steps) => {
    const sources = unique(steps.map((step) => step.fromNodeKey))
    return {
      sources,
      key: objectSectionKey(sources[0]),
      title: sources.map((source) => labels.get(source)).join('、'),
      hint: steps[0].label,
      rows: rows(steps),
    }
  })
  const owner = (key) => routes.find((route) => route.sources.includes(key))
  const branches = []
  for (const step of chain.steps.filter(isBranch)) {
    const { fromNodeKey: from, toNodeKey: target, ports } = step
    // 仅有冲正出口的结果（如已调整批次）挂在实际产生该结果的阶段。
    const source = conditionalTargets.has(from) ? chain.steps.find((item) => item.toNodeKey === from)?.fromNodeKey : from
    const route = owner(source) || owner(main.find((item) => item.toNodeKey === source)?.fromNodeKey)
    const count = branches.filter((item) => item.branch.at === route.key).length
    if (count >= 2) throw new Error(`分支超出阶段布局：${chain.key}/${route.key}`)
    const continuation = conditionalTargets.has(target)
      ? chain.steps.filter((item) => item.fromNodeKey === target && !isBranch(item)) : []
    const rejected = ports.outcomeKind === 'returns' && target !== 'production_exception_over_issue'
    const destination = continuation.length ? continuation[0].toNodeKey : target
    const resume = !rejected && continuation.every((item) => item.toNodeKey === destination) && owner(destination)
    branches.push({
      key: `branch-${step.key}`,
      title: owner(target) ? step.label : labels.get(target),
      hint: owner(target) ? labels.get(from) : step.label,
      rows: rows([step, ...continuation]),
      branch: {
        at: route.key,
        side: count ? 'below' : 'above',
        exception: rejected || ['reverses', 'reworks'].includes(ports.outcomeKind) || target === 'purchase_quality_correction',
        outcome: continuation.length === 1 ? continuation[0].label : step.label,
        ...(resume && { next: resume.key }),
      },
    })
  }
  return [...routes, ...branches]
}

// Keep layout out of the frozen scenario references used by trial receipts.
export function sceneResultSection(scene, section, action, composition) {
  if (scene.key === PRODUCTION_SCENE || section.check) return null
  const target = composition.get(action.nodeID).node.source.toNodeKey
  return scene.routes.find((route) => route !== section && route.sources.includes(target))
}

// 同一动作可在正常入库和补制入库等不同环节复用。没有唯一落点时只展示关系。
export function sceneActionTarget(scene, section, id, composition) {
  const local = section.rows.find((action) => action.id === id)
  if (local) return { section, row: local }
  const uses = composition.get(id).uses.filter((use) => use.scene === scene.key)
  if (uses.length) {
    if (uses.length !== 1) return null
    const target = scene.sections.find((item) => item.key === uses[0].stage)
    return { section: target, row: target.rows.find((action) => action.id === uses[0].at) }
  }
  // 分组内的原子动作只能定位到分组，不能把整个分组当成该动作。
  const groups = scene.sections.flatMap((item) => item.rows
    .filter((action) => composition.get(action.nodeID)?.node.splitInto?.includes(id))
    .map((row) => ({ section: item, row, grouped: true })))
  return groups.length === 1 ? groups[0] : null
}

export function planReviewActions(section) {
  if (section.key !== 'replan' || section.check) return null
  const [submit, review, approved, declined] = section.rows
  return { submit, review, approved, declined }
}

// These effects and grouped approval steps are documented by the production
// commands, outside the atomic connection check. Bind both endpoints explicitly.
const productionHandoffs = [
  ['stage:cutting_issue/plan', CUTTING_START_ID, '已分派'],
  [CUTTING_START_ID, 'stage:cutting_return/', '已外发'],
  [`action:${release}:release`, 'step:released_production_order:posts_fact:wip_batch', '自动触发'],
  [`action:${stockIn}:post`, 'step:production_completion:posts_fact:finished_goods_lot', '同时入账'],
  ['step:production_exception_decision:starts_process:production_exception_process',
    'step:production_exception_process:creates_task:production_exception_task', '提交审批'],
  ['step:production_exception_process:creates_task:production_exception_task',
    'step:production_exception_task:creates_task:production_exception_execution_task', '批准'],
  ['step:production_exception_task:creates_task:production_exception_execution_task',
    'step:production_exception_execution_task:calls_domain_command:production_exception_execution', '接收任务'],
]

// Short captions describe the receiving action only after the connection matches.
const handoffCaptions = new Map([
  [`action:${release}:release`, '草稿'],
  [`action:${stockIn}:post`, '草稿'],
  [`action:${contract}:create`, '已确认'],
  [`action:${pack}:complete`, '加工中'],
  ['step:production_material_issue:posts_fact:issued_material', '草稿'],
  ['step:purchase_receipt:creates_fact_draft:purchase_quality', '自动建单'],
  ['step:purchase_quality:posts_fact:purchase_accepted', '待检'],
  ['step:returned_material_stock:reverses:production_material_return', '退仓有误'],
  ['step:verified_production_rework:reworks:wip_batch', '实物相符'],
])

function productionConnection(from, to, composition) {
  if (from.stageKey && from.stageKey === to.stageKey) {
    const stage = WorkflowTaskDiscoveryCatalog.fulfillment_flow.find((item) => item.stage === from.stageKey)
    const route = stage.subflow?.edges.find((item) => item.from === from.substepKey && item.to === to.substepKey)
    if (route) return { label: route.label || '接续', kind: 'submit' }
  }
  const effect = productionHandoffs.find(([source, target]) => source === from.id && target === to.id)
  if (effect) return { label: effect[2], kind: 'submit' }
  const edge = composition.get(from.nodeID)?.outgoing.find((item) => item.to === to.nodeID && item.matched)
  if (!edge) return null
  const correction = to.stepKey === 'returned_material_stock:reverses:production_material_return'
  return {
    label: handoffCaptions.get(to.id) || edge.branch || edge.label,
    kind: correction || edge.branch ? 'branch' : 'submit',
  }
}

export function sceneLaneConnections(group, composition) {
  const { visible, plan } = group
  if (plan) {
    return [
      { from: plan.submit, to: plan.review, label: '提交审批', kind: 'submit' },
      { from: plan.submit, to: plan.declined, label: '申请人撤回', kind: 'branch' },
      { from: plan.review, to: plan.declined, label: '驳回', kind: 'branch' },
      { from: plan.review, to: plan.approved, label: '批准', kind: 'resume' },
    ]
  }
  const links = []
  for (const from of visible) {
    for (const to of visible) {
      if (from === to) continue
      const connection = productionConnection(from, to, composition)
      if (connection) links.push({ from, to, ...connection })
    }
  }
  return links
}

export function sceneRoleLanes(section, row) {
  const plan = planReviewActions(section)
  if (plan) {
    const { submit, review, approved, declined } = plan
    const reviewers = new Set([...submit.roles, ...review.roles])
    const lanes = [
      { roles: submit.roles, actions: [submit, declined] },
      { roles: review.roles, actions: [review] },
      { roles: approved.roles.filter((role) => !reviewers.has(role)), actions: [approved] },
    ]
    return { lanes, plan, visible: section.rows }
  }

  // Keep long groups near the selection. Co-responsible roles share the same action.
  const size = 4
  const start = Math.floor(section.rows.indexOf(row) / size) * size
  const visible = section.rows.slice(start, start + size)
  const lanes = Array.from(Map.groupBy(visible, (action) => action.roles.join('、')).values(), (actions) => ({
    roles: actions[0].roles,
    actions,
  }))
  return { lanes, visible, previous: section.rows[start - 1], next: section.rows[start + size] }
}

// 场景顺序只用于阅读。仅凭登记的环节和动作定位岗位流程，不从卡片位置或文字推断交接。
const atomicHandoffs = new Map([
  [`action:${release}:create`, { stageKey: 'cutting_issue', substepKey: 'create' }],
  [`action:${release}:release`, { stageKey: 'cutting_issue', substepKey: 'release' }],
])

export function sceneHandoff(row, stages) {
  const { stageKey, substepKey } = atomicHandoffs.get(row.id) ?? row
  if (stageKey && substepKey) {
    const stage = stages.get(stageKey)?.stage
    return stage?.subflow?.nodes.some((node) => node.key === substepKey)
      ? { stage, key: substepKey } : null
  }
  // 链路步骤可以包含多个原子动作。未单独登记的原子动作不能继承整个步骤的去向。
  if (!row.stepKey || row.id.startsWith('action:')) return null
  const matches = []
  for (const { stage, actions } of stages.values()) {
    if (!stage.subflow) continue
    for (const action of actions) {
      if (!action.substepKey || action.chainKey !== row.chainKey || action.step?.key !== row.stepKey) continue
      matches.push({ stage, key: action.substepKey })
    }
  }
  return matches.length === 1 ? matches[0] : null
}

export function fulfillmentTarget(stage, substep, action) {
  const url = new URLSearchParams({ workspace: 'atlas', flow_stage: stage })
  if (substep) url.set('flow_substep', substep)
  if (substep && action) url.set('flow_action', action)
  return `${DEV_FLOW_EXPLORER_ROUTE}?${url}`
}

export function buildBusinessScenes(catalog, library) {
  const chains = new Map(catalog.businessChains.map((chain) => [chain.key, chain]))
  const stages = new Map(buildFulfillmentRelations(catalog).map((item) => [item.stage.stage, item]))
  function node(id, label) {
    const item = library.byId.get(id)
    if (!item) throw new Error(`Missing scene node ${id}`)
    const chain = chains.get(item.chainKey)
    const key = (item.parentId || id).slice('step:'.length)
    const step = chain.steps.find((row) => row.key === key)
    if (!step) throw new Error(`Missing scene step ${key}`)
    const object = (name) => chain.nodes.find((n) => n.key === name).label
    const automatic = step.responsibility.mode !== 'human' || item.type === 'system'
    const roles = automatic ? ['系统'] : item.roleLabels
    return {
      id,
      nodeID: id,
      target: step.toNodeKey,
      label: label || item.label,
      roles: roles.length ? roles : ['按权限办理'],
      input: item.atomicEvidence?.inputStates?.join('、') || object(step.fromNodeKey),
      result: item.atomicEvidence?.results?.join('、') || object(step.toNodeKey),
      condition:
        item.atomicEvidence?.condition ||
        step.condition ||
        item.definition ||
        step.stateTransitionRefs
          .map((ref) => ref.guard)
          .filter(Boolean)
          .join(' '),
      chainKey: chain.key,
      stepKey: step.key,
      source: chain.label,
      action: item.label,
      sourceRefs: item.sourceRefs,
      required: step.ports.outcomeKind === 'requires',
    }
  }
  function stage(stageKey, substepKey, label) {
    const { stage, actions } = stages.get(stageKey)
    const entry = substepKey ? stage.subflow.nodes.find((row) => row.key === substepKey) : stage
    const matching = actions.filter((a) => a.substepKey === (substepKey || ''))
    const action = entry.label
    const approved = matching.find((a) => a.step)
    const command = matching.find((a) => a.command)
    return {
      id: `stage:${stageKey}/${substepKey || ''}`,
      stageKey,
      substepKey,
      label: label || action,
      href: fulfillmentTarget(stageKey, substepKey),
      action: command && label ? label : action,
      source: '订单履约',
      chainKey: stage.business_chain,
      stepKey: approved?.step.key,
      roles: (command?.roleKeys || entry.role_keys || stage.role_keys).map((key) =>
        businessChainRoleLabel(catalog, key)
      ),
      input: command?.input || entry.input || stage.label,
      result: command?.result || entry.result || stage.result,
      condition: command?.condition || stage.exception,
      exception: !command,
      sourceRefs: unique(matching.flatMap((row) => row.sourceRefs)),
    }
  }
  const flows = new Map()
  const scenes = [...chains.values()].map((chain) => {
    const stagesForChain = chain.key === PRODUCTION_SCENE
      ? productionSections(node, stage, catalog)
      : chainSections(chain, node)
    const sections = stagesForChain.map((section) => describeSection(chain, section))
    const handoffs = new Map()
    for (const item of sections) {
      for (const row of item.rows) {
        const match = sceneHandoff(row, stages)
        if (!match) continue
        const { stage, key } = match
        if (!flows.has(stage)) flows.set(stage, buildFulfillmentSubflow(stage))
        handoffs.set(row, { stage: stage.stage, label: stage.label, flow: flows.get(stage), key })
      }
    }
    const outcomes = {
      rejected_without_side_effect: '拒绝办理，原状态、库存和账务不变',
      registered_interruption_then_recovery: '确认已登记的阻塞，再核对恢复结果',
      correction_applied_with_audit: '按来源纠正，保留原记录和审计',
      same_intent_replays_original_result: '返回原办理结果，不重复写入',
      succeeds_and_reads_back: '办理后回查正式结果',
    }
    const checks = chain.acceptanceScenarios.map((scenario) => ({
      key: scenario.key.slice(chain.key.length + 1),
      title: scenario.label,
      hint: '校验情形',
      check: true,
      rows: scenario.stepKeys.map((key) => {
        const item = node(`step:${key}`)
        return {
          ...item,
          result: outcomes[scenario.expectedOutcome],
          condition: `核对情形 · ${scenario.label}。${item.condition}`,
          required: false,
        }
      }),
    }))
    return {
      key: chain.key,
      label: chain.label,
      summary: chain.summary,
      handoffs,
      sections,
      checks,
      routes: sections.filter((row) => !row.branch),
      branches: sections.filter((row) => row.branch),
      roles: unique(sections.flatMap((section) => section.rows.flatMap((item) => item.roles))),
    }
  })

  const exception = scenes.find((scene) => scene.key === 'production_exception')
  const production = scenes.find((scene) => scene.key === PRODUCTION_SCENE)
  if (exception) {
    const exits = exception.sections.filter((section) => section.outcome).map(({ key, outcome }) => ({
      ...outcome, scene: exception.key, stage: key,
    }))
    exception.disposition = { dispatch, exits }
    if (production) production.sections.find((section) => section.key === 'exception').disposition = exception.disposition
  }
  return scenes
}

export function resolveBusinessScene(scenes, params) {
  const scene = scenes.find((row) => row.key === (params.get('scene') ?? PRODUCTION_SCENE))
  const section = scene?.sections.find((row) => row.key === (params.get('stage') ?? scene.sections[0].key))
  const row = section?.rows.find((item) => item.id === (params.get('at') ?? section.rows[0]?.id))
  const display = params.get('display') ?? 'route'
  if (!scene || !section || !row || (display !== 'route' && !SCENE_PANELS.some((panel) => panel.value === display))) return null
  return { scene, section, row, display, plan: params.get('plan'), run: params.get('run') }
}

import { DEV_FLOW_DEFAULT_SCENE as PRODUCTION_SCENE, DEV_STATUS_FLOWS_ROUTE } from './devRoutes.mjs'
import { buildFulfillmentSubflow } from './devFulfillmentSubflow.mjs'
import { buildFulfillmentRelations, CUTTING_START } from './devFulfillmentRelations.mjs'
import { businessChainRoleLabel } from './devBusinessChainNodeCatalog.mjs'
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
    section('release', '下达生产', '同次生成根批与排程任务', [
      part(release, 'create'),
      part(release, 'release'),
      step('released_production_order:posts_fact:wip_batch', '发布时自动生成首工序根批'),
    ]),
    section('prepare', '核对齐套', '按需查询可领量和缺口', [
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
    section('receive', '质检与入库', '质量放行后才能收仓', [...quality(), ...incoming()]),
    section('pack', '查货包装', '按收仓批次移交', [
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
      { at: 'prepare', side: 'below', next: 'prepare', outcome: '入库后再查料' }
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
      { at: 'hand', side: 'below', outcome: '退回原仓原批，与成品收仓分别办理' }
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
        step('production_exception_execution:reworks:affected_wip', '批准返工后接续新批'),
      ],
      { at: 'receive', side: 'above', exception: true, next: 'hand', outcome: '本厂手工返工后重新检验' }
    ),
  ]
}

// Keep layout out of the frozen scenario references used by trial receipts.
export function sceneResultSection(scene, section, action, composition) {
  if (scene.key === PRODUCTION_SCENE || section.check) return null
  const target = composition.get(action.nodeID).node.source.toNodeKey
  return scene.routes.find((route) => route.key === objectSectionKey(target) && route !== section)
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

export function fulfillmentTarget(stage, substep) {
  const url = new URLSearchParams({ view: 'chain', flow_stage: stage })
  if (substep) url.set('flow_substep', substep)
  return `${DEV_STATUS_FLOWS_ROUTE}?${url}`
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
  return [...chains.values()].map((chain) => {
    const bySource = new Map()
    if (chain.key !== PRODUCTION_SCENE) {
      for (const step of chain.steps) {
        const from = step.fromNodeKey
        if (!bySource.has(from))
          { bySource.set(from, {
            key: objectSectionKey(from),
            title: chain.nodes.find((n) => n.key === from).label,
            rows: [],
          }) }
        bySource.get(from).rows.push(node(`step:${step.key}`))
      }
    }
    const sections =
      chain.key === PRODUCTION_SCENE
        ? productionSections(node, stage, catalog)
        : [...bySource.values()].map((item) => ({ ...item, hint: `${item.rows.length} 个动作` }))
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
}

export function resolveBusinessScene(scenes, params) {
  const scene = scenes.find((row) => row.key === (params.get('scene') ?? PRODUCTION_SCENE))
  const section = scene?.sections.find((row) => row.key === (params.get('stage') ?? scene.sections[0].key))
  const row = section?.rows.find((item) => item.id === (params.get('at') ?? section.rows[0]?.id))
  const display = params.get('display') ?? 'route'
  if (!scene || !section || !row || (display !== 'route' && !SCENE_PANELS.some((panel) => panel.value === display))) return null
  return { scene, section, row, display, plan: params.get('plan'), run: params.get('run') }
}

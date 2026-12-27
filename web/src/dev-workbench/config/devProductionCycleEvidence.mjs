import { CUTTING_START_ID } from './devBusinessScenes.mjs'
import { cycleEvidence } from './devFlowProposal.mjs'

// Report row numbers identify the exercise. They are not proof of an ERP write.
// Select the registered action using the observed method, batch action and inspection gate.
const methods = {
  confirm_production_rework_handover: 'step:production_rework:calls_domain_command:verified_production_rework',
  create_production_order: 'action:effective_bom:creates_source:production_order:create',
  release_production_order: 'action:effective_bom:creates_source:production_order:release',
  update_purchase_order_delivery: 'stage:purchasing/follow',
  create_purchase_receipt_from_purchase_order: 'step:purchase_order:creates_fact_draft:purchase_receipt',
  post_purchase_receipt: 'step:purchase_accepted:posts_fact:purchase_lot',
  create_production_material_issue_from_order:
    'step:production_preparation:creates_fact_draft:production_material_issue',
  create_production_material_return: 'step:wip_batch:creates_fact_draft:production_material_return',
  create_production_completion_from_order: 'action:wip_batch:posts_fact:production_completion:create',
  create_production_rework_from_completion: 'step:finished_goods_lot:creates_fact_draft:production_rework',
  post_outsourcing_fact: 'action:outsourcing_order:posts_fact:outsourcing_issue:post',
  create_outsourcing_material_issue_from_order: 'action:outsourcing_order:posts_fact:outsourcing_issue:create',
  submit_production_exception: 'step:production_exception_decision:starts_process:production_exception_process',
  execute_production_exception_process:
    'step:production_exception_execution_task:calls_domain_command:production_exception_execution',
  adjust_production_order_plan: 'step:production_preparation:creates_source:production_plan_adjustment',
}
const recheck = 'step:released_production_order:derives:production_preparation'
const adjustedCheck = 'step:production_plan_adjustment:returns:production_preparation'
const receipt = 'action:wip_batch:posts_fact:production_completion:post'
const rework = 'step:verified_production_rework:reworks:wip_batch'
const postings = {
  8: 'step:production_material_issue:posts_fact:issued_material',
  15: 'step:production_material_return:posts_fact:returned_material_stock',
  16: receipt,
  19: rework,
  21: receipt,
}
const quality = {
  CUT_PIECE: 'stage:cutting_quality/inspect',
  SHELL: 'stage:shell_quality/inspect',
  FINISHED_GOODS: 'step:wip_batch:requires:finished_quality',
  SAMPLING: 'stage:finished_quality/sampling',
}
const pack = {
  TRANSFER_TO_NEXT_OPERATION: 'step:finished_goods_lot:requires:packaging_execution',
  CONFIRM_PACKAGING_MATERIAL: 'step:released_production_order:requires:packaging_confirmation',
  ASSIGN_EXECUTION: 'stage:packaging/pack',
  START_OPERATION: 'action:packaging_confirmation:posts_fact:packaging_execution:start',
  COMPLETE_OPERATION: 'action:packaging_confirmation:posts_fact:packaging_execution:complete',
}
function wipRef(row, action) {
  if (row === 23) return pack[action]
  if (action === 'TRANSFER_TO_NEXT_OPERATION')
    { return row === 9 ? 'stage:cutting_quality/continue' : 'stage:shell_quality/continue' }
  if (row === 9)
    { return {
      ASSIGN_EXECUTION: 'stage:cutting_issue/plan',
      START_OPERATION: CUTTING_START_ID,
      RECEIVE_OUTSOURCING_RETURN: 'stage:cutting_return/',
    }[action] }
  const stage = row === 10 ? 'sewing_execute' : 'handwork_execute'
  if (action === 'ASSIGN_EXECUTION') return `stage:${stage}/route`
  if (['START_OPERATION', 'COMPLETE_OPERATION'].includes(action)) return `stage:${stage}/internal`
  return null
}

function resolveBinding(step) {
  const row = step.rows[0]
  const has = (method) => step.operations.some((item) => item.method === method && item.code === 0)
  if (step.blocked) return { status: '页面拦截', id: 'stage:cutting_return/' }
  if (step.operations.some((item) => item.code !== 0))
    { return row === 12 && step.operations.some((call) => call.method === 'adjust_production_order_plan' && call.code !== 0)
      ? { status: '拒绝在制改量', id: methods.adjust_production_order_plan } : { status: '请求未通过' } }
  if (has('adjust_production_order_plan') && step.reviewAction === 'submit' && step.role === 'pmc') {
    return { id: 'step:released_production_order:creates_source:production_plan_request', status: '原计划有效，待审批' }
  }
  if (has('adjust_production_order_plan') && step.reviewAction === 'approve' && step.role === 'production') {
    return { id: 'step:production_plan_request:calls_domain_command:production_plan_adjustment', status: '已批准，按新版本核对' }
  }
  if (has('get_production_order_preparation') && step.scope !== 'NONE' && Number.isFinite(step.gap) &&
    step.reviewAction === 'recheck' && step.role === 'warehouse') {
    return { id: adjustedCheck, status: '按批准版本复查缺口' }
  }
  if (has('confirm_production_rework_handover') && step.handoverBy && step.role === 'warehouse') {
    return { id: methods.confirm_production_rework_handover, status: '实点相符，库存未扣' }
  }
  if (has('reject_quality_inspection')) return { status: '不合格，转处置' }
  if (has('complete_task_action')) {
    if (row !== 22) return { status: '确认任务，库存不变' }
    return {
      id:
        step.role === 'boss'
          ? 'step:production_exception_process:creates_task:production_exception_task'
          : 'step:production_exception_task:creates_task:production_exception_execution_task',
      status: '完成任务，尚未执行',
    }
  }
  if (has('execute_production_wip_action')) return { id: wipRef(row, step.action) }
  if (has('pass_quality_inspection')) {
    return { id: row === 6 ? 'step:purchase_quality:posts_fact:purchase_accepted' : quality[step.gate] }
  }
  if (has('post_production_fact')) return { id: postings[row], status: '正式过账' }
  const method = Object.keys(methods).find(has)
  if (method) return { id: methods[method], status: step.draftID ? '过账前核对' : undefined }
  if (has('get_production_order_preparation'))
    { return {
      id: row === 7 ? adjustedCheck : recheck,
      status: step.scope === 'NONE' ? '无库存读权' : !Number.isFinite(step.gap) ? '待核对' : step.gap ? `缺 ${step.gap} 条` : '已齐套',
    } }
  if (step.draftID) return { status: '核对草稿，尚未过账' }
  if (step.lots) return { status: '两批结存与流水核对' }
  return {}
}

// Earlier receipts have no material-level review. Never reconstruct an
// issued quantity from the gap: issuable stock may exceed remaining demand.
export function shortageDetail(steps, step) {
  if (!Number.isFinite(step.need) || !Number.isFinite(step.available)) return step.label
  const approved = steps.find((s) => s.reviewAction === 'approve' && s.orderID === step.orderID &&
    s.version === step.version && s.reviewVersion && s.sequence < step.sequence)
  const review = approved && steps.find((s) => s.reviewAction === 'submit' && s.orderID === step.orderID &&
    s.reviewVersion === approved.reviewVersion && s.sequence < approved.sequence)
  return [
    `需 ${step.need}`,
    review?.issued != null && `申请时已领 ${review.issued}`,
    `可领 ${step.available}`,
  ].filter(Boolean).join(' · ')
}

// Keep each measured shortage and each successful finished-goods posting, including repeated balances.
export function cycleQuantitySteps(steps) {
  const shortages = []
  const balances = []
  for (const step of steps) {
    const { id } = resolveBinding(step)
    if (step.scope !== 'NONE' && Number.isFinite(step.gap) && (id === recheck || id === adjustedCheck)) {
      shortages.push(step)
    }
    if ((id === receipt || id === rework) && Number.isFinite(step.fg)) {
      balances.push(step)
    }
  }
  return { shortages, balances }
}

export function bindCycleStep(group, step) {
  const { id, status } = resolveBinding(step)
  const row = group?.rows.find((entry) => entry.id === id)
  return { row, status: id && !row ? '地图未关联' : status || (!row ? '待核对' : '') }
}

// The exercise uses rows 3/4 for both the initial read and the read after replenishment.
// Only a successful receipt for this production order starts the second occurrence.
export function bindCycleOccurrences(groups, steps) {
  const posted = new Set()
  return steps.map((step) => {
    const { id } = resolveBinding(step)
    const matches = groups.filter((group) => cycleEvidence([step], group.key).length)
    const linked = id === recheck && posted.has(step.orderID)
      ? groups.find((group) => group.key === 'short')
      : matches.length === 1 ? matches[0] : undefined
    const binding = bindCycleStep(linked, step)
    if (step.orderID && linked?.key === 'short' && binding.row?.id === methods.post_purchase_receipt) {
      posted.add(step.orderID)
    }
    // One screenshot may cover both a draft and a posting. Keep the checkpoint
    // once, but retain each distinct action supported by its own successful request.
    const actions = new Map()
    if (binding.row && !step.blocked && step.operations.every((call) => call.code === 0)) {
      for (const call of step.operations) {
        const action = bindCycleStep(linked, { ...step, operations: [call] })
        if (action.row) actions.set(action.row, action.status)
      }
    }
    if (binding.row) actions.set(binding.row, binding.status)
    return { step, linked, actions, ...binding }
  })
}

// A condition points to observations, not to a new transaction. A rejected change
// cannot serve as proof of a recalculation or a successful approval.
export function compareDrawing(item, observed) {
  const select = (predicate) => observed.filter(({ step }) => predicate(step))
  const verdict = (label, entries) => ({ label: entries.length ? label : '未取得对应证据', entries })
  if (item.invalid) return { label: '原图连接待核对', entries: [] }
  if (item.inProgress && item.section !== 'replan') {
    return verdict('直接改量被拒绝，剩余需求重算待定', select((s) => s.rows.includes(12)))
  }
  if (item.target) {
    const entries = observed.filter(({ linked, row, step, actions }) =>
      linked?.key === item.section && !!step.orderID && !step.blocked &&
      step.operations.length > 0 && step.operations.every((call) => call.code === 0) &&
      (!item.ref || item.ref === row?.id || (actions && [...actions.keys()].some((action) => action.id === item.ref))))
    // A readiness query can return shortage, no visibility, or sufficient stock.
    // Only a visible result can support either outcome of the decision.
    if (item.kind === 'condition') {
      const { shortages } = cycleQuantitySteps(observed.map((entry) => entry.step))
      const visible = new Set(shortages)
      if (item.section === 'short' && !item.ref) {
        return verdict('仓库核对仍有缺口', select((step) => visible.has(step) && step.gap > 0))
      }
      if (item.ref === recheck) {
        return verdict('可见库存足够本次领用', entries.filter(({ step }) => visible.has(step) && step.gap === 0))
      }
      if (item.ref === methods.post_purchase_receipt) {
        const post = entries.at(-1)
        const result = post && observed.find(({ step }) => visible.has(step) && step.orderID === post.step.orderID && step.sequence > post.step.sequence)
        return verdict('补料入库后复查缺口为零', result?.step.gap === 0 ? [post, result] : [])
      }
      if (item.section === 'rework' && item.ref === quality.FINISHED_GOODS) {
        const batch = entries.at(-1)?.step.batchID
        const gates = [quality.FINISHED_GOODS, quality.SAMPLING]
        const passed = observed.filter(({ linked, row, step }) => linked?.key === item.section &&
          batch && step.batchID === batch && gates.includes(row?.id) && row.id === quality[step.gate] &&
          step.operations.some((call) => call.method === 'pass_quality_inspection' && call.code === 0))
        return verdict('同一补制批通过成品检验和抽检', gates.every((gate) => passed.some((e) => e.row.id === gate)) ? passed : [])
      }
    }
    if (item.ref === methods.adjust_production_order_plan) return verdict('只验证未开工改量，未换料', entries)
    if (item.ref === rework) {
      const checks = select((s) => s.handoverBy && s.role === 'warehouse' &&
        s.operations.some((call) => call.method === 'confirm_production_rework_handover' && call.code === 0) &&
        entries.some((e) => e.step.reworkID === s.reworkID && e.step.sequence > s.sequence))
      return checks.length ? verdict('仓库实点后生产扣回一次', [...checks, ...entries])
        : verdict('生产确认扣回，仓库实物交接未单独留证', entries)
    }
    if (item.section === 'replan') return verdict(item.action?.label || '按未投入余量复核', entries)
    if (item.section === 'rework' && !item.ref) {
      return verdict('含失败后新批补制', entries.filter(({ step }) => step.rows.includes(20)))
    }
    return verdict(item.ref ? '对应动作' : '环节实测', entries)
  }
  if (!['data', 'condition'].includes(item.kind)) return { label: '未匹配，需核实业务', entries: [] }
  const words = item.quote
  const { shortages } = cycleQuantitySteps(observed.map(({ step }) => step))
  if (/缺料|不够领/u.test(words)) return verdict('库存可见时有缺口', select((s) => shortages.includes(s) && s.gap > 0))
  if (/补到|够领|可领/u.test(words)) return verdict('补料后缺口为零', select((s) => shortages.includes(s) && s.gap === 0))
  if (/改量|换料/u.test(words)) return verdict('开工前改量，未换料', select((s) => s.rows.includes(7)))
  if (/余料|剩下|退料/u.test(words)) return verdict('按定长条退料', select((s) => s.rows.includes(15)))
  if (/复检/u.test(words)) return verdict('补制批实际复检', select((s) => s.rows.includes(20) && s.gate))
  if (/返工/u.test(words)) return verdict('按原收仓单发起', select((s) => s.rows.includes(18) && s.sourceReceiptID))
  return { label: '条件待核对', entries: [] }
}

// The exercise revisits the same actions in different sections. Resolve both keys
// so an original receipt cannot stand in for the replacement batch.
export function productionCycleExamples(scene) {
  // The case describes expected balances. Only the isolated run can supply observations.
  const stock = (balance, entries, text) => ({ balance, entries, expected: text(balance) })
  return [
    ['release', methods.release_production_order, '发布 100 只毛绒熊的生产单。'],
    ['prepare', recheck, 'PMC 看不到库存，交仓库核对。辅布需 110 条，可领 80 条，缺 30 条。'],
    ['change', methods.adjust_production_order_plan, '开工前改为 90 只，复查需 99 条，缺 19 条。'],
    ['make', postings[8], '先领 80 条。已投入的数量不能直接改写。'],
    ['replan', adjustedCheck, 'PMC 申请、生产经理批准恢复到 100 只。仓库按新版本复查，还缺 30 条。'],
    ['short', methods.post_purchase_receipt, '采购跟进交期，仓库实点，来料检验通过后入库 30 条。'],
    ['short', recheck, '回到原生产单复查，缺口为 0 条。再领 30 条。'],
    ['hand', 'stage:handwork_execute/internal', '主布委外，裁片验收后车缝、检验和手工完工。'],
    ['return', postings[15], '余下 10 条辅布退回原仓原批，单独记账。'],
    ['receive', receipt, stock(100, 1, (n) => `原批通过成品检验和抽检后，收仓 ${n} 只。`)],
    ['rework', methods.create_production_rework_from_completion, stock(100, 1, (n) => `按原收仓单登记 3 只返工，结存仍为 ${n} 只。`)],
    ['rework', methods.confirm_production_rework_handover, stock(100, 1, (n) => `仓库核对原仓、原批和实物，结存仍为 ${n} 只。`)],
    ['rework', rework, stock(97, 2, (n) => `生产确认后扣回一次，结存 ${n} 只。`)],
    ['exception', methods.execute_production_exception_process, stock(97, 2, (n) => `补制批复检失败。业务提案、老板审批后另批补制，不再扣回，结存仍为 ${n} 只。`)],
    ['rework', receipt, stock(100, 3, (n) => `新批复检合格，补收入库 3 只，结存恢复到 ${n} 只。`)],
    ['pack', pack.COMPLETE_OPERATION, '原批 97 只、补制批 3 只分别包装待发。到此为止，未出货。'],
  ].map(([key, id, example]) => {
    const section = scene.sections.find((item) => item.key === key)
    const row = section?.rows.find((item) => item.id === id)
    if (!row) throw new Error(`整单案例未找到登记动作 ${key} / ${id}`)
    return { section, row, ...(typeof example === 'string' ? { expected: example } : example) }
  })
}

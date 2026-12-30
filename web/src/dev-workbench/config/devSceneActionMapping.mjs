import { SourceActionReadPermissions } from '../../common/consts/sourceActionPermissions.generated.mjs'
import { PermissionCode, PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import { commandRequest, processStart, purchaseRequest, WIP_ACTION_RPC } from './devBusinessCommandBindings.mjs'
import { RpcInspection } from './rpcInspection.generated.mjs?model-calls'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { BUSINESS_RULES } from './devBusinessRules.mjs'
import { businessNodeRuleIds } from './devBusinessComposition.mjs'
import { buildFulfillmentRelations, fulfillmentStageRuleIds } from './devFulfillmentRelations.mjs'

const unique = (values) => [...new Set(values.filter(Boolean))]
const methods = new Set(Object.entries(RpcMethod).flatMap(([domain, group]) =>
  Object.values(group).map((method) => `${domain}.${method}`)))

// 分类由动作的办理责任与输出决定。同一命令在发布步骤是入口，在根批步骤只解释联动来源。
function executionKind(entry) {
  if (!entry) return '履约办理'
  const { node } = entry
  const [step] = node.steps
  if (node.type === 'result') return '结果读回'
  if (node.type === 'rule' || (node.type === 'system' && step.ports.outcomeKind === 'requires')) return '条件核对'
  if (step.ports.outcomeKind === 'creates_task') return '流程派发'
  if (node.type === 'system') return '系统联动'
  if (step.processNodeRefs.length) return '流程办理'
  if (step.factBoundary === 'read_only') return '只读查询'
  return '直接办理'
}

function resolveRequests(entry, members, related, kind, issues) {
  const requests = []
  const add = (binding, source) => {
    if (binding) requests.push({ ...binding, source })
  }
  if (!entry) {
    for (const item of related) {
      if (item.command) add(commandRequest(item.command), item.command)
      if (item.step) continue
      for (const { transition } of item.transitions) {
        // 在制批次质量回写是质检的业务效果，不能反推质检通过。
        if (transition.action === 'updateProductionWIPBatchQualityStatus' ||
          transition.action === 'updateProductionWIPBatchQualityStatus / reverse_production_exception') continue
        const request = commandRequest(transition.action)
        if (!request) issues.push(`工序转换缺少入口：${transition.action}`)
        add(request, transition.action)
      }
      if (item.command && !commandRequest(item.command)) issues.push(`工序命令缺少入口：${item.command}`)
    }
    return requests
  }
  const { node } = entry
  const [step] = node.steps
  const refs = step.processNodeRefs
  if (kind === '结果读回') {
    if (node.representedBy !== `node:${step.toNodeKey}`) issues.push('结果未指向登记的产出对象')
    return requests
  }
  if (kind === '条件核对' || kind === '系统联动') {
    if (!step.condition || !step.actionRefs.some(({ kind, key }) => kind === 'chain_relation' && key)) issues.push('缺少触发条件或来源动作')
    return requests
  }
  if (kind === '流程派发') {
    if (!refs.length || !refs.some((ref) => ref.ownerPoolKey)) issues.push('派发缺少流程责任节点')
    return requests
  }
  const starting = step.ports.outcomeKind === 'starts_process'
  const process = starting && processStart(refs[0]?.processKey)
  if (process && refs[0].processKey !== 'production_exception_approval') add(process, '启动流程')
  if (kind === '流程办理') {
    if (starting && !process && refs[0]?.processKey !== 'finance_payment_approval') issues.push('缺少流程启动入口')
    const explicit = refs.some(({ nodeKey }) => commandRequest(nodeKey))
    // 任务接收只提供前置凭据。显式执行节点单独绑定，不把任务完成列为过账。
    for (const ref of refs) add(commandRequest(ref.nodeKey), ref.nodeKey)
    for (const ref of step.stateTransitionRefs) {
      if (!(explicit && ref.actionKey === 'complete_task_action')) add(commandRequest(ref.actionKey), ref.actionKey)
    }
  }
  // 关联采购来源的命令及读取权限共用已登记的来源操作。拆分节点的 sourceActionKeys 是子命令。
  const sources = node.parentId ? [] : step.sourceActionKeys
  for (const source of sources) add(purchaseRequest(source), source)
  for (const { node: part, contract } of members) {
    if (part.type === 'result') {
      // 结算款随本次收付过账同步核销；只有已过账的首款抵扣走单独的核销请求。
      if (part.id === 'action:finance_payment:posts_fact:finance_allocation:settlement') {
        add(commandRequest('post_finance_payment'), part.label)
      }
      continue
    }
    if (part.processNode || part.type === 'system') continue
    const before = requests.length
    for (const command of contract.actions || []) add(commandRequest(command), command)
    if (requests.length === before && !sources.length && !refs.length) issues.push(`未关联办理入口：${part.label}`)
  }
  if (process && refs[0].processKey === 'production_exception_approval') add(process, '提交后启动审批')
  const automaticApproval = refs.length && refs.every((ref) => ref.nodeKey === 'approve_production_exception' &&
    ref.processKey === 'production_exception_approval' && ref.actionKey === 'OperationalFactUsecase.ApproveProductionExceptionForProcessCommand')
  if (!requests.length && !automaticApproval) issues.push('缺少公开入口或流程命令')
  return requests
}

// 归并引用后仍按来源步骤比对整套授权，不能只核对 RPC 名称。
function accessIdentity({ action, roles, anyOf, required, sourcePermissions, condition, additionalRead }) {
  return JSON.stringify([action, roles.toSorted(), anyOf.toSorted(), required.toSorted(),
    sourcePermissions.toSorted(), condition, additionalRead])
}

// 保留场景中每一次引用，避免改变历史方案冻结的结构摘要。
export function sceneActionMapping(scene, composition, catalog, inspection = RpcInspection) {
  const rows = scene.sections.flatMap((section) => section.rows)
  const stages = rows.some((row) => row.stageKey) ? buildFulfillmentRelations(catalog) : []
  const result = new Map()
  for (const row of rows) {
    const entry = row.nodeID && composition.get(row.nodeID)
    const related = row.nodeID ? [] : stages.find(({ stage }) => stage.stage === row.stageKey)
      ?.actions.filter((action) => action.substepKey === (row.substepKey || '')) || []
    if (row.transition) {
      const flow = catalog.flows.find((item) => item.key === row.transition.machineKey)
      const transition = flow.transitions.find((item) => item.key === row.transition.transitionKey)
      related.push({ transitions: [{ flow, transition }], permissionKeys: row.transition.permissionKeys })
    }
    // A fulfillment command may reference the next step for context (e.g. packing
    // assignment before start/complete). Do not assign that step's calls or receipts to it.
    const bindings = entry ? [entry] : related.some(({ command }) => command) ? [] : related.flatMap(({ step }) =>
      step ? [composition.get(`step:${step.key}`)] : [])
    // 保留原场景的父步骤和引用位置，子动作的命令与授权只从被引用的定义读取。
    const members = bindings.flatMap((item) => item.node.splitInto
      ? item.node.splitInto.map((id) => composition.get(id)) : [item]).map((member) => {
        const { node } = member
        if (!node.representedBy || node.type !== 'business_action') return member
        return { node, contract: composition.get(node.representedBy).contract }
      })
    const contracts = members.map(({ contract }) => contract)
    const kind = executionKind(entry)
    const issues = []
    const requests = resolveRequests(entry, members, related, kind, issues)
    const access = contracts.flatMap((contract) => contract.access || [])
    // 检查子动作是否漏掉本应匹配的父步骤授权，不能用另一条合法 RPC 代替。
    for (const member of members) {
      const { node, contract } = member
      if (!node.parentId || !node.id.startsWith('action:')) continue
      const parent = composition.get(node.parentId).node.steps[0]
      const expected = parent.actionAccess.filter(({ action }) =>
        node.steps[0].sourceActionKeys.some((command) => commandRequest(command)?.key === action))
      const actual = (contract.access || []).map(accessIdentity).sort()
      if (expected.length !== actual.length || expected.map(accessIdentity).sort().some((key, i) => key !== actual[i])) {
        issues.push(`子动作权限不匹配：${node.label}`)
      }
    }
    const rpc = unique(requests.map(({ key }) => key))
    for (const { action } of access) {
      if (!rpc.includes(action)) issues.push(`授权入口与办理动作不符：${action}`)
    }
    function inspectRequest(key, matched) {
      const [domain, method] = key.split('.')
      const inspected = inspection[domain]?.[method]
      const registered = methods.has(key) && Boolean(inspected)
      const calls = unique((inspected?.sequence?.calls || []).map(({ target }) => target))
      const targets = unique(matched.map(({ target }) => target))
      if (!registered) issues.push(`接口未登记：${key}`)
      else if (!targets.length || targets.some((target) => !calls.includes(target))) issues.push(`缺少预期调用：${key} → ${targets.join('、')}`)
      return {
        key,
        registered,
        calls,
        targets,
        sources: unique(matched.map(({ source }) => source)),
        sourceReads: SourceActionReadPermissions[key] || [],
      }
    }
    const interfaces = rpc.map((key) => inspectRequest(key, requests.filter((item) => item.key === key)))
    // 分派动作不调用任务完成接口，后续办理的单独入口仍须通过同一分发检查。
    const task = kind === '流程派发' && commandRequest('complete_task_action')
    if (task) inspectRequest(task.key, [task])
    else if (kind === '流程派发') issues.push('派发后的任务办理入口缺失')
    const commands = unique([
      ...contracts.flatMap((contract) => contract.actions || []),
      ...bindings.flatMap(({ node }) => node.type === 'rule' ? node.steps[0].actionRefs.map(({ key }) => key) : []),
      ...related.flatMap(({ command, transitions, step }) => step ? [] :
        [command, ...transitions.map(({ transition }) => transition.action)]),
    ]).filter((key) => !rpc.includes(key))
    const ruleIds = unique([
      ...bindings.flatMap(({ node }) => businessNodeRuleIds(node)),
      ...fulfillmentStageRuleIds(row),
      ...(row.transition?.verificationRuleIds || []),
    ])
    const rules = BUSINESS_RULES.filter(({ id }) => ruleIds.includes(id))
    const steps = bindings.map(({ node }) => ({
      chain: node.chainKey,
      key: node.parentId ? composition.get(node.parentId).node.steps[0].key : node.steps[0].key,
    }))
    const missingRules = ruleIds.filter((key) => !rules.some(({ id }) => id === key))
    if (!rules.length || missingRules.length || rules.some((rule) => !rule.tests.length)) issues.push('规则或具名用例缺失')
    const nodes = bindings.flatMap(({ node }) => node.steps[0].processNodeRefs)
    // 条件来源读权与流程后续岗位分列。通用状态机可列多种处理权限，不能全部交给当前工序。
    const permissions = unique([
      ...access.flatMap((item) => [...item.anyOf, ...item.required, ...item.sourcePermissions]),
      ...interfaces.flatMap(({ sourceReads }) => sourceReads.filter((rule) => !rule.condition).map((rule) => rule.permission)),
      ...requests.map((item) => item.permission),
      ...related.filter((item) => !item.step).flatMap((item) => {
        if (item.command || row.transition) return item.permissionKeys
        return item.transitions.flatMap(({ flow, transition }) => {
          if (flow.key !== 'fact.production_wip_batch') return transition.permission
          if (!commandRequest(transition.action)) return []
          return transition.permission.filter((key) => key !== PermissionCode.WAREHOUSE_PACKAGING_EXECUTE)
        })
      }),
      ...members.flatMap(({ node, contract }) => {
        if (contract.access?.length || node.type === 'result' || node.processNode || node.type === 'system') return []
        const [step] = node.steps
        if (!node.parentId) return step.responsibility.capabilityKeys || []
        return step.stateTransitionRefs.flatMap((ref) => catalog.flows.find((flow) => flow.key === ref.machineKey)
          .transitions.find((transition) => transition.key === ref.transitionKey).permission)
      }),
    ])
    const processPermissions = unique(nodes.flatMap((ref) => ref.capabilityKeys))
    const conditionalReads = unique([
      ...access.map((item) => item.additionalRead?.permission),
      // 在制操作共用一个接口。只有可选外发的分派才可能读取委外订单，包装仅限本厂。
      ...interfaces.flatMap(({ key, sourceReads }) => sourceReads
        .filter(({ condition }) => condition && (key !== WIP_ACTION_RPC ||
          related.some((action) => action.sourceCondition === condition)))
        .map((rule) => rule.permission)),
    ])
    for (const key of [...permissions, ...processPermissions, ...conditionalReads]) {
      if (!PermissionLabel[key]) issues.push(`未知权限：${key}`)
    }
    if (interfaces.length && !permissions.length && !processPermissions.length) issues.push('缺少办理权限依据')
    if (!interfaces.length && (kind === '履约办理' || kind === '直接办理' || kind === '只读查询')) issues.push('办理入口缺失')
    result.set(row, {
      kind,
      issues,
      permissions,
      processPermissions,
      conditionalReads,
      processNodes: nodes.map(({ processDefinitionKey, nodeKey, actionKey }) => ({ processDefinitionKey, nodeKey, actionKey })),
      taskAction: task?.key,
      steps,
      interfaces,
      commands,
      decisions: unique(contracts.flatMap(({ tables }) => tables.map(({ label }) => label))),
      rules: rules.map(({ id, label, tests }) => ({
        id, label, tests: tests.map(({ name, gate }) => ({ name, gate })),
      })),
      missingRules,
    })
  }
  return result
}

export function auditSceneMappings(scenes, composition, catalog, inspection = RpcInspection) {
  const rows = scenes.flatMap((scene) => {
    const mappings = sceneActionMapping(scene, composition, catalog, inspection)
    return scene.sections.flatMap((section) => section.rows.map((row) => ({
      scene: scene.key,
      stage: section.key,
      at: row.id,
      label: row.label,
      ...mappings.get(row),
    })))
  })
  const counts = {}
  for (const { kind } of rows) counts[kind] = (counts[kind] || 0) + 1
  const problems = rows.filter(({ issues }) => issues.length).map(({ scene, stage, at, issues }) => ({ scene, stage, at, issues }))
  return {
    scenes: scenes.length,
    occurrences: rows.length,
    withInterface: rows.filter(({ interfaces }) => interfaces.length).length,
    counts,
    problems,
    rows,
  }
}

// An audit step can cover several subcommands or be referenced more than once.
// Keep its scope visible instead of counting each occurrence as a separate pass.
export function auditMappingRows(audit, mappings, checked) {
  const scope = audit.freshness === 'historical' ? '历史步骤' : '步骤记录（版本待核）'
  const evidence = new Map()
  for (const [row, { steps }] of mappings) {
    const notes = steps.flatMap(({ chain, key }) => {
      const result = audit.report.chains.find((item) => item.key === chain)?.steps.find((step) => step.key === key)
      if (!result) return []
      const hasProof = checked[chain]?.includes(key)
      const status = result.status === 'passed' && !hasProof ? '缺少原证' : result.statusLabel
      return [{ label: `${scope} · ${status}`, detail: hasProof ? result.observed : '', hasProof: Boolean(hasProof) }]
    })
    if (notes.length) evidence.set(row, notes)
  }
  return evidence
}

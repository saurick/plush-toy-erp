import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { buildRuntimeProcessSelection, DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { modelLibrary as library } from './devModelLibrary.mjs'
import { scenes, composition } from './devModelIndex.mjs'
import {
  businessNodeRuleIds,
  modelDirectoryCounts,
  classifyBusinessNodeRole,
  inspectConnection,
  checkBusinessPath,
  connectionGaps,
} from './devBusinessComposition.mjs'
import { registeredModelReference } from './devBusinessModeling.mjs'
import { CHAIN_DESIGN_TYPES } from './devBusinessChainDesign.mjs'
import { firstReceiptAction } from './devModelWorkspace.mjs'
import { BUSINESS_RULE_STATUS, businessTestKey } from './devBusinessRules.mjs'
import { PURCHASE_INBOUND_CHECKS } from './devPurchaseInboundChecks.mjs'
import { buildTestingScenarioCoverage } from './devTestingOverview.mjs'
import { customerChainReview } from './devCustomerChainReview.mjs'

export const reviewModes = [
  ['baseline', '正常基线'],
  ['reject', '拒收误接仓库'],
  ['missingBranch', '缺少拒收支路'],
  ['readonly', '仓库只读'],
  ['qms', '外部 QMS'],
].map(([value, label]) => ({ value, label }))
export const reviewScopes = [
  ['node', '单节点'],
  ['edge', '两节点连接'],
  ['path', '局部组合'],
  ['scene', '完整场景'],
  ['config', '配置变体'],
  ['external', '外部集成'],
].map(([value, label]) => ({ value, label }))
const actions = [...composition.values()].filter(
  ({ contract }) => contract.nodeRole === 'action'
)
const actionNodes = (match) => actions.filter(match).map(({ node }) => node.id)
const named = new Map(actions.map(({ node }) => [node.id, businessNodeRuleIds(node)]))
const inbound = firstReceiptAction
const rejectStep = 'step:rejected_purchase_quality:creates_fact_draft:purchase_disposition'
const inspection = 'step:wip_batch:requires:finished_quality'
const permission = PermissionCode.WAREHOUSE_INBOUND_CONFIRM
const warehouse = actionNodes(
  ({ contract }) =>
    contract.permissions.includes(permission) ||
    contract.access.some((a) => [...a.anyOf, ...a.required].includes(permission))
)
const fixedChains = ['purchase_quality_disposition', 'purchase_posting_corrections'].map((key) => {
  const chain = customerChainReview(catalog, key)
  return {
    key,
    label: chain.label,
    category: 'fixed',
    path: key,
    description: chain.summary,
    guard: chain.cases[0].conditions.join(' · '),
    // 影响范围覆盖整条固定链，也包括生成处置草稿的入口。专题案例只列出可选的后续办理方式。
    nodes: actionNodes(({ node }) => node.chainKey === key),
    status: '固定启用',
    source: '领域规则',
  }
})
const rejectNodes = fixedChains[0].nodes

// 每个入口读取同一组登记身份，统计包含引用。命中率独立核对每一个检查点的归属。
export function inventoryCheck(data = catalog, model = library) {
  const points = data.businessChains.flatMap((chain) =>
    chain.acceptanceScenarios.flatMap((scene) =>
      scene.stepKeys.map((step, position) => ({
        chain: chain.key,
        id: `step:${step}`,
        scenario: scene.label,
        key: JSON.stringify([chain.key, scene.kind, position, step]),
      }))
    )
  )
  const missing = points.filter((point) => model.byId.get(point.id)?.chainKey !== point.chain)
  const unresolved = model.relations.filter((edge) => !model.byId.has(edge.from) || !model.byId.has(edge.to))
  const counts = Object.entries(CHAIN_DESIGN_TYPES)
    .map(([key, label]) => ({ key, label, count: model.nodes.filter((n) => n.type === key).length }))
    .filter((x) => x.count)
    .sort((a, b) => b.count - a.count)
  const directory = modelDirectoryCounts(model.nodes)
  return {
    counts,
    roles: directory.roles,
    taskActions: model.nodes.filter((node) => node.type === 'task' && classifyBusinessNodeRole(node) === 'action').length,
    directory,
    points,
    missing,
    unresolved,
    total: directory.roles.all,
    relations: model.relations.length,
    chains: data.businessChains.length,
  }
}

export function reviewSettings(summary, profiles) {
  const grants = profiles?.filter((r) => r.capabilityKeys?.includes(permission))
  const variants = (summary?.runtimeProcessSelections || []).map((item) => {
    const match = buildRuntimeProcessSelection(item, summary.customerKey, summary.sourcePath)
    const definition = match.canonicalProcessDefinition
    const nodes = definition
      ? library.nodes.filter((n) => n.processNode?.definitionKey === definition.key).map((n) => n.id)
      : []
    return {
      key: `variant-${match.key}`,
      path: match.key,
      definitionKey: definition?.key,
      label: definition?.label || item.processKey,
      category: 'config',
      nodes,
      status: definition ? '候选匹配' : '登记不符',
      source: '流程变体',
      valid: Boolean(definition),
      description: definition
        ? `候选包选用 ${definition.label}（${definition.processVersion}）。新实例按生效配置启动，在途实例保留冻结版本。`
        : '未找到身份、版本、变体与业务对象全部一致的登记，请核对客户包。',
      guard: '只能选择已登记的流程定义。候选匹配不证明线上启用。',
    }
  })
  return [
    ...fixedChains,
    {
      key: 'finished-quality',
      label: '成品入库前质检',
      path: inspection,
      category: 'fixed',
      nodes: [inspection],
      source: '领域规则',
      status: '入库前核对',
      description: library.byId.get(inspection).definition,
      guard: '厂内质检和按订单约定的客户验货分别核对，不能以客户验货替代入库前质检。',
    },
    {
      key: 'warehouse',
      label: '仓库入库确认授权范围',
      path: permission,
      category: 'config',
      nodes: warehouse,
      source: '岗位与权限',
      status: grants ? `${grants.length} 个候选岗位` : '未声明岗位模板',
      valid: grants ? grants.length > 0 : null,
      description: '按客户包的角色模板核对入库确认能力，办理时仍由服务端校验账号、仓库范围及单据状态。',
      guard: '收窄授权不改变库存事实，不能绕过检查或把任务完成当作已入库。',
      mode: 'readonly',
    },
    ...variants,
    {
      key: 'external-qms',
      label: '外部 QMS 质检执行方',
      path: 'QMS',
      category: 'external',
      nodes: actionNodes(
        ({ node }) => node.domain === 'quality' && node.machineKeys?.includes('fact.quality_inspection')
      ),
      status: '设计示例 · 未接入',
      source: '外部扩展',
      mode: 'qms',
      description: '推演外部质检受理，验证编码映射、幂等请求及结果核验。未接入真实外部系统。',
      guard: '只有一个受理方，结果未知时先核对回执，禁止直接写入业务表。',
    },
  ]
}

const staticRow = (matched) => (matched ? 'matched' : 'attention')
const scopeNames = new Map(reviewScopes.map((x) => [x.value, x.label]))
const checkTitles = new Map(
  PURCHASE_INBOUND_CHECKS.filter((x) => x.test).map((x) => [businessTestKey(x.test), x])
)
const namedLayer = { server: '后端单测', postgres: '数据库隔离测试', web: '前端测试' }
const receiptTest = PURCHASE_INBOUND_CHECKS.find((x) => x.key === 'partial')
const integrationCaseStatus = (row, source, readStatus) => {
  if (readStatus !== 'ready') return readStatus === 'pending' ? 'pending' : 'unavailable'
  const result = source?.scenarios?.find((x) => x.test === row.test)
  if (!result || result.status === 'missing') return 'missing'
  if (!source.current) return 'stale'
  if (row.methods.some((method) => !result.methods.includes(method))) return 'stale'
  if (result.status === 'passed' && (!source.run?.cleanupComplete || source.run.status !== 'passed')) {
    return 'blocked'
  }
  return result.status
}

export function reviewCases({
  rules,
  settings,
  chain,
  interfaces = [],
  integration,
  readStatus = 'ready',
  connectionRules,
}) {
  const rows = []
  const add = (scope, id, label, nodes, layer, status, expected, basis, extra = {}) => {
    const key = `${scope}:${id}`
    rows.push({
      scope,
      scopeName: scopeNames.get(scope),
      key,
      label,
      nodes: [...new Set(nodes)],
      layer,
      status,
      expected,
      basis,
      ...extra,
    })
  }
  // 用例按入口的具名身份去重，完整的规则到用例多对多关系留在映射表。
  const tests = new Map()
  const mappings = rules.map((r) => {
    const nodes = actionNodes(({ node }) => named.get(node.id).includes(r.id))
    for (const test of r.tests) {
      if (!tests.has(test.id)) tests.set(test.id, { test, nodes: new Set(), rules: [] })
      const mapped = tests.get(test.id)
      nodes.forEach((id) => mapped.nodes.add(id))
      mapped.rules.push(r)
    }
    return { ...r, nodes }
  })
  for (const { test, nodes, rules: owners } of tests.values()) {
    if (!nodes.size) continue
    const check = checkTitles.get(test.id)
    add(
      'node',
      test.id,
      check?.title || owners[0].label,
      [...nodes],
      namedLayer[test.gate] || test.gate,
      test.status,
      check?.expected || owners[0].standard,
      test.name,
      { testID: test.id, ruleIDs: owners.map((r) => r.id) }
    )
  }
  const initial = rows.findIndex((row) => row.testID === businessTestKey(receiptTest.test))
  if (initial > 0) rows.unshift(...rows.splice(initial, 1))
  for (const { from, to } of library.stepRelations) {
    const edge = inspectConnection(library, from, to, undefined, connectionRules)
    const gaps = connectionGaps(edge)
    const label = (id) => library.byId.get(id)?.label || '未登记节点'
    add(
      'edge',
      JSON.stringify([from, to]),
      `${label(from)} → ${label(to)}`,
      [from, to],
      '静态连接核对',
      gaps.length
        ? 'attention'
        : edge.matched
          ? 'matched'
          : edge.kind === 'blocked'
            ? 'blocked'
            : edge.kind === 'unknown'
              ? 'attention'
              : 'reference',
      [edge.reason, ...gaps].join(' · '),
      edge.label
    )
  }
  const forbidden = inspectConnection(library, rejectStep, inbound, undefined, connectionRules)
  add(
    'edge',
    'reject-inbound',
    '拒收处置不能直接确认合格行入库',
    [rejectStep, inbound],
    '反例检查',
    staticRow(!forbidden.matched && forbidden.kind !== 'unknown'),
    forbidden.reason,
    forbidden.label
  )
  for (const scene of scenes) {
    const ref = registeredModelReference(library.chainDefinitions.get(scene.key), library, scene)
    if (!ref) continue
    const result = checkBusinessPath(library, ref.path, connectionRules)
    const gaps = result.edges.flatMap((edge, i) =>
      connectionGaps(edge).map((reason) => `第 ${i + 1} → ${i + 2} 步${reason}`)
    )
    for (const join of result.unlistedJoinInputs || [])
      { gaps.push(`第 ${join.index + 1} 步未列出 ${join.missing.join('、')}`) }
    add(
      'path',
      scene.key,
      ref.label,
      ref.path,
      '编排检查',
      staticRow(result.matched && !gaps.length && connectionRules?.size),
      [ref.scope, ...gaps].join(' · '),
      [result.issue, ...result.edges.map((x) => x.reason)].filter(Boolean).join(' · ')
    )
  }
  for (const check of PURCHASE_INBOUND_CHECKS.filter(
    (x) => x.test && ['partial', 'rollback', 'warehouse-access'].includes(x.key)
  )) {
    const test = tests.get(businessTestKey(check.test))?.test
    add(
      'path',
      check.key,
      check.title,
      [inbound, ...(check.key === 'partial' ? rejectNodes : [])],
      '收货单组合验证',
      test?.status || 'missing',
      check.expected,
      check.test.name,
      { testID: test?.id }
    )
  }
  const coverage = buildTestingScenarioCoverage(catalog.businessChains, chain?.audit, {
    loading: !chain,
    unavailable: Boolean(chain?.failed),
  })
  for (const group of coverage.rows) {
    for (const cell of group.cells) {
      const status =
        {
          covered: 'covered',
          unverified: 'unverified',
          partial: 'partial',
          failed: 'failed',
          loading: 'pending',
          unavailable: 'unavailable',
        }[cell.status] || 'missing'
      add(
        'scene',
        JSON.stringify([group.key, cell.key]),
        `${group.label} · ${cell.label}`,
        cell.stepKeys.map((k) => `step:${k}`),
        '链路批次',
        status,
        scenes.find((x) => x.key === group.key)?.checks.find((x) => x.key === cell.kind)?.rows[0]?.result ||
          cell.label,
        `${cell.statusLabel} · ${cell.passed} / ${cell.total} 个检查点有通过依据`
      )
    }
  }
  for (const item of settings.filter((x) => x.category === 'config')) {
    add(
      'config',
      item.key,
      item.label,
      item.nodes,
      '客户包预检',
      item.valid === null ? 'undeclared' : staticRow(item.valid && item.nodes.length > 0),
      item.description,
      item.path,
      { config: item.key }
    )
  }
  for (const item of interfaces) {
    const ids = actionNodes(({ contract }) => contract.access.some((a) => item.methods.includes(a.action)))
    add(
      'external',
      item.test,
      item.label,
      ids,
      '模拟消费者',
      integrationCaseStatus(item, integration, readStatus),
      `核对 ${item.methods.join('、')} 的访问边界。只验证模拟消费者。`,
      item.test
    )
  }
  const external = settings.find((s) => s.key === 'external-qms')
  if (external) {
    add(
      'external',
      external.key,
      external.label,
      external.nodes,
      '外部沙箱',
      'unwired',
      external.guard,
      external.description,
      { config: external.key }
    )
  }
  for (const [i, row] of rows.entries()) row.number = `V-${String(i + 1).padStart(3, '0')}`
  return { rows, mappings }
}

export const reviewStatuses = {
  ...BUSINESS_RULE_STATUS,
  matched: ['静态匹配', 'green'],
  attention: ['需核对', 'gold'],
  reference: ['仅引用', 'default'],
  unwired: ['未接入', 'default'],
  covered: ['当批覆盖', 'blue'],
  partial: ['部分覆盖', 'gold'],
  unverified: ['当批未证实', 'gold'],
  undeclared: ['未声明', 'gold'],
  retest: ['待重测', 'gold'],
  intercept: ['推演受阻', 'red'],
}

export function distinctResultCount(rows, statuses) {
  return new Set(rows.filter((row) => statuses.includes(row.status)).map((row) => row.testID || row.key)).size
}

export function simulateReview(rows, mode, settings) {
  const qms = settings.find((s) => s.mode === 'qms')?.nodes || []
  return rows.map((row) => {
    const hit = (keys) => row.nodes.some((id) => keys.includes(id))
    const reason =
      mode === 'readonly' && hit(warehouse)
        ? '仓库改为只读，入库确认需重新核对。'
        : mode === 'qms' && (hit(qms) || row.config === 'external-qms')
          ? '外部 QMS 未接入，不能以历史结果代替联调。'
          : mode === 'reject' && ['edge', 'path', 'scene'].includes(row.scope) && hit([rejectStep, inbound])
            ? '拒收行不能直连合格入库，请恢复独立处置。'
            : mode === 'missingBranch' && hit(rejectNodes)
              ? '缺少拒收支路，需补齐退厂或补换路径。'
              : ''
    const status =
      !reason || row.status === 'unwired'
        ? row.status
        : mode === 'qms'
          ? 'unwired'
          : row.scope === 'node' || row.scope === 'edge'
            ? 'intercept'
            : 'retest'
    return { ...row, actual: row.status, status, reason }
  })
}

const gapGuidance = {
  stale: ['重跑当前版本', '按当前版本重新执行，再核对结果。'],
  unwired: ['核对接入条件', '补齐适配器与沙箱，检查幂等和超时回查。'],
  failed: ['定位失败', '查看首个失败断言和运行证据。'],
  unavailable: ['重新读取', '重读证据，读取失败不代表测试失败。'],
  blocked: ['排查前置条件', '核对前置条件和受阻原因。'],
  attention: ['核对约束', '对照登记依据与核心断言，核对缺失或冲突的条件。'],
  unverified: ['查本批记录', '核对本批场景和检查点，确认哪些环节缺少通过依据。'],
  partial: ['补查检查点', '对照本批已通过和未覆盖的检查点，核对剩余环节。'],
  skipped: ['查跳过原因', '核对跳过原因和适用条件，再决定是否重跑。'],
  undeclared: ['核对配置', '查阅配置声明与适用范围。'],
}

export function reviewGaps(rows, mappings, inventory) {
  const items = []
  for (const point of inventory.missing) {
    items.push({
      key: `point:${point.key}`,
      kind: 'point',
      type: '关联缺失',
      label: point.scenario,
      target: point.id,
      direction: '查原链路',
      advice: '按原链路修正检查点引用。',
    })
  }
  for (const edge of inventory.unresolved) {
    items.push({
      key: `relation:${JSON.stringify([edge.from, edge.to, edge.kind, edge.key])}`,
      kind: 'relation',
      type: '端点缺失',
      label: edge.from,
      target: edge.to,
      direction: '查关系端点',
      advice: '核对登记的输入与输出。',
    })
  }
  for (const rule of mappings) {
    if (!rule.nodes.length || !rule.tests.length) {
      items.push({
        key: `rule:${rule.id}`,
        kind: 'rule',
        type: '待关联',
        label: rule.label,
        target: rule.id,
        direction: rule.nodes.length ? '补充用例' : '核对适用范围',
        advice: rule.nodes.length ? '补充具名用例。' : '核对是否属于跨模块规则，不能自动归给相邻动作。',
        rule,
      })
    }
  }
  for (const row of rows) {
    if (['matched', 'passed', 'covered', 'reference', 'pending'].includes(row.status)) continue
    const [direction, advice] = row.reason
      ? ['核对推演条件', row.reason]
      : gapGuidance[row.status] || ['查执行记录', '核对当前版本的执行记录和缺失依据。']
    items.push({
      key: row.key,
      kind: row.status,
      type: reviewStatuses[row.status][0],
      label: row.label,
      target: row.number,
      direction,
      advice,
      check: row,
    })
  }
  return items
}

// 先查全部来源，再按类型计数。切换类型时其余选项保持可见。
export function filterReviewGaps(gaps, query, kind) {
  const term = query.trim().toLowerCase()
  const counts = new Map()
  const matches = []
  let total = 0
  for (const gap of gaps) {
    const { rule, check } = gap
    if (!counts.has(gap.kind)) counts.set(gap.kind, { value: gap.kind, label: gap.type, count: 0 })
    if (term && ![
      gap.type, gap.label, gap.target, gap.direction, gap.advice, rule?.standard,
      ...(rule?.tests || []).map((test) => test.name),
      check?.basis, check?.expected, check?.scopeName,
      ...(check?.nodes || rule?.nodes || []).map((id) => library.byId.get(id)?.label),
    ].join(' ').toLowerCase().includes(term)) continue
    total++
    counts.get(gap.kind).count++
    if (!kind || gap.kind === kind) matches.push(gap)
  }
  return { matches, options: [{ value: '', label: '全部', count: total }, ...counts.values()] }
}

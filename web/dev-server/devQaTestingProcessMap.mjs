import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { BUSINESS_RULES } from '../../scripts/qa/lib/business-rule-catalog.mjs'
import { CI_JOB_GUIDES } from '../../scripts/qa/ci-job-guide.mjs'
import { GATE_PROFILES } from '../../scripts/qa/gate-profiles.mjs'
import { consistencyCommands } from '../../scripts/qa/business-data-consistency.mjs'
import { buildManualAcceptanceCatalog } from '../../scripts/qa/manual-acceptance-catalog.mjs'
import { buildManualAcceptanceSemanticPlan, MANUAL_ACCEPTANCE_DATASET_STAGE_DEPENDENTS } from '../../scripts/qa/manual-acceptance-dataset.mjs'
import { PRESSURE_LIFECYCLE_PLAN_STEPS } from '../../scripts/qa/pressure-isolated-lifecycle.mjs'
import { PRESSURE_PROFILES } from '../../scripts/qa/manual-acceptance-capacity-pressure.mjs'
import { ENGINEERING_PRESSURE_PROFILES } from '../../scripts/qa/engineering-pressure.mjs'
import {
  RECEIPT_GATE_PARALLEL_STAGE_IDS,
  RECEIPT_GATE_SHARED_SUBSTEP_LABELS,
  RECEIPT_GATE_STAGE_IDS,
  RECEIPT_GATE_STAGE_LABELS,
  RECEIPT_GATE_WEB_SUBSTEP_LABELS,
} from '../../scripts/qa/run-gate-with-receipt.mjs'
import {
  PURCHASE_INBOUND_CHAIN,
  PURCHASE_INBOUND_RECOVERY_FILE,
  PURCHASE_INBOUND_REPLAY_FILE,
  PURCHASE_INBOUND_STEP,
} from '../../scripts/qa/lib/purchase-inbound-replay-evidence.mjs'
import { describeDevBusinessChainResponsibility, describeDevBusinessChainStep } from '../src/dev-workbench/config/devBusinessChainProjection.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { PURCHASE_INBOUND_CHECKS } from '../src/dev-workbench/config/devPurchaseInboundChecks.mjs'
import {
  QUALITY_GATE_FLOWS,
  QUALITY_GATE_HOOK_FILES,
} from '../src/dev-workbench/config/devQualityGateGuide.mjs'
import { parseDevTestingStrategyGuide } from '../src/dev-workbench/config/devTesting.mjs'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DATA_PREPARATION_ROUTE,
  DEV_DOCS_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_TESTING_ROUTE,
} from '../src/dev-workbench/config/devRoutes.mjs'

const STRATEGY = 'docs/product/自动化测试策略.md'
const RELEASE_GATE = 'docs/product/发布门禁.md'
const DEPLOYMENT_GUIDE = 'docs/部署约定.md'
const QA_GUIDE = 'scripts/qa/README.md'
const DATA_GUIDE = 'docs/engineering/全页面试用验收数据.md'
const CHAIN_GUIDE = 'docs/architecture/业务链与运行轨迹边界.md'
const DATA_STAGE_LABELS = {
  core: '核心字典', baseline: '基线读回', role: '岗位与账号', source: '来源单据', task: '协同任务',
  facts: '业务事实', 'purchase-quality': '采购与质检', attachments: '附件', readiness: '就绪核对',
}
const SCENARIO_OUTCOMES = {
  succeeds_and_reads_back: '主路径成功，并从正式来源读回结果。',
  registered_interruption_then_recovery: '出现登记的中断后，按正式路径恢复并读回。',
  rejected_without_side_effect: '操作被拒绝，相关事实保持原值。',
  correction_applied_with_audit: '纠正生效，保留对应的审计记录。',
  same_intent_replays_original_result: '同一意图重放读取原结果，相关事实只写入一次。',
}
const SUPPORTING_STAGE_LABELS = {
  ramp: '升压', capacity: '主压', recovery: '恢复',
}
const RUNNER_FLOW_NODES = {
  strict_profile: ['strict', 'PROFILE'], shellcheck: ['strict', 'SHELL'], shfmt: ['strict', 'FORMAT'], yamllint: ['strict', 'YAML'],
  environment_profile: ['full', 'ENV'], shared: ['full', 'SHARED'], secrets: ['full', 'SECRET'], web: ['full', 'WEB'],
  server: ['full', 'SERVER'], resource_sensitive_node: ['full', 'RESOURCE'], critical_postgres: ['full', 'PG'],
  browser: ['full', 'BROWSER'], govulncheck: ['full', 'VULN'],
}
const NAMED_TEST_ENVIRONMENTS = {
  web: '项目锁定的 Node.js 环境与该 Web 用例的受控夹具。',
  server: '项目 Go 工具链及该后端用例的独立测试环境。',
  postgres: '专用隔离 PostgreSQL、已核对的 migration 和对应业务数据。',
}

function reference(label, route, params, mode = 'reading') {
  return { label, to: params ? `${route}?${new URLSearchParams(params)}` : route, mode }
}

const report = (label, view, params) => reference(label, DEV_TESTING_ROUTE, { view, ...params })
const quality = { ...reference('查质量门禁流程', DEV_QUALITY_GATES_ROUTE, { view: 'governance', guide: 'flows' }), basis: true }
const hooks = { ...reference('查 Hook 登记', DEV_QUALITY_GATES_ROUTE, { view: 'governance', guide: 'hooks' }), basis: true }
const data = reference('查测试数据回执', DEV_DATA_PREPARATION_ROUTE, { view: 'receipts' })
const coverage = (label, item) => report(label, 'coverage', { coverage: 'acceptance', acceptanceItem: item })
const ciReport = (job, label = '查当前版本 CI 结果') => report(label, 'ci', job ? { job } : {})
const pressure = report('查压力报告', 'pressure')
const fullAcceptance = report('查隔离完整回归', 'full-acceptance')
const server = report('查目标环境运行回执', 'server')
const localGateEvidence = report('查本地门禁检查证据', 'coverage', { coverage: 'gates' })
const sourceCatalog = (query = '', label = '查具名用例与源码', kind) => ({ ...report(label, 'test-sources', {
  ...(query ? { q: query } : {}), ...(kind ? { kind } : {}),
}), basis: true })

function document(label, source, heading = '') {
  const to = `${DEV_DOCS_ROUTE}?${new URLSearchParams({ path: source })}${heading ? `#${encodeURIComponent(heading)}` : ''}`
  return { label, to, mode: 'link', basis: true }
}

function chainReport(chain, step, file) {
  const params = { chain, ...(step ? { step } : {}), ...(file ? { purchaseEvidence: file } : {}) }
  return reference(step ? '查该环节实测回执' : '查本链实测报告', DEV_BUSINESS_CHAIN_AUDIT_ROUTE, params)
}

const ruleReport = (entry, label = '查用例与执行证据', test) => report(label, 'coverage', {
  coverage: 'rules', rule: entry.id, ruleCategory: entry.category,
  ...(test ? { ruleQuery: test } : {}),
})

function step(id, title, { before = [], actions = [], expected = [], receipts = [], sources = [], note, parallel, targets = [] } = {}) {
  return {
    id, title, before, actions, expected,
    receipts: receipts.filter(({ basis }) => !basis),
    references: receipts.filter(({ basis }) => basis),
    sources, note, parallel, targets,
  }
}

function process(id, label, steps, { order = 'related', description, kind, chain } = {}) {
  return { id, label, steps, order, description, kind, chain }
}

const group = (id, label, processes) => ({ id, label, processes })

function flowProcess(key) {
  const flow = QUALITY_GATE_FLOWS[key]
  const source = flow.document?.path || QA_GUIDE
  const path = document('查执行依据', source, flow.document?.headingId)
  const evidence = key === 'ci' ? ciReport() : key === 'recovery' ? server
    : key === 'full' || key === 'strict'
      ? reference(`查 ${key} 诊断回执`, DEV_QUALITY_GATES_ROUTE, { view: 'run', profile: key }, 'link')
      : localGateEvidence
  return process(`flow-${key}`, flow.title, Object.entries(flow.nodes).map(([id, node]) => step(id, node.label, {
    before: [node.trigger], actions: node.checks, expected: [node.result], receipts: [evidence, path],
    note: node.failure, sources: [source],
  })), { order: 'flow', description: flow.description })
}

function hookProcesses() {
  return process('hook-files', 'Hook 入口与实际检查', Object.entries(QUALITY_GATE_HOOK_FILES).flatMap(([file, entry]) => {
    const ownerNode = QUALITY_GATE_FLOWS[entry.flow]?.nodes[entry.node]
    return entry.steps.map((action, index) => step(`${file}:${index + 1}`, action, {
      before: [entry.input], actions: [action], expected: ownerNode ? [ownerNode.result] : ['读回 Git 配置，确认 core.hooksPath 对应该仓库的 .githooks。'],
      receipts: [localGateEvidence, hooks, quality], sources: [file],
      note: [entry.purpose, ownerNode ? '判定引用所在 Hook 节点的正式结果。' : '', entry.failure].filter(Boolean).join(' '),
    }))
  }))
}

function gateProfile(profile, gates) {
  const runner = `scripts/qa/${profile}.sh`
  const receipt = profile === 'fast' ? localGateEvidence
    : reference(`查 ${profile} 诊断回执`, DEV_QUALITY_GATES_ROUTE, { view: 'run', profile }, 'link')
  return process(`profile-${profile}`, `${profile} 检查清单`, gates.map((id) => step(id, id, {
    before: profile === 'fast' ? ['当前仓库及项目锁定的 Node.js、pnpm 和 Go 工具链可用。']
      : [QUALITY_GATE_FLOWS.full.nodes.ENV.trigger],
    actions: [`由 ${runner} 执行登记的 ${id} 检查。`],
    expected: ['对应检查按 runner 合同完成。退出失败、跳过或有效证据缺失时保留原记录。'],
    receipts: [receipt, quality], sources: [runner], note: '回执用于核对该项检查的执行，整套门禁结论另行读回。',
  })))
}

function receiptStages(profile, ids) {
  const runner = `scripts/qa/${profile}.sh`
  const receipt = reference(`查 ${profile} 诊断回执`, DEV_QUALITY_GATES_ROUTE, { view: 'run', profile }, 'link')
  return process(`runner-${profile}`, `${profile} 回执阶段`, ids.flatMap((id) => {
    const parallel = RECEIPT_GATE_PARALLEL_STAGE_IDS.includes(id)
    const substeps = id === 'shared' ? RECEIPT_GATE_SHARED_SUBSTEP_LABELS : id === 'web' ? RECEIPT_GATE_WEB_SUBSTEP_LABELS : {}
    const stage = RECEIPT_GATE_STAGE_LABELS[id]
    const entries = Object.entries(substeps)
    const [flow, nodeId] = RUNNER_FLOW_NODES[id] || ['full', 'RECEIPT']
    const node = QUALITY_GATE_FLOWS[flow].nodes[nodeId]
    const context = { before: [node.trigger], expected: [node.result], parallel, receipts: [receipt], sources: [runner] }
    return [step(id, stage, { ...context, actions: node.checks, note: node.failure }),
      ...entries.map(([key, label]) => step(`${id}:${key}`, `${stage} · ${label}`, {
        ...context, actions: [label], note: '子步骤的实际结果看本次诊断回执，说明中的预期属于所属阶段。',
      }))]
  }), { order: 'flow', description: '按 runner 登记查阶段和子步骤，带并行标记的阶段以实际回执核对。' })
}

function ciProcesses() {
  return CI_JOB_GUIDES.map((job) => process(job.name, `${job.label} · ${job.name}`, job.diagnostics.steps.map((action, index) => step(String(index + 1), action, {
    before: [job.diagnostics.environment], actions: [action], expected: [job.outcome],
    receipts: [ciReport(job.name, `查 ${job.name} 作业`)], sources: job.diagnostics.sources,
    note: '这里的判定属于整个 Job。',
  })), { order: 'sequence', description: job.summary }))
}

function purchaseStepReceipts() {
  const inbound = BUSINESS_RULES.find(({ id }) => id === 'purchase-inbound')
  const access = PURCHASE_INBOUND_CHECKS.find(({ key }) => key === 'warehouse-access')
  return [
    ruleReport(inbound, '查越仓拒绝用例', access.test.name),
    { ...chainReport(PURCHASE_INBOUND_CHAIN, PURCHASE_INBOUND_STEP, PURCHASE_INBOUND_REPLAY_FILE), label: '查同请求重放回执' },
    { ...chainReport(PURCHASE_INBOUND_CHAIN, PURCHASE_INBOUND_STEP, PURCHASE_INBOUND_RECOVERY_FILE), label: '查响应丢失恢复回执' },
  ]
}

function chainProcesses(catalog) {
  const findRule = new Map(BUSINESS_RULES.map((entry) => [entry.id, entry]))
  const stateLabel = new Map(catalog.flows.flatMap((flow) => flow.states.map((state) => [`${flow.key}:${state.key}`, `${flow.label}为“${state.label}”`])))
  const factLabel = new Map(catalog.factDefinitions.map((fact) => [fact.factKey, fact.label]))
  return catalog.businessChains.map((chain) => {
    const registeredSteps = new Map(chain.steps.map((entry) => [entry.key, entry]))
    const chainEntry = chain.steps.map((entry) => {
      const described = describeDevBusinessChainStep(catalog, entry)
      const role = describeDevBusinessChainResponsibility(entry.responsibility)
      const stateInputs = [
        ...entry.preconditionStateRefs.map(({ machineKey, stateKey }) => stateLabel.get(`${machineKey}:${stateKey}`)),
        ...entry.stateTransitionRefs.map(({ machineKey, from }) => stateLabel.get(`${machineKey}:${from}`)),
      ]
      const receipts = [chainReport(chain.key, entry.key), ...entry.verificationRuleIds.map((id) => {
        const rule = findRule.get(id)
        return ruleReport(rule, `查${rule.label}的用例`)
      })]
      if (chain.key === PURCHASE_INBOUND_CHAIN && entry.key === PURCHASE_INBOUND_STEP) receipts.push(...purchaseStepReceipts())
      const facts = entry.factKeys.map((key) => factLabel.get(key)).filter(Boolean).map((label) => `核对对应事实 ${label}`)
      const stateExpectations = [...described.results, ...facts]
      const ruleExpectations = entry.verificationRuleIds.map((id) => findRule.get(id).standard)
      return step(entry.key, entry.label, {
        before: [...new Set([described.condition, ...(role ? [`办理责任 ${role}`] : []), ...stateInputs, ...described.preconditions].filter(Boolean))],
        actions: [described.label],
        expected: stateExpectations.length ? stateExpectations : ruleExpectations,
        note: stateExpectations.length ? undefined : '预期引用本步骤关联的登记规则。',
        receipts, sources: entry.sourceRefs, targets: entry.scenarioKeys,
      })
    })
    const stepById = new Map(chainEntry.map((entry) => [entry.id, entry]))
    const scenarios = chain.acceptanceScenarios.map((entry) => step(entry.key, entry.label, {
      before: [...(stepById.get(entry.stepKeys[0])?.before || []), ...entry.interruptionKinds],
      actions: entry.stepKeys.map((key) => registeredSteps.get(key).label),
      expected: [SCENARIO_OUTCOMES[entry.expectedOutcome] || entry.expectedOutcome],
      receipts: [chainReport(chain.key), document('查业务链与实测边界', CHAIN_GUIDE)],
      sources: entry.sourceRefs, targets: entry.stepKeys,
      note: '此场景的回执按该链已采集批次核对。',
    }))
    return process(chain.key, chain.label, [...chainEntry, ...scenarios], {
      order: 'flow', kind: 'business-chain', chain: { stepCount: chainEntry.length, scenarioCount: scenarios.length },
    })
  })
}

function dataProcesses() {
  const plan = buildManualAcceptanceSemanticPlan()
  const stageMap = new Map(plan.stages.map((entry) => [entry.key, entry]))
  return process('dataset', '登记的测试数据准备', plan.stageOrder.map((key) => {
    const entry = stageMap.get(key)
    const expected = Object.entries(entry.expected).filter(([, value]) => ['number', 'boolean', 'string'].includes(typeof value))
      .map(([name, value]) => `${name} = ${value}`)
    const commands = entry.commands.map((command) => command.entrypoint || command.applyEntrypoint || command.operation || command.kind)
    const upstream = Object.entries(MANUAL_ACCEPTANCE_DATASET_STAGE_DEPENDENTS)
      .filter(([, downstream]) => downstream.includes(key)).map(([id]) => DATA_STAGE_LABELS[id] || id)
    return step(key, DATA_STAGE_LABELS[key] || key, {
      before: [
        '所选目标环境、模拟数据版本和数据库身份已经核对。',
        ...(upstream.length ? [`先完成登记的上游阶段 ${upstream.join('、')}`] : []),
      ],
      actions: [entry.purpose, ...commands], expected: expected.length ? expected : ['按该阶段登记的预期对象与实际读回明细核对。'],
      receipts: [data, fullAcceptance, document('查造数执行顺序与判定', DATA_GUIDE)],
      sources: ['scripts/qa/manual-acceptance-dataset.mjs'],
    })
  }), { order: 'sequence', description: '实际数据身份、模拟范围、校验结果和清理状态以所选批次回执为准。' })
}

function pressureProcesses() {
  const source = 'scripts/qa/pressure-isolated-lifecycle.mjs'
  const guide = document('查压力阈值与清理规则', QA_GUIDE, 'pressure-testing')
  const commands = process('pressure-lifecycle', '隔离压力与故障恢复', PRESSURE_LIFECYCLE_PLAN_STEPS.map(({ key, label, before, action, expected }) => step(key, label, {
    before: [before], actions: [action], expected: [expected], receipts: [pressure, guide], sources: [source],
    note: '实际数值、业务对账和清理从压力报告读回。',
  })), { order: 'sequence' })
  const modes = [
    ['read', '读取负载', PRESSURE_PROFILES, 'scripts/qa/manual-acceptance-capacity-pressure.mjs'],
    ['business', '业务混合负载', ENGINEERING_PRESSURE_PROFILES, 'scripts/qa/engineering-pressure.mjs'],
  ]
  return [commands, ...modes.flatMap(([key, label, profiles, origin]) => Object.entries(profiles).map(([profile, levels]) =>
    process(`pressure-${key}-${profile}`, `${label} · ${profile}`, levels.map((level, index) => step(String(index + 1), SUPPORTING_STAGE_LABELS[level.key] || level.key, {
      before: ['对照该档记录的源码、隔离运行身份和实际数据规模。'],
      actions: [
        `并发 ${level.concurrency}，${level.requests !== undefined ? `请求 ${level.requests} 次` : `持续 ${level.durationMs / 1000} 秒`}`,
        ...(level.cooldownBeforeMs ? [`本段前降载等待 ${level.cooldownBeforeMs / 1000} 秒`] : []),
      ], expected: ['按该档配置的吞吐、时延、错误和恢复阈值判定，并核对相应的业务读回。'],
      receipts: [pressure, guide], sources: [origin],
    })), { order: 'sequence' })))]
}

function manualProcesses(devices) {
  const { acceptanceGuide } = buildManualAcceptanceCatalog()
  const areas = [
    ['entries', '入口'], ['desktopPages', '电脑页面'], ['mobileRolePages', '手机岗位'],
    ['printPreviewPages', '打印预览'], ['printWorkspacePages', '打印操作台'],
  ]
  const preparation = process('manual-preparation', '岗位验收前的准备', acceptanceGuide.preparation.map((action, index) => step(String(index + 1), action, {
    before: ['选定拟验收的页面、岗位及本轮模拟数据版本。'], actions: [action],
    expected: ['按此项的条件核对实际样本，检查跨页面可识别性，并记录缺少的样本或边界。'],
    receipts: [data, document('查页面与数据验收合同', DATA_GUIDE)], sources: ['scripts/qa/manual-acceptance-catalog.mjs'],
  })), { order: 'sequence' })
  const deviceGuide = document('查真机场景与取证要求', STRATEGY, 'real-device-regression')
  const realDevices = process('real-device', '真机验证', devices.map(([label, action, expected], index) => step(String(index + 1), label, {
    before: ['已授权的设备、模拟账号与测试环境。'], actions: [action], expected: [expected], receipts: [deviceGuide],
    note: '尚未接入固定真机 runner，执行证据以现场记录为准。', sources: [STRATEGY],
  })))
  return [preparation, realDevices, ...areas.flatMap(([area, label]) => acceptanceGuide[area].map((entry, index) =>
    process(`manual-${area}-${index + 1}`, `${label} · ${entry.title}`, entry.whatToDo.map((action, stepIndex) => step(String(stepIndex + 1), action, {
      before: [entry.minimumData, ...entry.keyStates].filter(Boolean), actions: [action], expected: entry.whatToSee,
      receipts: [fullAcceptance, coverage('查岗位实际验收证据', 'uat')], sources: ['scripts/qa/manual-acceptance-catalog.mjs'],
      note: '判定项按整个验收场景登记，岗位使用结果需独立回执。',
    })), { order: 'sequence' })))]
}

function namedRuleProcesses() {
  return BUSINESS_RULES.map((entry) => process(entry.id, entry.label, entry.tests.map((test, index) => step(String(index + 1), test.name, {
    before: [NAMED_TEST_ENVIRONMENTS[test.gate]].filter(Boolean),
    actions: [`执行登记的 ${test.gate === 'postgres' ? '隔离 PostgreSQL' : test.gate === 'web' ? 'Web' : 'Go'} 用例。`],
    expected: [entry.standard], receipts: [ruleReport(entry, '查该用例的执行证据', test.name), sourceCatalog(test.name, '定位该具名用例')],
    sources: [test.file], note: '预期列引用业务规则，单测内部断言在源码中核对。',
  }))))
}

function specialistProcesses(strategy) {
  const browserResults = report('查浏览器回归结果', 'ci', { job: 'browser' })
  const postgres = coverage('查隔离数据库证据', 'postgres')
  const migration = reference('查迁移与读回回执', DEV_DATABASE_MIGRATION_ROUTE, undefined, 'link')
  const methods = process('methods', '专项验证方式', strategy.methods.rows.map(([label, condition, action, expected], index) => {
    const receipts = [document('查测试方式与选测依据', STRATEGY, 'test-methods')]
    if (label.startsWith('浏览器')) receipts.push(browserResults, sourceCatalog('', '查具名浏览器场景', 'browser'))
    if (label.includes('真实后端')) receipts.push(chainReport('all'))
    if (label === '真实数据库') receipts.push(postgres, migration)
    if (label.startsWith('压力')) receipts.push(pressure)
    return step(String(index + 1), label, { before: [condition], actions: [action], expected: [expected], receipts, sources: [STRATEGY] })
  }))
  const consistency = process('consistency', '业务数据一致性检查', consistencyCommands().map((entry, index) => step(String(index + 1), entry.file || entry.package, {
    before: [NAMED_TEST_ENVIRONMENTS[entry.kind]],
    actions: [entry.args.join(' ')], expected: ['对应命令退出 0，已登记用例均通过；Web 同时核对完整 TAP 摘要。'],
    receipts: [sourceCatalog(entry.file || entry.package), report('查一致性覆盖报告', 'coverage', { coverage: 'business' })],
    sources: ['scripts/qa/business-data-consistency.mjs'],
  })))
  return [methods, consistency]
}

function targetProcesses(strategy) {
  const evidenceLinks = {
    '静态与内存测试': [report('查代码覆盖报告', 'coverage'), ciReport()],
    '隔离数据库': [coverage('查隔离数据库报告', 'postgres')],
    '浏览器与模拟接口': [ciReport('browser', '查浏览器回归结果')],
    '浏览器与真实后端': [chainReport('all')],
    '目标环境与恢复': [server, reference('查安全与恢复回执', DEV_DRILL_RECOVERY_ROUTE, undefined, 'link')],
    '客户验收': [coverage('查客户验收证据', 'uat')],
  }
  const evidence = process('evidence-types', '按证据类型查结果', strategy.evidence.rows.map(([label, context, range, limits], index) => step(String(index + 1), label, {
    before: [context], actions: [range], expected: [limits],
    receipts: [
      ...(evidenceLinks[label] || []),
      document('查证据口径', STRATEGY, 'evidence-categories'),
    ], sources: [STRATEGY],
  })))
  const recovery = reference('查安全与恢复回执', DEV_DRILL_RECOVERY_ROUTE, undefined, 'link')
  const guide = document('查固定版本交付合同', DEPLOYMENT_GUIDE, '固定版本交付路径--delivery-flow')
  const targetVerification = process('target-readback', '固定目标环境验证', [
    step('preflight', '目标预检与身份核对', {
      before: ['固定提交已有相同 SHA 的 CI 证据、受控制品和已登记的目标。'],
      actions: ['核对预检回执中的目标容量、部署配置差异、PostgreSQL、Jaeger、附件存储与恢复点。'],
      expected: ['预检、制品、客户配置和目标资源与确认的计划一致。'], receipts: [server, guide],
    }),
    step('backup', '备份、恢复校验与回滚点', {
      before: ['已固定目标、当前版本及恢复范围。'],
      actions: ['查本次备份摘要、字节数、恢复校验和可用回滚点。'],
      expected: ['有可按当前目标恢复的备份和恢复回执，归档校验值与操作相符。'], receipts: [server, recovery, guide],
    }),
    step('migration', '串行迁移与版本读回', {
      before: ['目标预检、备份和迁移计划已确认。'], actions: ['查 Atlas 串行迁移回执和实际运行版本。'],
      expected: ['运行时读到的迁移版本与固定制品要求及目标迁移回执一致。'], receipts: [server, guide],
    }),
    step('health', '运行版本、health 与 ready', {
      before: ['固定制品已加载并完成启动和迁移。'],
      actions: ['查目标服务健康与就绪检查，并比对前后端、运行配置和归档版本标识。'],
      expected: ['health 与 ready 均通过，运行的前后端身份和确认制品一致。'], receipts: [server, guide],
    }),
    step('smoke', '登录和关键业务冒烟', {
      before: ['目标入口可达，固定版本和测试账号已获授权。'],
      actions: ['查入口、登录及业务 smoke，按所选批次核对读回的实际结果。'],
      expected: ['公开入口、登录及该批次登记的最短业务路径通过，证据归属同一目标和版本。'], receipts: [server, guide],
    }),
    step('receipt', '核对部署、恢复与目标回执', {
      before: ['确认当前目标、操作编号与实际结果。'],
      actions: ['从部署、迁移、恢复和 GitLab 记录查对应的原始回执与摘要。'],
      expected: ['操作和证据对应同一目标、制品和版本；缺失或失败的证据保留原状态。'], receipts: [server, recovery, guide],
    }),
  ].map((entry) => ({ ...entry, sources: [RELEASE_GATE, DEPLOYMENT_GUIDE] })), { order: 'sequence' })
  return [targetVerification, flowProcess('recovery'), evidence]
}

export function buildDevQaTestingProcessMap(strategySource, catalog = DEV_FLOW_STATE_CATALOG) {
  const strategy = parseDevTestingStrategyGuide(strategySource)
  if (!strategy.methods.rows.length || !strategy.devices.rows.length || !strategy.evidence.rows.length) {
    throw new Error('测试策略缺少已登记的方式、真机场景或证据表')
  }
  return {
    kind: 'plush.dev-testing-process-map',
    groups: [
      group('gates', '选测、Hook 与门禁', [
        ...Object.keys(QUALITY_GATE_FLOWS).filter((key) => key !== 'recovery').map(flowProcess),
        hookProcesses(), ...Object.entries(GATE_PROFILES).map(([key, gates]) => gateProfile(key, gates)),
        ...Object.entries(RECEIPT_GATE_STAGE_IDS).map(([key, ids]) => receiptStages(key, ids)),
      ]),
      group('ci', 'GitLab CI 作业', ciProcesses()),
      group('data', '数据准备与隔离', [dataProcesses()]),
      group('business', '业务链与场景', chainProcesses(catalog)),
      group('rules', '关键规则与用例', namedRuleProcesses()),
      group('special', '专项验证与压力', [...specialistProcesses(strategy), ...pressureProcesses()]),
      group('manual', '手工验收与真机', manualProcesses(strategy.devices.rows)),
      group('target', '目标环境与证据', targetProcesses(strategy)),
    ],
    sources: sourceCatalog('', '全项目测试源码'),
  }
}

export async function readDevQaTestingProcessMap(projectRoot) {
  return buildDevQaTestingProcessMap(await readFile(path.join(projectRoot, STRATEGY), 'utf8'))
}

function mapRequestError(status, message) {
  return Object.assign(new Error(message), { status })
}

export async function selectDevQaTestingMap(projectRoot, params) {
  const allowed = ['group', 'q', 'page']
  if ([...params.keys()].some((key) => !allowed.includes(key) || params.getAll(key).length !== 1)) {
    throw mapRequestError(400, '测试流程查询参数无效')
  }
  const groupId = params.get('group') || ''
  const query = (params.get('q') || '').trim().toLocaleLowerCase()
  const page = params.get('page') || '1'
  if (query.length > 200 || (groupId && query) || !/^\d{1,5}$/u.test(page) || Number(page) < 1) {
    throw mapRequestError(400, '测试流程查询范围无效')
  }
  let map
  try {
    map = await readDevQaTestingProcessMap(projectRoot)
  } catch {
    throw mapRequestError(503, '当前执行端无法读取完整测试流程登记，请重试')
  }
  if (groupId) {
    const current = map.groups.find(({ id }) => id === groupId)
    if (!current) throw mapRequestError(404, '测试流程未登记')
    return { group: current }
  }
  if (query) {
    const words = query.split(/\s+/u)
    const rows = map.groups.flatMap((current) => current.processes.flatMap((entry) => entry.steps.flatMap((item) => {
      const text = [current.label, entry.label, item.title, ...item.before, ...item.actions, ...item.expected, ...item.sources].join(' ').toLocaleLowerCase()
      if (!words.every((word) => text.includes(word))) return []
      return [{ group: current.id, groupLabel: current.label, process: entry.id, processLabel: entry.label, step: item.id, label: item.title }]
    })))
    const pageSize = 20
    const currentPage = Math.min(Number(page), Math.max(1, Math.ceil(rows.length / pageSize)))
    return { matches: rows.slice((currentPage - 1) * pageSize, currentPage * pageSize), total: rows.length, page: currentPage, pageSize }
  }
  return {
    groups: map.groups.map(({ id, label, processes }) => ({
      id, label, processCount: processes.length, stepCount: processes.reduce((count, entry) => count + entry.steps.length, 0),
      scenarioCount: processes.reduce((count, entry) => count + (entry.chain?.scenarioCount || 0), 0),
    })),
    sources: map.sources,
  }
}

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { diagnosticVerdict, getQualityGateProfileLabel, plannedChecks } from './qualityGatePresentation.mjs'

import {
  DEFAULT_VIEW,
  DEV_QUALITY_GATE_API_PATH,
  DEV_QUALITY_GATES_ROUTE,
  QUERY_KEYS,
  VIEW_ITEMS,
  getQualityGateViewGroup,
  selectGateRules,
  getQualityGateViewGroups,
  getQualityGateEnvironment,
  VIEW_KEYS,
  VIEW_QUERY_KEYS,
  buildQualityGateCoverageMatrix,
  buildQualityGateViewSearch,
  createDevQualityGateClient,
  formatQualityGateDuration,
  getQualityGateFlowSegments,
  getQualityGateStageLabel,
  getQualityGateStatusMeta,
  normalizeDevQualityGateGaps,
  normalizeDevQualityGateSummary,
  parseQualityGateSearch,
  projectCurrentQualityGateProof,
  selectDisplayedQualityGateOperation,
} from './devQualityGates.mjs'

const OPERATION_ID = '11111111-1111-4111-8111-111111111111'
const REQUEST_ID = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-08-09T08:00:00.000Z'

test('选测分布分开显示静态步骤、专项和完整门禁，保留没有独立检查的范围', () => {
  const distribution = plannedChecks({
    affectedScopes: ['T0', 'T1', 'T5'],
    commands: [{ scope: 'T0' }, { scope: 'T0' }, { scope: 'LOCAL_FULL' }],
    followUps: [{ scope: 'T5' }],
  })
  assert.deepEqual(distribution.map(({ key, checks, reviews }) => [key, checks, reviews]), [
    ['T0', 2, 0], ['T1', 0, 0], ['T5', 0, 1], ['LOCAL_FULL', 1, 0],
  ])
  assert.equal(distribution[2].label, '页面与浏览器')
})

test('自动匹配同版计划，隔离历史、失败和未完成清理的诊断', () => {
  const repository = { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: true }
  const plan = { repository, changedCount: 2, localGate: 'focused' }
  const summary = { repository, environment: { disposableDatabaseReady: true } }
  const operation = { displayContext: 'current-proof', status: 'passed', receipt: { status: 'passed' }, cleanup: { status: 'complete' } }
  const evaluate = (options) => diagnosticVerdict({ summary, plan, ...options })
  assert.equal(evaluate({}).title, '已按改动选测')
  const full = evaluate({ plan: { ...plan, localGate: 'full' } })
  assert.equal(full.title, '涉及完整验证')
  assert.equal(full.advice, '如需执行完整诊断，须先在当前会话确认授权。')
  assert.equal(evaluate({ plan: null, planFailed: true }).title, '选测范围读取失败')
  assert.equal(evaluate({ operation }).tone, 'success')
  for (const key of Object.keys(repository)) {
    const changed = evaluate({ operation, plan: { ...plan, repository: { ...repository, [key]: key === 'dirty' ? false : 'different' } } })
    assert.equal(changed.title, '工作区已变化')
    assert.equal(changed.plan, null)
  }
  assert.equal(evaluate({ operation, failed: true }).tone, 'error')
  assert.equal(evaluate({ operation, pending: true }).plan, null)
  assert.equal(evaluate({ operation: { ...operation, displayContext: 'history' } }).title, '已按改动选测')
  assert.equal(evaluate({ operation: { ...operation, status: 'running' } }).title, '诊断进行中')
  assert.equal(evaluate({ operation: { ...operation, status: 'failed' } }).tone, 'error')
  assert.equal(evaluate({ operation: { ...operation, cleanup: { status: 'failed' } } }).title, '清理未完成')
  assert.equal(evaluate({ operation: { ...operation, receipt: null } }).title, '本次结果未证明')
})

test('diagnostic headings and execution tracks share the same execution-side labels', () => {
  assert.equal(getQualityGateProfileLabel('full'), '本机完整诊断')
  assert.equal(getQualityGateProfileLabel('strict'), '本机严格诊断')
  assert.equal(getQualityGateProfileLabel('full', true), '服务端完整诊断')
  assert.equal(getQualityGateProfileLabel('strict', true), '服务端严格诊断')
  assert.equal(getQualityGateProfileLabel('unknown', true), '未登记门禁')
})

test('quality views separate workspace checks, and shared rules', () => {
  assert.deepEqual(getQualityGateViewGroups().map(({ value }) => value), ['workspace', 'closeout'])
  assert.deepEqual(VIEW_KEYS.map(getQualityGateViewGroup), ['run', 'governance', 'workspace', 'gaps'])
  for (const view of VIEW_KEYS) {
    assert.equal(parseQualityGateSearch(new URLSearchParams({ view })).view, view)
  }
  assert.equal(getQualityGateViewGroups()[0].label, '本地检查')
  assert.equal(getQualityGateViewGroups(true)[0].label, '服务端检查')
  for (const standalone of [false, true]) {
    assert.equal(getQualityGateEnvironment('governance', standalone).kind, 'reference')
    assert.equal(getQualityGateEnvironment('run', standalone).kind, standalone ? 'server' : 'local')
    assert.equal(getQualityGateEnvironment('gaps', standalone).kind, standalone ? 'server' : 'local')
  }
})

function operation(overrides = {}) {
  return {
    kind: 'plush.dev-quality-gate-operation-public',
    id: OPERATION_ID,
    profile: 'strict',
    repository: {
      commit: 'a'.repeat(40),
      dirty: false,
      fingerprint: 'b'.repeat(64),
    },
    status: 'running',
    stage: 'preparing',
    stageTimings: [],
    receipt: null,
    cleanup: { status: 'pending', message: '等待运行结束后清理' },
    firstFailure: '',
    cancelRequestedAt: null,
    revision: 2,
    createdAt: NOW,
    updatedAt: NOW,
    finishedAt: null,
    message: '正在准备严格门禁',
    ...overrides,
  }
}

function summary(overrides = {}) {
  const currentOperation = operation()
  return {
    kind: 'plush.dev-quality-gates-summary',
    browserEnvironment: {
      playwrightVersion: '1.60.0',
      chromiumVersion: '150.0.1234.5',
      installedPlaywright: '1.60.0',
      installedChrome: '148.0.1234.6',
      chromiumRun: null,
      chromeRun: null,
    },
    generatedAt: NOW,
    repository: currentOperation.repository,
    environment: {
      disposableDatabaseReady: true,
      message: '一次性数据库环境已就绪',
    },
    busy: { active: true, kind: 'quality', profile: 'strict' },
    profiles: {
      full: {
        timeoutMs: 5_400_000,
        stages: [
          {
            id: 'environment_profile',
            label: '环境与工具链准备',
            parallel: false,
          },
        ],
        substeps: {},
      },
      strict: {
        timeoutMs: 10_800_000,
        stages: [
          {
            id: 'strict_profile',
            label: '严格门禁配置',
            parallel: false,
          },
        ],
        substeps: {},
      },
    },
    currentOperation,
    operations: [currentOperation],
    proofs: {
      full: {
        profile: 'full',
        status: 'missing',
        current: false,
        releaseEligible: false,
        reused: false,
        receipt: null,
      },
      strict: {
        profile: 'strict',
        status: 'missing',
        current: false,
        releaseEligible: false,
        reused: false,
        receipt: null,
      },
    },
    status: {
      tone: 'info',
      title: '严格门禁正在运行',
      description: '正在准备严格门禁',
      recommendation: '等待当前运行结束。',
      releaseEligible: false,
      notProven: ['目标环境发布', '客户 UAT'],
    },
    ...overrides,
  }
}

test('quality gap protocol separates affected scopes from the local gate', () => {
  const gaps = normalizeDevQualityGateGaps({
    kind: 'plush.quality-gate-gap-analysis',
    range: 'current',
    risk: 'all',
    changedCount: 1,
    affectedScopes: ['T0', 'T5'],
    maxAffectedScope: 'T5',
    localGate: 'full',
    matched: false,
    categories: [],
    boundaries: ['本地门禁不等于发布证据'],
  })
  assert.deepEqual(gaps.affectedScopes, ['T0', 'T5'])
  assert.equal(gaps.localGate, 'full')
  assert.throws(
    () =>
      normalizeDevQualityGateGaps({
        ...gaps,
        kind: 'invalid-quality-gap-analysis',
      }),
    /quality gaps are invalid/u
  )
})

function receipt(overrides = {}) {
  return {
    profile: 'strict',
    status: 'passed',
    gitCommit: 'a'.repeat(40),
    treeState: 'clean',
    durationMs: 2000,
    finishedAt: NOW,
    executed: 12,
    passed: 12,
    failed: 0,
    skipped: 0,
    environmentFingerprint: 'c'.repeat(64),
    bottleneckStageId: 'web',
    stageTimings: [
      {
        id: 'web',
        label: 'Web 测试与生产构建',
        status: 'passed',
        startedAt: '2026-08-09T07:59:58.000Z',
        finishedAt: NOW,
        durationMs: 2000,
      },
    ],
    ...overrides,
  }
}

test('quality gates config: route, four views and per-view query contracts stay stable', () => {
  assert.equal(DEV_QUALITY_GATES_ROUTE, '/__dev/quality-gates')
  assert.equal(DEFAULT_VIEW, 'governance')
  assert.deepEqual(VIEW_KEYS, ['run', 'governance', 'checks', 'gaps'])
  assert.deepEqual(
    VIEW_ITEMS.map((item) => item.label),
    ['诊断记录', '门禁目录', '门禁证据', '改动缺口']
  )
  assert.deepEqual(QUERY_KEYS, {
    view: 'view',
    guide: 'guide',
    profile: 'profile',
    operation: 'operation',
    q: 'q',
    filter: 'filter',
    range: 'range',
    risk: 'risk',
  })
  assert.deepEqual(VIEW_QUERY_KEYS, {
    run: ['view', 'profile', 'operation'],
    governance: ['view', 'q', 'filter', 'guide'],
    checks: ['view', 'q', 'filter'],
    gaps: ['view', 'range', 'risk'],
  })
})

test('quality gates config: deep links restore each view and switching drops foreign query', () => {
  assert.deepEqual(parseQualityGateSearch(''), {
    valid: true,
    canonicalMissingView: true,
    issues: [],
    view: 'governance',
    values: { view: 'governance', guide: 'catalog', q: '', filter: 'all' },
  })
  assert.equal(parseQualityGateSearch('?view=server').canonicalSearch, '?view=governance')
  assert.equal(
    buildQualityGateViewSearch('run', {
      profile: 'strict',
      operation: OPERATION_ID,
      q: 'must not leak',
    }),
    `?view=run&profile=strict&operation=${OPERATION_ID}`
  )
  assert.equal(
    buildQualityGateViewSearch('checks', {
      q: '迁移',
      filter: 'attention',
      operation: OPERATION_ID,
    }),
    '?view=checks&q=%E8%BF%81%E7%A7%BB&filter=attention'
  )
  assert.equal(
    buildQualityGateViewSearch('gaps', {
      range: 'staged',
      risk: 'high',
      profile: 'strict',
    }),
    '?view=gaps&range=staged&risk=high'
  )
})

test('quality gates config: unknown, repeated, stale and cross-view query fail closed', () => {
  for (const search of [
    '?view=unknown',
    '?view=run&view=gaps',
    '?view=run&command=rm',
    '?view=run&q=wrong-view',
    '?view=server&profile=strict',
    '?view=server&serverView=unknown',
    `?view=governance&operation=${OPERATION_ID}`,
    '?view=gaps&risk=critical',
  ]) {
    assert.equal(parseQualityGateSearch(search).valid, false, search)
  }
  assert.equal(
    parseQualityGateSearch(`?view=run&operation=${OPERATION_ID}`, {
      operationIds: [],
    }).valid,
    false
  )
  assert.equal(
    parseQualityGateSearch(`?view=run&operation=${OPERATION_ID}`, {
      operationIds: [OPERATION_ID],
    }).valid,
    true
  )
})

test('quality gates config: duration presentation is bounded', () => {
  assert.equal(formatQualityGateDuration(704_000), '11 分 44 秒')
  assert.equal(formatQualityGateDuration(3_661_000), '1 小时 1 分 1 秒')
  assert.equal(formatQualityGateDuration(null), '尚无可用耗时记录')
})

test('quality gates config: every operation status and stage label has a safe Chinese presentation', () => {
  const statuses = [
    'queued',
    'running',
    'cancelling',
    'passed',
    'failed',
    'cancelled',
    'timed_out',
    'blocked',
    'not_proven',
    'missing',
    'stale',
  ]
  for (const status of statuses) {
    assert.match(getQualityGateStatusMeta(status).label, /[\u4e00-\u9fff]/u)
  }
  assert.equal(
    getQualityGateStageLabel({ id: 'web', label: 'raw-web-label' }, [
      { id: 'web', label: 'Web 测试与生产构建' },
    ]),
    'Web 测试与生产构建'
  )
  assert.equal(
    getQualityGateStageLabel({ id: 'future_stage', label: 'future_stage' }, [
      { id: 'web', label: 'Web 测试与生产构建' },
    ]),
    '未登记阶段'
  )
})

test('quality gates config: flow segments derive strict additions and the shared full suffix', () => {
  const profiles = {
    full: {
      stages: [
        { id: 'environment_profile', label: '环境与工具链准备' },
        { id: 'web', label: 'Web 测试与生产构建' },
      ],
    },
    strict: {
      stages: [
        { id: 'strict_profile', label: '严格门禁配置' },
        { id: 'shellcheck', label: 'Shell 静态检查' },
        { id: 'environment_profile', label: '环境与工具链准备' },
        { id: 'web', label: 'Web 测试与生产构建' },
      ],
    },
  }

  assert.deepEqual(
    getQualityGateFlowSegments(profiles, 'strict').map((segment) => ({
      id: segment.id,
      scopeLabel: segment.scopeLabel,
      stageIds: segment.stages.map((stage) => stage.id),
    })),
    [
      {
        id: 'strict-extra',
        scopeLabel: '仅 strict',
        stageIds: ['strict_profile', 'shellcheck'],
      },
      {
        id: 'full-core',
        scopeLabel: 'full / strict 共用',
        stageIds: ['environment_profile', 'web'],
      },
    ]
  )
  assert.equal(getQualityGateFlowSegments(profiles, 'full')[0].id, 'full-core')
  assert.equal(
    getQualityGateFlowSegments(profiles, 'full')[0].scopeLabel,
    'full / strict 共用'
  )
  assert.deepEqual(getQualityGateFlowSegments(profiles, 'release'), [])
  assert.deepEqual(getQualityGateFlowSegments({}, 'strict'), [])
})

test('quality gates config: coverage matrix keeps missing and not-applicable cells explicit', () => {
  const matrix = buildQualityGateCoverageMatrix([
    {
      key: 'frontend',
      label: '前端页面',
      highRisk: false,
      gateResults: [
        { gateKey: 'browser', label: '真实浏览器', status: 'current' },
        { gateKey: 'full', label: '完整门禁', status: 'stale' },
      ],
    },
    {
      key: 'database',
      label: '数据库',
      highRisk: true,
      gateResults: [
        { gateKey: 'strict', label: '严格门禁', status: 'missing' },
      ],
    },
  ])
  assert.deepEqual(
    matrix.gates.map((gate) => gate.key),
    ['browser', 'full', 'strict']
  )
  assert.deepEqual(
    matrix.rows[1].cells.map((cell) => cell.status),
    ['not_applicable', 'not_applicable', 'missing']
  )
})

test('browser reports reject inconsistent counts, extra details and unsafe version text', () => {
  const run = {
    browserVersion: '150.0.1234.5',
    playwrightVersion: '1.60.0',
    recordedAt: NOW,
    selectedCount: 2,
    passed: 1,
    failed: 1,
  }
  const read = (changes) => normalizeDevQualityGateSummary(summary({
    browserEnvironment: { ...summary().browserEnvironment, chromeRun: { ...run, ...changes } },
  })).browserEnvironment
  assert.deepEqual(read({}).chromeRun, run)
  for (const changes of [{ selectedCount: 1 }, { passed: -1 }, { failed: 0.2 },
    { error: 'raw' }, { recordedAt: 'unknown' }, { browserVersion: 'not a version' }]) {
    assert.throws(() => read(changes), /browser run/u)
  }
  const previous = summary()
  delete previous.browserEnvironment
  assert.equal(normalizeDevQualityGateSummary(previous).browserEnvironment, undefined)
})

test('CI and diagnostics can read the same QA lock as the active test runner', () => {
  for (const profile of ['production-cycle', 'rpc-examples', 'business-consistency', 'chain-rules', 'named-web']) {
    const busy = { active: true, kind: 'testing', profile }
    assert.deepEqual(normalizeDevQualityGateSummary(summary({ busy })).busy, busy)
  }
  for (const busy of [
    { active: true, kind: 'testing', profile: 'unknown' },
    { active: true, kind: 'unknown', profile: 'fast' },
    { active: false, kind: 'testing', profile: 'fast' },
  ]) assert.throws(() => normalizeDevQualityGateSummary(summary({ busy })), /busy/u)
})

test('quality gates config: summary preserves one shared operation truth', () => {
  const normalized = normalizeDevQualityGateSummary(summary())
  assert.equal(normalized.currentOperation.id, OPERATION_ID)
  assert.equal(normalized.operations[0].id, OPERATION_ID)
  assert.equal(normalized.repository.commit, 'a'.repeat(40))
  assert.equal(normalized.busy.kind, 'quality')
  assert.deepEqual(normalized.profiles.strict.substeps, {})
  assert.equal('serverEvidence' in normalized, false)
  for (const scope of ['status', 'strict']) {
    const forged = summary()
    const projection = scope === 'status' ? forged.status : forged.proofs.strict
    projection.releaseEligible = true
    assert.throws(() => normalizeDevQualityGateSummary(forged))
  }
  assert.throws(
    () =>
      normalizeDevQualityGateSummary(
        summary({ currentOperation: operation({ id: REQUEST_ID }) })
      ),
    /inconsistent/u
  )
  assert.throws(() => normalizeDevQualityGateSummary(summary({ serverEvidence: {} })))
})

test('quality gates config: current formal proof wins over unrelated history', () => {
  const currentRepository = {
    commit: 'a'.repeat(40),
    dirty: false,
    fingerprint: 'd'.repeat(64),
  }
  const historical = operation({
    status: 'passed',
    finishedAt: NOW,
    receipt: receipt({ gitCommit: 'e'.repeat(40) }),
    repository: {
      commit: 'e'.repeat(40),
      dirty: true,
      fingerprint: 'f'.repeat(64),
    },
  })
  const currentSummary = summary({
    repository: currentRepository,
    currentOperation: null,
    operations: [historical],
    busy: { active: false, kind: '', profile: '' },
    proofs: {
      full: {
        profile: 'full',
        status: 'missing',
        current: false,
        releaseEligible: false,
        reused: false,
        receipt: null,
      },
      strict: {
        profile: 'strict',
        status: 'passed',
        current: true,
        releaseEligible: false,
        reused: true,
        receipt: receipt(),
      },
    },
  })

  const projected = projectCurrentQualityGateProof(currentSummary, 'strict')
  assert.equal(projected.proofOnly, true)
  assert.equal(projected.repository.fingerprint, currentRepository.fingerprint)
  assert.equal(projected.message.includes('当前版本'), true)
  assert.equal(
    selectDisplayedQualityGateOperation(currentSummary).displayContext,
    'current-proof'
  )
  assert.equal(
    selectDisplayedQualityGateOperation(currentSummary, {
      operationId: historical.id,
    }).displayContext,
    'history'
  )
  const selectedHistory = selectDisplayedQualityGateOperation(currentSummary, {
    operationId: historical.id,
  })
  assert.match(selectedHistory.message, /不代表当前版本/u)
  assert.notEqual(selectedHistory.message, historical.message)
  assert.equal(historical.message, '正在准备严格门禁')

  const historyOnlySummary = summary({
    repository: currentRepository,
    currentOperation: null,
    operations: [historical],
    busy: { active: false, kind: '', profile: '' },
  })
  const defaultHistory = selectDisplayedQualityGateOperation(
    historyOnlySummary,
    { profile: 'strict' }
  )
  assert.equal(defaultHistory.displayContext, 'history')
  assert.match(defaultHistory.message, /当前仓库身份的正式回执/u)
})

test('本机诊断客户端只查证据，运行中也不申请操作会话或发起写请求', async () => {
  const calls = []
  const client = createDevQualityGateClient({
    fetchImpl: async (url, options) => {
      calls.push({ url, method: options.method, body: options.body })
      return { ok: true, json: async () => summary() }
    },
  })
  assert.deepEqual(Object.keys(client).sort(), ['gaps', 'governance', 'summary'])
  const result = await client.summary()
  assert.equal(result.currentOperation.id, OPERATION_ID)
  assert.deepEqual(calls, [{ url: DEV_QUALITY_GATE_API_PATH, method: 'GET', body: undefined }])
})

test('quality gates page contract reuses DevTaskNav and a single page polling owner', () => {
  const pageSource = readFileSync(
    new URL('../pages/DevQualityGatesPage.jsx', import.meta.url),
    'utf8'
  )
  const taskNavSource = readFileSync(
    new URL('../components/DevTaskNav.jsx', import.meta.url),
    'utf8'
  )
  const sources = {
    page: pageSource,
    presentation: readFileSync(new URL('./qualityGatePresentation.mjs', import.meta.url), 'utf8'),
    execution: readFileSync(new URL('../components/quality-gates/QualityGateExecutionFlow.jsx', import.meta.url), 'utf8'),
    charts: readFileSync(new URL('../components/quality-gates/QualityGateEvidenceCharts.jsx', import.meta.url), 'utf8'),
    run: readFileSync(new URL('../components/quality-gates/QualityGateRunView.jsx', import.meta.url), 'utf8'),
    governance: readFileSync(new URL('../components/quality-gates/QualityGateGovernanceViews.jsx', import.meta.url), 'utf8'),
    context: readFileSync(new URL('../components/quality-gates/QualityGateContextStrip.jsx', import.meta.url), 'utf8'),
  }
  const assertNoSourceMatches = (pattern) => {
    for (const moduleSource of Object.values(sources)) assert.doesNotMatch(moduleSource, pattern)
  }
  for (const [name, moduleSource] of Object.entries(sources)) {
    if (name !== 'page') {
      assert.doesNotMatch(
        moduleSource,
        /\b(?:setInterval|createDevQualityGateClient)\s*\(/u,
        `${name} keeps requests and polling with the page owner`
      )
    }
  }

  const checks = readFileSync(new URL('../components/DevCiNavigation.jsx', import.meta.url), 'utf8')
  assert.match(sources.page, /<DevQualityChecksNavigation/u)
  assert.match(checks, /<DevTaskNav[\s\S]*?idPrefix="quality-gates-group"/u)
  assert.doesNotMatch(sources.page, /<ServerCiEvidencePanel/u)
  assert.equal((sources.page.match(/setInterval\(/gu) || []).length, 1)
  assert.match(sources.page, /AbortController/u)
  assert.match(sources.page, /viewState\.key === viewKey/u)
  assert.match(sources.page, /data=\{activeViewState\.data\}/u)
  assert.match(sources.page, /selectDisplayedQualityGateOperation/u)
  assert.match(sources.presentation, /getQualityGateFlowSegments/u)
  assert.match(sources.execution, /<ol/u)
  assert.match(sources.execution, /aria-current=/u)
  assert.match(sources.execution, /静态工作原理，不代表当前运行状态/u)
  assert.match(sources.charts, /buildQualityGateCoverageMatrix/u)
  assert.match(sources.execution, /当前正式回执/u)
  assertNoSourceMatches(/serverEvidence|重新读取 CI|提交检查依据/u)
  assert.match(sources.run, /历史诊断回执/u)
  assert.match(sources.run, /aria-label="本次选测"/u)
  assertNoSourceMatches(/手动干预|启动所选诊断|取消运行|诊断范围|client\.(?:start|cancel)\(/u)
  assert.match(sources.run, /本机最近诊断/u)
  assertNoSourceMatches(/严格门禁：发版前验证/u)
  assertNoSourceMatches(/Fixed quality evidence/u)
  assert.match(taskNavSource, /aria-controls/u)
  assert.match(taskNavSource, /-panel-/u)
})

test('quality summary, governance and gap reads have bounded deadlines', async () => {
  const calls = []
  const client = createDevQualityGateClient({
    timeoutMs: 5,
    fetchImpl: (url, options) => {
      calls.push({ url, method: options.method })
      return new Promise(() => {})
    },
  })
  for (const read of [client.summary, client.governance, client.gaps]) {
    await assert.rejects(read(), { name: 'TimeoutError' })
  }
  assert.deepEqual(calls.map(({ url }) => url), [
    DEV_QUALITY_GATE_API_PATH,
    `${DEV_QUALITY_GATE_API_PATH}/governance?filter=relevant`,
    `${DEV_QUALITY_GATE_API_PATH}/gaps?range=current&risk=all`,
  ])
  assert(calls.every(({ method }) => method === 'GET'))
})

test('quality rules subviews are URL-backed and reject unrelated or duplicate parameters', () => {
  for (const guide of ['catalog', 'hooks', 'flows']) {
    const search = buildQualityGateViewSearch('governance', { guide, filter: 'all', q: '权限' })
    const parsed = parseQualityGateSearch(search)
    assert.equal(parsed.valid, true)
    assert.equal(parsed.values.guide, guide)
    assert.equal(parsed.values.q, '权限')
  }
  assert.equal(parseQualityGateSearch('?view=governance').values.guide, 'catalog')
  const retired = parseQualityGateSearch('?view=governance&guide=tests&filter=all')
  assert.equal(retired.valid, true)
  assert.equal(retired.values.guide, 'catalog')
  assert.equal(retired.canonicalSearch, '?view=governance&guide=catalog&filter=all')
  assert.equal(parseQualityGateSearch('?view=governance&guide=tests&guide=hooks').valid, false)
  const review = parseQualityGateSearch('?view=governance&filter=all&guide=review&q=CI')
  assert.equal(review.valid, true)
  assert.equal(review.values.guide, 'flows')
  assert.equal(review.canonicalSearch, '?view=governance&filter=all&guide=flows&q=CI')
  assert.equal(parseQualityGateSearch('?view=governance&guide=review&guide=hooks').valid, false)
  assert.equal(parseQualityGateSearch('?view=governance&guide=unknown').valid, false)
  assert.equal(parseQualityGateSearch('?view=governance&guide=hooks&guide=flows').valid, false)
  assert.equal(parseQualityGateSearch('?view=run&guide=hooks').valid, false)
})

test('通用目录只按规则定义筛选，不合成本机回执', () => {
  const rows = selectGateRules(parseQualityGateSearch('').values)
  assert.ok(rows.length > 1)
  assert.ok(rows.every((row) => row.blocks && !('current' in row) && !('statistics' in row)))
  for (const filter of ['full', 'strict']) {
    assert.deepEqual(selectGateRules({ filter, q: '' }), rows.filter((row) => row.profiles.includes(filter)))
  }
  assert.ok(selectGateRules({ filter: 'all', q: '完整门禁' }).some((row) => row.key === 'full'))
  assert.equal(parseQualityGateSearch('?view=governance&filter=attention').valid, false)
  assert.equal(parseQualityGateSearch('?view=checks&filter=attention').valid, true)
})

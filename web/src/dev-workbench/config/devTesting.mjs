import { DEV_QUALITY_ROUTE, DEV_TESTING_NAV_ITEMS, DEV_TESTING_ROUTE } from './devRoutes.mjs'

export { DEV_TESTING_ROUTE }
export const DEV_TESTING_STRATEGY_SOURCE_PATH = 'docs/engineering/testing/自动化测试策略.md'
export const DEV_TESTING_COVERAGE_API_PATH = '/__dev/api/qa/coverage'
export const DEV_TESTING_COVERAGE_SNAPSHOT_API_PATH = `${DEV_TESTING_COVERAGE_API_PATH}/snapshot`
export const DEV_TESTING_COVERAGE_REPORT_SCHEMA =
  'plush-test-coverage-report/v1'
export const DEV_TESTING_COVERAGE_COLLECT_COMMAND =
  'node scripts/qa/test-coverage-collect.mjs --profile baseline --write'
export const DEV_TESTING_COVERAGE_SECTION_QUERY_KEY = 'coverage'
export const DEV_TESTING_FULL_ACCEPTANCE_VIEW = 'full-acceptance'

const TESTING_REPORT_VIEWS = new Set([
  'consistency',
  'archive', 'coverage', 'pressure', 'server', 'guide', 'closeout',
  'source-cases', 'acceptance-matrix', 'data-records', 'data-coverage', DEV_TESTING_FULL_ACCEPTANCE_VIEW,
])

export function resolveDevTestingView(search) {
  const view = search.get('view')
  if (view === 'server' && search.get('section') !== 'targets') return 'overview'
  if (view === 'round' || view === 'results' || (!view && search.has('round'))) return 'archive'
  if (view === 'tiers' || view === 'commands') return 'guide'
  if (view === 'case-library') return 'coverage'
  return TESTING_REPORT_VIEWS.has(view) ? view : 'overview'
}

export function resolveDevTestingServerSection(search) {
  return search.get('section') === 'targets' ? 'targets' : null
}

export function resolveDevTestingPage(search, hash = '') {
  const view = resolveDevTestingView(search, hash)
  const key = view === 'coverage' && parseDevTestingCoverageSection(search) === 'rules' ? 'rules' : view
  const label = DEV_TESTING_NAV_ITEMS.find((item) => item.key === key)?.label || 'Git 收口检查'
  return { view, key, label }
}

export function resolveDevTestingNavKey(pathname, search = '', hash = '') {
  if (pathname === DEV_TESTING_ROUTE || pathname === DEV_QUALITY_ROUTE) {
    return resolveDevTestingPage(new URLSearchParams(search), hash).key
  }
  return DEV_TESTING_NAV_ITEMS.find((item) => item.route === pathname)?.key
}

export function getDevTestingEnvironment(view, standalone = false) {
  if (view === 'server') {
    return {
      kind: 'server',
      label: '报告来源：目标环境',
      detail: '按登记目标核对运行版本与部署回执。',
    }
  }
  if (view === 'guide') {
    return {
      kind: 'reference',
      label: '通用指引',
      detail: '测试方法与判定口径，适用于本地和服务器。',
    }
  }
  if (view === 'coverage' || view === 'chains') {
    return {
      kind: standalone ? 'server' : 'local',
      label: standalone ? '报告来源：服务器控制台' : '报告来源：本地控制台',
      detail: `读取${standalone ? '本服务' : '本机'}保存的${view === 'chains' ? '链路实跑批次与原始证据' : '当前工作区及历史隔离报告'}；原始执行环境和范围按报告内证据核对。`,
    }
  }
  return {
    kind: standalone ? 'server' : 'local',
    label: standalone ? '服务器控制台' : '本地开发机',
    detail: view === 'pressure'
      ? `压力测试在${standalone ? '本服务的' : '本机'}隔离环境执行；历史报告按记录的运行条件核对。`
      : view === 'closeout'
          ? `核对${standalone ? '服务器' : '本地'}工作区的 Git 接线；提交和推送分别授权。`
          : standalone
            ? '本服务的项目专项与历史报告；目标环境回执见「环境核验」。'
            : '本地执行入口与本机保存的历史报告；服务器结果单独核对。',
  }
}

export const DEV_TESTING_COVERAGE_SECTIONS = Object.freeze([
  Object.freeze({ value: 'code', label: '代码覆盖' }),
  Object.freeze({ value: 'business', label: '业务场景' }),
  Object.freeze({ value: 'rules', label: '关键规则' }),
  Object.freeze({ value: 'gates', label: '门禁结果' }),
  Object.freeze({ value: 'acceptance', label: '运行与验收' }),
])
// 保留既有导出名；该命令只聚合采集器已经生成的证据。
export const DEV_TESTING_COVERAGE_WRITE_COMMAND =
  'node scripts/qa/test-coverage-report.mjs --write'

export const DEV_TESTING_COVERAGE_ACCEPTANCE_ITEMS = Object.freeze([
  Object.freeze({ key: 'postgres', label: 'PostgreSQL' }),
  Object.freeze({ key: 'browser', label: '浏览器回归 / Browser' }),
  Object.freeze({ key: 'readiness', label: '验收就绪 / Readiness' }),
  Object.freeze({
    key: 'targetEnvironment',
    label: '目标环境 / Target Environment',
  }),
  Object.freeze({ key: 'uat', label: '客户验收 / UAT' }),
])

const coverageDomainNames = new Map([
  ['master-data', '主数据'],
  ['source-documents', '来源单据'],
  ['fact-inventory', '库存事实'],
  ['fact-purchase', '采购事实'],
  ['fact-quality', '质检事实'],
  ['fact-production', '生产事实'],
  ['fact-outsourcing', '委外事实'],
  ['fact-shipment', '出货事实'],
  ['fact-finance', '财务事实'],
  ['workflow', '协同工作流'],
  ['rbac-api', '权限与接口'],
  ['frontend', '前端'],
  ['print', '打印'],
  ['import', '导入'],
])

export function coverageDomainLabel({ key, label }) {
  const name = coverageDomainNames.get(key)
  return name && label !== name ? `${name} · ${label}` : label
}

export function parseDevTestingCoverageSection(searchParams) {
  const values = searchParams.getAll(DEV_TESTING_COVERAGE_SECTION_QUERY_KEY)
  return values.length === 1 &&
    DEV_TESTING_COVERAGE_SECTIONS.some(({ value }) => value === values[0])
    ? values[0]
    : 'code'
}

export function buildDevTestingCoverageSectionSummaries(report) {
  const groups = {
    code: [report?.codeCoverage?.go, report?.codeCoverage?.web],
    business: [
      report?.businessCoverage,
      ...(report?.businessCoverage?.domains || []),
    ],
    gates: report?.gates || [],
    acceptance: report?.acceptance ? DEV_TESTING_COVERAGE_ACCEPTANCE_ITEMS.map(({ key, label }) =>
      report.acceptance[key] || { key, label, status: 'not_collected', counts: {}, metrics: {}, scenarios: [] }
    ) : [],
  }
  return DEV_TESTING_COVERAGE_SECTIONS.map((section) => {
    if (section.value === 'rules') return { ...section, status: null, items: [] }
    const items = groups[section.value].filter((item) => hasCoverageResult(item) ||
      section.value === 'acceptance' && ['missing', 'not_collected', 'not_applicable'].includes(item?.status))
    const statuses = items
      .map((item) => item?.status || 'not_collected')
      .filter((status) => status !== 'not_applicable')
    let status = 'not_collected'
    if (statuses.length > 0) {
      status =
        ['failed', 'blocked', 'stale', 'skipped'].find((value) =>
          statuses.includes(value)
        ) ||
        (statuses.every((value) => value === statuses[0])
          ? statuses[0]
          : statuses.every((value) => value === 'passed' || value === 'collected')
            ? 'collected' : 'partial')
    } else if (items.length > 0) {
      status = 'not_applicable'
    }
    return { ...section, status, items }
  })
}

function hasCoverageResult(item) {
  return Boolean(item && (
    item.required === true ||
    ['failed', 'blocked', 'skipped', 'stale'].includes(item.status) ||
    Object.values(item.metrics || {}).some(({ collected }) => collected) ||
    Object.entries(item.counts || {}).some(([key, value]) => key !== 'total' && value > 0) ||
    item.scenarios?.some(({ status, matchedTests }) => matchedTests?.length || ['failed', 'blocked', 'skipped'].includes(status))
  ))
}

const COVERAGE_STATUS_META = Object.freeze({
  current: Object.freeze({ label: '当前报告 / Current', tone: 'success' }),
  collected: Object.freeze({ label: '已采集 / Collected', tone: 'primary' }),
  passed: Object.freeze({ label: '通过 / Passed', tone: 'success' }),
  partial: Object.freeze({ label: '部分覆盖 / Partial', tone: 'warning' }),
  stale: Object.freeze({ label: '报告过期 / Stale', tone: 'warning' }),
  missing: Object.freeze({ label: '报告缺失 / Missing', tone: 'default' }),
  failed: Object.freeze({ label: '失败 / Failed', tone: 'danger' }),
  skipped: Object.freeze({ label: '已跳过 / Skipped', tone: 'warning' }),
  blocked: Object.freeze({ label: '受阻 / Blocked', tone: 'danger' }),
  not_applicable: Object.freeze({ label: '不适用 / N/A', tone: 'default' }),
  not_collected: Object.freeze({
    label: '未采集 / Not collected',
    tone: 'default',
  }),
})

const COVERAGE_STATUS_ALIASES = Object.freeze({
  collected: 'collected',
  passed: 'passed',
  partial: 'partial',
  stale: 'stale',
  missing: 'missing',
  failed: 'failed',
  skipped: 'skipped',
  blocked: 'blocked',
  not_applicable: 'not_applicable',
  not_collected: 'not_collected',
})

const COVERAGE_POLICY_LABELS = Object.freeze({
  businessContracts: '适用业务合同与关键场景',
  businessScenarios: '适用业务合同与关键场景',
  changedBusinessLogic: '新增或修改关键业务逻辑',
  codeCoverage: '新增或修改关键业务逻辑',
  repositoryBaseline: '仓库整体覆盖基线',
  requiredGates: '本轮必跑 T0-T8',
  runtimeAcceptance: '运行态与验收',
})

export function isDevTestingEnabled(env = import.meta.env) {
  return env?.DEV === true
}

function normalizeText(value = '') {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripMarkdownInline(value = '') {
  return normalizeText(value)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim()
}

function splitMarkdownTableRow(row = '') {
  const cells = []
  let current = ''
  let inCode = false
  const source = String(row || '').trim()
  const startIndex = source.startsWith('|') ? 1 : 0
  const endIndex = source.endsWith('|') ? source.length - 1 : source.length

  for (let index = startIndex; index < endIndex; index += 1) {
    const char = source[index]
    const previous = source[index - 1]
    if (char === '`' && previous !== '\\') {
      inCode = !inCode
      current += char
      continue
    }
    if (char === '|' && !inCode && previous !== '\\') {
      cells.push(normalizeText(current))
      current = ''
      continue
    }
    current += char
  }
  cells.push(normalizeText(current))
  return cells
}

function isSeparatorRow(cells = []) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, '')))
}

function extractMarkdownSection(source = '', heading = '') {
  const text = String(source || '')
  const startIndex = text.indexOf(heading)
  if (startIndex < 0) {
    return ''
  }
  const afterHeading = text.slice(startIndex + heading.length)
  const endIndex = afterHeading.search(/\n##\s+/)
  return endIndex >= 0 ? afterHeading.slice(0, endIndex) : afterHeading
}

function parseMarkdownTable(source, heading, expectedHeaders) {
  const section = extractMarkdownSection(source, heading)
  const blocks = []
  let previous = false
  for (const line of section.split('\n').map((entry) => entry.trim())) {
    const row = line.startsWith('|') && line.endsWith('|')
    if (row) {
      if (!previous) blocks.push([])
      blocks.at(-1).push(splitMarkdownTableRow(line))
    }
    previous = row
  }
  const candidates = blocks.filter(([head]) => head.length === expectedHeaders.length &&
    head.every((cell, index) => stripMarkdownInline(cell) === expectedHeaders[index]))
  const tableRows = candidates.length === 1 ? candidates[0] : []
  if (tableRows.length < 3) {
    return { headers: [], rows: [] }
  }

  const headers = tableRows[0].map(stripMarkdownInline)
  const rows = tableRows.slice(2).filter((cells) => {
    return cells.length === headers.length && !isSeparatorRow(cells)
  })
  const complete =
    tableRows[1].length === headers.length &&
    isSeparatorRow(tableRows[1]) &&
    rows.length === tableRows.length - 2
  return { headers, rows, complete }
}

export function parseDevTestingStrategyGuide(source = '') {
  const tables = {
    changes: {
      heading: '## 测试方式 / Test Methods',
      headers: ['改动类型', '列名', '建议测试方式', '关注点'],
    },
    associations: {
      heading: '## 测试方式 / Test Methods',
      headers: ['测试方式', '关联验证用途', '可核对的内容'],
    },
    methods: {
      heading: '## 测试方式 / Test Methods',
      headers: ['测试方式', '适用场景', '当前入口', '结果边界'],
    },
    tools: {
      heading: '## 工具与框架 / Test Tools',
      headers: ['验证用途', '工具与框架', '对应证据'],
    },
    evidence: {
      heading: '## 证据分类 / Evidence Categories',
      headers: ['证据类别', '必要上下文', '能证明的范围', '不能替代'],
    },
    devices: {
      heading: '## 真机回归 / Real Device Regression',
      headers: ['场景', '操作范围', '判定与读回'],
    },
    growth: {
      heading: '## 增长、并发与事务验证 / Growth and Correctness',
      headers: ['能力', '检查与触发条件', '验证入口', '结论边界'],
    },
  }
  return Object.fromEntries(
    Object.entries(tables).map(([key, { heading, headers }]) => {
      const table = parseMarkdownTable(source, heading, headers)
      const rows = table.rows.map((cells) => cells.map(stripMarkdownInline))
      const labels = rows.map((cells) => cells[0])
      const valid =
        table.complete &&
        table.headers.length === headers.length &&
        headers.every((header, index) => table.headers[index] === header) &&
        rows.every((cells) => cells.every(Boolean)) &&
        new Set(labels).size === labels.length
      return [key, { headers, rows: valid ? rows : [] }]
    })
  )
}

// 方式名本身可能含顿号，跨表引用用中文逗号分隔，不依赖文档行序。
export function buildTestingSelection({ changes, associations, methods, tools }) {
  const split = (value) => value.split('，').map((name) => name.trim())
  const byMethod = new Map(associations.rows.map(([method, uses, proof]) => [
    method, { uses: split(uses), proof },
  ]))
  const options = changes.rows.map(([label, short, names, hint]) => ({
    label, short, methods: split(names), hint,
  }))
  const validReferences = (names, rows) => new Set(names).size === names.length &&
    names.every((name) => rows.some(([label]) => label === name))
  if (!options.length || !methods.rows.length ||
      new Set(options.map(({ short }) => short)).size !== options.length ||
      byMethod.size !== methods.rows.length ||
      !methods.rows.every(([name]) => byMethod.has(name) && validReferences(byMethod.get(name).uses, tools.rows)) ||
      !options.every((item) => validReferences(item.methods, methods.rows))) return null
  return { options, byMethod }
}

function coverageText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function coverageNumber(value) {
  if (value === '' || value === null || value === undefined) return null
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

function normalizeCoverageStatus(value) {
  const normalized = coverageText(value)
  return COVERAGE_STATUS_ALIASES[normalized] || 'not_collected'
}

function normalizeCoverageMetric(value) {
  if (typeof value === 'number' || typeof value === 'string') {
    const percentage = coverageNumber(value)
    return {
      collected: percentage !== null && percentage <= 100,
      covered: null,
      total: null,
      percentage: percentage !== null && percentage <= 100 ? percentage : null,
    }
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { collected: false, covered: null, total: null, percentage: null }
  }

  const covered = coverageNumber(
    value.covered ?? value.passed ?? value.hit ?? value.count
  )
  const total = coverageNumber(value.total ?? value.found)
  let percentage = coverageNumber(
    value.percentage ?? value.percent ?? value.pct ?? value.rate
  )
  const ratioWasProvided =
    value.covered !== undefined ||
    value.passed !== undefined ||
    value.hit !== undefined ||
    value.count !== undefined ||
    value.total !== undefined ||
    value.found !== undefined
  const validRatio =
    covered !== null && total !== null && total > 0 && covered <= total
  if (ratioWasProvided && !validRatio) {
    return { collected: false, covered: null, total: null, percentage: null }
  }
  if (percentage !== null && percentage > 100) {
    return { collected: false, covered: null, total: null, percentage: null }
  }
  if (percentage === null && validRatio) {
    percentage = (covered / total) * 100
  }

  return {
    collected: validRatio || percentage !== null,
    covered: validRatio ? covered : null,
    total: validRatio ? total : null,
    percentage,
  }
}

function normalizeCoverageMetrics(metrics, expectedKeys = []) {
  const source =
    metrics && typeof metrics === 'object' && !Array.isArray(metrics)
      ? metrics
      : {}
  const keys = Array.from(new Set([...expectedKeys, ...Object.keys(source)]))
  return Object.fromEntries(
    keys.map((key) => [key, normalizeCoverageMetric(source[key])])
  )
}

function coverageCount(source, keys) {
  for (const key of keys) {
    const value = coverageNumber(source?.[key])
    if (value !== null && Number.isSafeInteger(value)) return value
  }
  return null
}

function normalizeCoverageCounts(source = {}) {
  return {
    total: coverageCount(source, [
      'total',
      'totalTests',
      'testCount',
      'requiredCount',
      'applicableCount',
    ]),
    executed: coverageCount(source, ['executed', 'executedTests', 'run']),
    passed: coverageCount(source, ['passed', 'passedTests']),
    failed: coverageCount(source, ['failed', 'failedTests']),
    skipped: coverageCount(source, ['skipped', 'skippedTests']),
    blocked: coverageCount(source, ['blocked', 'blockedTests']),
    missing: coverageCount(source, ['missing', 'missingTests', 'missingCases']),
  }
}

function protectCoverageEvidenceStatus(rawStatus, counts) {
  const status = normalizeCoverageStatus(rawStatus)
  if (status !== 'passed') return status

  if ((counts.blocked || 0) > 0) return 'blocked'
  if ((counts.failed || 0) > 0) return 'failed'
  if ((counts.skipped || 0) > 0) return 'skipped'
  if ((counts.missing || 0) > 0) return 'partial'

  const executed = counts.executed ?? counts.total
  if (executed === null || executed === 0 || counts.passed === null) {
    return 'not_collected'
  }
  if (counts.passed > executed) return 'failed'
  if (counts.total !== null && counts.total < executed) return 'failed'
  if (counts.passed < executed) return 'partial'
  if (counts.total !== null && counts.total > executed) return 'partial'
  return 'passed'
}

function normalizeCoverageItem(
  value,
  {
    key = '',
    label = '',
    expectedMetricKeys = [],
    allowNotApplicable = false,
  } = {}
) {
  const source =
    value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const counts = normalizeCoverageCounts(
    source.testExecution && typeof source.testExecution === 'object'
      ? source.testExecution
      : source
  )
  const scenarios = Array.isArray(source.scenarios)
    ? source.scenarios.map((scenario, index) => {
        const matchedTests = Array.isArray(scenario?.matchedTests)
          ? [
              ...new Set(
                scenario.matchedTests.map(coverageText).filter(Boolean)
              ),
            ]
          : []
        let scenarioStatus = normalizeCoverageStatus(scenario?.status)
        if (scenarioStatus === 'passed' && matchedTests.length === 0) {
          scenarioStatus = 'missing'
        }
        return {
          key: coverageText(scenario?.id) || `scenario-${index + 1}`,
          label:
            coverageText(scenario?.label || scenario?.id) ||
            `场景 ${index + 1}`,
          status: scenarioStatus,
          note: coverageText(scenario?.note),
          package: coverageText(scenario?.package),
          matchedTests,
        }
      })
    : []
  let metrics = normalizeCoverageMetrics(source.metrics, expectedMetricKeys)
  let status = protectCoverageEvidenceStatus(source.status, counts)
  if (
    status === 'passed' &&
    scenarios.some((scenario) => scenario.status !== 'passed')
  ) {
    status = scenarios.some((scenario) => scenario.status === 'failed')
      ? 'failed'
      : 'partial'
  }
  if (
    status === 'not_applicable' &&
    (!allowNotApplicable || source.required !== false)
  ) {
    status = 'not_collected'
  }
  if (status === 'not_applicable') metrics = {}
  if (
    status === 'collected' &&
    !Object.values(metrics).some((metric) => metric.collected)
  ) {
    status = 'not_collected'
  }
  return {
    key: coverageText(source.key || source.id || key) || key,
    label:
      coverageText(source.label || source.name || source.title || label) ||
      label ||
      key,
    status,
    required: typeof source.required === 'boolean' ? source.required : null,
    note: coverageText(source.note || source.message || source.description),
    metrics,
    counts,
    scenarios,
  }
}

function normalizeCoveragePolicy(policy) {
  if (!policy) return []

  const entries = Array.isArray(policy)
    ? policy.map((item, index) => [String(index), item])
    : typeof policy === 'object'
      ? Object.entries(policy)
      : []

  return entries
    .map(([key, value]) => {
      const source = value && typeof value === 'object' ? value : {}
      const rawNote =
        typeof value === 'string'
          ? value
          : source.note ||
            source.description ||
            source.target ||
            source.requirement ||
            ''
      const label = coverageText(
        source.label || source.name || COVERAGE_POLICY_LABELS[key] || key
      )
      const note = coverageText(rawNote)
      if (!label && !note) return null
      return {
        key: coverageText(source.key || key),
        label: label || '覆盖策略',
        note: note || '报告未提供具体策略说明',
      }
    })
    .filter(Boolean)
}

function normalizeCoverageReport(report) {
  const businessCoverage =
    report.businessCoverage && typeof report.businessCoverage === 'object'
      ? report.businessCoverage
      : {}
  const acceptance =
    report.acceptance && typeof report.acceptance === 'object'
      ? report.acceptance
      : {}
  const repository =
    report.repository && typeof report.repository === 'object'
      ? report.repository
      : {}
  const codeCoverage =
    report.codeCoverage && typeof report.codeCoverage === 'object'
      ? report.codeCoverage
      : {}

  return {
    schemaVersion: coverageText(report.schemaVersion),
    generatedAt: coverageText(report.generatedAt),
    repository: {
      commit: coverageText(repository.commit),
      dirty: typeof repository.dirty === 'boolean' ? repository.dirty : null,
      fingerprint: coverageText(repository.fingerprint),
    },
    codeCoverage: {
      go: normalizeCoverageItem(codeCoverage.go, {
        key: 'go',
        label: '后端 Go',
        expectedMetricKeys: ['statements'],
      }),
      web: normalizeCoverageItem(codeCoverage.web, {
        key: 'web',
        label: '前端 Web',
        expectedMetricKeys: ['lines', 'branches', 'functions'],
      }),
    },
    businessCoverage: {
      ...normalizeCoverageItem(businessCoverage, {
        key: 'business',
        label: '业务合同与关键场景',
      }),
      domains: Array.isArray(businessCoverage.domains)
        ? businessCoverage.domains.map((item, index) =>
            normalizeCoverageItem(item, {
              key: `domain-${index + 1}`,
              label: `业务域 ${index + 1}`,
            })
          )
        : [],
    },
    gates: Array.isArray(report.gates)
      ? report.gates.map((item, index) =>
          normalizeCoverageItem(item, {
            key: `gate-${index + 1}`,
            label: `验证门禁 ${index + 1}`,
            allowNotApplicable: true,
          })
        )
      : [],
    acceptance: Object.fromEntries(
      DEV_TESTING_COVERAGE_ACCEPTANCE_ITEMS.map(({ key, label }) => [
        key,
        normalizeCoverageItem(acceptance[key], { key, label }),
      ])
    ),
    policy: normalizeCoveragePolicy(report.policy),
    ...(report.businessConsistency ? { businessConsistency: report.businessConsistency } : {}),
  }
}

export function getDevTestingCoverageStatusMeta(status) {
  return COVERAGE_STATUS_META[status] || COVERAGE_STATUS_META.not_collected
}

export function formatDevTestingCoverageMetric(metric) {
  if (!metric?.collected) return '未采集'
  const percentage = coverageNumber(metric.percentage)
  const ratio =
    metric.covered !== null && metric.total !== null
      ? `${metric.covered}/${metric.total}`
      : ''
  if (percentage === null) return ratio || '未采集'
  const rounded = Math.round(percentage * 10) / 10
  return ratio ? `${ratio} · ${rounded}%` : `${rounded}%`
}

export function normalizeDevTestingCoverageEnvelope(
  payload,
  { httpStatus = 200 } = {}
) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const rawStatus = coverageText(source.status)
  const message = coverageText(source.message)

  if (httpStatus === 404 || rawStatus === 'missing') {
    return {
      status: 'missing',
      message: message || '尚未生成覆盖报告',
      report: null,
    }
  }
  if (httpStatus >= 400 || rawStatus === 'failed') {
    return {
      status: 'failed',
      message: message || '覆盖报告读取失败',
      report: null,
    }
  }
  if (rawStatus !== 'current' && rawStatus !== 'stale') {
    return {
      status: 'failed',
      message: message || '覆盖报告接口返回了无法识别的状态',
      report: null,
    }
  }

  const reportSource =
    source.report && typeof source.report === 'object' ? source.report : null
  const schemaVersion = coverageText(reportSource?.schemaVersion)
  if (!reportSource || schemaVersion !== DEV_TESTING_COVERAGE_REPORT_SCHEMA) {
    return {
      status: 'failed',
      message: `覆盖报告合同不匹配，期望 ${DEV_TESTING_COVERAGE_REPORT_SCHEMA}`,
      report: null,
    }
  }

  return {
    status: rawStatus,
    message,
    report: normalizeCoverageReport(reportSource),
  }
}

export function normalizeDevTestingCoverageSnapshot(payload, options = {}) {
  if (payload?.status !== 'snapshot') {
    return normalizeDevTestingCoverageEnvelope(payload, options)
  }
  if (payload.report?.snapshot?.kind !== 'isolated') {
    return {
      status: 'failed',
      message: '隔离验证报告缺少来源标记',
      report: null,
    }
  }
  const normalized = normalizeDevTestingCoverageEnvelope(
    { ...payload, status: 'stale' },
    options
  )
  return normalized.report ? { ...normalized, status: 'snapshot' } : normalized
}

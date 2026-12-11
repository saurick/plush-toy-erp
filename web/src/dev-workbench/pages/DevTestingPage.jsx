import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  CopyOutlined,
  DownOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Alert, Button, Checkbox, Dropdown, List, Progress, Skeleton, Space, Tag, Typography } from 'antd'
import { Link, Navigate, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Loading } from '@/common/components/loading'
import AppPagination from '@/common/components/pagination/AppPagination'
import Table from '@/common/components/table/AppTable'
import Drawer from '@/common/components/drawer/AppDrawer'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { message } from '@/common/utils/antdApp'
import strategySource from '../../../../docs/engineering/testing/自动化测试策略.md?raw'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevCiNavigation, { DevQualityChecksNavigation } from '../components/DevCiNavigation.jsx'
import DevChainScenarioMatrix from '../components/DevChainScenarioMatrix.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { useDevTestingMobileNavigation } from '../components/DevTestingMobileNavigation.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import { DevSourceReference } from '../components/DevSourceReferences.jsx'
import { WorkbenchEvidenceMeter, WorkbenchFacts, WorkbenchNotice, WorkbenchReading, WorkbenchSection, WorkbenchToolbar, useWorkbenchDrawerFocus } from '../components/WorkbenchPattern.jsx'
import DevPressurePanel from '../components/DevPressurePanel.jsx'
import DevBusinessRulesPanel from '../components/DevBusinessRulesPanel.jsx'
import DevTestingDetails from '../components/DevTestingDetails.jsx'
import DevTestingStrategyGuide from '../components/DevTestingStrategyGuide.jsx'
import DevTestingOverview from '../components/DevTestingOverview.jsx'
import DevTestingProcessMap from '../components/DevTestingProcessMap.jsx'
import DevTestingEnvironment from '../components/DevTestingEnvironment.jsx'
import DevVerificationEvidence from '../components/DevVerificationEvidence.jsx'
import { ServerCiEvidencePanel } from '../components/quality-gates/ServerCiEvidencePanel.jsx'
import { createDevQualityGateClient } from '../config/devQualityGates.mjs'
import {
  DEV_TESTING_COVERAGE_ACCEPTANCE_ITEMS,
  DEV_TESTING_COVERAGE_API_PATH,
  DEV_TESTING_COVERAGE_SNAPSHOT_API_PATH,
  DEV_TESTING_COVERAGE_SECTION_QUERY_KEY,
  DEV_TESTING_FULL_ACCEPTANCE_VIEW,
  DEV_TESTING_STRATEGY_SOURCE_PATH,
  buildDevTestingCoverageSectionSummaries,
  formatDevTestingCoverageMetric,
  getDevTestingCoverageStatusMeta,
  normalizeDevTestingCoverageEnvelope,
  normalizeDevTestingCoverageSnapshot,
  parseDevTestingCoverageSection,
  resolveDevTestingPage,
  resolveDevTestingServerSection,
  resolveDevTestingView,
} from '../config/devTesting.mjs'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_DATA_PREPARATION_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
} from '../config/devRoutes.mjs'
import { resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import { DEV_DATA_PREPARATION_PROFILE_KEYS } from '../config/devDataPreparation.mjs'
import { DevTestingReadingContext, useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import {
  DEV_TESTING_GIT_CLOSEOUT_STAGES,
  DEV_TESTING_GIT_HOOK_PATH_COMMAND,
  DEV_TESTING_PREPARE_PUSH_COMMAND,
  createDevTestingOperationClient,
  getDevTestingGitHookStatusMeta,
} from '../config/devTestingOperation.mjs'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import { describeTestingCoverage } from '../config/devTestingOverview.mjs'
import { buildDevDocsLocation } from './devDocsNavigation.mjs'

const { Paragraph, Text, Title } = Typography
const DataPreparationReport = React.lazy(() =>
  import('./DevDataPreparationPage.jsx').then(({ DataPreparationReport }) => ({ default: DataPreparationReport }))
)
const ChainAuditReport = React.lazy(() => import('./DevBusinessChainAuditPage.jsx'))
const QualityGateRulesView = React.lazy(() => import('../components/quality-gates/QualityGateRulesView.jsx'))
const RoundArchive = React.lazy(() => import('../components/DevVerificationArchive.jsx'))
const ChainCoverage = React.lazy(() => import('../components/DevTestingBusinessChains.jsx'))
const SourceCases = React.lazy(() => import('../components/DevTestingSourceCases.jsx'))

const GUIDE_TOPICS = [
  { label: '全项目测试流程', value: 'project' },
  { label: '链路覆盖与待复验', value: 'chain-coverage' },
  { label: '测试方式', value: 'methods' },
  { label: '工具与框架', value: 'tools' },
  { label: '真机回归', value: 'devices' },
  { label: '增长验证', value: 'growth' },
]
const GUIDE_DOCUMENTS = [
  { label: '验证范围', value: 'tiers', path: DEV_TESTING_STRATEGY_SOURCE_PATH, headingId: '验证层级-t0-t8' },
  { label: '常用命令', value: 'presets', path: DEV_TESTING_STRATEGY_SOURCE_PATH, headingId: '日常入口' },
  { label: '专项命令', value: 'commands', path: 'scripts/qa/README.md', headingId: '常用入口' },
].map(({ label, value, path, headingId }) => ({ label, value, to: buildDevDocsLocation({ path, headingId }) }))
const GUIDE_ITEMS = [...GUIDE_TOPICS, ...GUIDE_DOCUMENTS]

const REPORT_SECTIONS = {
  overview: [{ value: 'local', label: '链路与覆盖' }, { value: 'ci', label: 'CI 结果' }],
  rules: [{ value: 'formal-rules', label: '正式规则与测试' }, { value: 'scenarios', label: '场景演示与热力矩阵' }],
  business: [{ value: 'matrix', label: '覆盖热力矩阵' }, { value: 'evidence', label: '前后端证据' }],
  'source-cases': [{ value: 'files', label: '文件与用例' }, { value: 'rules', label: '业务规则' }, { value: 'steps', label: '验收步骤' }],
  acceptance: [{ value: 'acceptance', label: '运行与验收' }, { value: 'gates', label: '门禁结果' }],
  'full-acceptance': [{ value: 'history', label: '执行记录' }, { value: 'scope', label: '验证范围' }],
  pressure: [{ value: 'results', label: '关键结果' }, { value: 'performance', label: '性能读数' }, { value: 'recovery', label: '对账与恢复' }],
  server: [{ value: 'reports', label: '流水线与报告' }, { value: 'browser', label: '浏览器作业' }],
  archive: [{ value: 'directory', label: '历史目录' }, { value: 'conclusions', label: '保存结论' }, { value: 'receipts', label: '执行回执' }],
}

function coverageSource(search) {
  return search.getAll('reportSource').length === 1 && search.get('reportSource') === 'snapshot' ? 'snapshot' : 'workspace'
}

function coverageSection(search, sections, pageTabs = false) {
  if (pageTabs || search.has(DEV_TESTING_COVERAGE_SECTION_QUERY_KEY)) return parseDevTestingCoverageSection(search)
  return sections.find(({ items }) => items.length)?.value || 'code'
}

function testingPageTabs(key, search, hash) {
  if (key === 'server') return { items: REPORT_SECTIONS.server, field: 'section', value: resolveDevTestingServerSection(search, hash) }
  let scopeKey = key
  if (key === 'coverage') {
    const value = parseDevTestingCoverageSection(search)
    if (value === 'acceptance' || value === 'gates') {
      return { items: REPORT_SECTIONS.acceptance, field: DEV_TESTING_COVERAGE_SECTION_QUERY_KEY, value }
    }
    if (value !== 'business') return null
    scopeKey = 'business'
  }
  const scope = key === 'guide'
    ? { items: GUIDE_TOPICS, field: 'guide' }
    : REPORT_SECTIONS[scopeKey] && { items: REPORT_SECTIONS[scopeKey], field: 'section' }
  if (!scope) return null
  const selected = scope.items.find(({ value }) => value === search.get(scope.field))
  const historical = key === 'archive' && search.has('round')
    ? (search.has('roundAttempt') || search.has('candidate') ? 'receipts' : 'conclusions') : undefined
  const linkedBusinessEvidence = scopeKey === 'business' && search.has('coverageDomain') ? 'evidence' : undefined
  return { ...scope, value: selected?.value || historical || linkedBusinessEvidence || scope.items[0].value }
}

const COPY_MESSAGE_KEY = 'dev-testing-command-copy'

function runCopy(text) {
  if (!String(text || '').trim()) {
    message.warning({
      key: COPY_MESSAGE_KEY,
      content: '没有可复制的命令',
    })
    return
  }
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    message.warning({
      key: COPY_MESSAGE_KEY,
      content: '当前浏览器不支持复制',
    })
    return
  }
  navigator.clipboard
    .writeText(text)
    .then(() =>
      message.success({ key: COPY_MESSAGE_KEY, content: '命令已复制' })
    )
    .catch(() =>
      message.error({
        key: COPY_MESSAGE_KEY,
        content: '复制失败，请手动选择命令',
      })
    )
}

const COVERAGE_METRIC_LABELS = Object.freeze({
  statements: '语句',
  lines: '行',
  branches: '分支',
  functions: '函数',
  scenarios: '业务场景',
  modules: '业务模块',
})

const COVERAGE_COUNT_LABELS = Object.freeze({
  total: '总数',
  executed: '已执行',
  passed: '通过',
  failed: '失败',
  skipped: '跳过',
  blocked: '受阻',
  missing: '缺失',
})
const COVERAGE_ISSUE_COUNTS = ['failed', 'skipped', 'blocked', 'missing']

function coverageTagColor(tone) {
  if (tone === 'primary') return 'blue'
  if (tone === 'success') return 'green'
  if (tone === 'warning') return 'gold'
  if (tone === 'danger') return 'red'
  return undefined
}

function CoverageStatusTag({ status }) {
  const meta = getDevTestingCoverageStatusMeta(status)
  return (
    <Tag
      className={`erp-dev-testing-coverage-status erp-dev-testing-coverage-status--${meta.tone}`}
      color={coverageTagColor(meta.tone)}
    >
      {meta.label.split(' / ')[0]}
    </Tag>
  )
}

function CoverageMatchedTests({ tests }) {
  const [page, setPage] = useState(1)
  const pageSize = 8
  const current = Math.min(page, Math.max(1, Math.ceil(tests.length / pageSize)))
  const start = (current - 1) * pageSize
  return (
    <>
      <List
        size="small"
        dataSource={tests.slice(start, start + pageSize)}
        locale={{ emptyText: '未记录匹配用例。' }}
        renderItem={(test) => <List.Item><code>{test}</code></List.Item>}
      />
      <AppPagination
        {...DEV_PAGINATION}
        aria-label="执行记录分页"
        current={current}
        pageSize={pageSize}
        total={tests.length}
        hideOnSinglePage
        onChange={setPage}
      />
    </>
  )
}

function CoverageScenarioEvidence({ scenarios }) {
  const [onlyIncomplete, setOnlyIncomplete] = useState(false)
  const [page, setPage] = useState(1)
  const [requestedKey, setRequestedKey] = useState('')
  const detail = useRef(null)
  const filtered = onlyIncomplete ? scenarios.filter(({ status }) => status !== 'passed') : scenarios
  const selected = filtered.find(({ key }) => key === requestedKey)
  const openRecord = (key) => {
    setRequestedKey(key)
    window.requestAnimationFrame(() => detail.current?.focus())
  }

  return (
    <section className="erp-dev-reading-section erp-dev-testing-coverage-scenarios" aria-label="场景执行结果">
      <h3>{scenarios.length} 个场景</h3>
      <Checkbox
        checked={onlyIncomplete}
        onChange={(event) => {
          setOnlyIncomplete(event.target.checked)
          setPage(1)
        }}
      >
        仅看未通过场景
      </Checkbox>
      <Table
        size="small"
        rowKey="key"
        pagination={{ ...DEV_PAGINATION, current: page, pageSize: 8, hideOnSinglePage: true, onChange: setPage }}
        scroll={{ x: 420 }}
        dataSource={filtered}
        locale={{ emptyText: '没有未通过场景。' }}
        columns={[
          {
            title: '规则 / 场景',
            render: (_, scenario) => (
              <>
                <strong>{scenario.label}</strong>
                {scenario.note ? <p>{scenario.note}</p> : null}
              </>
            ),
          },
          { title: '结果', dataIndex: 'status', width: 104, render: (status) => <CoverageStatusTag status={status} /> },
          {
            title: '执行记录',
            width: 128,
            render: (_, scenario) => scenario.matchedTests.length || scenario.package ? (
              <Button
                type="link"
                aria-label={`查看 ${scenario.label} 执行记录`}
                aria-current={selected?.key === scenario.key ? 'true' : undefined}
                onClick={() => openRecord(scenario.key)}
              >
                {scenario.matchedTests.length ? `${scenario.matchedTests.length} 条记录` : '查看执行来源'}
              </Button>
            ) : <Text type="secondary">未记录</Text>,
          },
        ]}
      />
      {selected ? (
        <section ref={detail} tabIndex={-1} aria-label={`${selected.label} · 执行记录`} className="erp-dev-reading-section erp-dev-testing-coverage-record">
          <h4>{selected.label} · 执行记录</h4>
          {selected.package ? <code>{selected.package}</code> : null}
          <CoverageMatchedTests key={selected.key} tests={selected.matchedTests} />
        </section>
      ) : null}
    </section>
  )
}

function CoverageEvidenceCard({ item, showScenarios = false, noteInDetails = false, codeRow = false, id }) {
  const scenarios = item.scenarios || []
  const metrics = Object.entries(item.metrics || {}).filter(([, metric]) => metric.collected)
  const counts = Object.entries(item.counts || {}).filter(([, value]) => value !== null)
  const issues = counts.filter(([key, value]) => COVERAGE_ISSUE_COUNTS.includes(key) && value > 0)
  const evidence = item.evidence || []
  const primaryMetric = metrics.find(([key]) => key === 'lines') || metrics[0]
  const firstProblem = scenarios.find((scenario) => ['failed', 'blocked'].includes(scenario.status))
  const requiredEvidenceMissing = item.required === true && ['missing', 'not_collected'].includes(item.status)
  const highlighted = ['failed', 'blocked'].includes(item.status) || requiredEvidenceMissing || issues.length > 0
  const deferNote = noteInDetails && ['collected', 'passed'].includes(item.status) && item.counts.executed > 0 && !issues.length
  const label = item.label || '未命名证据'
  const status = requiredEvidenceMissing ? <Tag color="gold">必做缺证</Tag> : <CoverageStatusTag status={item.status} />
  const scenarioDetails = scenarios.length ? <CoverageScenarioEvidence scenarios={scenarios} /> : null
  const issueCounts = issues.map(([key, value]) => <span key={key} data-issue={key}>{COVERAGE_COUNT_LABELS[key]} {value}</span>)
  const conclusion = (
    <>
      {highlighted && item.note ? <p className="erp-dev-testing-coverage-card__note">{item.note}</p> : null}
      {!showScenarios && firstProblem && (firstProblem.note || firstProblem.label) !== item.note ? (
        <p className="erp-dev-testing-coverage-card__note">{firstProblem.note || firstProblem.label}</p>
      ) : null}
      <DevTestingDetails id={`coverage-${item.key || label}`} label="结果详情" title={label}>
        <CoverageStatusTag status={item.status} />
        <div className="erp-dev-testing-coverage-card__reading">
          {metrics.length ? (
            <div className="erp-dev-testing-coverage-card__metrics">
              {metrics.map(([key, metric]) => (
                <span key={key}>
                  <small>{COVERAGE_METRIC_LABELS[key] || key}</small>
                  <b>{formatDevTestingCoverageMetric(metric)}</b>
                  {metric.percentage !== null ? <Progress percent={metric.percentage} size="small" showInfo={false} /> : null}
                </span>
              ))}
            </div>
          ) : null}
          {counts.length ? (
            <div className="erp-dev-testing-coverage-card__counts">
              {counts.map(([key, value]) => (
                <span key={key} data-issue={value > 0 && COVERAGE_ISSUE_COUNTS.includes(key) ? key : undefined}>
                  {COVERAGE_COUNT_LABELS[key] || key} {value}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="erp-dev-testing-coverage-card__conclusion">
          {item.note && !deferNote ? <p className="erp-dev-testing-coverage-card__note">{item.note}</p> : null}
          {evidence.length || (deferNote && item.note) ? (
            <section className="erp-dev-reading-section erp-dev-testing-coverage-card__details">
              <h3>口径与证据</h3>
              {deferNote && item.note ? <p className="erp-dev-testing-coverage-card__note">{item.note}</p> : null}
              {evidence.length ? (
                <div className="erp-dev-testing-coverage-card__evidence">
                  {evidence.map((entry) => <code key={entry}>{entry}</code>)}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
        {!showScenarios ? scenarioDetails : null}
      </DevTestingDetails>
    </>
  )
  const reading = primaryMetric
    ? formatDevTestingCoverageMetric(primaryMetric[1])
    : item.counts.executed > 0 ? `已执行 ${item.counts.executed} 项` : null
  if (codeRow) { return (
    <tr>
      <th scope="row">{label}</th>
      <td>{status}</td>
      <td>
        {primaryMetric ? <Text type="secondary">{COVERAGE_METRIC_LABELS[primaryMetric[0]] || primaryMetric[0]}</Text> : null}
        <WorkbenchEvidenceMeter percent={primaryMetric?.[1].percentage}>{reading || '未采集'}</WorkbenchEvidenceMeter>
        {issues.length ? <div className="erp-dev-testing-coverage-card__counts">{issueCounts}</div> : null}
      </td>
      <td>{conclusion}</td>
    </tr>
  ) }
  return (
    <article id={id} className={`erp-dev-testing-coverage-card erp-dev-testing-coverage-card--${item.status}`}>
      <div className="erp-dev-testing-coverage-card__head"><strong>{label}</strong>{status}</div>
      <div className="erp-dev-testing-coverage-card__reading">
        {reading ? <span>{primaryMetric ? `${COVERAGE_METRIC_LABELS[primaryMetric[0]] || primaryMetric[0]} ` : null}<b>{reading}</b></span> : null}
        {issueCounts}
      </div>
      <div className="erp-dev-testing-coverage-card__conclusion">{conclusion}</div>
      {showScenarios ? scenarioDetails : null}
    </article>
  )
}

function CoverageSection({ title, description, children }) {
  return (
    <WorkbenchSection className="erp-dev-testing-coverage-section" title={title} description={description}>
      {children}
    </WorkbenchSection>
  )
}

function GitHookStatusTag({ status }) {
  const meta = getDevTestingGitHookStatusMeta(status)
  return <Tag color={coverageTagColor(meta.tone)}>{meta.label}</Tag>
}

function getGitStageWiring(stage, hooks) {
  const checks = (hooks?.checks || []).filter((check) =>
    stage.sources.includes(check.sourcePath)
  )
  const readyCount = checks.filter((check) => check.status === 'ready').length
  const firstIssue = checks.find((check) => check.status !== 'ready')
  return {
    checkCount: checks.length,
    readyCount,
    status:
      checks.length > 0 && readyCount === checks.length
        ? 'ready'
        : firstIssue?.status || 'invalid',
  }
}

function GitCloseoutView({ hooks, loading, error, onReload }) {
  const readyCount =
    hooks?.checks?.filter((check) => check.status === 'ready').length || 0
  const checkCount = hooks?.checks?.length || 0
  const ready = hooks?.status === 'ready'

  return (
    <div
      className="erp-dev-testing-closeout-view"
      aria-label="Git Hook 与推送收口治理"
      aria-busy={loading}
    >
      <div className="erp-dev-testing-closeout-heading">
        <div>
          <Text className="erp-dev-testing-validation__eyebrow">
            自动守住机械边界
          </Text>
          <Title level={2}>Git 收口</Title>
          <Paragraph>
            看清每一道检查何时触发、证明什么，再决定是否进入提交或推送。
          </Paragraph>
        </div>
        <Tag>只读接线检查</Tag>
      </div>

      {loading ? (
        <div className="erp-dev-testing-closeout-loading">
          <Skeleton active paragraph={{ rows: 3 }} />
        </div>
      ) : null}

      {!loading && error ? (
        <Alert
          showIcon
          type="error"
          message="暂时无法读取 Hook 接线"
          description={`${error} 页面不会据此推断提交或推送已经安全。`}
          action={
            <Button icon={<ReloadOutlined />} onClick={onReload}>
              重新读取
            </Button>
          }
        />
      ) : null}

      {!loading && !error && hooks ? (
        <>
          <Alert
            showIcon
            type={ready ? 'success' : 'warning'}
            message={ready ? 'Hook 接线完整' : 'Hook 接线未完整'}
            description={`${readyCount}/${checkCount} 项接线完整；当前 core.hooksPath：${hooks.configuredHooksPath}。这只证明入口与可执行权限，不代表任何门禁已经运行。`}
            action={
              <Button icon={<ReloadOutlined />} onClick={onReload}>
                重新读取
              </Button>
            }
          />

          <section
            className="erp-dev-testing-closeout-section"
            aria-labelledby="git-closeout-flow-title"
          >
            <div className="erp-dev-testing-closeout-section__head">
              <div>
                <Title level={3} id="git-closeout-flow-title">
                  四道收口检查
                </Title>
                <Paragraph>从暂存快照到推送前复核，前后职责不重叠。</Paragraph>
              </div>
              <Text type="secondary">按触发顺序阅读</Text>
            </div>
            <ol className="erp-dev-testing-closeout-steps">
              {DEV_TESTING_GIT_CLOSEOUT_STAGES.map((stage, index) => {
                const wiring = getGitStageWiring(stage, hooks)
                return (
                  <li key={stage.key} data-stage={stage.key}>
                    <span className="erp-dev-testing-closeout-step__number">
                      {index + 1}
                    </span>
                    <div className="erp-dev-testing-closeout-step__copy">
                      <div className="erp-dev-testing-closeout-step__title">
                        <Title level={4}>{stage.label}</Title>
                        <GitHookStatusTag status={wiring.status} />
                      </div>
                      <Tag className="erp-dev-testing-closeout-step__trigger">
                        {stage.trigger}
                      </Tag>
                      <p>{stage.description}</p>
                      <div className="erp-dev-testing-closeout-step__wiring">
                        <span>当前接线</span>
                        <strong>
                          {wiring.readyCount}/{wiring.checkCount} 项完整
                        </strong>
                      </div>
                      <section className="erp-dev-reading-section erp-dev-testing-closeout-step__details">
                        <h3>职责边界</h3>
                        <small>{stage.boundary}</small>
                      </section>
                    </div>
                  </li>
                )
              })}
            </ol>
          </section>

          <section
            className="erp-dev-testing-closeout-section"
            aria-labelledby="git-hook-wiring-title"
          >
            <div className="erp-dev-testing-closeout-section__head">
              <div>
                <Title level={3} id="git-hook-wiring-title">
                  当前接线
                </Title>
                <Paragraph>
                  缺失、不可执行或未接入都会单独显示，不用颜色代替结论。
                </Paragraph>
              </div>
              <Text type="secondary">期望目录 {hooks.expectedHooksPath}</Text>
            </div>
            <div className="erp-dev-testing-hook-list__head" aria-hidden>
              <span>入口与实现</span>
              <span>当前接线</span>
            </div>
            <div className="erp-dev-testing-hook-list" role="list">
              {hooks.checks.map((check) => (
                <div
                  className="erp-dev-testing-hook-row"
                  role="listitem"
                  key={check.key}
                >
                  <div>
                    <strong>{check.label}</strong>
                    <DevSourceReference path={check.sourcePath} />
                  </div>
                  <GitHookStatusTag status={check.status} />
                </div>
              ))}
            </div>
          </section>

          <section className="erp-dev-reading-section erp-dev-testing-closeout-command-disclosure">
            <h3>
              <span>
                <strong>固定命令</strong>
                <small>
                  页面只复制仓库固定命令，不执行、不暂存、不提交，也不推送。
                </small>
              </span>
              <span>2 条固定命令</span>
            </h3>
            <div className="erp-dev-testing-closeout-commands">
              <article>
                <div>
                  <strong>核对 Hook 目录</strong>
                  <code>{DEV_TESTING_GIT_HOOK_PATH_COMMAND}</code>
                </div>
                <Button
                  icon={<CopyOutlined />}
                  onClick={() => runCopy(DEV_TESTING_GIT_HOOK_PATH_COMMAND)}
                >
                  复制核对命令
                </Button>
              </article>
              <article>
                <div>
                  <strong>准备推送门禁</strong>
                  <code>{DEV_TESTING_PREPARE_PUSH_COMMAND}</code>
                </div>
                <Button
                  icon={<CopyOutlined />}
                  onClick={() => runCopy(DEV_TESTING_PREPARE_PUSH_COMMAND)}
                >
                  复制准备命令
                </Button>
              </article>
            </div>
          </section>

          <Alert
            showIcon
            type="info"
            message="提交、推送与发布仍是独立动作"
            description="接线完整、Hook 通过或 prepare-push 有回执，都不能自动取得 Git 写入、远端推送、部署或客户验收授权。"
          />
        </>
      ) : null}
    </div>
  )
}

function coverageReportAlert(state, source, hasResults) {
  if (state?.status === 'failed') {
    return {
      type: 'error',
      title: '覆盖报告读取失败',
      description: state.message && state.message !== '覆盖报告读取失败' ? state.message : '请重新读取报告。',
    }
  }
  if (!hasResults) {
    return { type: 'info', title: source === 'snapshot' ? '尚未归档隔离验证' : '当前工作区暂无覆盖报告' }
  }
  if (state?.status === 'snapshot') return null
  return state?.status === 'current'
    ? { type: 'info', title: '报告与当前仓库指纹匹配' }
    : { type: 'warning', title: '覆盖报告已过期' }
}

const COVERAGE_MATRIX_STATES = ['passed', 'failed', 'skipped', 'blocked', 'missing']

function BusinessCoverageReview({ report }) {
  const [params, setParams] = useDevTestingReportSearch()
  const { state } = useLocation()
  const drawer = useWorkbenchDrawerFocus()
  const business = report?.businessCoverage
  const domains = business?.domains || []
  const selected = domains.find(({ key }) => key === params.get('coverageDomain'))
  const stateKey = params.get('coverageStatus')
  const currentState = COVERAGE_MATRIX_STATES.includes(stateKey) ? stateKey : ''
  const changeSelection = (domain, result, trigger) => {
    if (trigger) drawer.remember(trigger)
    else drawer.close()
    const next = new URLSearchParams(params)
    next.delete('coverageDomain')
    next.delete('coverageStatus')
    if (domain) next.set('coverageDomain', domain)
    if (result) next.set('coverageStatus', result)
    setParams(next, { state, preventScrollReset: true })
  }
  if (!business) return null
  const filtered = selected && currentState ? selected.scenarios.filter(({ status }) =>
    status === currentState || (currentState === 'missing' && status === 'not_collected')) : null
  return (
    <CoverageSection title="业务覆盖矩阵" description="从业务域或结果格查看本报告登记的场景、具名测试和执行依据。">
      {domains.length ? (
        <div className="erp-dev-testing-coverage-domain-table-wrap">
          <table className="erp-dev-testing-coverage-domain-table" data-table-lines="appearance" aria-label="业务域覆盖总览">
            <thead>
              <tr>
                <th scope="col">业务域</th>
                <th scope="col">状态</th>
                <th scope="col">执行 / 声明</th>
                {COVERAGE_MATRIX_STATES.map((key) => <th scope="col" key={key}>{COVERAGE_COUNT_LABELS[key]}</th>)}
              </tr>
            </thead>
            <tbody>
              {domains.map((item) => (
                <tr key={item.key}>
                  <th scope="row">
                    <Button
                      type="link"
                      aria-label={`查看 ${item.label} 场景与证据`}
                      aria-haspopup="dialog"
                      onClick={(event) => changeSelection(item.key, '', event.currentTarget)}
                    >
                      {item.label}
                    </Button>
                  </th>
                  <td><CoverageStatusTag status={item.status} /></td>
                  <td>{item.counts.executed ?? '—'} / {item.counts.total ?? '—'}</td>
                  {COVERAGE_MATRIX_STATES.map((key) => {
                    const count = item.counts[key]
                    return (
                      <td key={key}>
                        {count > 0 ? (
                          <Button
                            size="small"
                            type="link"
                            aria-label={`查看 ${item.label} ${COVERAGE_COUNT_LABELS[key]} ${count} 项`}
                            aria-haspopup="dialog"
                            onClick={(event) => changeSelection(item.key, key, event.currentTarget)}
                          >
                            {count}
                          </Button>
                        ) : count ?? '—'}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <CoverageEvidenceCard item={business} />}
      <Drawer
        title="业务域场景与证据"
        width={900}
        open={Boolean(selected)}
        onClose={() => changeSelection('', '')}
        afterOpenChange={drawer.afterOpenChange}
        destroyOnHidden
      >
        {selected && filtered ? (
          <>
            <p>{selected.label} · {COVERAGE_COUNT_LABELS[currentState]} {selected.counts[currentState] ?? '—'} 项</p>
            {filtered.length ? <CoverageScenarioEvidence key={`${selected.key}:${currentState}`} scenarios={filtered} /> : <p>当前报告未登记这个结果的逐场景记录。</p>}
          </>
        ) : selected ? <CoverageEvidenceCard key={selected.key} item={selected} showScenarios /> : null}
      </Drawer>
    </CoverageSection>
  )
}

function CoverageReportView({
  strategySource,
  state,
  snapshotState,
  pageTabs = false,
  subsection,
  onSectionChange,
  loading,
  onReload,
}) {
  const [reportParams, setReportParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const { hash, state: coverageNavigationState } = useLocation()
  const source = coverageSource(reportParams)
  const setSource = (nextSource) => {
    const next = new URLSearchParams(reportParams)
    if (nextSource === 'snapshot') next.set('reportSource', nextSource)
    else next.delete('reportSource')
    next.delete('coverageDomain')
    next.delete('coverageStatus')
    if (nextSource === 'workspace' && next.get('acceptanceItem') === 'browser') next.delete('acceptanceItem')
    setReportParams(next, { state: coverageNavigationState })
  }
  const activeState = source === 'snapshot' ? snapshotState : state
  const report = activeState?.report ?? activeState?.previousReport ?? null
  const sections = buildDevTestingCoverageSectionSummaries(loading ? null : report)
  const firstResult = sections.find(({ items }) => items.length > 0)
  const hasResults = Boolean(firstResult)
  const section = coverageSection(reportParams, sections, pageTabs)
  const rulesMatrix = section === 'rules' && subsection === 'scenarios'
  const businessMatrix = section === 'business' && subsection !== 'evidence'
  const { items } = sections.find(({ value }) => value === section)
  const alert = coverageReportAlert(activeState, source, hasResults)
  const focusItem = reportParams.get('acceptanceItem') || (hash === '#coverage-browser' ? 'browser' : '')
  const focusLabel = DEV_TESTING_COVERAGE_ACCEPTANCE_ITEMS.find(({ key }) => key === focusItem)?.label.split(' / ')[0]
  const focusedAcceptance = report?.acceptance?.[focusItem]
  const snapshotAvailable = source === 'snapshot' || snapshotState?.status === 'failed' ||
    buildDevTestingCoverageSectionSummaries(snapshotState?.report).some(({ items }) => items.length > 0)
  const repository = report?.repository || {}
  const shortCommit = repository.commit
    ? repository.commit.slice(0, 12)
    : '未记录'
  const reportInfo = (
    <DevTestingDetails id="coverage-info" label="报告信息" title="覆盖报告信息">
      {section === 'acceptance' ? <DevTestingStrategyGuide source={strategySource} evidence /> : null}
      {report ? (
        <section className="erp-dev-testing-coverage-report-details">
          <h3>报告来源</h3>
          <div className="erp-dev-testing-coverage-identity">
            <span><small>来源</small>{source === 'snapshot' ? '历史隔离验证' : '工作区报告'}</span>
            <span><small>提交</small><code>{shortCommit}</code></span>
            <span><small>源码</small>{repository.dirty === null ? '未记录' : repository.dirty ? '有未提交改动' : '干净'}</span>
            <span><small>采集时间</small><DevTimestamp value={report.generatedAt} missing="时间未记录" /></span>
            <span className="erp-dev-testing-coverage-identity__fingerprint"><small>Fingerprint</small><code>{repository.fingerprint || '未记录'}</code></span>
          </div>
        </section>
      ) : null}
      {report?.policy.length > 0 ? (
        <ul>{report.policy.map((item) => <li key={item.key}>{item.label} · {item.note}</li>)}</ul>
      ) : null}
    </DevTestingDetails>
  )
  const sourceControl = snapshotAvailable ? (
    <Segmented
      aria-label="覆盖报告来源"
      className="erp-dev-testing-coverage-source"
      value={source}
      onChange={setSource}
      options={[
        { label: '当前工作区', value: 'workspace' },
        { label: '历史隔离验证', value: 'snapshot' },
      ]}
    />
  ) : null
  const reloadControl = <Button aria-label="重读报告" icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={onReload}>重读报告</Button>
  const reportNotice = !loading && alert?.type === 'error'
    ? <WorkbenchNotice tone="error" title={alert.title} description={alert.description} />
    : null
  const reportFact = reportNotice && !report ? null : {
    label: section === 'rules' ? '前端与后端证据' : '覆盖证据',
    value: (
      <Space wrap size={[8, 2]}>
        {loading ? <Text type="secondary">正在读取报告</Text> : null}
        {!loading && !reportNotice && alert ? <Text type={alert.type === 'warning' ? 'warning' : 'secondary'}>{alert.title}</Text> : null}
        {report ? <DevTimestamp value={report.generatedAt} action={loading || activeState?.previousReport ? '上次采集' : '采集于'} missing="采集时间未记录" /> : null}
      </Space>
    ),
  }
  const evidenceTools = (
    <>
      {section === 'rules' && pageTabs ? null : <DevTestingEnvironment view="coverage" compact />}
      {reading ? null : reportInfo}
    </>
  )

  const evidenceBody = (
    <>
      {businessMatrix ? <DevChainScenarioMatrix /> : null}
      {!businessMatrix && !loading && items.length === 0 && (hasResults || subsection === 'evidence') ? (
        <WorkbenchSection title={sections.find(({ value }) => value === section)?.label}>
          <Text type="secondary">{hasResults ? `当前报告没有${section === 'acceptance' && focusLabel ? focusLabel : '该类'}证据。` : '当前来源尚无可读的前后端场景证据。'}</Text>
        </WorkbenchSection>
      ) : null}

      {items.length > 0 ? (
        <>
          {section === 'code' ? (
            <CoverageSection
              title="代码覆盖"
              description="Go 含生成物，Web 仅计已加载模块；均不等于本轮改动覆盖。"
            >
              {pageTabs ? (
                <div className="erp-dev-tool-table-wrap">
                  <table className="erp-dev-tool-table erp-dev-testing-code-table" data-table-lines="appearance" aria-label="代码覆盖结果">
                    <thead><tr><th scope="col">统计范围</th><th scope="col">状态</th><th scope="col">覆盖读数</th><th scope="col">结论与证据</th></tr></thead>
                    <tbody>{items.map((item) => <CoverageEvidenceCard key={item.key} item={item} codeRow noteInDetails />)}</tbody>
                  </table>
                </div>
              ) : (
                <div className="erp-dev-testing-coverage-grid erp-dev-testing-coverage-grid--code">
                  {items.map((item) => <CoverageEvidenceCard key={item.key} item={item} noteInDetails />)}
                </div>
              )}
            </CoverageSection>
      ) : null}

          {section === 'business' && (!pageTabs || !businessMatrix) ? <BusinessCoverageReview report={report} /> : null}

          {section === 'gates' ? (
            <CoverageSection
              title="门禁结果"
              description="报告声明必做的检查即使缺少执行回执，也会列在这里。"
            >
              <div className="erp-dev-testing-coverage-grid">
                {items.map((item) => <CoverageEvidenceCard key={item.key} item={item} />)}
              </div>
            </CoverageSection>
      ) : null}

          {section === 'acceptance' ? (
            <CoverageSection
              title="运行与验收"
              description="PostgreSQL、浏览器、readiness、目标环境与客户验收各自留证。"
            >
              {focusLabel && !items.includes(focusedAcceptance) ? <Text type="secondary">当前报告没有{focusLabel}证据。</Text> : null}
              <div className="erp-dev-testing-coverage-grid">
                {items.toSorted((left, right) => Number(right === focusedAcceptance) - Number(left === focusedAcceptance)).map((item) => (
                  <CoverageEvidenceCard
                    key={item.key}
                    id={`coverage-${item.key}`}
                    item={item}
                  />
            ))}
              </div>
            </CoverageSection>
      ) : null}
        </>
  ) : null}
    </>
  )

  return (
    <div
      className={pageTabs ? 'erp-dev-testing-coverage-view' : 'erp-dev-testing-coverage-view erp-dev-testing-coverage-view--reading'}
      aria-label="测试覆盖状态"
      aria-busy={loading}
    >
      {rulesMatrix ? <DevChainScenarioMatrix fromLabel="用例规则" /> : section === 'rules' ? (
        <DevBusinessRulesPanel
          report={report}
          pageTabs={pageTabs}
          reportCurrent={!loading && source === 'workspace' && activeState?.status === 'current'}
          reportReadStatus={loading ? 'pending' : activeState?.status === 'failed' ? 'failed' : 'ready'}
          reportReadout={{ sourceControl, reloadControl, reportFact, reportNotice, evidenceTools }}
        />
      ) : (
        <>
          <WorkbenchToolbar className="erp-dev-testing-coverage-toolbar" tools={<>{reloadControl}{evidenceTools}</>}>
            {sourceControl}
            {reportFact ? <WorkbenchFacts items={[reportFact]} aria-live="polite" /> : null}
          </WorkbenchToolbar>
          {reportNotice}
        </>
      )}
      {section !== 'rules' && pageTabs ? (
        <section className="erp-dev-testing-coverage-reading" aria-label={activeState?.previousReport ? '上次覆盖证据' : '当前覆盖证据'}>{evidenceBody}</section>
      ) : null}
      {hasResults && section !== 'rules' && !pageTabs ? (
        <WorkbenchReading
          label="覆盖证据类型"
          detailLabel={activeState?.previousReport ? '上次覆盖证据' : '当前覆盖证据'}
          className="erp-dev-testing-coverage-reading"
          items={sections.filter(({ value, items }) => value !== 'rules' && items.length > 0).map(({ value, label, status }) => ({
          value,
          label: (
            <>
              {label}
              {report && status && !['passed', 'collected', 'not_applicable'].includes(status) ? (
                <Tag color={coverageTagColor(getDevTestingCoverageStatusMeta(status).tone)}>
                  {getDevTestingCoverageStatusMeta(status).label.split(' / ')[0]}
                </Tag>
              ) : null}
            </>
          ),
        }))}
          value={section}
          onChange={onSectionChange}
        >
          {evidenceBody}
        </WorkbenchReading>
      ) : null}
      {reading && (hasResults || section === 'rules') ? reportInfo : null}
    </div>
  )
}

function useCoverageReports(active) {
  const [reports, setReports] = useState(null)
  const [revision, setRevision] = useState(0)
  const loading = reports?.revision !== revision
  useEffect(() => {
    if (!active || !loading) return undefined
    const controller = new AbortController()
    async function read(path, normalize) {
      try {
        const response = await fetch(path, { cache: 'no-store', signal: controller.signal })
        return normalize(await response.json(), { httpStatus: response.status })
      } catch {
        return normalize({ status: 'failed', message: '覆盖报告读取失败' }, { httpStatus: 500 })
      }
    }
    Promise.all([
      read(DEV_TESTING_COVERAGE_API_PATH, normalizeDevTestingCoverageEnvelope),
      read(DEV_TESTING_COVERAGE_SNAPSHOT_API_PATH, normalizeDevTestingCoverageSnapshot),
    ]).then(([workspace, snapshot]) => {
      if (controller.signal.aborted) return
      setReports((previous) => {
        const retainPrevious = (next, old) => {
          const previousReport = old?.report ?? old?.previousReport
          return next.status === 'failed' && previousReport ? { ...next, previousReport } : next
        }
        return {
          workspace: retainPrevious(workspace, previous?.workspace),
          snapshot: retainPrevious(snapshot, previous?.snapshot),
          revision,
        }
      })
    })
    return () => controller.abort()
  }, [active, loading, revision])
  return { ...reports, loading, reload: () => setRevision((value) => value + 1) }
}

function CloseoutReport() {
  const [state, setState] = useState(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    createDevTestingOperationClient().summary({ signal: controller.signal }).then(
      (summary) => { if (!controller.signal.aborted) setState({ hooks: summary.hooks }) },
      () => { if (!controller.signal.aborted) setState({ error: 'Hook 接线读取失败' }) }
    )
    return () => controller.abort()
  }, [revision])
  return <GitCloseoutView hooks={state?.hooks} loading={!state} error={state?.error} onReload={() => { setState(null); setRevision((value) => value + 1) }} />
}

function TestingGuideTools() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const items = GUIDE_DOCUMENTS.map(({ value, label, to }) => ({
    key: value,
    label: <Link to={to} tabIndex={-1}>{label}</Link>,
    onClick: ({ domEvent }) => {
      if (domEvent.type !== 'click' || !domEvent.target?.closest?.('a')) {
        domEvent.preventDefault()
        navigate(to)
      }
      setOpen(false)
    },
  }))
  return (
    <Dropdown trigger={['click']} placement="bottomRight" menu={{ items }} open={open} onOpenChange={setOpen} autoFocus destroyOnHidden>
      <Button aria-haspopup="menu" aria-expanded={open}>范围与命令 <DownOutlined aria-hidden="true" /></Button>
    </Dropdown>
  )
}

function TestingGuide({ coverage, onRead, pageTabs = false }) {
  const [params, setParams] = useDevTestingReportSearch()
  const { pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  const saveMapContext = useCallback((testingMapContext) => {
    navigate({ pathname, search, hash }, {
      replace: true,
      preventScrollReset: true,
      state: { ...state, testingMapContext },
    })
  }, [pathname, search, hash, state, navigate])
  const view = params.get('view')
  const guide = params.get('guide')
  const legacyTopic = view === 'commands' || view === 'tiers' ? view : guide
  const legacyDocument = GUIDE_DOCUMENTS.find(({ value }) => value === legacyTopic)
  const topic = GUIDE_TOPICS.find(({ value }) => value === guide) || GUIDE_TOPICS[0]
  if (legacyDocument) return <Navigate replace to={legacyDocument.to} />

  const selectTopic = (value) => {
    const next = new URLSearchParams(params)
    next.set('guide', value)
    next.delete('testingDetail')
    setParams(next, { state })
  }

  const content = topic.value === 'project' ? (
    <DevTestingProcessMap
      context={state?.testingMapContext}
      onContextChange={saveMapContext}
      onRead={onRead}
      coverage={describeTestingCoverage(coverage.workspace, coverage.snapshot, coverage.loading)}
      onCoverageReload={coverage.reload}
    />
  ) : topic.value === 'chain-coverage' ? <ChainCoverage onRead={onRead} /> : (
    <DevTestingStrategyGuide source={strategySource} topic={topic.value} title={topic.label} />
  )

  return (
    <section aria-label="测试指引">
      {pageTabs ? content : (
        <WorkbenchReading
          className="erp-dev-testing-guide-reading"
          label="测试指引目录"
          items={GUIDE_ITEMS}
          value={topic.value}
          onChange={selectTopic}
        >
          {content}
        </WorkbenchReading>
      )}
    </section>
  )
}

function useTestingCiSummary(active) {
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)
  const loading = result?.revision !== revision
  useEffect(() => {
    if (!active || !loading) return undefined
    const controller = new AbortController()
    createDevQualityGateClient().summary({ signal: controller.signal }).then(
      (summary) => {
        if (controller.signal.aborted) return
        const { current, gitSha, pipeline, status } = summary.serverEvidence
        const matchesCommit = gitSha === summary.repository.commit
        const valid = pipeline ? current && matchesCommit : !gitSha || matchesCommit
        if (!valid) {
          setResult({ summary: null, failed: true, revision })
          return
        }
        setResult((previous) => {
          const lastSummary = previous?.summary
          if (status === 'unavailable' && lastSummary?.repository.commit === summary.repository.commit && lastSummary.serverEvidence.status !== 'unavailable') {
            return { summary: lastSummary, failed: true, revision }
          }
          return { summary, failed: false, revision }
        })
      },
      () => {
        if (!controller.signal.aborted) {
          setResult((previous) => ({ summary: previous?.summary ?? null, failed: true, revision }))
        }
      },
    )
    return () => controller.abort()
  }, [active, loading, revision])
  return { summary: result?.summary, loading, failed: !loading && result.failed, reload: () => setRevision((value) => value + 1) }
}

function TestingCiTools({ ci }) {
  return (
    <>
      <DevTestingEnvironment view="server" compact />
      <Button icon={<ReloadOutlined aria-hidden="true" />} loading={ci.loading} onClick={ci.reload}>重新读取 CI</Button>
    </>
  )
}

function TestingCiReport({ ci, section }) {
  const reading = useDevTestingReading()
  const [params, setParams] = useDevTestingReportSearch()
  const { hash, state } = useLocation()
  const navigate = useNavigate()
  const { summary, loading, failed } = ci
  const requestedJob = params.get('job') || ''
  const focusJob = section === 'reports' && requestedJob !== 'browser' && /^[a-z][a-z0-9_ /-]{1,119}$/iu.test(requestedJob) ? requestedJob : undefined
  const selectJobGroup = (group) => {
    const next = new URLSearchParams(params)
    next.set('view', 'server')
    next.delete('section')
    if (group === 'all') next.delete('ciGroup')
    else next.set('ciGroup', group)
    setParams(next, { state, preventScrollReset: true })
  }
  const setBrowserQuery = (query) => {
    const next = new URLSearchParams(params)
    if (query) next.set('ciQuery', query)
    else next.delete('ciQuery')
    if (reading) setParams(next)
    else navigate({ search: next.toString(), hash }, { replace: true, state, preventScrollReset: true })
  }
  return (
    <WorkbenchSection
      flat
      aria-label="GitLab CI 报告"
      aria-busy={loading}
      tools={reading ? <TestingCiTools ci={ci} /> : null}
    >
      {loading ? <WorkbenchNotice tone="loading" title="正在读取 GitLab CI" /> : null}
      {failed ? <WorkbenchNotice tone="error" title="当前提交的 CI 结果读取失败" description={summary ? '上次读取记录仅供追溯。' : '可重新读取 GitLab CI。'} /> : null}
      {summary ? (
        <ServerCiEvidencePanel
          summary={summary}
          stale={loading || failed}
          inlineHistory
          focusJob={focusJob}
          section={section}
          jobGroup={params.get('ciGroup')}
          onJobGroup={selectJobGroup}
          browserSearch={{ value: (params.get('ciQuery') || '').slice(0, 160), onChange: setBrowserQuery }}
        />
      ) : null}
    </WorkbenchSection>
  )
}

function TestingReportBody({ view, section, coverage, ci, onRead, inPage = false }) {
  const [params, setParams] = useDevTestingReportSearch()
  const { hash, state } = useLocation()
  const serverSection = view === 'server' ? section || resolveDevTestingServerSection(params, hash) : null
  const selectQualityGuide = (guide) => {
    const next = new URLSearchParams(params)
    next.set('guide', guide)
    setParams(next, { state, replace: true })
  }
  const selectCoverageSection = (section) => {
    const next = new URLSearchParams(params)
    if (section === 'code') next.delete(DEV_TESTING_COVERAGE_SECTION_QUERY_KEY)
    else next.set(DEV_TESTING_COVERAGE_SECTION_QUERY_KEY, section)
    next.delete('coverageDomain')
    next.delete('coverageStatus')
    setParams(next, { state })
  }

  return (
    <React.Suspense fallback={<Loading title="正在读取报告" />}>
      {serverSection === 'targets' ? <DevVerificationEvidence targetsOnly /> : null}
      {serverSection && serverSection !== 'targets' ? <TestingCiReport ci={ci} section={serverSection} /> : null}
      {view === 'coverage' ? (
        <>
          {inPage && parseDevTestingCoverageSection(params) === 'acceptance' ? <DevChainScenarioMatrix title="逐链验收矩阵" fromLabel="验收要求" /> : null}
          <CoverageReportView
            strategySource={strategySource}
            pageTabs={inPage}
            subsection={section}
            onSectionChange={selectCoverageSection}
            state={coverage.workspace}
            snapshotState={coverage.snapshot}
            loading={coverage.loading}
            onReload={coverage.reload}
          />
        </>
      ) : null}
      {view === 'source-cases' ? <SourceCases view={section || 'files'} /> : null}
      {view === 'acceptance-matrix' ? (
        <>
          <DevChainScenarioMatrix title="验收矩阵" fromLabel="验收矩阵" />
          <ChainCoverage onRead={onRead} />
        </>
      ) : null}
      {view === 'chains' ? <ChainAuditReport /> : null}
      {view === 'pressure' ? <DevPressurePanel section={section} /> : null}
      {view === 'closeout' ? <CloseoutReport /> : null}
      {view === 'guide' ? <TestingGuide coverage={coverage} pageTabs={section !== undefined} onRead={onRead} /> : null}
      {view === 'archive' ? <RoundArchive section={section} /> : null}
      {view === DEV_TESTING_FULL_ACCEPTANCE_VIEW ? <DataPreparationReport section={section} /> : null}
      {view === 'data' ? <DataPreparationReport profileKey={DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo} /> : null}
      {view === 'quality' ? (
        <>
          <QualityGateRulesView active guide={['hooks', 'review'].includes(params.get('guide')) ? params.get('guide') : 'flows'} onGuide={selectQualityGuide} sectionOnly />
          <DevVerificationEvidence compact />
        </>
      ) : null}
    </React.Suspense>
  )
}

function getTestingReadingTarget(to, title) {
  const url = new URL(to, 'http://localhost')
  const params = url.searchParams
  if (url.hash === '#coverage-browser') params.set('acceptanceItem', 'browser')
  const views = {
    [DEV_BUSINESS_CHAIN_AUDIT_ROUTE]: 'chains',
    [DEV_DATA_PREPARATION_ROUTE]: 'data',
    [DEV_QUALITY_GATES_ROUTE]: 'quality',
  }
  return { title, view: views[url.pathname] || resolveDevTestingView(params), search: params.toString() }
}

function TestingReadingPanel({ target, coverage, ci }) {
  const search = useState(() => new URLSearchParams(target.search))
  return (
    <DevTestingReadingContext.Provider value={search}>
      <TestingReportBody view={target.view} coverage={coverage} ci={ci} />
    </DevTestingReadingContext.Provider>
  )
}

export default function DevTestingPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { menuTrigger, menuDrawer } = useDevTestingMobileNavigation()
  const [reading, setReading] = useState(null)
  const [readingOpen, setReadingOpen] = useState(false)
  const readingVisible = readingOpen && reading?.locationKey === location.key
  const [readingPanel, setReadingPanel] = useState(null)
  const trigger = useRef(null)
  const isChain = location.pathname.replace(/\/+$/u, '') === DEV_BUSINESS_CHAIN_AUDIT_ROUTE
  const { view, key, label } = resolveDevTestingPage(params, location.hash)
  const overview = view === 'overview'
  const coverage = useCoverageReports(!isChain && (overview || view === 'coverage' || view === 'guide' || (readingVisible && reading.view === 'coverage')))
  const tabs = testingPageTabs(key, params, location.hash)
  const environment = view === 'server' && tabs.value === 'targets'
  const ciTab = view === 'server' && !environment
  const localTabs = ['coverage', 'rules', 'source-cases', 'full-acceptance', 'pressure', 'guide', 'archive'].includes(key) ? tabs : null
  const pageLabel = resolveDevWorkspaceTool(location.pathname, location.search, location.hash)?.tool.label || label
  const ciReading = readingVisible && reading.view === 'server' && resolveDevTestingServerSection(new URLSearchParams(reading.search)) !== 'targets'
  const ci = useTestingCiSummary(!isChain && (overview || ciTab || ciReading))
  const tabId = `testing-${key}`
  const caseIndex = ['rules', 'source-cases'].includes(key)
  const selectCaseSource = (value) => {
    if (value === key) return
    const next = new URLSearchParams(params)
    next.set('view', value === 'rules' ? 'coverage' : 'source-cases')
    if (value === 'rules') next.set('coverage', 'rules')
    else next.delete('coverage')
    next.delete('section')
    setParams(next, { state: location.state, preventScrollReset: true })
  }
  const selectTab = (value) => {
    if (value === tabs.value) return
    const next = new URLSearchParams(key === 'pressure' && window.location.pathname === location.pathname ? window.location.search : params)
    next.delete('testingDetail')
    if (key === 'server') {
      next.set('view', 'server')
      next.delete('job')
      next.delete(DEV_TESTING_COVERAGE_SECTION_QUERY_KEY)
      next.delete('acceptanceItem')
    }
    if (key === 'coverage' || key === 'rules') {
      next.delete('coverageDomain')
      next.delete('coverageStatus')
      next.delete('coverageChain')
      next.delete('coverageScenario')
      next.delete('coverageStep')
    }
    if (tabs.field === DEV_TESTING_COVERAGE_SECTION_QUERY_KEY) next.delete('acceptanceItem')
    if (key === 'rules') next.delete('rule')
    if (value === tabs.items[0].value && key !== 'archive' && tabs.field !== DEV_TESTING_COVERAGE_SECTION_QUERY_KEY) next.delete(tabs.field)
    else next.set(tabs.field, value)
    setParams(next, { state: location.state, preventScrollReset: true })
  }
  const reportNavigation = localTabs || environment || ciTab || overview && tabs.value === 'ci' || key === 'closeout' ? (
    <WorkbenchToolbar
      className="erp-dev-testing-report-toolbar"
      tools={ciTab ? <TestingCiTools ci={ci} />
        : view === 'guide' ? <TestingGuideTools />
          : key === 'rules' && tabs.value === 'formal-rules' ? <DevTestingEnvironment view="coverage" compact /> : undefined}
    >
      {caseIndex ? (
        <Segmented
          aria-label="业务用例索引"
          value={key}
          options={[{ value: 'rules', label: '用例规则' }, { value: 'source-cases', label: '源码用例' }]}
          onChange={selectCaseSource}
        />
      ) : null}
      {localTabs ? <DevTaskNav key={key} compact idPrefix={tabId} ariaLabel={`${label}内容`} items={localTabs.items} value={localTabs.value} onChange={selectTab} /> : null}
      {ciTab && tabs.value === 'reports' ? <DevCiNavigation value="reports" /> : null}
      {overview && tabs.value === 'ci' ? <DevCiNavigation value="overview" /> : null}
      {environment ? <Link to={`/__dev/delivery?${new URLSearchParams({ ...Object.fromEntries(params), view: 'environments', section: '' })}`}>查看环境与验收事实</Link> : null}
      {key === 'closeout' ? (
        <DevQualityChecksNavigation
          value="closeout"
          onChange={(value) => {
            if (value !== 'closeout') navigate(`${DEV_QUALITY_GATES_ROUTE}?view=${value === 'workspace' ? 'run' : 'server'}`, { state: location.state })
        }}
        />
      ) : null}
    </WorkbenchToolbar>
  ) : null
  const panel = localTabs ? [tabId, localTabs.value] :
    ciTab && tabs.value === 'reports' ? ['ci-reports', 'reports'] :
      overview && tabs.value === 'ci' ? ['ci-reports', 'overview'] :
        key === 'closeout' ? ['quality-gates-group', 'closeout'] : null
  const panelProps = panel ? { role: 'tabpanel', id: `${panel[0]}-panel-${panel[1]}`, 'aria-labelledby': `${panel[0]}-tab-${panel[1]}` } : undefined
  const renderReport = (content) => (
    <>
      {reportNavigation}
      <div {...panelProps}>{content}</div>
    </>
  )

  const openReading = useCallback((to, label, element) => {
    const target = getTestingReadingTarget(to, label)
    trigger.current = { element }
    setReading({ ...target, locationKey: location.key })
    setReadingOpen(true)
  }, [location.key])

  useEffect(() => {
    if (readingVisible || readingPanel || !reading) return undefined
    const source = trigger.current
    let focusFrame
    const settleFrame = requestAnimationFrame(() => {
      focusFrame = requestAnimationFrame(() => {
        if (trigger.current === source && source?.element.isConnected) {
          source.element.focus({ preventScroll: true })
        }
      })
    })
    return () => {
      cancelAnimationFrame(settleFrame)
      if (focusFrame !== undefined) cancelAnimationFrame(focusFrame)
    }
  }, [reading, readingVisible, readingPanel])

  return (
    <div className="erp-dev-testing-page erp-dev-workspace-page erp-dev-tool-page erp-dev-testing-page--local">
      <DevPageNav />
      {isChain ? (
        <React.Suspense fallback={<Loading title="正在读取报告" />}>
          <Outlet context={menuTrigger} />
        </React.Suspense>
      ) : (
        <>
          <DevPageHeader
            className="erp-dev-testing-header"
            title={(
              <div className="erp-dev-testing-header__copy">
                {menuTrigger}
                <Space align="center" size={10}>
                  <SafetyCertificateOutlined className="erp-dev-testing-header__icon" aria-hidden="true" />
                  <Title level={1} className="erp-dev-testing-title">{pageLabel}</Title>
                </Space>
              </div>
            )}
            tools={overview ? <Link className="erp-dev-reading-link" to="/__dev/testing?view=guide">测试指引</Link>
              : key === 'guide' ? <Link className="erp-dev-reading-link" to="/__dev/quality">返回验证总览</Link> : null}
          >
            <DevReadingReturn />
          </DevPageHeader>
          <main className={`erp-dev-testing-shell erp-dev-testing-surface${overview && tabs.value === 'ci' ? ' erp-dev-testing-surface--table' : ''}`}>
            {renderReport(
              overview ? <DevTestingOverview coverage={coverage} ci={ci} section={tabs.value} /> : (
                <TestingReportBody view={view} coverage={coverage} ci={ci} inPage section={tabs?.value} onRead={openReading} />
              )
            )}
          </main>
        </>
      )}
      {reading ? (
        <Drawer
          title={reading.title}
          width="min(1040px, 100vw)"
          open={readingVisible}
          onClose={() => setReadingOpen(false)}
          panelRef={setReadingPanel}
          rootClassName="erp-dev-testing-page erp-dev-testing-reading-drawer"
          destroyOnHidden
        >
          <TestingReadingPanel key={`${reading.view}:${reading.search}`} target={reading} coverage={coverage} ci={ci} />
        </Drawer>
      ) : null}
      {menuDrawer}
    </div>
  )
}

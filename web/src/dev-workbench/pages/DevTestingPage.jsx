import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftOutlined,
  CopyOutlined,
  DownOutlined,
  FileSearchOutlined,
  MenuOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Alert, Button, Checkbox, List, Progress, Skeleton, Space, Tag, Typography } from 'antd'
import { Link, Navigate, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Loading } from '@/common/components/loading'
import { useAppPagination } from '@/common/components/pagination/AppPagination'
import Table from '@/common/components/table/AppTable'
import Drawer from '@/common/components/drawer/AppDrawer'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { message } from '@/common/utils/antdApp'
import strategySource from '../../../../docs/product/自动化测试策略.md?raw'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import { DevSourceReference } from '../components/DevSourceReferences.jsx'
import { WorkbenchNotice, WorkbenchReading, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import DevPressurePanel from '../components/DevPressurePanel.jsx'
import DevBusinessRulesPanel from '../components/DevBusinessRulesPanel.jsx'
import DevTestingDetails from '../components/DevTestingDetails.jsx'
import DevTestingStrategyGuide from '../components/DevTestingStrategyGuide.jsx'
import DevTestingOverview from '../components/DevTestingOverview.jsx'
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
  isDevTestingBrowserCiResult,
  normalizeDevTestingCoverageEnvelope,
  normalizeDevTestingCoverageSnapshot,
  parseDevTestingCoverageSection,
  parseDevTestingTierLabels,
  resolveDevTestingView,
} from '../config/devTesting.mjs'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_DATA_PREPARATION_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_QUALITY_ROUTE,
} from '../config/devRoutes.mjs'
import { DEV_DATA_PREPARATION_PROFILE_KEYS } from '../config/devDataPreparation.mjs'
import { DevTestingReadingContext, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import {
  createDevCoverageIdempotencyKey,
  createDevCoverageOperationClient,
  getDevCoverageOperationPresentation,
  isDevCoverageOperationActive,
  normalizeOptionalDevCoverageOperation,
} from '../config/devCoverageOperation.mjs'
import {
  DEV_TESTING_FIXED_ACTIONS,
  DEV_TESTING_GIT_CLOSEOUT_STAGES,
  DEV_TESTING_GIT_HOOK_PATH_COMMAND,
  DEV_TESTING_PREPARE_PUSH_COMMAND,
  createDevTestingOperationClient,
  getDevTestingGitHookStatusMeta,
  getDevTestingOperationPresentation,
  isDevTestingOperationActive,
} from '../config/devTestingOperation.mjs'
import useDevCustomerScope from '../hooks/useDevCustomerScope.mjs'
import useDevTestingOperations, { EMPTY_TESTING_OPERATIONS } from '../hooks/useDevTestingOperations.mjs'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import { TESTING_CI_RESULT_LINK } from '../config/devTestingOverview.mjs'
import { buildDevDocsLocation } from './devDocsNavigation.mjs'

const { Paragraph, Text, Title } = Typography
const DataPreparationReport = React.lazy(() =>
  import('./DevDataPreparationPage.jsx').then(({ DataPreparationReport }) => ({ default: DataPreparationReport }))
)
const FullAcceptanceWorkspace = React.lazy(() =>
  import('./DevDataPreparationPage.jsx').then(({ FullAcceptanceWorkspace }) => ({ default: FullAcceptanceWorkspace }))
)

const ChainAuditReport = React.lazy(() => import('./DevBusinessChainAuditPage.jsx'))
const QualityGateRulesView = React.lazy(() => import('../components/quality-gates/QualityGateRulesView.jsx'))
const TestSourceCatalog = React.lazy(() => import('../components/DevTestingSourceCatalog.jsx'))

const GUIDE_TOPICS = [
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

function CoverageScenarioEvidence({ scenarios }) {
  const [onlyIncomplete, setOnlyIncomplete] = useState(false)
  const [page, setPage] = useState(1)
  const [requestedKey, setRequestedKey] = useState('')
  const detail = useRef(null)
  const recordPagination = useAppPagination({ ...DEV_PAGINATION, pageSize: 8, hideOnSinglePage: true })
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
          <List
            size="small"
            key={selected.key}
            dataSource={selected.matchedTests}
            locale={{ emptyText: '未记录匹配用例。' }}
            pagination={recordPagination}
            renderItem={(test) => <List.Item><code>{test}</code></List.Item>}
          />
        </section>
      ) : null}
    </section>
  )
}

function CoverageEvidenceCard({ item, showScenarios = false, noteInDetails = false, id }) {
  const scenarios = item?.scenarios || []
  const metrics = Object.entries(item?.metrics || {}).filter(([, metric]) => metric.collected)
  const counts = Object.entries(item?.counts || {}).filter(
    ([, value]) => value !== null
  )
  const evidence = Array.isArray(item?.evidence) ? item.evidence : []
  const deferNote = noteInDetails && ['collected', 'passed'].includes(item?.status) &&
    item?.counts?.executed > 0 && !counts.some(([key, value]) => value > 0 && COVERAGE_ISSUE_COUNTS.includes(key))

  const primaryMetric = metrics.find(([key]) => key === 'lines') || metrics[0]
  const issues = counts.filter(([key, value]) => COVERAGE_ISSUE_COUNTS.includes(key) && value > 0)
  const firstProblem = scenarios.find((scenario) => ['failed', 'blocked'].includes(scenario.status))
  const requiredEvidenceMissing = item.required === true && ['missing', 'not_collected'].includes(item.status)
  const scenarioDetails = scenarios.length ? <CoverageScenarioEvidence scenarios={scenarios} /> : null
  return (
    <article id={id} className={`erp-dev-testing-coverage-card erp-dev-testing-coverage-card--${item?.status || 'not_collected'}`}>
      <div className="erp-dev-testing-coverage-card__head"><strong>{item?.label || '未命名证据'}</strong>{requiredEvidenceMissing ? <Tag color="gold">必做缺证</Tag> : <CoverageStatusTag status={item.status} />}</div>
      <div className="erp-dev-testing-coverage-card__reading">
        {primaryMetric ? <span>{COVERAGE_METRIC_LABELS[primaryMetric[0]] || primaryMetric[0]} <b>{formatDevTestingCoverageMetric(primaryMetric[1])}</b></span> : item.counts.executed > 0 ? <span>已执行 {item.counts.executed} 项</span> : null}
        {issues.map(([key, value]) => <span key={key} data-issue={key}>{COVERAGE_COUNT_LABELS[key]} {value}</span>)}
      </div>
      <div className="erp-dev-testing-coverage-card__conclusion">
        {(['failed', 'blocked'].includes(item.status) || requiredEvidenceMissing || issues.length > 0) && item.note ? <p className="erp-dev-testing-coverage-card__note">{item.note}</p> : null}
        {!showScenarios && firstProblem && (firstProblem.note || firstProblem.label) !== item.note ? <p className="erp-dev-testing-coverage-card__note">{firstProblem.note || firstProblem.label}</p> : null}
        <DevTestingDetails id={`coverage-${item?.key || item?.label || 'result'}`} label="结果详情" title={item?.label || '覆盖结果详情'}>
          <CoverageStatusTag status={item?.status} />
          <div className="erp-dev-testing-coverage-card__reading">
            {metrics.length > 0 ? (
              <div className="erp-dev-testing-coverage-card__metrics">
                {metrics.map(([key, metric]) => (
                  <span key={key}>
                    <small>{COVERAGE_METRIC_LABELS[key] || key}</small>
                    <b>{formatDevTestingCoverageMetric(metric)}</b>
                    {metric.percentage !== null ? (
                      <Progress
                        percent={metric.percentage}
                        size="small"
                        showInfo={false}
                      />
                ) : null}
                  </span>
            ))}
              </div>
        ) : null}
            {counts.length > 0 ? (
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
            {item?.note && !deferNote ? (
              <p className="erp-dev-testing-coverage-card__note">{item.note}</p>
        ) : null}
            {evidence.length > 0 || (deferNote && item?.note) ? (
              <section className="erp-dev-reading-section erp-dev-testing-coverage-card__details">
                <h3>口径与证据</h3>
                {deferNote && item?.note ? <p className="erp-dev-testing-coverage-card__note">{item.note}</p> : null}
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
      </div>
      {showScenarios ? scenarioDetails : null}
    </article>
  )
}

function CoverageSection({
  title,
  description,
  matrix = false,
  children,
}) {
  return (
    <WorkbenchSection flat className="erp-dev-testing-coverage-section" aria-label={title}>
      {description ? <Text type="secondary">{description}</Text> : null}
      {matrix ? (
        <div className="erp-dev-testing-coverage-matrix__head" aria-hidden>
          <span>检查项与状态</span>
          <span>本次读数</span>
          <span>结论与证据</span>
        </div>
      ) : null}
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
  if (state?.status === 'snapshot') {
    return { type: 'info', title: '正在查看历史隔离验证' }
  }
  return state?.status === 'current'
    ? { type: 'info', title: '报告与当前仓库指纹匹配' }
    : { type: 'warning', title: '覆盖报告已过期' }
}

function operationUpdateAction(operation) {
  return operation?.finishedAt ? '完成于' : '更新于'
}

function CoverageOperationPanel({ operation, error }) {
  if (!operation && !error) return null
  const presentation = getDevCoverageOperationPresentation(operation)
  const progressStatus = presentation.active
    ? 'active'
    : operation?.status === 'completed' && operation?.outcome === 'passed'
      ? 'success'
      : operation?.status === 'failed'
        ? 'exception'
        : 'normal'
  const tagColor = {
    primary: 'blue',
    success: 'green',
    warning: 'gold',
    danger: 'red',
  }[presentation.tone]

  return (
    <div
      className={`erp-dev-testing-coverage-operation erp-dev-testing-coverage-operation--${presentation.tone}`}
      role="status"
      aria-live="polite"
    >
      <div className="erp-dev-testing-coverage-operation__head">
        <div>
          <Tag color={tagColor}>{presentation.label}</Tag>
          <strong>{presentation.stageLabel}</strong>
        </div>
        {operation ? (
          <Space direction="vertical" size={2}>
            <DevTimestamp
              value={operation?.createdAt}
              action="开始于"
              missing="开始时间未证明"
            />
            <DevTimestamp
              value={operation.finishedAt || operation.updatedAt}
              action={operationUpdateAction(operation)}
              missing="更新时间未证明"
            />
          </Space>
        ) : null}
      </div>
      <Progress
        percent={presentation.percentage}
        status={progressStatus}
        showInfo={false}
        size="small"
      />
      {operation?.message ? <p>{operation.message}</p> : null}
      {operation?.events?.length ? (
        <details className="erp-dev-disclosure">
          <summary>查看 {operation.events.length} 条采集事件</summary>
          <ol>
            {operation.events.map((event, index) => (
              <li key={`${event.at}:${event.stage}:${index}`}>
                <DevTimestamp value={event.at} missing="事件时间未证明" />
                {' · '}
                {event.message}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {error ? (
        <p className="erp-dev-testing-coverage-operation__error">{error}</p>
      ) : null}
    </div>
  )
}

function ValidationPlanPanel({ plan, tiers, loading, error, busy, onGenerate, children }) {
  const shortCommit = plan?.repository?.commit?.slice(0, 12) || '未生成'
  return (
    <section className="erp-dev-testing-validation-plan" aria-label="验证计划">
      <div className="erp-dev-testing-validation-plan__head">
        <Button
          type="primary"
          icon={<FileSearchOutlined />}
          loading={loading}
          onClick={onGenerate}
          aria-label={plan ? '重新生成计划' : '生成本轮验证计划'}
        >
          {plan ? '更新验证计划' : '生成验证计划'}
        </Button>
        {children}
      </div>
      {busy?.active ? (
        <Alert
          showIcon
          type="info"
          message="当前执行端已有 QA 任务正在运行"
          description={`当前类型：${
            busy.kind === 'coverage' ? '覆盖基线' : '固定验证'
          } · ${busy.profile}。计划仍可只读生成，但新的执行动作会保持禁用。`}
        />
      ) : null}
      {error ? <Alert showIcon type="error" message={error} /> : null}
      {plan ? (
        <div className="erp-dev-testing-plan-summary">
          <span>{plan.changedCount} 个改动文件 · 建议 {plan.affectedScopes.length} 类检查</span>
          <DevTestingDetails id="validation-plan" label="计划详情" title="本轮验证计划">
            <div className="erp-dev-testing-validation-plan__body">
              <div
                className="erp-dev-testing-validation-plan__map"
                role="list"
                aria-label="改动到验证建议的映射"
              >
                <span role="listitem">
                  <small>改动输入</small>
                  <b>{plan.changedCount} 个文件</b>
                </span>
                <span role="listitem">
                  <small>建议范围</small>
                  <b>{plan.affectedScopes.map((scope) => tiers.find((tier) => tier.key === scope)?.level.replace(/^T[0-8]\s*/u, '') || scope).join('、')}</b>
                </span>
                <span role="listitem">
                  <small>后续判断</small>
                  <b>
                    {plan.commands.length} 项命令 · {plan.followUps.length} 项补证
                  </b>
                </span>
              </div>
              <section className="erp-dev-testing-validation-plan__details">
                <h3>查看建议命令、待补证据与计划身份</h3>
                <p>T0–T8 只表示选测范围，不表示检查已执行。</p>
                <div className="erp-dev-testing-validation-plan__identity">
                  <span>
                    <small>最广受影响范围</small>
                    <b>{plan.maxAffectedScope}</b>
                  </span>
                  <span>
                    <small>仓库身份</small>
                    <code>
                      {shortCommit} ·{' '}
                      {plan.repository.dirty ? '有未提交改动' : '干净现场'}
                    </code>
                  </span>
                  <span>
                    <small>计划生成</small>
                    <DevTimestamp
                      value={plan.generatedAt}
                      missing="计划生成时间未证明"
                    />
                  </span>
                </div>
                <div className="erp-dev-testing-validation-plan__lists">
                  <div>
                    <strong>建议命令</strong>
                    {plan.commands.length > 0 ? (
                      <ol>
                        {plan.commands.map((command) => (
                          <li key={command.id}>
                            <span>[{command.scope === 'LOCAL_FULL' ? '本地完整门禁' : command.scope}] {command.label}</span>
                            <code>{command.command}</code>
                          </li>
                    ))}
                      </ol>
                ) : (
                  <p>当前只保留 T0 静态检查。</p>
                )}
                  </div>
                  <div>
                    <strong>待补证据</strong>
                    {plan.followUps.length > 0 ? (
                      <ul>
                        {plan.followUps.map((item, index) => (
                          <li key={`${item.scope}-${index}`}>
                            [{item.scope}] {item.text}
                          </li>
                    ))}
                      </ul>
                ) : (
                  <p>计划未声明额外 follow-up。</p>
                )}
                  </div>
                </div>
                <p className="erp-dev-testing-validation-plan__note">
                  计划生成后代码继续变化会使它失去当前性；执行前应重新生成。最终
                  clean HEAD 仍需独立 prepare-push 回执。
                </p>
              </section>
            </div>
          </DevTestingDetails>
          {plan.localGate === 'full' ? (
            <Alert
              showIcon
              type="warning"
              message="当前改动需要完整门禁"
              description="计划只说明选择结果，不会替你执行 full、数据库、浏览器、发布或 UAT。"
            />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

function ValidationActionRow({ action, operation, disabled, starting, onRun }) {
  const [expanded, setExpanded] = useState(false)
  const presentation = getDevTestingOperationPresentation(operation)
  const detailId = `testing-action-${action.key}-details`
  const tagColor = {
    primary: 'blue',
    success: 'green',
    warning: 'gold',
    danger: 'red',
  }[presentation.tone]
  return (
    <>
      <tr className="erp-dev-testing-validation-row" data-action-key={action.key}>
        <th scope="row">
          <Button
            type="link"
            className="erp-dev-testing-action-details-trigger"
            icon={expanded ? <DownOutlined /> : <RightOutlined />}
            aria-label={`查看${action.label}详情`}
            aria-expanded={expanded}
            aria-controls={detailId}
            onClick={() => setExpanded((value) => !value)}
          >
            {action.shortLabel}
          </Button>
        </th>
        <td>
          <Tag color={tagColor}>{presentation.label}</Tag>
          {operation?.message && presentation.tone !== 'success' && action.key !== 'rpc-examples' ? <p role="status">{operation.message}</p> : null}
        </td>
        <td>
          {action.key === 'rpc-examples' ? (
            <Text type="secondary">接口样例检查</Text>
          ) : (
            <Button
              icon={<PlayCircleOutlined />}
              loading={starting || presentation.active}
              disabled={disabled || presentation.active}
              aria-label={action.label}
              onClick={() => onRun(action.key)}
            >
              {presentation.active ? '运行中…' : '运行'}
            </Button>
          )}
        </td>
      </tr>
      {expanded ? (
        <tr>
          <td colSpan={3}>
            <div id={detailId} className="erp-dev-testing-validation-row__details">
              <p>{action.description}</p>
              <p>{action.boundary}</p>
              {operation?.message ? <p>{operation.message}</p> : null}
              {operation ? (
                <Space direction="vertical" size={2}>
                  <DevTimestamp
                    value={operation.createdAt}
                    action="开始于"
                    missing="开始时间未证明"
                  />
                  <DevTimestamp
                    value={operation.finishedAt || operation.updatedAt}
                    action={operationUpdateAction(operation)}
                    missing="更新时间未证明"
                  />
                </Space>
              ) : (
                <p>尚无本项执行回执</p>
              )}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

function ValidationWorkspace({
  plan,
  tiers,
  planLoading,
  planError,
  summary,
  summaryError,
  actionStarting,
  customerScope,
  customerReady,
  onGeneratePlan,
  onRunAction,
}) {
  const operations = summary?.operations || EMPTY_TESTING_OPERATIONS
  const busy = summary?.busy || { active: false, kind: '', profile: '' }
  const anyActive = Object.values(operations).some(isDevTestingOperationActive)
  const actionsDisabled =
    !summary ||
    Boolean(summaryError) ||
    busy.active ||
    anyActive ||
    Boolean(actionStarting)
  const customerSelectorDisabled =
    busy.active || anyActive || Boolean(actionStarting)

  return (
    <section
      className="erp-dev-testing-validation"
      aria-label="本轮验证固定动作"
    >
      <ValidationPlanPanel
        plan={plan}
        tiers={tiers}
        loading={planLoading}
        error={planError}
        busy={busy}
        onGenerate={onGeneratePlan}
      >
        <DevCustomerScopeSelector
          compact
          scope={customerScope}
          onChange={customerScope.selectCustomer}
          disabled={customerSelectorDisabled}
          label="权限检查客户"
          note=""
          invalidDescription="岗位权限与任务可见性巡检已停止；开发门禁与字段联动专项仍可独立运行。"
        />
      </ValidationPlanPanel>
      {summaryError ? (
        <Alert
          showIcon
          type="error"
          message={summaryError}
          description="后台任务可能仍在运行；状态恢复前请勿重复发起。"
        />
      ) : null}
      <div className="erp-dev-testing-validation__actions erp-dev-tool-table-wrap">
        <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="固定检查与独立证据">
          <thead>
            <tr>
              <th scope="col">检查</th>
              <th scope="col">最近结果</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {DEV_TESTING_FIXED_ACTIONS.map((action) => (
              <ValidationActionRow
                key={action.key}
                action={action}
                operation={operations[action.key]}
                disabled={
                  actionsDisabled ||
                  (action.key === 'role-access' && !customerReady)
                }
                starting={actionStarting === action.key}
                onRun={onRunAction}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function CoverageReportView({
  strategySource,
  state,
  snapshotState,
  section: requestedSection,
  onSectionChange,
  capture,
  loading,
  onReload,
}) {
  const [reportParams, setReportParams] = useDevTestingReportSearch()
  const { hash, state: coverageNavigationState } = useLocation()
  const operationPresentation = getDevCoverageOperationPresentation(capture?.operation)
  const source = reportParams.getAll('reportSource').length === 1 && reportParams.get('reportSource') === 'snapshot'
    ? 'snapshot' : 'workspace'
  const requestedDomain = reportParams.getAll('coverageDomain').length === 1 ? reportParams.get('coverageDomain') : ''
  const setSource = (nextSource) => {
    const next = new URLSearchParams(reportParams)
    if (nextSource === 'snapshot') next.set('reportSource', nextSource)
    else next.delete('reportSource')
    next.delete('coverageDomain')
    if (nextSource === 'workspace' && next.get('acceptanceItem') === 'browser') next.delete('acceptanceItem')
    setReportParams(next, { state: coverageNavigationState })
  }
  const setRequestedDomain = (domain) => {
    const next = new URLSearchParams(reportParams)
    if (domain) next.set('coverageDomain', domain)
    else next.delete('coverageDomain')
    setReportParams(next, { state: coverageNavigationState })
  }
  const activeState = source === 'snapshot' ? snapshotState : state
  const report = activeState?.report || null
  const sections = buildDevTestingCoverageSectionSummaries(report)
  const firstResult = sections.find(({ items }) => items.length > 0)
  const hasResults = Boolean(firstResult)
  const section = reportParams.has(DEV_TESTING_COVERAGE_SECTION_QUERY_KEY) ? requestedSection : firstResult?.value || requestedSection
  const { items } = sections.find(({ value }) => value === section)
  const alert = coverageReportAlert(activeState, source, hasResults)
  const focusItem = reportParams.get('acceptanceItem') || (hash === '#coverage-browser' ? 'browser' : '')
  const focusLabel = DEV_TESTING_COVERAGE_ACCEPTANCE_ITEMS.find(({ key }) => key === focusItem)?.label.split(' / ')[0]
  const focusedAcceptance = report?.acceptance?.[focusItem]
  const snapshotAvailable = source === 'snapshot' || snapshotState?.status === 'failed' ||
    buildDevTestingCoverageSectionSummaries(snapshotState?.report).some(({ items }) => items.length > 0)
  const domains = section === 'business' ? items.filter((item) => item !== report?.businessCoverage) : []
  const selectedDomain = domains.find((item) => item.key === requestedDomain)
  const repository = report?.repository || {}
  const shortCommit = repository.commit
    ? repository.commit.slice(0, 12)
    : '未记录'

  return (
    <div
      className="erp-dev-testing-coverage-view"
      aria-label="测试覆盖状态"
      aria-busy={loading || operationPresentation.active}
    >
      <div className="erp-dev-testing-coverage-overview">
        <WorkbenchToolbar
          className="erp-dev-testing-coverage-toolbar"
          actions={(
            <>
              {capture ? (
                <Button
                  type="primary"
                  icon={<PlayCircleOutlined aria-hidden="true" />}
                  loading={capture.starting || operationPresentation.active}
                  disabled={
                operationPresentation.active || capture.busy?.active || !capture.ready
              }
                  onClick={() => {
                setSource('workspace')
                capture.collect()
              }}
                >
                  {operationPresentation.active
                ? '采集中…'
                : capture.busy?.active
                  ? '已有验证在运行'
                  : !capture.ready
                    ? '正在核对任务状态'
                    : '采集本地覆盖基线'}
                </Button>
              ) : null}
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={loading}
                onClick={onReload}
              >
                重新读取
              </Button>
            </>
          )}
        >

          {snapshotAvailable ? (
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
          ) : null}
        </WorkbenchToolbar>
        <WorkbenchNotice
          className="erp-dev-testing-coverage-summary"
          tone={loading && !hasResults ? 'loading' : alert.type}
          title={loading && !hasResults ? '正在读取报告…' : alert.title}
          description={alert.description}
          action={hasResults ? <DevTimestamp value={report.generatedAt} action="采集于" missing="采集时间未记录" /> : null}
        />
        {capture?.error || (capture?.operation && capture.operation.status !== 'completed') ? (
          <CoverageOperationPanel operation={capture.operation} error={capture.error} />
        ) : null}
      </div>

      {hasResults || section === 'rules' ? (
        <WorkbenchReading
          label="覆盖证据类型"
          detailLabel="当前覆盖证据"
          className="erp-dev-testing-coverage-reading"
          items={sections.filter(({ value, items }) => value === 'rules' || items.length > 0).map(({ value, label, status }) => ({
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
          {section === 'rules' ? <DevBusinessRulesPanel report={report} reportCurrent={source === 'workspace' && activeState?.status === 'current'} onRunConsistency={capture?.runConsistency} consistencyBusy={!capture?.ready || capture?.busy.active} /> : null}

          {!loading && hasResults && section !== 'rules' && items.length === 0 ? (
            <Text type="secondary">当前报告没有{section === 'acceptance' && focusLabel ? focusLabel : '该类'}证据。</Text>
        ) : null}

          {items.length > 0 ? (
            <>
              {section === 'code' ? (
                <CoverageSection
                  title="代码覆盖"
                  description="Go 含生成物，Web 仅计已加载模块；均不等于本轮改动覆盖。"
                >
                  <div className="erp-dev-testing-coverage-grid erp-dev-testing-coverage-grid--code">
                    {items.map((item) => <CoverageEvidenceCard key={item.key} item={item} noteInDetails />)}
                  </div>
                </CoverageSection>
            ) : null}

              {section === 'business' ? (
                <CoverageSection
                  title="业务场景"
                  description="按业务域看适用合同、关键场景和模块覆盖，不以代码行覆盖替代。"
                  matrix={false}
                >
                  {domains.length > 0 ? (
                    <div className="erp-dev-testing-coverage-domain-table-wrap">
                      <table
                        className="erp-dev-testing-coverage-domain-table"
                        data-table-lines="appearance"
                        aria-label="业务域覆盖总览"
                      >
                        <thead>
                          <tr>
                            <th scope="col">业务域</th>
                            <th scope="col">状态</th>
                            <th scope="col">执行 / 声明</th>
                            <th scope="col">通过</th>
                            <th scope="col">失败 / 跳过 / 受阻 / 缺失</th>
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
                                  onClick={() => setRequestedDomain(item.key)}
                                >
                                  {item.label}
                                </Button>
                              </th>
                              <td>
                                <CoverageStatusTag status={item.status} />
                              </td>
                              <td>
                                {item.counts.executed ?? '—'} /{' '}
                                {item.counts.total ?? '—'}
                              </td>
                              <td>{item.counts.passed ?? '—'}</td>
                              <td>
                                {item.counts.failed ?? '—'} /{' '}
                                {item.counts.skipped ?? '—'} /{' '}
                                {item.counts.blocked ?? '—'} /{' '}
                                {item.counts.missing ?? '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                ) : (
                  <CoverageEvidenceCard item={report.businessCoverage} />
                )}
                  <Drawer title="业务域场景与证据" width={900} open={Boolean(selectedDomain)} onClose={() => setRequestedDomain('')} destroyOnHidden>
                    {selectedDomain ? <CoverageEvidenceCard key={selectedDomain.key} item={selectedDomain} showScenarios /> : null}
                  </Drawer>
                </CoverageSection>
            ) : null}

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
        </WorkbenchReading>
      ) : null}
    </div>
  )
}

const REPORT_TITLES = {
  ci: TESTING_CI_RESULT_LINK.label,
  tiers: '本轮验证',
  coverage: '本地覆盖报告',
  chains: '链路实测',
  'full-acceptance': '完整回归',
  pressure: '压力报告',
  server: 'CI 与服务器验证',
  guide: '测试指引',
  closeout: 'Git 收口检查',
  'test-sources': '测试用例与源码',
}

function useCoverageReports(active) {
  const [reports, setReports] = useState({ workspace: null, snapshot: null, operation: null })
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    setLoading(true)
    async function read(path, normalize) {
      try {
        const response = await fetch(path, { cache: 'no-store', signal: controller.signal })
        const payload = await response.json()
        return {
          report: normalize(payload, { httpStatus: response.status }),
          operation: normalizeOptionalDevCoverageOperation(payload?.operation),
        }
      } catch {
        return { report: normalize({ status: 'failed', message: '覆盖报告读取失败' }, { httpStatus: 500 }) }
      }
    }
    Promise.all([
      read(DEV_TESTING_COVERAGE_API_PATH, normalizeDevTestingCoverageEnvelope),
      read(DEV_TESTING_COVERAGE_SNAPSHOT_API_PATH, normalizeDevTestingCoverageSnapshot),
    ]).then(([workspace, snapshot]) => {
      if (controller.signal.aborted) return
      setReports({ workspace: workspace.report, snapshot: snapshot.report, operation: workspace.operation })
      setLoading(false)
    })
    return () => controller.abort()
  }, [active, revision])
  const reload = useCallback(() => setRevision((value) => value + 1), [])
  return { ...reports, loading, reload }
}

function CoverageWithCapture({ coverage, ...props }) {
  const { operation: received, reload } = coverage
  const {
    testingSummary, testingSummaryError, testingBusy, testingHasActive,
    reloadTestingSummary, runTestingAction,
  } = useDevTestingOperations()
  const [coverageOperation, setCoverageOperation] = useState(null)
  const [coverageOperationError, setCoverageOperationError] = useState('')
  const [coverageOperationStarting, setCoverageOperationStarting] = useState(false)
  const coverageStartInFlight = useRef(false)
  const coverageIdempotencyKey = useRef('')
  const handledCoverageTerminal = useRef('')
  const handledConsistency = useRef('')
  const coverageOperationClient = useMemo(() => createDevCoverageOperationClient(), [])
  const coverageOperationId = coverageOperation?.id || ''
  const coverageOperationIsActive = isDevCoverageOperationActive(coverageOperation)

  useEffect(() => {
    if (received === undefined) return
    setCoverageOperation((current) => {
      if (isDevCoverageOperationActive(current)
        && (!received || received.id !== current.id || received.revision < current.revision)) return current
      return received
    })
  }, [received])

  const consistency = testingSummary?.operations?.['business-consistency']
  const consistencyTerminal = ['completed', 'failed'].includes(consistency?.status)
    ? `${consistency.id}:${consistency.revision}` : ''
  useEffect(() => {
    if (consistencyTerminal && consistencyTerminal !== handledConsistency.current) {
      handledConsistency.current = consistencyTerminal
      reload()
    }
  }, [consistencyTerminal, reload])

  const handleCoverageTerminal = useCallback((operation) => {
    if (!operation || isDevCoverageOperationActive(operation)) return
    const terminalKey = `${operation.id}:${operation.revision}`
    if (handledCoverageTerminal.current === terminalKey) return
    handledCoverageTerminal.current = terminalKey
    coverageIdempotencyKey.current = ''
    reload()
    reloadTestingSummary()
    if (operation.status === 'completed' && operation.outcome === 'passed') {
      message.success({ content: operation.message, key: 'coverage-collect' })
    } else if (operation.status === 'completed') {
      message.warning({ content: operation.message, key: 'coverage-collect' })
    } else if (operation.status === 'failed') {
      message.error({ content: operation.message, key: 'coverage-collect' })
    } else {
      message.warning({ content: operation.message, key: 'coverage-collect' })
    }
  }, [reload, reloadTestingSummary])

  useEffect(() => {
    if (!coverageOperationIsActive) {
      return undefined
    }
    const operationId = coverageOperationId
    const controller = new AbortController()
    let timer = null

    const poll = async () => {
      try {
        const nextOperation = await coverageOperationClient.read(operationId, {
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        setCoverageOperation((current) =>
          current?.id === nextOperation.id &&
          current.revision > nextOperation.revision
            ? current
            : nextOperation
        )
        setCoverageOperationError('')
        if (isDevCoverageOperationActive(nextOperation)) {
          timer = window.setTimeout(poll, 1200)
        } else {
          handleCoverageTerminal(nextOperation)
        }
      } catch (_error) {
        if (controller.signal.aborted) return
        setCoverageOperationError(
          '进度读取暂时失败，后台任务可能仍在执行；请勿重复发起采集。'
        )
        timer = window.setTimeout(poll, 1800)
      }
    }

    timer = window.setTimeout(poll, 800)
    return () => {
      controller.abort()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [
    coverageOperationId,
    coverageOperationIsActive,
    coverageOperationClient,
    handleCoverageTerminal,
  ])

  const collectCoverage = async () => {
    if (
      coverageStartInFlight.current ||
      isDevCoverageOperationActive(coverageOperation) ||
      !testingSummary ||
      testingSummaryError ||
      testingBusy.active ||
      testingHasActive
    ) {
      return
    }
    coverageStartInFlight.current = true
    setCoverageOperationStarting(true)
    setCoverageOperationError('')
    handledCoverageTerminal.current = ''
    try {
      if (!coverageIdempotencyKey.current) {
        coverageIdempotencyKey.current = createDevCoverageIdempotencyKey()
      }
      const operation = await coverageOperationClient.start(
        coverageIdempotencyKey.current
      )
      setCoverageOperation(operation)
      reloadTestingSummary()
      if (!isDevCoverageOperationActive(operation)) {
        handleCoverageTerminal(operation)
      }
    } catch (_error) {
      setCoverageOperationError(
        '采集请求暂时未确认；再次点击会复用同一请求，不会重复启动测试。'
      )
      message.error({
        content: '覆盖基线采集暂时无法确认，请检查当前工作台服务',
        key: 'coverage-collect',
      })
    } finally {
      coverageStartInFlight.current = false
      setCoverageOperationStarting(false)
    }
  }

  const capture = {
    operation: coverageOperation,
    error: coverageOperationError,
    starting: coverageOperationStarting,
    busy: testingBusy,
    ready: Boolean(testingSummary) && !testingSummaryError,
    collect: collectCoverage,
    runConsistency: () => runTestingAction('business-consistency'),
  }
  return <CoverageReportView {...props} capture={capture} />
}

function ValidationPlanWorkspace() {
  const location = useLocation()
  const [searchParams, updateSearchParams] = useSearchParams()
  const setSearchParams = useCallback((next, options) => {
    updateSearchParams(next, { state: location.state, ...options })
  }, [location.state, updateSearchParams])
  const customerScope = useDevCustomerScope({ searchParams, setSearchParams, normalize: true })
  const customerReady = customerScope.status === 'ready'
  const [testingPlan, setTestingPlan] = useState(null)
  const [testingPlanLoading, setTestingPlanLoading] = useState(false)
  const [testingPlanError, setTestingPlanError] = useState('')
  const { testingOperationClient, testingSummary, testingSummaryError, testingActionStarting, runTestingAction } = useDevTestingOperations()
  const tiers = useMemo(() => parseDevTestingTierLabels(strategySource), [])

  const generateTestingPlan = async () => {
    if (testingPlanLoading) return
    setTestingPlanLoading(true)
    setTestingPlanError('')
    try {
      setTestingPlan(await testingOperationClient.plan())
    } catch (_error) {
      setTestingPlanError(
        '本轮验证计划生成失败；代码可能正在变化，请稳定后重新生成。'
      )
    } finally {
      setTestingPlanLoading(false)
    }
  }

  return (
    <div className="erp-dev-testing-tier-view">
      <ValidationWorkspace
        plan={testingPlan}
        tiers={tiers}
        planLoading={testingPlanLoading}
        planError={testingPlanError}
        summary={testingSummary}
        summaryError={testingSummaryError}
        actionStarting={testingActionStarting}
        customerScope={customerScope}
        customerReady={customerReady}
        onGeneratePlan={generateTestingPlan}
        onRunAction={(action) => {
          if (action !== 'role-access' || customerReady) return runTestingAction(action)
        }}
      />
    </div>
  )
}

function PressureWorkspace() {
  const { testingSummary, testingSummaryError, testingActionStarting, runTestingAction, reloadTestingSummary } = useDevTestingOperations()
  return (
    <DevPressurePanel
      summary={testingSummary}
      summaryError={testingSummaryError}
      actionStarting={testingActionStarting}
      onRun={runTestingAction}
      onReloadTesting={reloadTestingSummary}
    />
  )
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

function useTestingGuideHistory() {
  const { pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  const replace = useCallback((reading) => {
    navigate({ pathname, search, hash }, {
      replace: true,
      preventScrollReset: true,
      state: { ...state, testingGuideReading: reading },
    })
  }, [pathname, search, hash, state, navigate])
  return [state?.testingGuideReading, replace]
}

function TestingGuide() {
  const [params, setParams] = useDevTestingReportSearch()
  const { state } = useLocation()
  const [guideReading, setGuideReading] = useTestingGuideHistory()
  const view = params.get('view')
  const guide = params.get('guide')
  const legacyTopic = view === 'commands' ? view : guide
  const legacyDocument = GUIDE_DOCUMENTS.find(({ value }) => value === legacyTopic)
  const topic = GUIDE_TOPICS.find(({ value }) => value === guide) || GUIDE_TOPICS[0]
  if (legacyDocument) return <Navigate replace to={legacyDocument.to} />

  const selectTopic = (value) => {
    const next = new URLSearchParams(params)
    next.set('guide', value)
    next.delete('testingDetail')
    setParams(next, { state })
    if (guideReading) {
      setGuideReading({ ...guideReading, target: { ...guideReading.target, search: next.toString() } })
    }
  }

  return (
    <section className="erp-dev-testing-guide" aria-label="测试指引">
      <WorkbenchReading
        className="erp-dev-testing-guide-reading"
        label="测试指引目录"
        items={GUIDE_ITEMS}
        value={topic.value}
        onChange={selectTopic}
      >
        <h2>{topic.label}</h2>
        <DevTestingStrategyGuide source={strategySource} topic={topic.value} />
      </WorkbenchReading>
    </section>
  )
}

function TestingCiReport({ focusBrowser, focusJob }) {
  const [summary, setSummary] = useState(undefined)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    createDevQualityGateClient().summary({ signal: controller.signal }).then(
      (result) => {
        if (controller.signal.aborted) return
        const { current, gitSha, pipeline } = result.serverEvidence
        const matchesCommit = gitSha === result.repository.commit
        const valid = pipeline ? current && matchesCommit : !gitSha || matchesCommit
        setSummary(valid ? result : null)
      },
      () => { if (!controller.signal.aborted) setSummary(null) },
    )
    return () => controller.abort()
  }, [revision])
  const loading = summary === undefined
  const reload = () => {
    setSummary(undefined)
    setRevision((value) => value + 1)
  }

  return (
    <WorkbenchSection
      flat
      aria-label="CI 测试结果"
      aria-busy={loading}
      tools={<Button icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={reload}>重新读取 CI</Button>}
    >
      {loading ? <WorkbenchNotice tone="loading" title="正在读取 GitLab CI" /> : null}
      {summary === null ? <WorkbenchNotice tone="error" title="当前提交的 CI 结果读取失败" description="可重新读取 GitLab CI。" /> : null}
      {summary ? <ServerCiEvidencePanel summary={summary} inlineHistory showBrowserJobs focusBrowser={focusBrowser} focusJob={focusJob} /> : null}
    </WorkbenchSection>
  )
}

function TestingReportBody({ view, coverage, chainOutlet, standaloneReport = false }) {
  const [params, setParams] = useDevTestingReportSearch()
  const { hash, state } = useLocation()
  const requestedJob = params.get('job') || ''
  const focusJob = requestedJob !== 'browser' && /^[a-z][a-z0-9_-]{1,79}$/u.test(requestedJob) ? requestedJob : undefined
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
    setParams(next, { state })
  }

  const Coverage = standaloneReport && !import.meta.env.PLUSH_STANDALONE_WORKBENCH ? CoverageWithCapture : CoverageReportView

  return (
    <React.Suspense fallback={<Loading title="正在读取报告" />}>
      {view === 'ci' ? <TestingCiReport focusBrowser={isDevTestingBrowserCiResult(params, hash)} focusJob={focusJob} /> : null}
      {view === 'coverage' ? (
        <Coverage
          coverage={coverage}
          strategySource={strategySource}
          section={parseDevTestingCoverageSection(params)}
          onSectionChange={selectCoverageSection}
          state={coverage.workspace}
          snapshotState={coverage.snapshot}
          loading={coverage.loading}
          onReload={coverage.reload}
        />
      ) : null}
      {view === 'chains' ? chainOutlet || <ChainAuditReport /> : null}
      {view === 'pressure' ? (standaloneReport ? <PressureWorkspace /> : <DevPressurePanel />) : null}
      {view === 'tiers' ? (
        import.meta.env.PLUSH_STANDALONE_WORKBENCH
          ? <WorkbenchNotice title="请在本地开发工作台运行固定检查" description="当前提交的流水线可在 CI 测试结果查看。" />
          : <ValidationPlanWorkspace />
      ) : null}
      {view === 'server' ? <DevVerificationEvidence /> : null}
      {view === 'closeout' ? <CloseoutReport /> : null}
      {view === 'guide' ? <TestingGuide /> : null}
      {view === 'test-sources' ? <TestSourceCatalog /> : null}
      {view === DEV_TESTING_FULL_ACCEPTANCE_VIEW ? (
        !standaloneReport ? <DataPreparationReport /> : import.meta.env.PLUSH_STANDALONE_WORKBENCH
          ? <WorkbenchNotice title="请在本地开发工作台运行完整回归" description="完整回归需要本机的临时数据库，结束后自动清理。" />
          : <FullAcceptanceWorkspace />
      ) : null}
      {view === 'data' ? <DataPreparationReport profileKey={DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo} /> : null}
      {view === 'quality' ? (
        <>
          <QualityGateRulesView active guide={params.get('guide') === 'hooks' ? 'hooks' : 'flows'} onGuide={selectQualityGuide} sectionOnly />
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

function TestingReadingPanel({ target, coverage }) {
  const search = useState(() => new URLSearchParams(target.search))
  return (
    <DevTestingReadingContext.Provider value={search}>
      <TestingReportBody view={target.view} coverage={coverage} />
    </DevTestingReadingContext.Provider>
  )
}

export default function DevTestingPage() {
  const location = useLocation()
  const [params] = useSearchParams()
  const [guideReading, setGuideReading] = useTestingGuideHistory()
  const [compactNavigationOpen, setCompactNavigationOpen] = useState(false)
  const [reading, setReading] = useState(guideReading?.target ?? null)
  const [readingOpen, setReadingOpen] = useState(Boolean(guideReading))
  const [readingPanel, setReadingPanel] = useState(null)
  const trigger = useRef(null)
  const isChain = location.pathname.replace(/\/+$/u, '') === DEV_BUSINESS_CHAIN_AUDIT_ROUTE
  const view = isChain ? 'chains' : resolveDevTestingView(params, location.hash)
  const overview = view === 'overview'
  const coverage = useCoverageReports(overview || view === 'coverage')
  const title = view === 'ci' && isDevTestingBrowserCiResult(params, location.hash) ? '浏览器回归结果' : REPORT_TITLES[view] || '测试验证'
  const testingReturnSearch = view === 'chains' && location.state?.testingReturnSearch

  const openReading = useCallback((to, label, element, overviewContext) => {
    const target = getTestingReadingTarget(to, label)
    trigger.current = { element }
    setReading(target)
    setReadingOpen(true)
    if (target.view === 'guide') setGuideReading({ target, overview: overviewContext })
  }, [setGuideReading])

  const closeReading = () => {
    setReadingOpen(false)
    if (guideReading) setGuideReading(null)
  }

  useEffect(() => {
    if (readingOpen || readingPanel || !reading) return undefined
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
  }, [reading, readingOpen, readingPanel])

  return (
    <div className="erp-dev-testing-page erp-dev-workspace-page erp-dev-tool-page erp-dev-testing-page--local">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-testing-header"
        tools={overview ? (
          <Button type="primary" aria-haspopup="dialog" onClick={(event) => openReading(TESTING_CI_RESULT_LINK.to, TESTING_CI_RESULT_LINK.label, event.currentTarget)}>
            {TESTING_CI_RESULT_LINK.label}
          </Button>
        ) : null}
        title={(
          <div className="erp-dev-testing-header__copy">
            <Button className="erp-dev-testing-mobile-menu-trigger" type="text" size="small" aria-label="打开工作台导航" aria-expanded={compactNavigationOpen} icon={<MenuOutlined aria-hidden="true" />} onClick={() => setCompactNavigationOpen(true)} />
            <Space align="center" size={10}>
              <SafetyCertificateOutlined className="erp-dev-testing-header__icon" aria-hidden="true" />
              <Title level={1} className="erp-dev-testing-title">{title}</Title>
            </Space>
          </div>
        )}
      />
      <main className="erp-dev-testing-shell">
        {overview ? (
          <DevTestingOverview
            state={coverage.workspace}
            snapshotState={coverage.snapshot}
            loading={coverage.loading}
            onRead={openReading}
            onCoverageReload={coverage.reload}
            initialContext={guideReading?.overview}
          />
        ) : (
          <>
            <div className="erp-dev-testing-scope">
              <Link to={testingReturnSearch ? { pathname: DEV_QUALITY_ROUTE, search: testingReturnSearch } : DEV_QUALITY_ROUTE}>
                <ArrowLeftOutlined aria-hidden="true" /> 测试验证
              </Link>
              {['ci', 'coverage', 'chains', 'pressure'].includes(view) ? <DevTestingEnvironment view={view} compact /> : null}
            </div>
            <TestingReportBody view={view} coverage={coverage} chainOutlet={isChain ? <Outlet /> : null} standaloneReport />
          </>
        )}
      </main>
      {reading ? (
        <Drawer
          title={reading.title}
          width="min(1040px, 100vw)"
          open={readingOpen}
          onClose={closeReading}
          panelRef={setReadingPanel}
          rootClassName="erp-dev-testing-page erp-dev-testing-reading-drawer"
          destroyOnHidden
        >
          <TestingReadingPanel key={`${reading.view}:${reading.search}`} target={reading} coverage={coverage} />
        </Drawer>
      ) : null}
      {compactNavigationOpen ? (
        <Drawer open title="开发页面导航" rootClassName="erp-dev-testing-mobile-menu" placement="left" width={300} onClose={() => setCompactNavigationOpen(false)}>
          <DevPageNav onActiveRouteClick={() => setCompactNavigationOpen(false)} />
        </Drawer>
      ) : null}
    </div>
  )
}

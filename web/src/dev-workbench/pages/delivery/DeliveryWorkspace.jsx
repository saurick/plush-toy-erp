import { Fragment, useMemo, useRef } from 'react'
import { Button, Tag } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { buildDevCustomerScopedRoute } from '../../config/devCustomerScope.mjs'
import { buildCustomerConfigDevOverviewFromSearch } from '../../config/devCustomerConfig.mjs'
import { deliveryReleaseEvidenceDescription, shortGitSha } from '../../config/devDelivery.mjs'
import {
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
} from '../../config/devRoutes.mjs'
import { useDevVerificationEvidence } from '../../hooks/useDevVerificationEvidence.mjs'
import { DeliveryTaskPath } from './DeliveryTaskPath.jsx'
import { DevDocumentReferenceLink } from '../../components/DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'

const path = [
  { title: '准备配置与制品', description: '核对客户配置与固定版本。' },
  { title: '检查部署计划', description: '核对目标、迁移、备份和可用回滚点。' },
  { title: '确认执行并读回', description: '核对运行版本、公网入口和业务验证结果。' },
]
const targetEvidenceRoute = `${DEV_TESTING_ROUTE}?view=server&section=targets`
const releaseSequenceId = 'delivery-release-sequence'

function evidenceStatus(passed, pending, failed, hasPrevious = false) {
  if (pending) return hasPrevious ? '上次读取 · 核对中' : '读取中'
  if (failed) return hasPrevious ? '上次读取 · 读取失败' : '读取失败'
  return passed ? '已核验' : '待证明'
}

export function DeliveryWorkspace({ scope }) {
  const { state: evidence, loading, failed, refresh } = useDevVerificationEvidence()
  const releaseSequence = useRef(null)
  const scoped = (route) => scope.status === 'ready' ? buildDevCustomerScopedRoute(route, scope.customerKey) : route
  const customer = useMemo(() => scope.status === 'ready'
    ? buildCustomerConfigDevOverviewFromSearch(new URLSearchParams({ customer: scope.customerKey }))
    : null, [scope.customerKey, scope.status])
  const repository = evidence?.repository
  const candidate = repository?.dirty === false
    ? evidence.versions?.find(({ gitSha }) => gitSha === repository.commit)
    : null
  const targets = evidence?.targets || []
  const targetPending = loading && (!evidence || evidence.pending.targets.length > 0)
  const targetFailed = failed || (!loading && !evidence) || Boolean(evidence?.failed.targets.length)
  const customerPackage = customer?.customerPackageSummary
  const ciEvidence = evidence?.ci.evidence
  const ciPipeline = ciEvidence?.pipeline
  const ciNote = ciEvidence?.status === 'passed'
    ? (evidence.ci.passed ? null : '该流水线通过，当前交付范围待证明')
    : ciEvidence?.message
  const candidatePending = loading && !evidence?.deliveryRead
  const targetReadCount = targets.filter(({ runtimeSha }) => runtimeSha).length
  const targetNotes = (key, describe) => targets.map((target, index) => {
    const stale = failed || evidence.pending.targets.includes(target.key) || evidence.failed.targets.includes(target.key)
    const value = target.verification[key] ? describe(target) : null
    const unavailable = target.unavailable ? '未取得回执' : target.current ? '待证明' : '版本待核对'
    return (
      <Fragment key={target.key}>
        {index > 0 ? ' · ' : null}
        {target.shortLabel}{' '}
        {value ? (
          <>
            {stale ? '上次 ' : null}
            <Link to={`${targetEvidenceRoute}&target=${target.key}&testingDetail=verification-receipt-${target.key}`}>{value}</Link>
            {!stale && !target.current ? '（版本待核对）' : null}
          </>
        ) : stale ? (
          target.runtimeSha ? `上次运行 ${shortGitSha(target.runtimeSha)}` : '待核对'
        ) : unavailable}
      </Fragment>
    )
  })
  const allTargets = (key) => targets.length > 0 && targets.every((target) => target.current && target.verification[key])
  const targetRow = ({ title, requirement, key, to, link, describe }) => ({
    title,
    requirement,
    to,
    link,
    status: evidenceStatus(allTargets(key), targetPending, targetFailed, targets.some(({ runtimeSha }) => runtimeSha)),
    detail: targets.length ? targetNotes(key, describe) : null,
  })
  const items = [
    {
      title: '客户配置',
      requirement: '核对所选客户的配置与差异。',
      to: scoped(DEV_CUSTOMER_CONFIG_ROUTE),
      link: '配置与差异',
      status: customerPackage ? customerPackage.status === 'draft' ? '工作区草案' : '工作区候选' : '未读取',
      detail: customerPackage ? `${customerPackage.label} · ${customer.sourceLabel}` : '请先选择登记客户',
    },
    {
      title: '本地校验',
      requirement: '核对配置结构、样本试跑与生效读回。',
      to: scoped(`${DEV_CUSTOMER_CONFIG_ROUTE}?view=import`),
      link: '校验与影响',
      status: customerPackage ? customerPackage.boundaryOk ? '结构边界通过' : '结构待核对' : '未读取',
      detail: customerPackage ? `工作区结构检查 ${customerPackage.boundaries.filter(({ ok }) => ok).length} / ${customerPackage.boundaries.length} 项通过` : null,
    },
    {
      title: '质量门禁',
      requirement: '确认当前提交的完整 GitLab CI 覆盖本次交付的源码。',
      to: `${DEV_QUALITY_GATES_ROUTE}?view=server`,
      link: '服务器 CI',
      externalLink: ciPipeline && { href: ciPipeline.url, label: `GitLab 流水线 #${ciPipeline.id}` },
      status: evidenceStatus(evidence?.ci.passed, loading && (!evidence || evidence.pending.ci), failed || Boolean(evidence?.failed.ci), Boolean(ciEvidence)),
      detail: ciEvidence?.gitSha ? (
        <>
          CI 提交 <code title={ciEvidence.gitSha}>{shortGitSha(ciEvidence.gitSha)}</code>
          {ciNote ? ` · ${ciNote}` : null}
        </>
      ) : ciNote,
    },
    {
      title: '固定版本与制品',
      requirement: '核对同一提交的固定版本、制品和发布证据。',
      to: scoped(DEV_VERSION_CENTER_ROUTE),
      link: '版本与部署',
      status: evidenceStatus(candidate?.promotionEligible, candidatePending, failed || !loading && !evidence?.deliveryRead, Boolean(candidate)),
      detail: repository?.dirty ? '工作区有未提交改动，当前工作区与固定制品未绑定。'
        : candidate ? `${candidate.version} · ${deliveryReleaseEvidenceDescription(candidate)}`
          : evidence?.deliveryRead ? deliveryReleaseEvidenceDescription(null) : null,
    },
    targetRow({
      title: '数据结构与迁移',
      requirement: '核对目标库的迁移要求与实际结构版本。',
      key: 'migration',
      to: `${DEV_DATABASE_MIGRATION_ROUTE}?view=runtime`,
      link: '本地运行检查',
      describe: ({ operation }) => `结构 ${operation.evidence.migration.readback}`,
    }),
    targetRow({
      title: '目标环境',
      requirement: '读回运行版本、就绪状态、公网入口与基础业务结果。',
      key: 'tests',
      to: targetEvidenceRoute,
      link: '环境核验',
      describe: ({ runtimeSha }) => `运行 ${shortGitSha(runtimeSha)}`,
    }),
    targetRow({
      title: '备份与恢复',
      requirement: '核对对应版本的新备份与隔离恢复结果。',
      key: 'recovery',
      to: scoped(`${DEV_DRILL_RECOVERY_ROUTE}?view=drills`),
      link: '恢复演练',
      describe: ({ operation }) => `备份 ${operation.evidence.backup.alias}`,
    }),
    targetRow({
      title: '发布回执',
      requirement: '核对目标运行读回与 GitLab 部署登记。',
      key: 'deployment',
      to: scoped(`${DEV_VERSION_CENTER_ROUTE}?view=history`),
      link: '操作记录',
      describe: ({ operation }) => `登记 ${operation.version}`,
    }),
  ]

  return (
    <div className="erp-dev-delivery-home">
      <WorkbenchSection
        title="当前候选"
        tools={(
          <>
            <a href={`#${releaseSequenceId}`} onClick={() => { releaseSequence.current.open = true }}>
              查看发布顺序
            </a>
            <DevDocumentReferenceLink path="docs/engineering/部署约定.md" headingId="固定版本交付路径--delivery-flow" fromLabel="准备清单">
              正式证据要求
            </DevDocumentReferenceLink>
          </>
        )}
      >
        <WorkbenchFacts
          className="erp-dev-delivery-summary"
          items={[
          { label: '登记客户', value: scope.customer?.label || '未选择登记客户' },
          {
            label: '工作区源码',
            value: repository?.commit ? (
              <><code title={repository.commit}>{shortGitSha(repository.commit)}</code>{repository.dirty ? ' · 有未提交改动' : null}</>
            ) : '尚未读回',
          },
          {
            label: '客户包预检',
            value: customerPackage ? (customerPackage.boundaryOk ? '工作区结构检查通过' : '工作区结构待核对') : '尚无检查证据',
          },
          {
            label: '目标环境',
            value: targetPending ? '正在核对' : targetFailed ? '读回有缺口'
              : targets.length ? `${targetReadCount} / ${targets.length} 个运行版本已读回` : '尚未读回',
          },
        ]}
        />
      </WorkbenchSection>
      <WorkbenchSection
        title="交付准备清单"
        aria-busy={loading}
        tools={<Button icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={refresh}>重新核对证据</Button>}
      >
        {evidence?.errors.length > 0 ? (
          <WorkbenchNotice tone="warning" title="有证据尚未读取" description={evidence.errors.join(' ')} />
        ) : null}
        <div className="erp-dev-tool-table-wrap">
          <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="交付准备清单">
            <thead>
              <tr>
                <th scope="col">核对项</th>
                <th scope="col">核验要求</th>
                <th scope="col">证据状态</th>
                <th scope="col">现有证据</th>
                <th scope="col">查看入口</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ title, requirement, status, detail, to, link, externalLink }) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  <td>{requirement}</td>
                  <td><Tag color={status === '已核验' || status === '结构边界通过' ? 'success' : undefined}>{status}</Tag></td>
                  <td className="erp-dev-delivery-checklist__evidence">{detail || '尚未取得证据'}</td>
                  <td>
                    {externalLink ? (
                      <a href={externalLink.href} target="_blank" rel="noopener noreferrer">{externalLink.label}</a>
                    ) : <Link to={to}>{link}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WorkbenchSection>
      <div className="erp-dev-delivery-home-footer">
        <details id={releaseSequenceId} ref={releaseSequence} tabIndex={-1}>
          <summary>发布顺序</summary>
          <DeliveryTaskPath title="发布上线的顺序" items={path} />
          <Link to={scoped(`${DEV_VERSION_CENTER_ROUTE}?view=overview`)}>查看发布核验</Link>
        </details>
      </div>
    </div>
  )
}

import React, { useMemo } from 'react'
import { Button, Tag } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { buildDevCustomerScopedRoute } from '../../config/devCustomerScope.mjs'
import { buildCustomerConfigDevOverviewFromSearch } from '../../config/devCustomerConfig.mjs'
import { deliveryReleaseEvidenceDescription } from '../../config/devDelivery.mjs'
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
import { WorkbenchNotice, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'

const path = [
  { title: '准备配置与制品', description: '核对客户配置与固定版本。' },
  { title: '检查部署计划', description: '核对目标、迁移、备份和可用回滚点。' },
  { title: '确认执行并读回', description: '核对运行版本、公网入口和业务验证结果。' },
]

function evidenceStatus(passed, pending, failed, hasPrevious = false) {
  if (pending) return hasPrevious ? '上次读取 · 核对中' : '读取中'
  if (failed) return hasPrevious ? '上次读取 · 读取失败' : '读取失败'
  return passed ? '已核验' : '待证明'
}

export function DeliveryWorkspace({ scope }) {
  const { state: evidence, loading, failed, refresh } = useDevVerificationEvidence()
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
  const targetNotes = (predicate) => targets.map((target) => {
    const stale = evidence.pending.targets.includes(target.key) || evidence.failed.targets.includes(target.key) || failed
    const status = stale ? (target.runtimeSha ? `上次 ${target.runtimeSha.slice(0, 12)}` : '待核对')
      : predicate(target) ? '已核验' : target.unavailable ? '未取得回执' : target.current ? '待证明' : '版本待核对'
    return `${target.shortLabel} ${status}`
  }).join(' · ')
  const allTargets = (key) => targets.length > 0 && targets.every((target) => target.current && target.verification[key])
  const targetRow = (title, key, to, link) => ({
    title,
to,
link,
    status: evidenceStatus(allTargets(key), targetPending, targetFailed, targets.some(({ runtimeSha }) => runtimeSha)),
    detail: targetNotes((target) => target.current && target.verification[key]),
  })
  const items = [
    {
      title: '客户配置',
to: scoped(DEV_CUSTOMER_CONFIG_ROUTE),
link: '配置与差异',
      status: customerPackage ? customerPackage.status === 'draft' ? '工作区草案' : '工作区候选' : '未读取',
      detail: customerPackage ? customer.sourceLabel : '请先选择登记客户',
    },
    {
      title: '本地校验',
to: scoped(`${DEV_CUSTOMER_CONFIG_ROUTE}?view=import`),
link: '校验与影响',
      status: customerPackage ? customerPackage.boundaryOk ? '结构边界通过' : '结构待核对' : '未读取',
      detail: '样本试跑与生效读回在原入口核对。',
    },
    {
      title: '质量门禁',
to: DEV_QUALITY_GATES_ROUTE,
link: '门禁检查',
      status: evidenceStatus(evidence?.ci.passed, loading && (!evidence || evidence.pending.ci), failed || Boolean(evidence?.failed.ci), Boolean(evidence?.ci.evidence)),
      detail: evidence?.ci.evidence?.gitSha ? `CI 提交 ${evidence.ci.evidence.gitSha.slice(0, 12)}` : '',
    },
    {
      title: '固定版本与制品',
to: scoped(DEV_VERSION_CENTER_ROUTE),
link: '版本与部署',
      status: evidenceStatus(candidate?.promotionEligible, loading && !evidence?.deliveryRead, failed || !loading && !evidence?.deliveryRead, Boolean(candidate)),
      detail: repository?.dirty ? '工作区有未提交改动，当前工作区与固定制品未绑定。' : candidate ? `${candidate.version} · ${deliveryReleaseEvidenceDescription(candidate)}` : deliveryReleaseEvidenceDescription(null),
    },
    targetRow('数据结构与迁移', 'migration', `${DEV_DATABASE_MIGRATION_ROUTE}?view=runtime`, '运行检查'),
    targetRow('目标环境', 'tests', `${DEV_TESTING_ROUTE}?view=server&section=targets`, '环境核验'),
    targetRow('备份与恢复', 'recovery', scoped(`${DEV_DRILL_RECOVERY_ROUTE}?view=drills`), '恢复演练'),
    targetRow('发布回执', 'deployment', scoped(`${DEV_VERSION_CENTER_ROUTE}?view=history`), '操作记录'),
  ]

  return (
    <div className="erp-dev-delivery-home">
      <WorkbenchSection
        flat
        title="交付准备清单"
        tools={<Button icon={<ReloadOutlined />} loading={loading} onClick={refresh}>重新核对证据</Button>}
      >
        {evidence?.errors.length > 0 ? (
          <WorkbenchNotice tone="warning" title="有证据尚未读取" description={evidence.errors.join(' ')} />
        ) : null}
        <div className="erp-dev-tool-table-wrap">
          <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="交付准备清单">
            <thead>
              <tr><th scope="col">核对项</th><th scope="col">现有证据</th><th scope="col">查看入口</th></tr>
            </thead>
            <tbody>
              {items.map(({ title, status, detail, to, link }) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  <td><Tag color={status === '已核验' || status === '结构边界通过' ? 'success' : undefined}>{status}</Tag>{detail}</td>
                  <td><Link to={to}>{link}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WorkbenchSection>
      <div className="erp-dev-delivery-home-footer">
        <details>
          <summary>发布顺序</summary>
          <DeliveryTaskPath title="发布上线的顺序" items={path} />
          <Link to={scoped(`${DEV_VERSION_CENTER_ROUTE}?view=overview`)}>查看发布核验</Link>
        </details>
      </div>
    </div>
  )
}

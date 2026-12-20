import { useMemo } from 'react'
import { Button, Space, Tag } from 'antd'
import {
  ApartmentOutlined, CloudServerOutlined, DatabaseOutlined, FileDoneOutlined,
  InboxOutlined, ReloadOutlined, SettingOutlined, CodeOutlined,
} from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import DevCheckOverview from '../../components/DevCheckOverview.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { EvidenceBreakdown } from '../../components/DevEvidenceRing.jsx'
import { workbenchTarget } from '../../config/devWorkspaceTools.mjs'
import { targetVerificationState } from '../../config/devVerificationEvidence.mjs'
import { buildDevCustomerScopedRoute } from '../../config/devCustomerScope.mjs'
import { buildCustomerConfigDevOverviewFromSearch } from '../../config/devCustomerConfig.mjs'
import { DEV_DELIVERY_TARGETS, deliveryReleaseEvidenceDescription, shortGitSha } from '../../config/devDelivery.mjs'
import {
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_INFRASTRUCTURE_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
} from '../../config/devRoutes.mjs'
import { useDevVerificationEvidence } from '../../hooks/useDevVerificationEvidence.mjs'
import { WorkbenchFacts, WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'

const deliveryEdges = [
  ['workspace', 'candidate', '比对', 'external'],
  ['candidate', 'deployment', '查阅', 'external'],
  ['candidate', 'tests', '比对', 'external'],
  ['config', 'migration', '核对', 'app'],
  ['tests', 'migration', '查阅', 'app'],
  ['tests', 'recovery', '查阅', 'app'],
]

const targetEvidenceRoute = `${DEV_TESTING_ROUTE}?view=server&section=targets`

function evidenceStatus(passed, pending, failed, hasPrevious = false) {
  if (pending) return { group: 'pending', status: hasPrevious ? '上次读取 · 核对中' : '读取中' }
  if (failed) return { group: 'unavailable', status: hasPrevious ? '上次读取 · 读取失败' : '读取失败' }
  return passed ? { group: 'verified', status: '已核验' } : { group: 'missing', status: '待证明' }
}

function EvidenceTable({ label, items }) {
  return (
    <div className="erp-dev-tool-table-wrap">
      <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">核对项</th>
            <th scope="col">状态</th>
            <th scope="col">现有证据</th>
            <th scope="col">详情</th>
          </tr>
        </thead>
        <tbody>
          {items.map(({ title, group, status, detail, to, link, related }) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              <td><Tag color={group === 'failed' ? 'error' : group === 'verified' ? 'success' : group === 'missing' ? 'warning' : undefined}>{status}</Tag></td>
              <td className="erp-dev-delivery-checklist__evidence">{detail || '尚未取得证据'}</td>
              <td>
                <Space wrap>
                  <Link className="erp-dev-reading-link" to={to}>{link}</Link>
                  {related ? <Link className="erp-dev-reading-link" to={related.to}>{related.label}</Link> : null}
                </Space>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function DeliveryWorkspace({ scope }) {
  const { state: evidence, loading, failed, refresh } = useDevVerificationEvidence()
  const [params, setParams] = useSearchParams()
  const selected = params.has('target') ? workbenchTarget(params) : DEV_DELIVERY_TARGETS[0]
  const scoped = (route) => scope.status === 'ready' ? buildDevCustomerScopedRoute(route, scope.customerKey) : route
  const customer = useMemo(() => scope.status === 'ready'
    ? buildCustomerConfigDevOverviewFromSearch(new URLSearchParams({ customer: scope.customerKey }))
    : null, [scope.customerKey, scope.status])
  const repository = evidence?.repository
  const candidate = repository?.dirty === false
    ? evidence.versions?.find(({ gitSha }) => gitSha === repository.commit)
    : null
  const selectTarget = (key) => {
    const next = new URLSearchParams(params)
    next.set('target', key)
    next.delete('node')
    setParams(next, { preventScrollReset: true })
  }
  const targetChoice = (
    <AppSelect
      aria-label="核对目标环境"
      label="核对目标环境"
      placeholder="请选择登记目标"
      allowClear={false /* 不可清空：交付核验需要唯一的登记目标。 */}
      value={selected?.key}
      options={DEV_DELIVERY_TARGETS.map(({ key, shortLabel }) => ({ value: key, label: shortLabel }))}
      onChange={selectTarget}
    />
  )
  if (!selected || scope.status !== 'ready') {
    return <WorkbenchNotice tone="warning" title="请核对登记客户和唯一的目标环境" action={targetChoice} />
  }
  const targetState = targetVerificationState(evidence, selected.key, loading, failed)
  const { target, pending: targetPending, failed: targetFailed } = targetState
  const onTarget = (url) => scoped(`${url + (url.includes('?') ? '&' : '?')}target=${selected.key}`)
  const receiptURL = `${onTarget(targetEvidenceRoute)}&testingDetail=verification-receipt-${selected.key}`
  const customerPackage = customer?.customerPackageSummary
  const candidatePending = loading && !evidence?.deliveryRead
  const targetRow = ({ title, key, to, link, related, describe }) => {
    const value = target?.verification[key] ? describe(target) : null
    const stale = targetPending || targetFailed
    return {
      key,
      title,
      to,
      link,
      related,
      ...evidenceStatus(targetState.verified(key), targetPending, targetFailed, Boolean(target?.runtimeSha)),
      detail: value ? (
        <>
          {stale ? '上次 ' : null}
          {to === receiptURL ? value : (
            <Link className="erp-dev-reading-link" to={receiptURL} title={key === 'tests' ? target.runtimeSha : undefined}>{value}</Link>
          )}
          {!stale && !target.current ? '（版本待核对）' : null}
        </>
      ) : target?.unavailable ? '未取得回执' : target?.current ? '待证明' : '版本待核对',
    }
  }
  const items = [
    {
      key: 'config',
      title: '客户配置',
      to: onTarget(DEV_CUSTOMER_CONFIG_ROUTE),
      link: '配置与差异',
      group: customerPackage ? 'candidate' : 'missing',
      status: customerPackage ? customerPackage.status === 'draft' ? '工作区草案' : '工作区候选' : '未读取',
      detail: customerPackage ? (
        <>{customerPackage.label} · {customerPackage.boundaryOk ? '结构检查通过' : '结构待核对'}（{customerPackage.boundaries.filter(({ ok }) => ok).length}/{customerPackage.boundaries.length}）</>
      ) : null,
    },
    {
      key: 'candidate',
      title: '固定版本与制品',
      to: onTarget(`${DEV_VERSION_CENTER_ROUTE}?view=overview`),
      link: '制品核验',
      ...evidenceStatus(candidate?.promotionEligible, candidatePending, failed || !loading && !evidence?.deliveryRead, Boolean(candidate)),
      detail: (
        <>
          固定候选 {candidatePending || failed || !evidence?.deliveryRead ? '待核对' : candidate?.version || '未绑定'}
          {repository?.dirty ? ' · 工作区有未提交改动，当前工作区与固定制品未绑定。'
            : !failed && evidence?.deliveryRead ? ` · ${deliveryReleaseEvidenceDescription(candidate ?? null)}` : null}
        </>
      ),
    },
    targetRow({
      title: '数据结构与迁移',
      key: 'migration',
      to: receiptURL,
      link: '目标库回执',
      describe: ({ operation }) => `结构 ${operation.evidence.migration.readback}`,
    }),
    targetRow({
      title: '目标环境',
      key: 'tests',
      to: onTarget(targetEvidenceRoute),
      link: '环境核验',
      related: { to: DEV_INFRASTRUCTURE_ROUTE, label: '网络架构' },
      describe: ({ runtimeSha }) => `运行 ${shortGitSha(runtimeSha)}`,
    }),
    targetRow({
      title: '备份与恢复',
      key: 'recovery',
      to: onTarget(`${DEV_DRILL_RECOVERY_ROUTE}?view=drills&drill=backup-restore-isolated`),
      link: '恢复演练',
      related: { to: `${DEV_INFRASTRUCTURE_ROUTE}?view=recovery`, label: '恢复核验示例' },
      describe: ({ operation }) => `备份 ${operation.evidence.backup.alias}`,
    }),
    targetRow({
      title: '发布回执',
      key: 'deployment',
      to: onTarget(`${DEV_VERSION_CENTER_ROUTE}?view=history`),
      link: '操作记录',
      related: { to: `${onTarget(DEV_VERSION_GUIDE_ROUTE)}#dev-version-guide-conditions-title`, label: '发布判断' },
      describe: ({ operation }) => `登记 ${operation.version}`,
    }),
  ]

  const issues = items.filter(({ group }) => ['failed', 'unavailable', 'missing'].includes(group))
  const firstIssue = issues.find(({ group }) => group === 'failed') || issues[0]
  const byKey = Object.fromEntries(items.map((item) => [item.key, item]))
  const check = (key, Icon, label) => {
    const item = byKey[key]
    return {
      ...item,
      Icon,
      label: label || item.title,
      detail: item.status,
      explanation: item.group === 'unavailable' ? '最新读取失败，详见明细表。'
        : item.group === 'pending' ? '正在核对当前环境。'
          : key === 'candidate' ? repository?.dirty ? '工作区有未提交改动，无法匹配固定制品。'
            : candidate ? `固定版本 ${candidate.version}` : '未绑定固定版本。'
            : item.detail || '暂未取得对应结果。',
    }
  }
  const nodes = {
    workspace: {
      Icon: CodeOutlined,
      label: '工作区',
      detail: failed ? '读取失败' : loading ? '读取中' : repository?.dirty ? '有未提交改动' : repository?.commit ? '无未提交改动' : '未读回',
      group: failed ? 'unavailable' : loading ? 'pending' : repository?.dirty ? 'candidate' : 'unknown',
      explanation: '工作区与固定制品分开核对，独立签收需另行确认。',
      link: '版本与部署',
      to: onTarget(DEV_VERSION_CENTER_ROUTE),
    },
    candidate: check('candidate', InboxOutlined, '版本与制品'),
    deployment: check('deployment', FileDoneOutlined),
    config: check('config', SettingOutlined),
    migration: check('migration', DatabaseOutlined, '结构与迁移'),
    tests: check('tests', CloudServerOutlined),
    recovery: check('recovery', ApartmentOutlined),
  }
  return (
    <DevCheckOverview
      title="交付状态"
      label="交付状态"
      aria-busy={loading}
      summary={loading ? '正在核对' : firstIssue ? `${issues.length} 项待核对` : '独立签收需另行确认'}
      tools={(
        <>
          {targetChoice}
          <Button aria-label="重新核对证据" icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={refresh} />
        </>
      )}
      nodes={nodes}
      columns={4}
      facts={{
        label: '版本对照',
        items: [
          { label: '工作区', value: failed || loading ? '待核对' : shortGitSha(repository?.commit) },
          { label: '固定版本', value: candidatePending || failed || !evidence?.deliveryRead ? '待核对' : candidate?.version || '未绑定' },
          { label: '运行版本', value: targetPending || targetFailed ? '待核对' : shortGitSha(target?.runtimeSha) },
          { label: '独立签收', value: '另行确认' },
        ],
      }}
      edges={deliveryEdges}
      initial={firstIssue?.key || 'tests'}
    >
      {!loading && firstIssue ? (
        <WorkbenchNotice
          tone={firstIssue.group === 'failed' ? 'error' : 'warning'}
          title={`${selected.shortLabel} · ${issues.length} 项需要核对`}
          description={issues.map(({ title }) => title).join('、')}
          action={<Link className="erp-dev-reading-link" to={firstIssue.to}>查看{firstIssue.title}</Link>}
        />
      ) : null}
      <WorkbenchFacts
        className="erp-dev-delivery-summary"
        aria-label="目标与版本"
        items={[
          { label: '工作区', value: repository?.commit ? <><code title={repository.commit}>{shortGitSha(repository.commit)}</code>{repository.dirty ? ' · 有未提交改动' : null}</> : '未读回' },
          ...(!target?.verification.tests ? [
            { label: '运行版本', value: targetPending || targetFailed ? '待核对' : target?.runtimeSha ? <code title={target.runtimeSha}>{shortGitSha(target.runtimeSha)}</code> : '未读回' },
          ] : []),
          { label: '独立签收', value: '需另行核对' },
        ]}
      />
      {evidence?.errors.length > 0 ? (
        <WorkbenchNotice tone="warning" title="有证据尚未读取" description={evidence.errors.join(' ')} />
      ) : null}
      <EvidenceBreakdown
        key={selected.key}
        label="按交付证据筛选"
        unit="项核对"
        rows={items}
        groups={{
          failed: ['未通过', 'failed'],
          missing: ['待证明', 'attention'],
          unavailable: ['读取失败', 'unknown'],
          pending: ['读取中', 'active'],
          candidate: ['工作区配置', 'active'],
          verified: ['已核验', 'passed'],
        }}
      >
        {(visible) => <EvidenceTable label="交付状态" items={visible} />}
      </EvidenceBreakdown>
      <Link className="erp-dev-reading-link" to={onTarget(DEV_DRILL_RECOVERY_ROUTE)}>安全与恢复</Link>
    </DevCheckOverview>
  )
}

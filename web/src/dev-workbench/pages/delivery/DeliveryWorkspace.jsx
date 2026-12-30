import { useMemo } from 'react'
import { Tag } from 'antd'
import {
  ApartmentOutlined, CloudServerOutlined, DatabaseOutlined, FileDoneOutlined,
  InboxOutlined, SettingOutlined, CodeOutlined,
} from '@ant-design/icons'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import ReleaseDocumentNotice from './ReleaseDocumentNotice.jsx'
import DevCustomerScopeSelector from '../../components/DevCustomerScopeSelector.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { TargetReceiptDetails } from '../../components/DevVerificationEvidence.jsx'
import { DevPageRefresh } from '../../components/DevPageHeader.jsx'
import DevCheckOverview from '../../components/DevCheckOverview.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { EvidenceBreakdown } from '../../components/DevEvidenceRing.jsx'
import { workbenchTarget } from '../../config/devWorkspaceTools.mjs'
import { targetVerificationState } from '../../config/devVerificationEvidence.mjs'
import { buildCustomerConfigDevOverviewFromSearch } from '../../config/devCustomerConfig.mjs'
import { DEV_DELIVERY_TARGETS, deliveryViewIssues, deliveryReleaseEvidenceDescription, shortGitSha } from '../../config/devDelivery.mjs'
import { DEV_DELIVERY_ROUTE } from '../../config/devRoutes.mjs'
import { useDevVerificationEvidence } from '../../hooks/useDevVerificationEvidence.mjs'
import { WorkbenchSurface, WorkbenchToolbar, WorkbenchFacts, WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'

function evidenceStatus(passed, pending, failed, hasPrevious = false) {
  if (pending) return { group: 'pending', status: hasPrevious ? '上次读取 · 核对中' : '读取中' }
  if (failed) return { group: 'unavailable', status: hasPrevious ? '上次读取 · 读取失败' : '读取失败' }
  return passed ? { group: 'verified', status: '已核验' } : { group: 'missing', status: '待证明' }
}

function EvidenceTable({ label, items }) {
  return (
    <div className="erp-dev-tool-table-wrap">
      <AppReadTable className="erp-dev-tool-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">核对项</th>
            <th scope="col">状态</th>
            <th scope="col">现有证据</th>
          </tr>
        </thead>
        <tbody>
          {items.map(({ title, group, status, detail }) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              <td><Tag color={group === 'failed' ? 'error' : group === 'verified' ? 'success' : group === 'missing' ? 'warning' : undefined}>{status}</Tag></td>
              <td className="erp-dev-delivery-checklist__evidence">{detail || '尚未取得证据'}</td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
}

export function DeliveryWorkspace({ scope }) {
  const { state: evidence, loading, failed, refresh } = useDevVerificationEvidence()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const selected = workbenchTarget(params)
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
    next.delete('testingDetail')
    setParams(next, { preventScrollReset: true })
  }
  const targetChoice = (
    <FixedFilterPicker
      label="核对目标环境"
      placeholder="请选择登记目标"
      value={selected?.key}
      options={DEV_DELIVERY_TARGETS.map(({ key, shortLabel }) => ({ value: key, label: shortLabel }))}
      onChange={selectTarget}
    />
  )
  // 把默认目标写入地址，让页签、侧栏和回执使用同一个目标。显式错误值仍要求重选。
  if (scope.status === 'ready' && !scope.defaulted && !params.has('target')) {
    const next = new URLSearchParams(params)
    next.set('target', DEV_DELIVERY_TARGETS[0].key)
    return <Navigate replace to={{ search: next.toString() }} state={state} />
  }
  const customerSelector = (
    <section className="erp-dev-workbench-scope" aria-label="交付运维范围">
      <DevCustomerScopeSelector compact label="客户" note="" scope={scope} onChange={scope.selectCustomer} />
    </section>
  )
  if (!selected || scope.status !== 'ready') {
    return (
      <div className="erp-workbench-stack">
        <WorkbenchToolbar surface>{customerSelector}{targetChoice}</WorkbenchToolbar>
        <WorkbenchSurface>
          <WorkbenchNotice tone="warning" title="请核对登记客户和唯一的目标环境" />
        </WorkbenchSurface>
      </div>
    )
  }
  const targetState = targetVerificationState(evidence, selected.key, loading, failed)
  const { target, pending: targetPending, failed: targetFailed } = targetState
  const customerPackage = customer?.customerPackageSummary
  const candidatePending = loading && !evidence?.deliveryRead
  const workspaceUnavailable = failed || !evidence?.deliveryRead || !repository
  const candidateUnavailable = workspaceUnavailable || evidence?.versionsUnavailable
  const candidateLabel = candidatePending || candidateUnavailable ? '待核对' : candidate?.version || '未绑定'
  const readErrors = evidence?.deliveryRead
    ? [
        ...deliveryViewIssues(evidence, 'delivery', selected.key).map(({ message }) => message),
        evidence.targetErrors[selected.key],
      ].filter(Boolean)
    : evidence?.errors || []
  const targetRow = ({ title, key, describe }) => {
    const value = target?.verification[key] ? describe(target) : null
    const stale = targetPending || targetFailed
    return {
      key,
      title,
      ...evidenceStatus(targetState.verified(key), targetPending, targetFailed, Boolean(target?.runtimeSha)),
      detail: value ? (
        <>
          {stale ? '上次 ' : null}
          {value}
          {!stale && !target.current ? '（版本待核对）' : null}
        </>
      ) : target?.unavailable ? '未取得回执' : target?.current ? '待证明' : '版本待核对',
    }
  }
  const items = [
    {
      key: 'config',
      title: '客户配置',
      group: customerPackage ? 'candidate' : 'missing',
      status: customerPackage ? customerPackage.status === 'draft' ? '工作区草案' : '工作区候选' : '未读取',
      detail: customerPackage ? (
        <>{customerPackage.label} · {customerPackage.boundaryOk ? '结构检查通过' : '结构待核对'}（{customerPackage.boundaries.filter(({ ok }) => ok).length}/{customerPackage.boundaries.length}）</>
      ) : null,
    },
    {
      key: 'candidate',
      title: '固定版本与制品',
      ...evidenceStatus(candidate?.promotionEligible, candidatePending, candidateUnavailable, Boolean(candidate)),
      detail: (
        <>
          固定候选 {candidateLabel}
          {evidence?.deliveryRead && !failed ? (
            !repository ? ' · 工作区版本未读回，暂时无法匹配固定制品，请重新核对证据。'
              : evidence.versionsUnavailable ? ' · GitLab 版本未读回，请重新核对证据。'
                : repository.dirty ? ' · 工作区有未提交改动，当前工作区与固定制品未绑定。'
                  : ` · ${deliveryReleaseEvidenceDescription(candidate ?? null)}`
          ) : null}
        </>
      ),
    },
    targetRow({
      title: '数据结构与迁移',
      key: 'migration',
      describe: ({ operation }) => `结构 ${operation.evidence.migration.readback}`,
    }),
    targetRow({
      title: '目标环境',
      key: 'tests',
      describe: ({ runtimeSha }) => `运行 ${shortGitSha(runtimeSha)}`,
    }),
    targetRow({
      title: '备份与恢复',
      key: 'recovery',
      describe: ({ operation }) => `备份 ${operation.evidence.backup.alias}`,
    }),
    targetRow({
      title: '发布回执',
      key: 'deployment',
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
      detail: candidatePending ? '读取中' : workspaceUnavailable ? '读取失败' : repository.dirty ? '有未提交改动' : '无未提交改动',
      group: candidatePending ? 'pending' : workspaceUnavailable ? 'unavailable' : repository.dirty ? 'candidate' : 'unknown',
      explanation: '工作区与固定制品分开核对，独立签收需另行确认。',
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
      pending={loading}
      title="交付状态"
      label="交付状态"
      aria-busy={loading}
      summary={loading ? '正在核对' : (
        <>
          {firstIssue ? `${issues.length} 项待核对` : '独立签收需另行确认'}
          {!failed && evidence?.deliveryRead && evidence.documentSync?.review > 0
            ? ` · 发版文档待复核 ${evidence.documentSync.review} 篇` : null}
        </>
      )}
      tools={(
        <>
          {customerSelector}
          {targetChoice}
          {target && !loading && (
            <TargetReceiptDetails key={target.key} target={target} failed={targetFailed} />
          )}
          <DevPageRefresh label="重新核对证据" loading={loading} onClick={refresh} />
        </>
      )}
      nodes={nodes}
      topology={DEV_DELIVERY_ROUTE}
      facts={{
        label: '版本对照',
        items: [
          { label: '工作区', value: workspaceUnavailable ? '待核对' : shortGitSha(repository.commit) },
          { label: '固定版本', value: candidateLabel },
          { label: '运行版本', value: targetPending || targetFailed ? '待核对' : shortGitSha(target?.runtimeSha) },
          { label: '独立签收', value: '另行确认' },
        ],
      }}
      initial={firstIssue?.key || 'tests'}
      footer={<ReleaseDocumentNotice result={failed || !evidence?.deliveryRead ? null : evidence.documentSync} reading={candidatePending} />}
    >
      {!loading && firstIssue ? (
        <WorkbenchNotice
          tone={firstIssue.group === 'failed' ? 'error' : 'warning'}
          title={`${selected.shortLabel} · ${issues.length} 项需要核对`}
          description={issues.map(({ title }) => title).join('、')}
        />
      ) : null}
      <WorkbenchFacts
        className="erp-dev-delivery-summary"
        aria-label="目标与版本"
        items={[
          { label: '工作区', value: !workspaceUnavailable ? <><code title={repository.commit}>{shortGitSha(repository.commit)}</code>{repository.dirty ? ' · 有未提交改动' : null}</> : '未读回' },
          ...(!target?.verification.tests ? [
            { label: '运行版本', value: targetPending || targetFailed ? '待核对' : target?.runtimeSha ? <code title={target.runtimeSha}>{shortGitSha(target.runtimeSha)}</code> : '未读回' },
          ] : []),
          { label: '独立签收', value: '需另行核对' },
        ]}
      />
      {readErrors.length > 0 ? (
        <WorkbenchNotice tone="warning" title="有证据尚未读取" description={readErrors.join(' ')} />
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
    </DevCheckOverview>
  )
}

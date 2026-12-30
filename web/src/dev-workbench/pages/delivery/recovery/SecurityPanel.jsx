import { useState } from 'react'
import { Grid, Space, Tag } from 'antd'
import { AuditOutlined, CloudServerOutlined, DatabaseOutlined, FileDoneOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { useLocation, useSearchParams } from 'react-router-dom'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import WorkbenchTopology from '../../../components/WorkbenchTopology.jsx'
import { checkTopologies } from '../../../config/devWorkbenchTopology.mjs'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import WorkbenchObject from '../../../components/WorkbenchObject.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { DevReferenceLink, DevDocumentReferenceLink } from '../../../components/DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar, WorkbenchSurface } from '../../../components/WorkbenchPattern.jsx'
import { DEV_DELIVERY_TARGETS, deliveryVersionsUnavailable, deliveryReleaseEvidenceDescription, shortGitSha } from '../../../config/devDelivery.mjs'
import { versionRetention } from '../../../config/devRetention.mjs'
import { DEV_DRILL_RECOVERY_SOURCE_PATH, recoveryVerification } from '../../../config/devRecovery.mjs'
import { DEV_CUSTOMER_CONFIG_ROUTE, DEV_DRILL_RECOVERY_ROUTE, DEV_DELIVERY_ROUTE, DEV_VERSION_CENTER_ROUTE } from '../../../config/devRoutes.mjs'

const icons = {
  access: SafetyCertificateOutlined,
  backup: DatabaseOutlined,
  restore: CloudServerOutlined,
  reconcile: AuditOutlined,
  receipt: FileDoneOutlined,
}

function RecoveryGraph({ steps, selectView, selected, select }) {
  const { md } = Grid.useBreakpoint()
  const { columns, nodes, edges } = checkTopologies[DEV_DRILL_RECOVERY_ROUTE]
  const step = steps[selected]
  const backup = selected === 'backup'
  return (
    <div className="erp-workbench-check-graph">
      <WorkbenchTopology
        title="成套备份与隔离恢复核验闭环"
        ariaLabel="成套备份与隔离恢复核验闭环"
        notation="flowchart"
        connectionLabels={{ main: '核验闭环', exception: '待补证或阻断' }}
        columns={columns}
        compact={!md}
        selected={selected}
        onSelect={select}
        nodes={Object.fromEntries(nodes.map((key) => [key, { ...steps[key], Icon: icons[key] }]))}
        edges={edges.map(([from, to, label, tone]) => ({ from, to, label, tone, stopped: from === 'receipt' }))}
      />
      <Space wrap aria-live="polite">
        <strong>{step.label} · {step.detail}</strong>
        <span>{step.requirement}</span>
        {selected === 'access' || selected === 'reconcile' ? (
          <DevDocumentReferenceLink
            fromLabel="安全核验"
            path={DEV_DRILL_RECOVERY_SOURCE_PATH}
            headingId={selected === 'access' ? 'access-boundary' : 'ransomware-backup'}
          >
            查看核验要求
          </DevDocumentReferenceLink>
        ) : (
          <ToolbarButton onClick={() => selectView(backup ? 'backups' : 'drills')}>
            {backup ? '查看备份记录' : '查看恢复演练'}
          </ToolbarButton>
        )}
      </Space>
    </div>
  )
}

export function SecurityPanel({ scope, children, activeView, selectView, customerKey, overview, stale, summary }) {
  const [selected, select] = useState('access')
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const format = ['table', 'paths', 'status'].includes(params.get('format')) ? params.get('format') : 'graph'
  const showDetails = format === 'table'
  const showChecks = showDetails || format === 'status'
  const setFormat = (format) => {
    const next = new URLSearchParams(params)
    if (format !== 'graph') next.set('format', format)
    else next.delete('format')
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  const customerQuery = customerKey ? { customer: customerKey } : {}
  const targetKey = overview.target.key
  const targetQuery = !stale && DEV_DELIVERY_TARGETS.some(({ key }) => key === targetKey)
    ? { ...customerQuery, target: targetKey }
    : null
  const release = summary?.versions?.find(({ gitSha }) => gitSha === overview.currentSha)
  const retention = release && versionRetention(release, summary)
  const { access: accessCheck, backup: backupCheck, receipt, steps } = recoveryVerification(overview, stale)
  const evidence = [
    {
      label: '目标身份',
      value: overview.currentSha ? `${overview.target.label} · ${shortGitSha(overview.currentSha)}` : '运行版本尚未读回',
      to: targetQuery && `${DEV_DELIVERY_ROUTE}?${new URLSearchParams({ ...targetQuery, view: 'environments' })}`,
    },
    {
      label: '制品完整性',
      value: deliveryVersionsUnavailable(summary) ? '版本目录未读回，制品待核对'
        : retention?.state === 'cleaned' ? '制品文件已清理'
        : retention?.state === 'cleaning' ? '清理结果待核对'
          : release ? `${release.version} · ${deliveryReleaseEvidenceDescription(release)}` : '尚无同版本制品证据',
    },
    { label: '备份可恢复', value: backupCheck.statusLabel },
    {
      label: '业务对账',
      value: '对账待核对 · 单据、库存、财务',
      guide: { path: DEV_DRILL_RECOVERY_SOURCE_PATH, headingId: 'ransomware-backup' },
    },
    {
      label: '入口隔离',
      value: accessCheck.statusLabel,
      guide: { path: accessCheck.guidePath, headingId: accessCheck.guideAnchor },
    },
    {
      label: '演练记录',
      value: receipt,
    },
  ]
  const check = overview.securityChecks.find((row) => row.key === params.get('check')) || overview.securityChecks[0]
  const selectCheck = (key) => {
    const next = new URLSearchParams(params)
    next.set('check', key)
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  const paths = [
    {
      title: '应用版本回滚',
      scope: '使用已留存的不可变制品，核对所选目标的迁移序列和配置兼容性。',
      retained: '数据库结构保留，已过账业务按原单据和流水核对。',
      to: targetQuery && `${DEV_VERSION_CENTER_ROUTE}?${new URLSearchParams(targetQuery)}`,
      label: '核对可回滚版本',
    },
    {
      title: '客户配置回退',
      scope: '核对已登记的配置版本、发布批次与读回依据，保留配置变更审计。',
      retained: '已冻结的在途流程沿用原版本和任务上下文。',
      to: `${DEV_CUSTOMER_CONFIG_ROUTE}?${new URLSearchParams({ ...customerQuery, view: 'import', action: 'release' })}`,
      label: '查看配置发布交接',
    },
    {
      title: '数据库与附件恢复',
      scope: '按同一恢复点核对数据库和附件，先在隔离目标验证再评审恢复。',
      retained: '恢复点之后新增的业务事实须单独对账。',
      label: '备份记录页签',
    },
  ]
  return (
    <section
      hidden={activeView !== 'security'}
      id="dev-recovery-panel-security"
      role="tabpanel"
      aria-labelledby="dev-recovery-tab-security"
      className="erp-dev-recovery-sections"
    >
      <WorkbenchSection flat aria-label="安全检查" className="erp-dev-security-checks">
        <WorkbenchSurface kind="operations">
          <WorkbenchToolbar
            view={(
              <Segmented
                aria-label="安全检查视图"
                value={format}
                options={[
                  { value: 'graph', label: '核验流程' },
                  { value: 'status', label: '核验状态' },
                  { value: 'table', label: '核验明细' },
                  { value: 'paths', label: '恢复路径' },
                ]}
                onChange={setFormat}
              />
            )}
          >
            {scope}
          </WorkbenchToolbar>
          {check && (
            <WorkbenchObject
              embedded
              label={check.title}
              summary={<Tag>{stale ? '上次：' : ''}{check.statusLabel}</Tag>}
              actions={<DevDocumentReferenceLink buttonType="default" fromLabel="安全核验" path={check.guidePath} headingId={check.guideAnchor}>{check.actionLabel}</DevDocumentReferenceLink>}
              detail={(
                <WorkbenchFacts
                  layout="rows"
                  items={[
                    { label: '核验要求', value: check.next },
                    { label: '现有证明', value: check.evidence },
                    { label: '核验时间', value: <DevTimestamp value={check.verifiedAt} missing="尚无核验时间" /> },
                  ]}
                />
              )}
            />
          )}
        </WorkbenchSurface>
        <WorkbenchSurface className="erp-workbench-stack">
          {format === 'graph' && activeView === 'security' && (
            <RecoveryGraph steps={steps} selectView={selectView} selected={selected} select={select} />
          )}
          {children}
          {showChecks && (
            <div className="erp-dev-tool-table-wrap">
              <AppReadTable
                className="erp-dev-tool-table erp-dev-security-table"
                aria-label="安全检查"
              >
                <thead>
                  <tr>
                    <th scope="col">核验对象</th>
                    {showDetails && <th scope="col">核验要求</th>}
                    <th scope="col">{showDetails ? '现有证明' : '状态'}</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.securityChecks.map((item) => (
                    <tr key={item.key} aria-selected={item === check} {...recordRowAction(() => selectCheck(item.key), { popup: false })}>
                      <th scope="row">{item.title}</th>
                      {showDetails && <td>{item.next}</td>}
                      <td>
                        <Tag
                          color={!stale && item.status === 'partial' ? 'blue' : undefined}
                        >
                          {stale && item.status === 'partial' ? `上次：${item.statusLabel}` : item.statusLabel}
                        </Tag>
                        {showDetails && (
                          <div className="erp-dev-security-checks__evidence">
                            {item.evidence}
                            {item.verifiedAt ? (
                              <>
                                <DevTimestamp
                                  missing="完成时间未证明"
                                  value={item.verifiedAt}
                                  action="核验于"
                                />
                                <small>回执：{item.evidenceId}</small>
                              </>
                            ) : null}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </AppReadTable>
            </div>
          )}
          {format === 'paths' && (
            <WorkbenchSection flat title="恢复路径与适用范围">
              <div className="erp-dev-tool-table-wrap">
                <AppReadTable className="erp-dev-tool-table" aria-label="恢复路径与适用范围">
                  <thead><tr><th scope="col">恢复路径</th><th scope="col">适用范围</th><th scope="col">不自动恢复的内容</th><th scope="col">查看入口</th></tr></thead>
                  <tbody>
                    {paths.map(({ title, scope, retained, to, label }) => (
                      <tr key={title}>
                        <th scope="row">{title}</th>
                        <td>{scope}</td>
                        <td>{retained}</td>
                        <td>{to ? <DevReferenceLink to={to}>{label}</DevReferenceLink> : label}</td>
                      </tr>
                    ))}
                  </tbody>
                </AppReadTable>
              </div>
            </WorkbenchSection>
          )}
          {format === 'paths' && (
            <WorkbenchSection flat title="恢复证据核对" description={stale ? '上次读取的目标与回执供追溯。' : undefined}>
              <WorkbenchFacts
                className="erp-dev-delivery-summary"
                items={evidence.map(({ label, value, to, guide }) => ({
                  label,
                  value: guide ? (
                    <DevDocumentReferenceLink {...guide} fromLabel="安全核验" aria-label={`查${label}依据`}>{value}</DevDocumentReferenceLink>
                  ) : to ? <DevReferenceLink to={to} aria-label={`查看${label} · ${value}`}>{value}</DevReferenceLink> : value,
                }))}
              />
            </WorkbenchSection>
          )}
        </WorkbenchSurface>
      </WorkbenchSection>
    </section>
  )
}

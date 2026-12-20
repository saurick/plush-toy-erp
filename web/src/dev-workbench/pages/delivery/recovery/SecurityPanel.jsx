import { Button, Tag } from 'antd'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import WorkbenchObject from '../../../components/WorkbenchObject.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { DevDocumentReferenceLink } from '../../../components/DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchSectionHeading, WorkbenchSurface } from '../../../components/WorkbenchPattern.jsx'
import { DEV_DELIVERY_TARGETS, deliveryReleaseEvidenceDescription, shortGitSha } from '../../../config/devDelivery.mjs'
import { versionRetention } from '../../../config/devRetention.mjs'
import { DEV_DRILL_RECOVERY_SOURCE_PATH } from '../../../config/devRecovery.mjs'
import { DEV_CUSTOMER_CONFIG_ROUTE, DEV_DRILL_RECOVERY_ROUTE, DEV_TESTING_ROUTE, DEV_VERSION_CENTER_ROUTE } from '../../../config/devRoutes.mjs'

export function SecurityPanel({ children, activeView, customerKey, overview, stale, summary }) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const showDetails = params.get('format') === 'table'
  const setFormat = (format) => {
    const next = new URLSearchParams(params)
    if (format === 'table') next.set('format', format)
    else next.delete('format')
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  const customerQuery = customerKey ? { customer: customerKey } : {}
  const targetKey = overview.target.key
  const targetQuery = DEV_DELIVERY_TARGETS.some(({ key }) => key === targetKey)
    ? { ...customerQuery, target: targetKey }
    : customerQuery
  const versionSearch = new URLSearchParams(targetQuery).toString()
  const versionRoute = versionSearch ? `${DEV_VERSION_CENTER_ROUTE}?${versionSearch}` : DEV_VERSION_CENTER_ROUTE
  const backupRoute = `${DEV_DRILL_RECOVERY_ROUTE}?${new URLSearchParams({ ...customerQuery, view: 'backups' })}`
  const release = summary?.versions?.find(({ gitSha }) => gitSha === overview.currentSha)
  const retention = release && versionRetention(release, summary)
  const backupCheck = overview.securityChecks.find(({ key }) => key === 'backup')
  const accessCheck = overview.securityChecks.find(({ key }) => key === 'access')
  const drillCount = overview.drills.filter(({ status, evidenceState }) => status === 'current' && evidenceState.operationId).length
  const evidence = [
    {
      label: '目标身份',
      value: overview.currentSha ? `${overview.target.label} · ${shortGitSha(overview.currentSha)}` : '运行版本尚未读回',
      to: `${DEV_TESTING_ROUTE}?${new URLSearchParams({ ...targetQuery, view: 'server', section: 'targets' })}`,
    },
    {
      label: '制品完整性',
      value: retention?.state === 'cleaned' ? '制品文件已清理'
        : retention?.state === 'cleaning' ? '清理结果待核对'
          : release ? `${release.version} · ${deliveryReleaseEvidenceDescription(release)}` : '尚无同版本制品证据',
      to: versionRoute,
    },
    { label: '备份可恢复', value: backupCheck.statusLabel, to: backupRoute },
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
      value: drillCount ? `${drillCount} 项有有效回执` : '尚无有效演练回执',
      to: `${DEV_DRILL_RECOVERY_ROUTE}?${new URLSearchParams({ ...customerQuery, view: 'drills' })}`,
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
      to: versionRoute,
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
      to: backupRoute,
      label: '核对备份与恢复回执',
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
          <WorkbenchSectionHeading
            title="安全检查"
            tools={(
              <Segmented
                aria-label="安全检查视图"
                value={showDetails ? 'table' : 'summary'}
                options={[{ value: 'summary', label: '核验状态' }, { value: 'table', label: '核验明细' }]}
                onChange={setFormat}
              />
            )}
          />
          {check && (
            <WorkbenchObject
              embedded
              label={check.title}
              summary={<Tag>{stale ? '上次：' : ''}{check.statusLabel}</Tag>}
              actions={<DevDocumentReferenceLink fromLabel="安全核验" path={check.guidePath} headingId={check.guideAnchor}>{check.actionLabel}</DevDocumentReferenceLink>}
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
          {children}
          <div className="erp-dev-tool-table-wrap">
            <table
              className="erp-dev-tool-table erp-dev-security-table"
              data-table-lines="appearance"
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
                  <tr key={item.key} aria-selected={item === check} onClick={() => selectCheck(item.key)}>
                    <th scope="row"><Button type="link" aria-pressed={check === item} onClick={(event) => { event.stopPropagation(); selectCheck(item.key) }}>{item.title}</Button></th>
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
            </table>
          </div>
          <WorkbenchSection flat title="恢复路径与适用范围">
            <div className="erp-dev-tool-table-wrap">
              <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="恢复路径与适用范围">
                <thead><tr><th scope="col">恢复路径</th>{showDetails && <th scope="col">适用范围</th>}<th scope="col">不自动恢复的内容</th><th scope="col">查看入口</th></tr></thead>
                <tbody>
                  {paths.map(({ title, scope, retained, to, label }) => (
                    <tr key={title}>
                      <th scope="row">{title}</th>
                      {showDetails && <td>{scope}</td>}
                      <td>{retained}</td>
                      <td><Link to={to}>{label}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </WorkbenchSection>
          {showDetails && (
            <WorkbenchSection flat title="恢复证据核对" description={stale ? '上次读取的目标与回执供追溯。' : undefined}>
              <WorkbenchFacts
                className="erp-dev-delivery-summary"
                items={evidence.map(({ label, value, to, guide }) => ({
                  label,
                  value: guide ? (
                    <DevDocumentReferenceLink {...guide} fromLabel="安全核验" aria-label={`查${label}依据`}>{value}</DevDocumentReferenceLink>
                  ) : <Link to={to} aria-label={`查看${label} · ${value}`}>{value}</Link>,
                }))}
              />
            </WorkbenchSection>
          )}
        </WorkbenchSurface>
      </WorkbenchSection>
    </section>
  )
}

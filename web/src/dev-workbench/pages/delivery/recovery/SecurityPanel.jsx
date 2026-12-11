import { Tag } from 'antd'
import { Link } from 'react-router-dom'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { DevDocumentReferenceLink } from '../../../components/DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection } from '../../../components/WorkbenchPattern.jsx'
import { DEV_DELIVERY_TARGETS, deliveryReleaseEvidenceDescription, shortGitSha } from '../../../config/devDelivery.mjs'
import { versionRetention } from '../../../config/devRetention.mjs'
import { DEV_DRILL_RECOVERY_SOURCE_PATH } from '../../../config/devRecovery.mjs'
import { DEV_CUSTOMER_CONFIG_ROUTE, DEV_DRILL_RECOVERY_ROUTE, DEV_TESTING_ROUTE, DEV_VERSION_CENTER_ROUTE } from '../../../config/devRoutes.mjs'

export function SecurityPanel({ activeView, customerKey, overview, stale, summary }) {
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
  const paths = [
    {
      title: '应用版本回滚',
      scope: '使用已留存的不可变制品，核对所选目标的迁移序列和配置兼容性。',
      retained: '数据库结构按已提交迁移保留。已过账的业务事实沿原单据和流水核对。',
      to: versionRoute,
      label: '核对可回滚版本',
    },
    {
      title: '客户配置回退',
      scope: '核对已登记的配置版本、发布批次与读回依据，保留配置变更审计。',
      retained: '已冻结的在途流程继续沿实例原有的流程版本和任务上下文办理。',
      to: `${DEV_CUSTOMER_CONFIG_ROUTE}?${new URLSearchParams({ ...customerQuery, view: 'import', action: 'release' })}`,
      label: '查看配置发布交接',
    },
    {
      title: '数据库与附件恢复',
      scope: '按同一恢复点核对数据库和附件，先在隔离目标验证再评审恢复。',
      retained: '恢复点之后新增的业务事实须按原单据和流水另行核对。',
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
      <WorkbenchSection
        title="安全检查"
        description="按各项安全核验回执确认结果。"
        className="erp-dev-security-checks"
      >
        <div className="erp-dev-tool-table-wrap">
          <table
            className="erp-dev-tool-table erp-dev-security-table"
            data-table-lines="appearance"
            aria-label="安全检查"
          >
            <thead>
              <tr>
                <th scope="col">核验对象</th>
                <th scope="col">核验要求</th>
                <th scope="col">现有证明</th>
                <th scope="col">下一步</th>
              </tr>
            </thead>
            <tbody>
              {overview.securityChecks.map((check) => (
                <tr key={check.key}>
                  <th scope="row">{check.title}</th>
                  <td>{check.next}</td>
                  <td>
                    <Tag
                      color={!stale && check.status === 'partial' ? 'blue' : undefined}
                    >
                      {stale && check.status === 'partial' ? `上次：${check.statusLabel}` : check.statusLabel}
                    </Tag>
                    <div className="erp-dev-security-checks__evidence">
                      {check.evidence}
                      {check.verifiedAt ? (
                        <>
                          <DevTimestamp
                            missing="完成时间未证明"
                            value={check.verifiedAt}
                            action="核验于"
                          />
                          <small>回执：{check.evidenceId}</small>
                        </>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <DevDocumentReferenceLink
                      fromLabel="安全核验"
                      path={check.guidePath}
                      headingId={check.guideAnchor}
                    >
                      {check.actionLabel}
                    </DevDocumentReferenceLink>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WorkbenchSection>
      <WorkbenchSection title="恢复路径与适用范围">
        <div className="erp-dev-tool-table-wrap">
          <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="恢复路径与适用范围">
            <thead><tr><th scope="col">恢复路径</th><th scope="col">适用范围</th><th scope="col">不自动恢复的内容</th><th scope="col">查看入口</th></tr></thead>
            <tbody>
              {paths.map(({ title, scope, retained, to, label }) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  <td>{scope}</td>
                  <td>{retained}</td>
                  <td><Link to={to}>{label}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WorkbenchSection>
      <WorkbenchSection title="恢复证据核对" description={stale ? '上次读取的目标与回执供追溯。' : undefined}>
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
    </section>
  )
}

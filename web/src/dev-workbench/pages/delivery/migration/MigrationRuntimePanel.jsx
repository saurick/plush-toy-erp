import { Tag, Typography } from 'antd'
import { CheckCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'

const { Text } = Typography

export function MigrationRuntimePanel({
  activeView,
  versionsMatch,
  pendingFiles,
  runtime,
  runtimeState,
  summaryFresh,
  target,
  toolState,
  tools,
}) {
  return (
    <section
      hidden={activeView !== 'runtime'}
      id="dev-migration-panel-runtime"
      role="tabpanel"
      aria-labelledby="dev-migration-tab-runtime"
    >
      <section
        className="erp-dev-migration-overview"
        aria-label="数据库迁移状态摘要"
      >
        <div className="erp-dev-tool-table-wrap">
          <AppReadTable aria-label="数据库迁移运行检查" className="erp-dev-tool-table">
            <thead>
              <tr>
                <th scope="col">核对项</th>
                <th scope="col">当前状态</th>
                <th scope="col">证据与处理</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">共享开发库</th>
                <td>
                  <Tag color={summaryFresh && versionsMatch ? 'success' : 'warning'}>
                    {!summaryFresh || !target ? '待核对' : versionsMatch
                      ? '已是最新版本'
                      : pendingFiles > 0 ? `${pendingFiles} 条待执行` : '版本待核对'}
                  </Tag>
                </td>
                <td>
                  <Text code>{target?.safeTarget || '目标未证明'}</Text>
                  <p>
                    当前 {target?.currentVersion || '未证明'}
                    {(!target?.latestVersion || target.currentVersion !== target.latestVersion) &&
                      ` · 工作区候选 ${target?.latestVersion || '未证明'}`}
                  </p>
                </td>
              </tr>
              <tr>
                <th scope="row">日常运行</th>
                <td>
                  {summaryFresh ? <Tag color={runtimeState.color}>{runtimeState.label}</Tag> : '待核对'}
                </td>
                <td>
                  <p>
                    health {runtime?.health?.httpCode || '—'} · ready{' '}
                    {runtime?.ready?.httpCode || '—'}
                    {runtime?.activeVersion
                      ? ` · 迁移版本 ${runtime.activeVersion}`
                      : ''}
                  </p>
                  {runtime?.bundleId ? (
                    <p>运行制品：{runtime.bundleId}</p>
                  ) : null}
                </td>
              </tr>
              <tr>
                <th scope="row">迁移准备环境</th>
                <td>
                  {summaryFresh ? <Tag color={toolState.color}>{toolState.label}</Tag> : '待核对'}
                </td>
                <td>
                  <div className="erp-migration-line">
                    {tools?.checks.map((check) => (
                      check.status === 'passed' ? (
                        <span key={check.key}><CheckCircleOutlined className="erp-migration-success" aria-label="已就绪" /> {check.label}</span>
                      ) : (
                        <span key={check.key} className="erp-migration-warning">
                          <ExclamationCircleOutlined aria-label="需处理" /> {check.label} · <span>{check.message}</span>
                        </span>
                      )
                    ))}
                  </div>
                </td>
              </tr>
            </tbody>
          </AppReadTable>
        </div>
      </section>
    </section>
  )
}

import { ReloadOutlined } from '@ant-design/icons'
import { Button, Space, Tag, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { restoreCoverage } from '../../../config/devRecovery.mjs'
import DevTimestamp from '../../../components/DevTimestamp.jsx'

const { Text } = Typography

export function DrillAction({
  action,
  refreshing,
  disabled = false,
  onRefresh,
}) {
  if (action.type === 'refresh') {
    return (
      <Button
        icon={<ReloadOutlined aria-hidden="true" />}
        loading={refreshing}
        disabled={disabled}
        onClick={onRefresh}
      >
        {action.label}
      </Button>
    )
  }
  return <Text type="secondary">{action.label}</Text>
}

function DrillStatusTag({ drill, stale, reading }) {
  if (reading) return <Tag color="processing">正在核验</Tag>
  const { label, color } = drill.statusPresentation
  const historical = stale && drill.status !== 'planned'
  return <Tag color={historical ? 'default' : color}>{historical ? `上次：${label}` : label}</Tag>
}

export function DrillRow({ drill, recommended, onOpen, stale, reading }) {
  return (
    <tr className="erp-dev-recovery-row" data-priority={drill.priority} {...recordRowAction((trigger) => onOpen(drill.key, trigger))}>
      <td>
        <Tag>{drill.priority}</Tag>
      </td>
      <th scope="row">
        {drill.title}
        {recommended ? <Tag className="erp-dev-accent-tag">当前建议</Tag> : null}
      </th>
      <td>
        <DrillStatusTag drill={drill} stale={stale} reading={reading} />
        <Tag color={drill.riskPresentation.color}>
          {drill.riskPresentation.label}
        </Tag>
      </td>
    </tr>
  )
}

export function RestoreEvidence({ evidence, stale, refreshing }) {
  const { database, attachments, business } = restoreCoverage(evidence)
  const rows = [
    ['数据库恢复', database, '隔离恢复通过', '缺回执'],
    ['附件恢复', attachments, '附件核验通过', '缺回执'],
    ['业务读取', business, '登录、业务与附件读取通过', '待核验'],
  ]
  const pending = stale || refreshing
  return (
    <div className="erp-dev-tool-table-wrap">
      <AppReadTable className="erp-dev-tool-table erp-dev-restore-evidence" aria-label="成套恢复证据">
        <caption>
          {pending ? '当前状态待核对，暂停切回' : business
            ? '三项核验通过，仍需核对业务对账、数据损失和切回授权'
            : '证据不全，暂停切回'}
        </caption>
        <thead><tr><th scope="col">核对项</th><th scope="col">备份编号</th><th scope="col">回执结果</th></tr></thead>
        <tbody>
          {rows.map(([name, verified, result, missing]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{verified ? <code>{evidence.operationId}</code> : '待取证'}</td>
              <td>
                <Tag color={pending ? 'default' : verified ? 'success' : 'warning'}>
                  {stale ? '上次读回 · ' : ''}
                  {refreshing && !stale ? '正在核对' : verified ? result : missing}
                </Tag>
              </td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
}

export function DrillDetail({
  drill,
  refreshing,
  disabled,
  onRefresh,
  stale,
}) {
  return (
    <div className="erp-dev-recovery-row__detail">
      <Space wrap>
        <Tag>{drill.priority}</Tag>
        <DrillStatusTag drill={drill} stale={stale} reading={refreshing} />
        <Tag color={drill.riskPresentation.color}>
          {drill.riskPresentation.label}
        </Tag>
      </Space>
      {drill.key === 'backup-restore-isolated' ? (
        <RestoreEvidence evidence={drill.evidenceState} stale={stale} refreshing={refreshing} />
      ) : null}
      <div className="erp-dev-recovery-row__proof">
        <Space wrap>
          <Text strong>{stale ? '上次读取的证据' : '最近证据'}</Text>
          {drill.evidenceState.at ? (
            <DevTimestamp
              value={drill.evidenceState.at}
              action="核验于"
              missing="时间未证明"
            />
          ) : null}
        </Space>
        <div>{refreshing && !stale ? '核验完成后显示证据。' : drill.evidenceState.note}</div>
        {drill.evidenceState.operationId && (drill.key !== 'backup-restore-isolated' || !restoreCoverage(drill.evidenceState).database) ? (
          <Text type="secondary">回执：{drill.evidenceState.operationId}</Text>
        ) : null}
      </div>
      <div className="erp-dev-recovery-row__detail-grid">
        <div className="erp-dev-recovery-row__purpose">
          <Text strong>目的</Text>
          <div>{drill.objective}</div>
        </div>
        <div>
          <Text strong>建议频率</Text>
          <div>{drill.cadence}</div>
        </div>
        <div>
          <Text strong>变化时触发</Text>
          <div>{drill.trigger}</div>
        </div>
        <div>
          <Text strong>完成证据</Text>
          <ul>
            {drill.evidence.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
      <Text type="secondary">{drill.boundary}</Text>
      <DrillAction
        action={drill.action}
        refreshing={refreshing}
        disabled={disabled}
        onRefresh={onRefresh}
      />
    </div>
  )
}

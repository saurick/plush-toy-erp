import { useState } from 'react'
import { Alert, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppModal from '@/common/components/modal/AppModal'
import DevTimestamp from '../../components/DevTimestamp.jsx'
import { WorkbenchFacts } from '../../components/WorkbenchPattern.jsx'

const { Text } = Typography

export function DryRunSummary({ dryRunState }) {
  const [reportOpen, setReportOpen] = useState(false)
  if (dryRunState.status === 'idle') return null

  if (dryRunState.status === 'loading') return <p role="status">正在读取样本记录</p>
  if (dryRunState.status === 'unavailable') return <p>操作记录读取失败，无法核对样本。</p>

  if (dryRunState.status === 'error') {
    return (
      <Alert
        type="error"
        showIcon
        message="试跑生成失败"
        description={dryRunState.error || '请查看 Vite 终端输出。'}
      />
    )
  }

  const result = dryRunState.result || {}
  const summary = result.summary || {}
  const actionCounts = summary.candidateCountsByAction
  const unresolvedCounts = summary.unresolvedCountsBySeverity
  const importStatus = typeof summary.canExecuteRealImport === 'boolean'
    ? (summary.canExecuteRealImport ? '报告标记可执行' : '不可执行')
    : '未证明'
  const facts = [
    { label: '来源行', value: summary.totalSources ?? '未证明' },
    { label: '候选创建', value: actionCounts?.create ?? '未证明' },
    { label: '阻塞', value: <Text type={summary.blockerCount > 0 ? 'danger' : undefined}>{summary.blockerCount ?? '未证明'}</Text> },
    { label: '正式导入', value: importStatus },
  ]

  return (
    <div className="erp-dev-customer-dry-run-result">
      <Text strong role="status">
        上次样本试跑报告
      </Text>
      <DevTimestamp
        value={result.generatedAt}
        action="生成于"
        missing="试跑生成时间未证明"
      />
      <WorkbenchFacts items={facts} aria-label="试跑结果" />
      <ToolbarButton aria-haspopup="dialog" onClick={() => setReportOpen(true)}>
        查看上次报告
      </ToolbarButton>
      <AppModal
        closable={{ 'aria-label': '关闭' }}
        title="上次样本试跑报告"
        open={reportOpen}
        onCancel={() => setReportOpen(false)}
        footer={null}
        rootClassName="erp-dev-customer-dialog"
      >
        <p>本报告用于核对样本匹配情况。正式导入和配置生效需分别核验。</p>
        <WorkbenchFacts
          layout="rows"
          items={[
            { label: '来源行', value: summary.totalSources ?? '未证明' },
            { label: '标准化行', value: summary.normalizedRows ?? '未证明' },
            { label: '阻塞项', value: summary.blockerCount ?? '未证明' },
            { label: '禁止自动导入', value: summary.forbiddenCount ?? '未证明' },
            {
              label: '未决队列',
              value: unresolvedCounts
                ? `阻塞 ${unresolvedCounts.block ?? '未知'} / 延后 ${unresolvedCounts.defer ?? '未知'} / 复核 ${unresolvedCounts.review ?? '未知'}`
                : '未证明',
            },
          ]}
        />
      </AppModal>
    </div>
  )
}

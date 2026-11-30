import React, { useState } from 'react'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import AppTable from '@/common/components/table/AppTable'
import { buildPurchaseInboundReplaySequence } from '../config/devPurchaseInboundChecks.mjs'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const STOCK = { quantity: 10, transactions: 1 }
const REPLAY_EXAMPLE = {
  firstRequestID: 'demo-first',
  replayStarted: true,
  replayRequestID: 'demo-replay',
  replayCode: 0,
  initial: STOCK,
}
const SCENARIOS = [
  { value: 'complete', label: '完整回执' },
  { value: 'missing', label: '缺少再次读回' },
]
const COLUMNS = [
  { title: '读回时点', dataIndex: 'label' },
  { title: '库存数量', dataIndex: 'readback', render: (item) => item ? `${item.quantity} 件` : '未取得' },
  { title: '流水笔数', dataIndex: 'readback', render: (item) => item ? `${item.transactions} 笔` : '未取得' },
]
export default function ReplaySequenceExample({ title }) {
  const [scenario, setScenario] = useState(SCENARIOS[0].value)
  const evidence = { ...REPLAY_EXAMPLE, after: scenario === 'complete' ? STOCK : null }
  const rows = [
    { label: '首次确认后', readback: evidence.initial },
    { label: '再次确认后', readback: evidence.after },
  ]
  return (
    <WorkbenchSection
      flat
      description="模拟回执"
      actions={<SlidingSegmented aria-label="时序回执示例" hierarchy="secondary" options={SCENARIOS} value={scenario} onChange={setScenario} />}
    >
      <DevVisualizationMermaid chart={buildPurchaseInboundReplaySequence(evidence)} label={title} inspectSequenceMessages />
      <p>时间从上往下，实线表示请求，虚线表示返回。界面符号表示仓库页面，方框表示后端和验证脚本，叠框表示库存账。</p>
      <section className="erp-dev-reading-section">
        <h3>对照库存读回</h3>
        <AppTable size="small" pagination={false} rowKey="label" columns={COLUMNS} dataSource={rows} />
      </section>
    </WorkbenchSection>
  )
}

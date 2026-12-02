import React, { useState } from 'react'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import AppTable from '@/common/components/table/AppTable'
import { buildPurchaseInboundReplaySequence } from '../config/devPurchaseInboundChecks.mjs'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const PURCHASE_INBOUND_REQUEST = [
  'sequenceDiagram',
  'participant Page@{ "type": "boundary" } as 仓库页面',
  'participant API as 采购入库接口',
  'participant Domain as 入库用例',
  'participant Ledger@{ "type": "collections" } as 单据、批次与流水',
  'Page->>API: 确认入库（入库单 ID）',
  'API->>Domain: 核对权限与仓库范围',
  'Domain->>Ledger: 事务内读取并校验来源、状态及合格行',
  'alt 已成功过账',
  'Ledger-->>Domain: 核对并返回已过账事实',
  'else 首次通过校验',
  'Ledger->>Ledger: 确认入库状态并写入批次及流水',
  'Ledger-->>Domain: 提交事务，返回入库结果',
  'end',
  'Domain-->>API: 入库结果',
  'API-->>Page: 返回结果并刷新来源资料',
].join('\n')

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
export default function ReplaySequenceExample({ title, contract = false }) {
  const [scenario, setScenario] = useState(SCENARIOS[0].value)
  const evidence = { ...REPLAY_EXAMPLE, after: scenario === 'complete' ? STOCK : null }
  const rows = [
    { label: '首次确认后', readback: evidence.initial },
    { label: '再次确认后', readback: evidence.after },
  ]
  if (contract) {
    return (
      <WorkbenchSection flat title={title}>
        <DevVisualizationMermaid chart={PURCHASE_INBOUND_REQUEST} label={title} inspectSequenceMessages />
        <p>重复确认按相同入库单核对已有结果，库存事实在受控事务结束后形成。</p>
      </WorkbenchSection>
    )
  }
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

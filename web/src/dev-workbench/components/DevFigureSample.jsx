import { useState } from 'react'
import { Button } from 'antd'
import DocumentTopology from '@/common/components/diagram/DocumentTopology.jsx'
import DeliveryDumbbell from '@/common/components/diagram/DeliveryDumbbell.jsx'
import MaterialShortageChart from '@/common/components/diagram/MaterialShortageChart.jsx'
import PercentageStackBar from '@/common/components/diagram/PercentageStackBar.jsx'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import { documentFigures } from '../config/devDocumentFigureSources.mjs'
import { DevDocsDiagram } from './DevDocsDiagram.jsx'
import { RuleExample } from './DevInteractionExamples.jsx'
import '../styles/dev-legend-examples.css'

const examples = {
  map: 'parallel',
  fulfillment: 'join',
  neighbors: 'reference',
  purchase: 'sequence',
  lineage: 'supply',
  approval: 'branch',
  exception: 'exception-return',
  corrections: 'correction',
}

// 样例只解释量尺，不参与订单、库存或进度计算。
const shortageRows = [
  { key: 'eyes', name: '眼扣', unit: '颗', planned: 2000, issued: 400, remaining: 1600, issuable: 1000, shortage: 600, weights: { issued: 400, available: 1000, shortage: 600 } },
  { key: 'fur', name: '短毛绒', unit: '米', planned: 100, issued: 0, remaining: 100, issuable: 90, shortage: 10, weights: { issued: 0, available: 90, shortage: 10 } },
]

function ShareSample() {
  const [selected, select] = useState('')
  const parts = [
    { key: 'done', label: '已交齐', value: 8, text: '8', percent: 80, tone: 'erp-share-issued' },
    { key: 'pending', label: '待交付', value: 2, text: '2', percent: 20, tone: 'erp-share-pending' },
  ]
  const current = parts.find(({ key }) => key === selected)
  return (
    <section className="erp-figure-sample" aria-label="交付汇总占比示例">
      <strong>交付汇总 · 模拟数据</strong>
      <PercentageStackBar name="白熊" unit="单" total="10" parts={parts} onSelect={select} />
      <span role="status">{current ? `白熊 · ${current.label} ${current.text} / 10 单` : '点选分段查看数量'}</span>
    </section>
  )
}

function BatchSample() {
  const [selected, select] = useState(0)
  const title = '车缝批次 · 3 月 6 日至 12 日'
  const scale = ['6 日', '8 日', '10 日', '12 日']
  const rows = [['A 批', 0, 3, '6 日至 9 日'], ['B 批', 2, 5, '8 日至 11 日'], ['C 批', 4, 6, '10 日至 12 日']]
  const [label, start, end] = rows[selected]
  const result = `历时 ${end - start} 天`
  return (
    <section className="erp-figure-sample" aria-label={title}>
      <strong>{title} · 模拟数据</strong>
      <div className="erp-figure-sample__axis">{scale.map((tick) => <span key={tick}>{tick}</span>)}</div>
      {rows.map(([name, a, b, suffix], index) => (
        <div key={name} className="erp-figure-sample__row">
          <Button size="small" aria-pressed={selected === index} type={selected === index ? 'primary' : 'default'} onClick={() => select(index)}>{name}</Button>
          <div aria-hidden className="erp-figure-sample__track" data-kind="batch">
            <span className="erp-figure-sample__value" style={{ marginInlineStart: `${a / 6 * 100}%`, width: `${(b - a) / 6 * 100}%` }} />
          </div>
          <span>{suffix}</span>
        </div>
      ))}
      <span role="status">{label} · {result}</span>
    </section>
  )
}

function TopologySample() {
  const [selected, select] = useState('')
  const stages = [
    {
      label: '生产与委外',
      nodes: [
        { key: 'first', label: '原批次', number: '车缝 A', status: '不合格', metric: '30 只', tone: 'danger' },
        { key: 'again', label: '返工批次', number: '返工 B', status: '加工中', metric: '30 只 · 关注 36 小时' },
      ],
    },
    { label: '质检与入仓', nodes: [{ key: 'qc', label: '生产质检', number: '检验单 1', status: '不合格', tone: 'danger' }] },
  ]
  const edges = [
    { from_key: 'first', to_key: 'qc', label: '送检' },
    { from_key: 'qc', to_key: 'again', label: '退回返工', is_loop: true },
  ]
  return (
    <section className="erp-figure-sample" aria-label="返工回环示例">
      <strong>返工与复检 · 模拟数据</strong>
      <DocumentTopology stages={stages} edges={edges} selected={selected} onSelect={select} />
      <span role="status">{stages.flatMap((stage) => stage.nodes).find((node) => node.key === selected)?.number || '点选单据'}</span>
    </section>
  )
}

export default function DevFigureSample({ item }) {
  if (item.doc) {
    const figure = documentFigures.get(item.doc.key)
    return figure ? <DevDocsDiagram source={figure.source} inline /> : <p role="status">请核对原文章节与图源。</p>
  }
  if (item.id === 'document-topology') return <TopologySample />
  if (item.id === 'delivery-change') {
    return (
      <div className="erp-figure-sample">
        <strong>模拟数据 · 12 月 10 日 → 12 月 15 日</strong>
        <DeliveryDumbbell original="2026-12-10" current="2026-12-15" />
      </div>
    )
  }
  if (item.id === 'batch') return <BatchSample />
  if (item.id === 'share') return <ShareSample />
  if (item.id === 'shortage') {
    return (
      <div className="erp-figure-sample">
        <strong>物料齐套 · 模拟数据</strong>
        <MaterialShortageChart rows={shortageRows} restricted={false} />
      </div>
    )
  }
  const rule = businessConnectionRules.get(examples[item.id])
  if (!rule) return null
  return (
    <section className="erp-connection-rule-list" aria-label="关联规则示例">
      <strong>读图示例 · 点选节点或连线</strong>
      <dl><RuleExample rule={rule} /></dl>
    </section>
  )
}

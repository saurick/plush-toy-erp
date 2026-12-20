import { Grid, Space } from 'antd'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { WorkbenchFacts, WorkbenchSection, WorkbenchSectionHeading, WorkbenchSurface } from './WorkbenchPattern.jsx'
import WorkbenchObject from './WorkbenchObject.jsx'
import WorkbenchTopology from './WorkbenchTopology.jsx'

const formats = [
  { value: 'graph', label: '核对图' },
  { value: 'table', label: '明细表' },
]

const tones = {
  verified: 'app',
  proven: 'app',
  failed: 'failure',
  unavailable: 'failure',
  missing: 'provider',
  gap: 'provider',
  partial: 'provider',
  history: 'provider',
  pending: 'external',
  loading: 'external',
  running: 'external',
  candidate: 'admin',
  unknown: 'muted',
}

// 连线只表示核对路径，节点的结论均由各自的报告提供。
export default function DevCheckOverview({
  title, label, summary, tools, nodes, edges, columns, initial, facts, children, ...section
}) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const { md } = Grid.useBreakpoint()
  const table = params.get('format') === 'table'
  const requested = params.get('node')
  const selected = params.getAll('node').length === 1 && Object.hasOwn(nodes, requested) ? requested : initial
  const item = nodes[selected]
  const update = (field, value) => {
    const next = new URLSearchParams(params)
    next.set(field, value)
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  const actions = (
    <>
      {item.to && <Link className="erp-dev-reading-link" to={item.to}>{item.link}</Link>}
      {item.related && <Link className="erp-dev-reading-link" to={item.related.to}>{item.related.label}</Link>}
    </>
  )
  const detail = (
    <>
      <h3>{item.label}</h3>
      <p>{item.explanation}</p>
      <WorkbenchFacts layout="rows" aria-label={facts.label} items={facts.items} />
    </>
  )
  const controls = (
    <WorkbenchSectionHeading
      title={title}
      description={summary}
      tools={(
        <Space wrap>
          {tools}
          <Segmented
            aria-label="核对方式"
            options={formats}
            value={table ? 'table' : 'graph'}
            onChange={(value) => update('format', value)}
          />
        </Space>
      )}
    />
  )
  return (
    <WorkbenchSection {...section} flat aria-label={label}>
      {table ? (
        <>
          <WorkbenchSurface kind="operations">{controls}</WorkbenchSurface>
          <WorkbenchSurface flush>{children}</WorkbenchSurface>
        </>
      ) : (
        <WorkbenchObject
          controls={controls}
          footer={<WorkbenchFacts aria-label={facts.label} className="erp-dev-check-summary" items={facts.items} />}
          label={item.label}
          className="erp-workbench-check-graph"
          summary={<span className="erp-infra-detail">{item.explanation}</span>}
          actions={actions}
          detail={detail}
        >
          <WorkbenchTopology
            title={title}
            columns={columns}
            compact={!md}
            selected={selected}
            onSelect={(node) => update('node', node)}
            nodes={Object.fromEntries(Object.entries(nodes).map(([key, node]) => [
              key, { ...node, tone: tones[node.group] || 'muted' },
            ]))}
            edges={edges.map(([from, to, text, tone]) => ({ from, to, label: text, tone }))}
          />
        </WorkbenchObject>
      )}
    </WorkbenchSection>
  )
}

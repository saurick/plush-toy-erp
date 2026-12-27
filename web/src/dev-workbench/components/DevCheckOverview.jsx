import { Grid, Space } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { WorkbenchFacts, WorkbenchSection, WorkbenchSectionHeading, WorkbenchSurface } from './WorkbenchPattern.jsx'
import WorkbenchObject from './WorkbenchObject.jsx'
import { checkTopologies } from '../config/devWorkbenchTopology.mjs'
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
  title, label, summary, tools, nodes, topology, initial, pending, facts, children, footer, ...section
}) {
  const { nodes: order, edges, columns } = checkTopologies[topology]
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const { md } = Grid.useBreakpoint()
  const table = params.get('format') === 'table'
  const requested = params.get('node')
  const selected = params.getAll('node').length === 1 && Object.hasOwn(nodes, requested) ? requested : pending ? null : initial
  const item = nodes[selected]
  const update = (field, value) => {
    const next = new URLSearchParams(params)
    next.set(field, value)
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  const actions = !pending && item?.to && item.link ? (
    <DevReferenceLink buttonType="default" to={item.to}>{item.link}</DevReferenceLink>
  ) : null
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
          <WorkbenchSurface flush>
            {children}
            {footer && <div className="erp-workbench-inset">{footer}</div>}
          </WorkbenchSurface>
        </>
      ) : (
        <WorkbenchObject
          controls={controls}
          footer={(
            <>
              <WorkbenchFacts aria-label={facts.label} className="erp-dev-check-summary" items={facts.items} />
              {footer}
            </>
          )}
          label={pending ? undefined : item.label}
          className="erp-workbench-check-graph"
          summary={!pending && <span className="erp-infra-detail">{item.explanation}</span>}
          actions={actions}
        >
          <WorkbenchTopology
            notation="flowchart"
            connectionLabels={{ main: '核对路径', exception: '未通过或中断' }}
            title={title}
            columns={columns}
            compact={!md}
            selected={selected}
            onSelect={(node) => update('node', node)}
            nodes={Object.fromEntries(order.map((key) => [
              key, { ...nodes[key], tone: tones[nodes[key].group] || 'muted' },
            ]))}
            edges={edges.map(([from, to, text, tone]) => ({ from, to, label: text, tone }))}
          />
        </WorkbenchObject>
      )}
    </WorkbenchSection>
  )
}

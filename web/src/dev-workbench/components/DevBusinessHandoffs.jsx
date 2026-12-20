import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import { businessChainHandoffs, businessChainHandoffPeer } from '../config/devBusinessChainReading.mjs'
import { DEV_FLOW_MODEL_DEFAULT_CHAIN, devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import BusinessChainHandoffMap from './flow-state/BusinessChainHandoffMap.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import './flow-state/businessChainDesigner.css'
import '../styles/dev-business-handoffs.css'

const chains = new Map(catalog.businessChains.map((chain) => [chain.key, chain]))
const label = (key) => chains.get(key).label
const choices = catalog.businessChainOverview.lanes.map(({ label: group, chainKeys }) => ({
  label: group,
  options: chainKeys.map((value) => ({ value, label: label(value) })),
}))
const direction = (edge) => [label(edge.fromChainKey), label(edge.toChainKey)].join(' → ')

export default function DevBusinessHandoffs() {
  const [params, setParams] = useSearchParams()
  const chain = chains.get(params.get('chain')) || chains.get(DEV_FLOW_MODEL_DEFAULT_CHAIN)
  const edges = useMemo(() => businessChainHandoffs(catalog, chain.key), [chain.key])
  const selected = edges.find((edge) => edge.key === params.get('relation'))
  const peer = selected && new URLSearchParams({
    chain: businessChainHandoffPeer(selected, chain.key),
    relation: selected.key,
  })
  const select = (key, relation) => {
    const next = new URLSearchParams(params)
    next.set('chain', key)
    if (relation) next.set('relation', relation)
    else next.delete('relation')
    setParams(next, { preventScrollReset: true })
  }
  const nodeLink = (key, node, title) => (
    <Link className="erp-dev-reading-link" to={devFlowExplorerChainURL(key, node)}>
      {title} · {node ? chains.get(key).nodes.find((item) => item.key === node).label : label(key)}
    </Link>
  )
  return (
    <WorkbenchSection
      className="erp-dev-handoffs"
      title="业务交接图"
      description="按设计核对交接条件"
      tools={(
        <div className="erp-dev-handoffs__actions">
          <AppSelect
            aria-label="选择业务链路"
            allowClear={false /* 不可清空：交接图始终以一条业务链为中心。 */}
            options={choices}
            value={chain.key}
            onChange={(value) => select(value)}
          />
          <Link className="erp-dev-reading-link" to={devFlowExplorerChainURL(chain.key)}>查看链内步骤</Link>
        </div>
      )}
    >
      <div className="erp-chain-design">
        {edges.length > 0 && (
          <DiagramViewer renderer={WorkbenchDiagramCanvas} key={chain.key} title="业务交接图" layout="fluid" directionBreakpoint={608}>
            <div className="erp-dev-handoffs__map">
              <BusinessChainHandoffMap
                id="business-handoffs"
                chainKey={chain.key}
                label={label}
                directionText={direction}
                relations={edges}
                relationKey={selected?.key}
                onRelation={(key) => select(chain.key, key === selected?.key ? null : key)}
              />
            </div>
          </DiagramViewer>
        )}
        {selected ? (
          <div className="erp-chain-design__neighbor-selection">
            <div role="status">
              <strong>{direction(selected)}</strong>
              <p>{selected.label}</p>
            </div>
            <div className="erp-dev-handoffs__actions">
              {nodeLink(selected.fromChainKey, selected.fromNodeKey, '来源')}
              {nodeLink(selected.toChainKey, selected.toNodeKey, '接收')}
              <Link className="erp-dev-reading-link" to={`?${peer}`}>看对方上下游</Link>
            </div>
          </div>
        ) : !edges.length && <p>未登记跨链交接。</p>}
      </div>
    </WorkbenchSection>
  )
}

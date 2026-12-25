import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { DevReferenceLink, DevRouteAction } from './DevReadingNavigation.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import { BUSINESS_CHAIN_GROUPS, DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import { businessChainHandoffs, businessChainHandoffPeer, handoffWireKinds } from '../config/devBusinessChainReading.mjs'
import { PURCHASE_CHAIN_KEY } from '../config/devPurchaseChainContracts.mjs'
import { devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import BusinessChainHandoffMap from './flow-state/BusinessChainHandoffMap.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import './flow-state/businessChainDesigner.css'
import '../styles/dev-business-handoffs.css'

const chains = new Map(catalog.businessChains.map((chain) => [chain.key, chain]))
const label = (key) => chains.get(key).label
const direction = (edge) => [label(edge.fromChainKey), label(edge.toChainKey)].join(' → ')
export default function DevBusinessHandoffs() {
  const [params, setParams] = useSearchParams()
  const chain = chains.get(params.get('chain')) || chains.get(PURCHASE_CHAIN_KEY)
  const edges = useMemo(() => businessChainHandoffs(catalog, chain.key), [chain.key])
  const connections = useMemo(() => ({
    scope: chain.key,
    labels: { main: '业务交接', reference: '横切影响' },
    nodes: [...new Set(edges.flatMap((edge) => [edge.fromChainKey, edge.toChainKey]))]
      .map((key) => ({ key, label: label(key) })),
    edges: edges.map((edge) => ({
      key: edge.key, from: edge.fromChainKey, to: edge.toChainKey, kind: handoffWireKinds[edge.kind], label: edge.label,
    })),
  }), [chain.key, edges])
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
    <DevReferenceLink buttonType="default" to={devFlowExplorerChainURL(key, node)}>
      {title} · {node ? chains.get(key).nodes.find((item) => item.key === node).label : label(key)}
    </DevReferenceLink>
  )
  return (
    <WorkbenchSection
      className="erp-dev-handoffs"
      separate
      title="业务交接图"
      description="按设计核对交接条件"
      tools={(
        <div className="erp-dev-handoffs__actions">
          <BusinessChainDesignPicker kind="chain" groups={BUSINESS_CHAIN_GROUPS} value={chain.key} onChange={(value) => select(value)} />
          <DevReferenceLink buttonType="default" to={devFlowExplorerChainURL(chain.key)}>查看链内步骤</DevReferenceLink>
        </div>
      )}
    >
      <div className="erp-chain-design">
        {edges.length > 0 && (
          <DiagramViewer renderer={WorkbenchDiagramCanvas} notation="dependency" connectionLegend={connections} key={chain.key} title="业务交接图" layout="fluid" directionBreakpoint={608}>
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
              <DevRouteAction to={`?${peer}`}>看对方上下游</DevRouteAction>
            </div>
          </div>
        ) : !edges.length && <p>未登记跨链交接。</p>}
      </div>
    </WorkbenchSection>
  )
}

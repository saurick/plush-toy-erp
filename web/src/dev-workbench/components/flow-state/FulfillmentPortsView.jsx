import React, { useMemo, useRef } from 'react'
import { Button } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { devFlowExplorerChainURL } from '../../config/devRoutes.mjs'
import { buildBusinessChainDesignLibrary, CHAIN_DESIGN_TYPES } from '../../config/devBusinessChainDesign.mjs'
import { businessChainNodeSearchText, filterBusinessChainEntries } from '../../config/devBusinessChainNodeCatalog.mjs'
import { businessChainNeighbors } from '../../config/devBusinessChainDesignView.mjs'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import { WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { BusinessChainNodePorts } from './BusinessChainDesignDetails.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import './businessChainDesigner.css'

function directPorts(library, node) {
  const upstream = businessChainNeighbors(library, node.id, 'upstream')
  const downstream = businessChainNeighbors(library, node.id, 'downstream')
  // A requirement pointing to a business object describes a use of that object.
  const movesReference = (edge) => node.id.startsWith('node:') && edge.dependency
  return {
    inputs: upstream.filter((edge) => !movesReference(edge)),
    outputs: [...downstream, ...upstream.filter(movesReference).map((edge) => ({ ...edge, from: edge.to, to: edge.from }))],
  }
}

function portGraph(library, node, relations) {
  const edges = relations.map((edge) => ({
    from: edge.from,
    to: edge.to,
    label: edge.branchLabel || edge.readingLabel || (edge.dependency ? '引用' : undefined),
    condition: edge.evidence.condition,
    branch: Boolean(edge.dependency || edge.branchLabel || edge.kind === 'exception' || edge.kind === 'correction'),
  }))
  const nodeIDs = new Set([node.id, ...edges.flatMap(({ from, to }) => [from, to])])
  return {
    direction: 'LR',
    nodes: [...nodeIDs].map((id) => {
      const item = library.byId.get(id)
      return { key: id, label: item.label, diagramType: item.type, domain: item.domain, terminal: item.terminal }
    }),
    edges,
  }
}

function PortRelations({ title, edges, peerKey, empty, library, optionsById, onInspect, fromLabel }) {
  return (
    <section aria-label={title}>
      <h4>{edges.length} 个{title}</h4>
      {edges.length ? (
        <ul>
          {edges.map((edge) => {
            const peer = library.byId.get(edge[peerKey])
            return (
              <li key={peer.id}>
                {optionsById.has(peer.id) ? (
                  <Button type="link" onClick={() => onInspect(peer.id)}>{peer.label}</Button>
                ) : (
                  <DevReadingLink to={devFlowExplorerChainURL(peer.chainKey)} fromLabel={fromLabel}>{peer.label}</DevReadingLink>
                )}
                {edge.evidence.condition ? <p>{edge.evidence.condition}</p> : null}
              </li>
            )
          })}
        </ul>
      ) : <p>{empty}</p>}
    </section>
  )
}

function PortDetails({ catalog, library, node, optionsById, onInspect }) {
  const ports = useMemo(() => {
    if (node.splitInto?.length) return null
    const { inputs, outputs } = directPorts(library, node)
    const relations = [...inputs, ...outputs]
    return { inputs, outputs, graph: relations.length ? portGraph(library, node, relations) : null }
  }, [library, node])
  return (
    <WorkbenchSection
      flat
      title={node.label}
      headingLevel={3}
      description={[node.chainLabel, node.variantLabel, CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · ')}
      actions={<DevReadingLink to={devFlowExplorerChainURL(node.chainKey, node.id.startsWith('node:') ? node.source.key : undefined)} fromLabel={node.label}>查看完整链路</DevReadingLink>}
    >
      <BusinessChainNodePorts catalog={catalog} library={library} node={node} onInspect={onInspect} />
      {ports ? (
        <>
          <div className="erp-dev-fulfillment-ports__relations">
            <PortRelations title="输入" edges={ports.inputs} peerKey="from" empty={node.entry ? '本链路的来源' : '当前目录待登记'} library={library} optionsById={optionsById} onInspect={onInspect} fromLabel={node.label} />
            <PortRelations title="输出" edges={ports.outputs} peerKey="to" empty={node.terminal ? '本次办理在此结束' : '当前目录待登记'} library={library} optionsById={optionsById} onInspect={onInspect} fromLabel={node.label} />
          </div>
          {ports.graph ? (
            <BusinessFlowDiagram key={node.id} flow={ports.graph} relationships selectedKey={node.id} onSelect={onInspect} label={`${node.label}直接端口关系图`} legend="实线表示直接衔接，虚线表示引用、分支或纠正。" />
          ) : null}
        </>
      ) : null}
    </WorkbenchSection>
  )
}

export default function FulfillmentPortsView({ catalog, selectedId, onSelect }) {
  const pickerRef = useRef(null)
  const { library, options, optionsById } = useMemo(() => {
    const library = buildBusinessChainDesignLibrary(catalog)
    const nodes = filterBusinessChainEntries(library, { view: 'all' }).flatMap(({ nodes }) => nodes)
    const options = nodes.map((node) => ({
      value: node.id,
      label: `${node.chainLabel} / ${node.label}${node.variantLabel ? ` · ${node.variantLabel}` : ''}`,
      searchText: businessChainNodeSearchText(node),
    }))
    return { library, options, optionsById: new Map(nodes.map((node) => [node.id, node])) }
  }, [catalog])
  const node = optionsById.get(selectedId)
  const inspect = (id) => {
    if (!optionsById.has(id)) return
    onSelect(id)
    pickerRef.current?.focus({ preventScroll: true })
  }
  return (
    <section aria-label="输入输出端口" className="erp-dev-fulfillment-ports">
      <WorkbenchToolbar>
        <AppSelect
          ref={pickerRef}
          label="业务节点"
          placeholder="选择或搜索业务节点"
          className="erp-dev-fulfillment-ports__picker"
          value={node?.id}
          options={options}
          showSearch
          virtual={false}
          listHeight={280}
          filterOption={(search, option) => search.toLocaleLowerCase().trim().split(/\s+/u).every((term) => option.searchText.includes(term))}
          onInputKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.currentTarget.getAttribute('aria-expanded') === 'true') {
              // Native search clearing emits input and reopens a dropdown that just closed.
              event.preventDefault()
            }
          }}
          onChange={onSelect}
        />
      </WorkbenchToolbar>
      {node ? <PortDetails catalog={catalog} library={library} node={node} optionsById={optionsById} onInspect={inspect} /> : (
        selectedId === null ? <Empty variant="compact" description="选择业务节点后查看输入与输出" /> : (
          <WorkbenchNotice tone="warning" title="所选业务节点已失效" description="请搜索并选择目录中的节点。" />
        )
      )}
    </section>
  )
}

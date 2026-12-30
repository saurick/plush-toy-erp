import React, { useMemo } from 'react'
import { operationsForChain } from '../config/devIntegrationOperations.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { message } from '@/common/utils/antdApp'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { BUSINESS_CHAIN_GROUPS } from '../config/devFlowStateCatalog.mjs'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import DevProjectRelationships from './DevProjectRelationships.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import { OperationLink } from './DevIntegrationOperationLinks.jsx'
import DevTaskNav from './DevTaskNav.jsx'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'
import DevIntegrationERD from './DevIntegrationERD.jsx'
import DevIntegrationSequence from './DevIntegrationSequence.jsx'
import DevIntegrationSystemArchitecture from './DevIntegrationSystemArchitecture.jsx'
import { resolveIntegrationLineageNode } from '../config/devIntegrationArchitecture.mjs'
import { INTEGRATION_SYSTEM_VIEWS, resolveIntegrationSystemView } from '../config/devIntegrationSystemViews.mjs'
import {
  buildIntegrationChainDiagram,
  INTEGRATION_PURCHASE_ERD_SOURCE,
  integrationChainPatch,
  PURCHASE_INTEGRATION_CHAIN,
  resolveIntegrationArchitecture,
} from '../config/devIntegrationChainDiagrams.mjs'

const documents = Object.fromEntries(Object.entries(
  import.meta.glob('../../../../server/docs/database/*.md', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
).map(([path, source]) => [path.replace(/^.*server\/docs/u, 'server/docs'), source]))

const architectureTabs = [
  { value: 'system', label: '系统架构' },
  { value: 'chains', label: '业务链路' },
  { value: 'relationships', label: '项目关系' },
]
const graphTabs = [
  { value: 'entities', label: 'ERD 实体关系' },
  { value: 'lineage', label: '数据血缘' },
]

export default function DevIntegrationArchitecture({ params, presentations, onPatch }) {
  const { tab, chain, graph, operation } = resolveIntegrationArchitecture(params)
  const showChains = tab === 'chains'
  const system = tab === 'system' && resolveIntegrationSystemView(params)
  const isPurchase = chain === PURCHASE_INTEGRATION_CHAIN
  const isSequence = graph === 'sequence'
  const operations = operationsForChain(chain)
  const tabs = operations.length ? [...graphTabs, { value: 'sequence', label: '关键操作时序' }] : graphTabs
  const graphKey = operation ? `${chain}/${graph}/${operation.rpc}` : `${chain}/${graph}`
  if (showChains && !presentations.has(graphKey)) presentations.set(graphKey, { current: null })
  const presentation = presentations.get(graphKey)
  const isPurchaseSpecific = isPurchase && graph === 'entities'
  const diagram = useMemo(() => {
    if (!showChains || isPurchaseSpecific || isSequence) return null
    return buildIntegrationChainDiagram(chain, graph, documents)
  }, [chain, graph, showChains, isPurchaseSpecific, isSequence])
  const selectionKey = graph === 'entities' ? 'table' : 'lineage'
  const requestedNode = isPurchase ? resolveIntegrationLineageNode(params.get(selectionKey)) : params.get(selectionKey)
  const entry = !isSequence && params.get('locate') === selectionKey ? requestedNode : ''
  const selectNode = (selected) => onPatch({ [selectionKey]: selected, locate: '' }, true)

  const renderActions = (item, captureReading) => operations.filter((op) =>
    graph === 'entities' ? [...op.read, ...op.write].includes(item.key) : item.key === op.node
  ).map((op) => (
    <OperationLink key={op.rpc} operation={op} fromLabel="业务链路" captureReading={captureReading}>{op.label}时序</OperationLink>
  ))
  const changeChain = (nextChain) => {
    const patch = integrationChainPatch(params, nextChain)
    if (isSequence && patch.architecture !== 'sequence') {
      const target = graphTabs.find(({ value }) => value === patch.architecture)
      message.info(`该链路暂无关键操作时序，已显示${target.label}。`)
    }
    onPatch(patch)
  }
  const patchGraph = (value) => {
    if (value === graph) return
    onPatch({
      architecture: value,
      locate: '',
      chain,
      operation: value === 'sequence' ? operations[0].rpc : '',
      sequenceFrom: value === 'sequence' ? graph : '',
    })
  }
  const changeTab = (value) => {
    if (value === tab) return
    onPatch({ architectureTab: value })
  }

  return (
    <div className="erp-dev-integration__architecture" data-integration-scope={tab} data-integration-chain={showChains ? chain : undefined}>
      <WorkbenchToolbar
        surface
        view={
          <DevTaskNav
            boxed
            ariaLabel="架构与数据"
            idPrefix="dev-integration-architecture"
            items={architectureTabs}
            value={tab}
            onChange={changeTab}
          />
        }
      >
        {showChains ? (
          <>
            <BusinessChainDesignPicker kind="chain" value={chain} groups={BUSINESS_CHAIN_GROUPS} onChange={changeChain} />
            <FixedFilterPicker
              label="链路图形"
              options={tabs}
              value={graph}
              onChange={patchGraph}
            />
            {isSequence && operations.length > 1 ? (
              <FilterChipGroup
                aria-label="关键操作"
                options={operations.map(({ rpc, label }) => ({ value: rpc, label }))}
                value={operation.rpc}
                onChange={(rpc) => onPatch({ operation: rpc })}
              />
            ) : null}
          </>
        ) : system ? (
          <FixedFilterPicker
            label="架构层级"
            options={INTEGRATION_SYSTEM_VIEWS}
            value={system.view}
            onChange={(value) => {
              if (value !== system.view) onPatch({ systemView: value === 'overview' ? '' : value, systemNode: '' })
            }}
          />
        ) : null}
      </WorkbenchToolbar>
      <section id={`dev-integration-architecture-panel-${tab}`} role="tabpanel" aria-labelledby={`dev-integration-architecture-tab-${tab}`}>
        {tab === 'relationships' ? (
          <WorkbenchSurface className="erp-dev-relations-shell">
            <DevProjectRelationships active />
          </WorkbenchSurface>
        ) : showChains ? (
          <div id={`dev-integration-graph-panel-${graph}`}>
            {isSequence ? (
              <DevIntegrationSequence key={graphKey} operation={operation} readingKey={graphKey} presentation={presentation} />
            ) : isPurchaseSpecific ? (
              <DevIntegrationERD
                key={graphKey}
                selectedKey={requestedNode}
                onSelect={selectNode}
                readingKey={graphKey}
                presentation={presentation}
                renderItemActions={renderActions}
                entryItem={entry}
                entryIdentity={entry}
                sourceInfo={INTEGRATION_PURCHASE_ERD_SOURCE}
              />
            ) : (
              <DiagramViewer
                renderer={DevIntegrationDiagram}
                key={graphKey}
                diagram={diagram}
                readingKey={graphKey}
                presentation={presentation}
                renderItemActions={renderActions}
                entryItem={entry}
                entryIdentity={entry}
                selectedKey={requestedNode}
                onSelect={selectNode}
              />
            )}
          </div>
        ) : (
          <DevIntegrationSystemArchitecture view={system.view} node={system.node} presentations={presentations} />
        )}
      </section>
    </div>
  )
}

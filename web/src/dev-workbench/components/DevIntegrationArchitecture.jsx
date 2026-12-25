import React, { useMemo } from 'react'
import { operationDiagram, operationsForChain } from '../config/devIntegrationOperations.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { message } from '@/common/utils/antdApp'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { BUSINESS_CHAIN_GROUPS } from '../config/devFlowStateCatalog.mjs'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import { WorkbenchGroups, WorkbenchSurface } from './WorkbenchPattern.jsx'
import { OperationLink } from './DevIntegrationOperationLinks.jsx'
import DevTaskNav from './DevTaskNav.jsx'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'
import DevIntegrationERD from './DevIntegrationERD.jsx'
import DevIntegrationSystemArchitecture from './DevIntegrationSystemArchitecture.jsx'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { resolveIntegrationLineageNode } from '../config/devIntegrationArchitecture.mjs'
import {
  INTEGRATION_FULL_ARCHITECTURE,
  integrationSystemDiagramKey,
  resolveIntegrationSystemView,
} from '../config/devIntegrationSystemViews.mjs'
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
]
const graphTabs = [
  { value: 'entities', label: 'ERD 实体关系' },
  { value: 'lineage', label: '数据血缘' },
]

export default function DevIntegrationArchitecture({ params, presentations, onPatch, systemReadingReturn }) {
  const { tab, chain, graph, operation } = resolveIntegrationArchitecture(params)
  const showChains = tab === 'chains'
  const isPurchase = chain === PURCHASE_INTEGRATION_CHAIN
  const isSequence = graph === 'sequence'
  const operations = operationsForChain(chain)
  const tabs = operations.length ? [...graphTabs, { value: 'sequence', label: '关键操作时序' }] : graphTabs
  const graphKey = operation ? `${chain}/${graph}/${operation.rpc}` : `${chain}/${graph}`
  if (showChains && !presentations.has(graphKey)) presentations.set(graphKey, { current: null })
  const presentation = presentations.get(graphKey)
  const isPurchaseSpecific = isPurchase && graph === 'entities'
  const diagram = useMemo(() => {
    if (!showChains || isPurchaseSpecific) return null
    return operation ? operationDiagram(operation) : buildIntegrationChainDiagram(chain, graph, documents)
  }, [chain, graph, showChains, isPurchaseSpecific, operation])
  const selectionKey = graph === 'entities' ? 'table' : 'lineage'
  const requestedNode = isPurchase ? resolveIntegrationLineageNode(params.get(selectionKey)) : params.get(selectionKey)
  const entry = !isSequence && params.get('locate') === selectionKey ? requestedNode : ''
  const selectNode = (selected, drillDown) => onPatch({ [selectionKey]: selected, locate: '' }, !drillDown)

  const renderActions = (item, captureReading) => !isSequence && operations.filter((op) =>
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
    if (value === 'system' && systemReadingReturn && !systemReadingReturn.layerJump) {
      systemReadingReturn.restore()
      return
    }
    onPatch({ architectureTab: value === 'system' ? value : '' })
  }
  const captureSystem = () => {
    const { view } = resolveIntegrationSystemView(params)
    return { integrationDiagram: presentations.get(integrationSystemDiagramKey(view))?.current }
  }

  return (
    <div className="erp-dev-integration__architecture" data-integration-scope={tab} data-integration-chain={showChains ? chain : undefined}>
      <WorkbenchSurface kind="operations">
        <WorkbenchGroups className="erp-dev-integration__architecture-tabs">
          <DevTaskNav
            ariaLabel="架构与数据"
            idPrefix="dev-integration-architecture"
            items={architectureTabs}
            value={tab}
            onChange={changeTab}
            compact
          />
          {!showChains ? (
            <div>
              <DevReadingLink
                buttonType="default"
                className="erp-integration-system__full"
                to={INTEGRATION_FULL_ARCHITECTURE}
                directoryDestination={(href) => href === INTEGRATION_FULL_ARCHITECTURE}
                fromLabel="系统架构"
                captureSourceContext={captureSystem}
              >
                完整分区图
              </DevReadingLink>
            </div>
          ) : null}
        </WorkbenchGroups>
        {showChains && (
          <WorkbenchGroups className="erp-dev-integration__chain-bar">
            <BusinessChainDesignPicker kind="chain" value={chain} groups={BUSINESS_CHAIN_GROUPS} onChange={changeChain} />
            <div>
              <DevTaskNav ariaLabel="链路图形" idPrefix="dev-integration-graph" items={tabs} value={graph} onChange={patchGraph} compact wrap />
            </div>
            {isSequence && operations.length > 1 ? (
              <FilterChipGroup
                aria-label="关键操作"
                options={operations.map(({ rpc, label }) => ({ value: rpc, label }))}
                value={operation.rpc}
                onChange={(rpc) => onPatch({ operation: rpc })}
              />
            ) : null}
          </WorkbenchGroups>
        )}
      </WorkbenchSurface>
      <section id={`dev-integration-architecture-panel-${tab}`} role="tabpanel" aria-labelledby={`dev-integration-architecture-tab-${tab}`}>
        {showChains ? (
          <div
            id={`dev-integration-graph-panel-${graph}`}
            role="tabpanel"
            aria-labelledby={`dev-integration-graph-tab-${graph}`}
          >
            {isPurchaseSpecific ? (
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
                selectedKey={isSequence ? undefined : requestedNode}
                onSelect={isSequence ? undefined : selectNode}
              />
            )}
          </div>
        ) : (
          <DevIntegrationSystemArchitecture
            params={params}
            presentations={presentations}
            onPatch={onPatch}
            systemReadingReturn={systemReadingReturn}
          />
        )}
      </section>
    </div>
  )
}

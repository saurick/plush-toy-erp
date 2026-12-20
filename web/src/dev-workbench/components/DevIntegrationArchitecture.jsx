import React, { useLayoutEffect, useMemo, useRef } from 'react'
import { Button } from 'antd'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import FilterSelect from '@/common/components/select/FilterSelect'
import { WorkbenchSurface } from './WorkbenchPattern.jsx'
import DevTaskNav from './DevTaskNav.jsx'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'
import DevIntegrationPurchaseDiagram from './DevIntegrationPurchaseDiagram.jsx'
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
  integrationChainOptions,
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
  const { tab, chain, graph } = resolveIntegrationArchitecture(params)
  const showChains = tab === 'chains'
  const isPurchase = chain === PURCHASE_INTEGRATION_CHAIN
  const isSequence = graph === 'sequence'
  const sequenceOpener = useRef(null)
  const wasSequence = useRef(false)
  const sequenceFrom = params.get('sequenceFrom') === 'lineage' ? 'lineage' : 'entities'
  useLayoutEffect(() => {
    if (!isSequence && wasSequence.current) sequenceOpener.current?.focus({ preventScroll: true })
    wasSequence.current = isSequence
  }, [isSequence])
  const graphKey = `${chain}/${graph}`
  if (showChains && !presentations.has(graphKey)) presentations.set(graphKey, { current: null })
  const presentation = presentations.get(graphKey)
  const isPurchaseSpecific = isPurchase && graph !== 'lineage'
  const diagram = useMemo(() => showChains && !isPurchaseSpecific ? buildIntegrationChainDiagram(chain, graph, documents) : null,
    [chain, graph, showChains, isPurchaseSpecific])
  const selectionKey = graph === 'entities' ? 'table' : 'lineage'
  const selectPurchaseNode = (selected, drillDown) => onPatch({ [selectionKey]: selected }, !drillDown)

  const changeChain = (nextChain) => onPatch({
    chain: nextChain,
    table: '',
    lineage: '',
    ...(params.get('architecture') === 'sequence' ? { architecture: isSequence ? sequenceFrom : graph, sequenceFrom: '' } : {}),
  })
  const patchGraph = (value) => {
    if (value !== graph) onPatch({ architecture: value, chain })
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
        <div className="erp-dev-integration__architecture-tabs">
          <DevTaskNav
            ariaLabel="架构与数据"
            idPrefix="dev-integration-architecture"
            items={architectureTabs}
            value={tab}
            onChange={changeTab}
            compact
          />
          {!showChains ? (
            <DevReadingLink
              className="erp-integration-system__full"
              to={INTEGRATION_FULL_ARCHITECTURE}
              directoryDestination={(href) => href === INTEGRATION_FULL_ARCHITECTURE}
              fromLabel="系统架构"
              captureSourceContext={captureSystem}
            >
              完整分区图
            </DevReadingLink>
          ) : null}
        </div>
        {showChains && (
          <div className="erp-dev-integration__chain-bar">
            <FilterSelect
              aria-label="业务链路"
              label="链路"
              className="erp-dev-integration__chain-select"
              value={chain}
              options={integrationChainOptions}
              onChange={changeChain}
              allowClear={false /* 不可清空：图形始终对应一条正式业务链路。 */}
              showSearch
              optionFilterProp="label"
              virtual={false}
            />
            {!isSequence && (
              <DevTaskNav ariaLabel="链路图形" idPrefix="dev-integration-graph" items={graphTabs} value={graph} onChange={patchGraph} compact />
            )}
            {isPurchase && !isSequence ? (
              <Button ref={sequenceOpener} className="erp-dev-integration__sequence-action" size="small" type="link" onClick={() => onPatch({ architecture: 'sequence', chain, sequenceFrom: graph })}>采购入库请求时序</Button>
            ) : null}
          </div>
        )}
      </WorkbenchSurface>
      <section id={`dev-integration-architecture-panel-${tab}`} role="tabpanel" aria-labelledby={`dev-integration-architecture-tab-${tab}`}>
        {showChains ? (
          <div
            id={isSequence ? undefined : `dev-integration-graph-panel-${graph}`}
            role={isSequence ? undefined : 'tabpanel'}
            aria-labelledby={isSequence ? undefined : `dev-integration-graph-tab-${graph}`}
          >
            {isPurchaseSpecific ? (
              <DevIntegrationPurchaseDiagram
                key={graphKey}
                view={graph}
                selectedKey={params.get(selectionKey)}
                onSelect={selectPurchaseNode}
                readingKey={graphKey}
                presentation={presentation}
                sourceInfo={graph === 'entities' ? INTEGRATION_PURCHASE_ERD_SOURCE : undefined}
              />
            ) : (
              <DiagramViewer
                renderer={DevIntegrationDiagram}
                key={graphKey}
                diagram={diagram}
                readingKey={graphKey}
                presentation={presentation}
                selectedKey={isPurchase ? resolveIntegrationLineageNode(params.get(selectionKey)) : undefined}
                onSelect={isPurchase ? selectPurchaseNode : undefined}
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

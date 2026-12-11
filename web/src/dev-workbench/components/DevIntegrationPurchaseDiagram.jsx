import React, { lazy, Suspense } from 'react'
import { INTEGRATION_LINEAGE, INTEGRATION_SEQUENCE, resolveIntegrationLineageNode } from '../config/devIntegrationArchitecture.mjs'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'

const DevIntegrationERD = lazy(() => import('./DevIntegrationERD.jsx'))

export default function DevIntegrationPurchaseDiagram({ view = 'sequence', selectedKey, onSelect, ...diagramProps }) {
  if (view === 'entities') {
    return (
      <Suspense fallback={<p role="status">正在读取 Ent Schema 关系…</p>}>
        <DevIntegrationERD selectedKey={selectedKey} onSelect={onSelect} {...diagramProps} />
      </Suspense>
    )
  }
  if (view === 'lineage') return <DevIntegrationDiagram diagram={INTEGRATION_LINEAGE} selectedKey={resolveIntegrationLineageNode(selectedKey)} onSelect={onSelect} {...diagramProps} />
  return <DevIntegrationDiagram diagram={INTEGRATION_SEQUENCE} {...diagramProps} />
}

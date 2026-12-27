import React, { useMemo } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { buildIntegrationSystemDiagram } from '../config/devIntegrationSystemViews.mjs'
import { DEV_SYSTEM_ARCHITECTURE_SOURCES } from '../config/devSystemArchitecture.mjs'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'
import { WorkbenchFacts } from './WorkbenchPattern.jsx'

function SystemDetails({ graph, item }) {
  if (item.from && item.to) {
    const from = graph.items.get(item.from)
    const to = graph.items.get(item.to)
    return (
      <WorkbenchFacts
        items={[
          { label: from.label, value: from.detail },
          { label: to.label, value: to.detail },
        ]}
      />
    )
  }
  const relations = graph.relations.filter(({ from, to }) => from === item.key || to === item.key)
  return (
    <>
      {relations.length > 0 && (
        <section aria-label="直接关系">
          <h4>直接关系</h4>
          <ul>
            {relations.map(({ key, name }) => <li key={key}>{name}</li>)}
          </ul>
        </section>
      )}
      <section aria-label="节点依据">
        <h4>节点依据</h4>
        <p>{item.sourceKeys.map((key) => DEV_SYSTEM_ARCHITECTURE_SOURCES[key].label).join('、')}</p>
      </section>
    </>
  )
}

export default function DevIntegrationSystemArchitecture({ view, node, presentations }) {
  const diagram = useMemo(() => buildIntegrationSystemDiagram(view), [view])
  if (!presentations.has(diagram.key)) presentations.set(diagram.key, { current: null })
  return (
    <div
      data-system-view={view}
      id={`dev-integration-system-panel-${view}`}
      role="tabpanel"
      aria-labelledby={`dev-integration-system-tab-${view}`}
    >
      <DiagramViewer
        renderer={DevIntegrationDiagram}
        key={`${diagram.key}/${node}`}
        diagram={diagram}
        presentation={presentations.get(diagram.key)}
        entryItem={node}
        entryIdentity={node}
        renderItemActions={(item, _, graph) => <SystemDetails graph={graph} item={item} />}
      />
    </div>
  )
}

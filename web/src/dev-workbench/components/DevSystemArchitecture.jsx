import React from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import {
  DEV_SYSTEM_ARCHITECTURE_FULL,
  DEV_SYSTEM_ARCHITECTURE_SECTIONS,
} from '../config/devSystemArchitecture.mjs'
import { projectGraphConnections } from '../config/devProjectGraph.mjs'
import DevRelationshipCanvas from './DevRelationshipCanvas.jsx'
import {
  RelationshipInspector,
} from './DevRelationshipReading.jsx'

const sections = DEV_SYSTEM_ARCHITECTURE_SECTIONS.map((section) => ({
  ...section,
  directed: true,
}))
const nodeSection = new Map(
  sections.flatMap(({ id, nodes }) => nodes.map((node) => [node.id, id]))
)
export default function DevSystemArchitecture({
  selectedId,
  reading,
  onSelect,
  inspectorProps,
  visible,
  getCanvasPresentation,
  onHiddenFullscreen,
}) {
  return (
    <div className="erp-dev-relations__architecture-map">
      {sections.map((section) => (
        <div
          key={section.id}
          className="erp-dev-relations__architecture-section"
          data-architecture-section={section.id}
        >
          <section className="erp-dev-relations__card" aria-label={section.name}>
            <DiagramViewer
              renderer={DevRelationshipCanvas}
              notation={section.notation}
              graph={section}
              selectedId={selectedId}
              onSelect={onSelect}
              highlightReturns
              inSection
              visible={visible}
              presentation={getCanvasPresentation(`architecture:${section.id}`)}
              onHiddenFullscreen={onHiddenFullscreen}
              connectionScope={`architecture:${section.id}`}
              connectionLegend={projectGraphConnections(section, reading)}
            />
            {section.id === nodeSection.get(selectedId) ? (
              <RelationshipInspector
                {...inspectorProps}
                graph={DEV_SYSTEM_ARCHITECTURE_FULL}
                presentation="section"
              />
            ) : null}
            {section.connection ? (
              <p className="erp-dev-relations__architecture-connection">
                ↓ {section.connection}
              </p>
            ) : null}
          </section>
        </div>
      ))}
    </div>
  )
}

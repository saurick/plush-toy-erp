import React from 'react'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import {
  DEV_SYSTEM_ARCHITECTURE_FULL,
  DEV_SYSTEM_ARCHITECTURE_SECTIONS,
} from '../config/devSystemArchitecture.mjs'
import DevRelationshipCanvas from './DevRelationshipCanvas.jsx'
import {
  RelationshipCard,
  RelationshipInspector,
  RelationshipLegend,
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
  onBack,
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
          <RelationshipCard
            title={section.name}
            graph={section}
            headingProps={{ tabIndex: -1 }}
          >
            <DevRelationshipCanvas
              graph={section}
              selectedId={selectedId}
              onSelect={onSelect}
              highlightReturns
              inSection
              visible={visible}
              presentation={getCanvasPresentation(`architecture:${section.id}`)}
              onHiddenFullscreen={onHiddenFullscreen}
              inlineLegend={
                <RelationshipLegend
                  graph={section}
                  reading={reading}
                  highlightReturns
                />
              }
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
          </RelationshipCard>
        </div>
      ))}
      <div>
        <Button
          size="small"
          icon={<ArrowLeftOutlined aria-hidden="true" />}
          onClick={onBack}
        >
          返回总览
        </Button>
      </div>
    </div>
  )
}

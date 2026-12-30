import React from 'react'
import source from '../../../../../docs/architecture/各类流程建模边界评审.md?raw'
import { readModelingGuide } from '../../config/devModeling.mjs'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchReading, WorkbenchSection, WorkbenchSurface } from '../WorkbenchPattern.jsx'
import { DevDocumentReferenceLink, DevReferenceLink } from '../DevReadingNavigation.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DEV_VISUALIZATION_ROUTE } from '../../config/devRoutes.mjs'
import { TaskRouteGuide } from './BusinessChainLegend.jsx'
import BpmnLegend from './BpmnLegend.jsx'
import '../../styles/dev-modeling.css'

const topics = readModelingGuide(source)

export default function ModelingGuide({ topic, onSelect }) {
  const current = topics.find(({ value }) => value === (topic ?? 'dmn'))
  if (!current) {
    return (
      <WorkbenchSurface>
        <WorkbenchNotice
          tone="error"
          title={topics.length ? '找不到所选建模规范' : '建模分工表不完整，请核对流程建模边界评审。'}
          action={topics.length ? <ToolbarButton onClick={() => onSelect(null)}>重新选择</ToolbarButton> : null}
        />
      </WorkbenchSurface>
    )
  }
  return (
    <WorkbenchSurface>
      <WorkbenchReading label="建模规范" items={topics} value={current.value} onChange={onSelect} detailLabel={current.label}>
        <WorkbenchSection flat title={current.label} description={current.question}>
          <WorkbenchFacts
            layout="rows"
            items={[
              { label: '适用场景', value: current.use },
              { label: '核对依据', value: current.basis },
              { label: '核对边界', value: current.limit },
            ]}
          />
          <div className="erp-model-actions">
            <DevReferenceLink to={current.destination} buttonType="primary">{current.action}</DevReferenceLink>
            <DevDocumentReferenceLink path="docs/architecture/各类流程建模边界评审.md" headingId="modeling-responsibilities">建模分工</DevDocumentReferenceLink>
            {current.value === 'dmn' && <DevDocumentReferenceLink path="docs/design/可视化表达规范.md" headingId="decision-notation">决策表读法</DevDocumentReferenceLink>}
          </div>
          {current.value === 'bpmn' && (
            <>
              <TaskRouteGuide />
              <DevReferenceLink to={`${DEV_VISUALIZATION_ROUTE}?view=semantics&legend=symbols`}>图例与交互 · 链路标记</DevReferenceLink>
              <BpmnLegend />
            </>
          )}
        </WorkbenchSection>
      </WorkbenchReading>
    </WorkbenchSurface>
  )
}

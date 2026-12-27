import React, { lazy, Suspense } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { FLOW_LABELS } from '@/common/components/diagram/diagramConnections.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import ModelingGuide from '../components/flow-state/ModelingGuide.jsx'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { WorkbenchNotice, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import DevVisualizationDirectory from '../components/DevVisualizationDirectory.jsx'
import { legendTopics, readVisualizationEntries, readVisualizationWireTypes } from '../config/devVisualization.mjs'
import { resolveVisualizationDocumentView } from '../config/devWorkspaceDocumentViews.mjs'
import '../styles/dev-visualization.css'

const DevDocumentFigure = lazy(() => import('../components/DevDocumentFigure.jsx'))
const entries = readVisualizationEntries(source)
const wireTypes = readVisualizationWireTypes(source)
const tasks = [...new Set(entries.map(({ task }) => task))]

const DevLegendExamples = lazy(() => import('../components/DevLegendExamples.jsx'))

function NotationGuide({ value, onChange }) {
  const topic = legendTopics.find((item) => item.value === value) ?? legendTopics[0]
  const flowLabel = FLOW_LABELS[topic.value]
  return (
    <>
      <WorkbenchToolbar
        surface
        view={
          <Segmented className="erp-legend-topics" aria-label="图例用途" options={legendTopics} value={topic.value} onChange={onChange} />
        }
      >
        {flowLabel && <span className="erp-notation-hint"><strong>{flowLabel}</strong> · {topic.hint}</span>}
      </WorkbenchToolbar>
      <Suspense fallback={<p role="status">正在打开图例</p>}>
        <DevLegendExamples key={topic.value} topic={topic} wires={wireTypes} />
      </Suspense>
    </>
  )
}

export default function DevVisualizationPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const figure = params.get('figure')
  const { value: view } = resolveVisualizationDocumentView(params.get('view'))

  if (figure) {
    return (
      <Suspense fallback={<p role="status">正在打开专题图</p>}>
        <DiagramViewer renderer={DevDocumentFigure} diagramKind="illustration" key={figure} figureKey={figure} />
      </Suspense>
    )
  }

  const updateFilters = (changes) => {
    // A new filter can arrive before React has rendered the preceding URL change.
    const next = new URLSearchParams(window.location.search)
    const previous = next.toString()
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (next.toString() !== previous) {
      navigate({ search: next.toString() }, {
        replace: true,
        state: { ...location.state, flowRestoreFrame: null },
        preventScrollReset: true,
      })
    }
  }

  return (
    <main className="erp-dev-visualization" data-view={view}>
      {view === 'modeling' ? <ModelingGuide topic={params.get('topic')} onSelect={(topic) => updateFilters({ topic })} /> : view === 'semantics' ? (
        <NotationGuide value={params.get('legend')} onChange={(value) => updateFilters({ legend: value === 'bpmn' ? null : value })} />
      ) : (
        <>
          {location.state?.documentFigureUnavailable && (
            <WorkbenchNotice tone="warning" title="原专题图已不可用" description="已返回图形目录，可以继续查找。" />
          )}
          <DevVisualizationDirectory
            entries={entries}
            tasks={tasks}
            query={params.get('q') ?? ''}
            task={params.get('task')}
            onChange={updateFilters}
          />
        </>
      )}
    </main>
  )
}

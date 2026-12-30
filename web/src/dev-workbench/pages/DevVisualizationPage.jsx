import React, { lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import inventory from 'virtual:plush-figure-usage'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { FLOW_LABELS } from '@/common/components/diagram/diagramConnections.mjs'
import ModelingGuide from '../components/flow-state/ModelingGuide.jsx'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { WorkbenchSurface } from '../components/WorkbenchPattern.jsx'
import { buildFigureUsage } from '../config/devFigureUsage.mjs'
import DevFigureLibrary from '../components/DevFigureLibrary.jsx'
import DevVisualizationDirectory from '../components/DevVisualizationDirectory.jsx'
import { legendTopics, readVisualizationEntries, readVisualizationWireTypes } from '../config/devVisualization.mjs'
import { resolveVisualizationDocumentView } from '../config/devWorkspaceDocumentViews.mjs'
import '../styles/dev-visualization.css'

const DevDocumentFigure = lazy(() => import('../components/DevDocumentFigure.jsx'))
const entries = readVisualizationEntries(source)
const rows = buildFigureUsage(entries, inventory)
const wireTypes = readVisualizationWireTypes(source)
const tasks = [...new Set(entries.map(({ task }) => task))]

const DevLegendExamples = lazy(() => import('../components/DevLegendExamples.jsx'))

function NotationGuide({ value, onChange }) {
  const topic = legendTopics.find((item) => item.value === value) ?? legendTopics[0]
  const toolbarHost = useOutletContext()
  const flowLabel = FLOW_LABELS[topic.value]
  return (
    <>
      {toolbarHost && createPortal(
        <Segmented className="erp-legend-topics" aria-label="图例用途" options={legendTopics} value={topic.value} onChange={onChange} />,
        toolbarHost
      )}
      <WorkbenchSurface flush>
        {flowLabel && <div className="erp-notation-hint"><strong>{topic.kind} · {flowLabel}</strong> · {topic.hint}</div>}
        <Suspense fallback={<p role="status">正在打开图例</p>}>
          <DevLegendExamples key={topic.value} topic={topic} wires={wireTypes} />
        </Suspense>
      </WorkbenchSurface>
    </>
  )
}

export default function DevVisualizationPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const figure = params.get('figure')
  const { value: view } = resolveVisualizationDocumentView(params.get('view'))
  // 建模规范也使用 topic，切换页签时只消费链路标记的专题直达参数。
  const symbolsTopic = params.get('topic') === 'symbols'

  if (figure) {
    return (
      <Suspense fallback={<WorkbenchSurface role="status">正在打开专题图</WorkbenchSurface>}>
        <DevDocumentFigure key={figure} figureKey={figure} />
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
      {view === 'modeling' ? <ModelingGuide topic={symbolsTopic ? null : params.get('topic')} onSelect={(topic) => updateFilters({ topic })} /> : view === 'semantics' ? (
        <NotationGuide
          value={params.get('legend') ?? (symbolsTopic ? 'symbols' : null)}
          onChange={(value) => updateFilters({ ...(symbolsTopic && { topic: null }), legend: value === 'bpmn' ? null : value })}
        />
      ) : entries.length && params.get('layout') !== 'table' ? (
        <DevFigureLibrary rows={rows} query={params.get('q') ?? ''} task={params.get('task')} onChange={updateFilters} />
      ) : (
        <DevVisualizationDirectory
          entries={entries}
          tasks={tasks}
          query={params.get('q') ?? ''}
          task={params.get('task')}
          onChange={updateFilters}
        />
      )}
    </main>
  )
}

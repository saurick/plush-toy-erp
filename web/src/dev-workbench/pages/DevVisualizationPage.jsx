import React, { lazy, Suspense } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ConnectionSample } from '@/common/components/diagram/DiagramConnections.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DevInteractionExamples from '../components/DevInteractionExamples.jsx'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { WorkbenchNotice } from '../components/WorkbenchPattern.jsx'
import DevVisualizationDirectory from '../components/DevVisualizationDirectory.jsx'
import { BusinessConnectionRuleList } from '../components/flow-state/BusinessConnectionRules.jsx'
import { readVisualizationEntries, readVisualizationWireTypes } from '../config/devVisualization.mjs'
import { resolveVisualizationDocumentView } from '../config/devWorkspaceDocumentViews.mjs'
import '../styles/dev-visualization.css'

const DevDocumentFigure = lazy(() => import('../components/DevDocumentFigure.jsx'))
const entries = readVisualizationEntries(source)
const wireTypes = readVisualizationWireTypes(source)
const tasks = [...new Set(entries.map(({ task }) => task))]

function WireLegend() {
  return (
    <section className="erp-wire-legend" aria-label="基础线型">
      <header>
        <strong>基础线型{wireTypes.length > 0 && ` · ${wireTypes.length} 种`}</strong>
        <span>先看单条线的含义，再看下方的连接组合。</span>
      </header>
      {wireTypes.length ? (
        <dl>
          {wireTypes.map(({ kind, label, appearance, meaning }) => (
            <div key={kind}>
              <dt>
                <span role="img" aria-label={appearance} data-wire={kind}><ConnectionSample kind={kind} /></span>
                {label}
              </dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      ) : <p role="status">基础线型暂不可读，请核对《可视化表达规范》中的基础线型表。</p>}
    </section>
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
        <DiagramViewer renderer={DevDocumentFigure} key={figure} figureKey={figure} />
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
      navigate({ search: next.toString() }, { replace: true, state: location.state, preventScrollReset: true })
    }
  }

  return (
    <main className="erp-dev-visualization">
      {view === 'semantics' ? (
        <>
          <WireLegend />
          <BusinessConnectionRuleList gallery />
        </>
      ) : view === 'interactions' ? (
        <DevInteractionExamples />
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

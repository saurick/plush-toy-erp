import React, { lazy, Suspense } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { ConnectionSample } from '@/common/components/diagram/DiagramConnections.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { BusinessChainLegendReference } from '../components/flow-state/BusinessChainLegend.jsx'
import ModelingGuide from '../components/flow-state/ModelingGuide.jsx'
import BpmnLegend from '../components/flow-state/BpmnLegend.jsx'
import DevInteractionExamples from '../components/DevInteractionExamples.jsx'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { WorkbenchNotice, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import DevVisualizationDirectory from '../components/DevVisualizationDirectory.jsx'
import { readVisualizationEntries, readVisualizationWireTypes } from '../config/devVisualization.mjs'
import { resolveVisualizationDocumentView } from '../config/devWorkspaceDocumentViews.mjs'
import '../styles/dev-visualization.css'

const DevDocumentFigure = lazy(() => import('../components/DevDocumentFigure.jsx'))
const entries = readVisualizationEntries(source)
const wireTypes = readVisualizationWireTypes(source)
const tasks = [...new Set(entries.map(({ task }) => task))]

const topics = [
  { value: 'bpmn', label: 'BPMN 流程', hint: '看办理顺序和分支。顺序流用实线，颜色辅助区分结果。' },
  { value: 'lineage', label: '血缘与关联', hint: '看数据供给、来源引用与过账后纠正。' },
  { value: 'symbols', label: '链路标记', hint: '看业务领域和节点类型，对照标准符号与项目标记。' },
]

function NotationGuide({ value, onChange }) {
  const topic = topics.find((item) => item.value === value) ?? topics[0]
  const process = topic.value === 'bpmn'
  return (
    <>
      <WorkbenchToolbar
        surface
        view={<Segmented aria-label="图例用途" options={topics} value={topic.value} onChange={onChange} />}
      >
        <span className="erp-notation-hint">{topic.hint}</span>
      </WorkbenchToolbar>
      <div className="erp-notation-guide" data-topic={topic.value}>
        {topic.value === 'symbols' ? <BusinessChainLegendReference /> : (
          <>
            {process ? <BpmnLegend /> : <WireLegend />}
            <DevInteractionExamples key={topic.value} process={process} />
          </>
        )}
      </div>
    </>
  )
}

function WireLegend() {
  return (
    <section className="erp-wire-legend" aria-label="基础线型">
      <header>
        <strong>基础线型{wireTypes.length > 0 && ` · ${wireTypes.length} 种`}</strong>
        <span>沿箭头核对数据来源与去向。</span>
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

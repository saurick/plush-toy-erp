import React, { lazy, Suspense } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Markdown } from '@/common/components/markdown'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { renderDevDocsFence } from '../components/DevDocsDiagram.jsx'
import { DevDocumentReferenceLink } from '../components/DevReadingNavigation.jsx'
import { WorkbenchNotice, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import DevVisualizationDirectory from '../components/DevVisualizationDirectory.jsx'
import { readVisualizationEntries, readVisualizationGuideSection } from '../config/devVisualization.mjs'
import { VISUALIZATION_CHOICES_VIEW, VISUALIZATION_DOCUMENT, VISUALIZATION_DOCUMENT_VIEWS, resolveVisualizationDocumentView } from '../config/devWorkspaceDocumentViews.mjs'
import { buildDevDocsLocation, resolveDevDocsMarkdownHref } from './devDocsNavigation.mjs'
import '../styles/dev-visualization.css'

const DevDocumentFigure = lazy(() => import('../components/DevDocumentFigure.jsx'))
const DevVisualizationChoices = lazy(() => import('../components/DevVisualizationChoices.jsx'))
const entries = readVisualizationEntries(source)
const tasks = [...new Set(entries.map(({ task }) => task))]
const examples = entries.filter(({ presentation }) => presentation)
const guideSections = Object.fromEntries(VISUALIZATION_DOCUMENT_VIEWS.filter(({ anchor }) => anchor)
  .map(({ anchor }) => [anchor, readVisualizationGuideSection(source, anchor)]))

function resolveGuideLink(href) {
  const target = resolveDevDocsMarkdownHref(href, VISUALIZATION_DOCUMENT)
  if (!target || href.startsWith('#')) return href
  const { pathname, search, hash } = buildDevDocsLocation(target)
  return `${pathname}${search}${hash}`
}

export default function DevVisualizationPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const figure = params.get('figure')
  const view = params.get('view')
  const { anchor: guideAnchor } = resolveVisualizationDocumentView(view)

  if (figure) {
    return (
      <Suspense fallback={<p role="status">正在打开专题图</p>}>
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
      navigate({ search: next.toString() }, { replace: true, state: location.state, preventScrollReset: true })
    }
  }

  return (
    <main className="erp-dev-visualization">
      {view === VISUALIZATION_CHOICES_VIEW ? (
        <Suspense fallback={<p role="status">正在打开选图指南</p>}>
          <DevVisualizationChoices examples={examples} />
        </Suspense>
      ) : guideAnchor ? (
        <>
          <WorkbenchToolbar
            className="erp-dev-visualization__toolbar"
            tools={(
              <DevDocumentReferenceLink
                className="erp-dev-visualization__tool-link"
                path={VISUALIZATION_DOCUMENT}
                headingId={guideAnchor}
                fromLabel="可视化规范"
              >
                规则源文档
              </DevDocumentReferenceLink>
            )}
          />
          <article className="erp-dev-docs-markdown erp-dev-visualization__guide">
            {guideSections[guideAnchor] ? (
              <Markdown source={guideSections[guideAnchor]} resolveLinkHref={resolveGuideLink} renderFence={renderDevDocsFence} />
            ) : <WorkbenchNotice tone="error" title="章节暂不可用" description="可从规则源文档查看完整规范。" />}
          </article>
        </>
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

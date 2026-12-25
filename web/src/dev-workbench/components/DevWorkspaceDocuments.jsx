import React, { Suspense, useLayoutEffect, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Loading } from '@/common/components/loading'
import DevPageHeader from './DevPageHeader.jsx'
import DevPageNav, { useDevWorkspaceNavigation } from './DevPageNav.jsx'
import DevWorkspaceDocumentNav from './DevWorkspaceDocumentNav.jsx'
import { DEV_DOCS_HOME_PATH } from '../config/devDocs.mjs'
import {
  DEV_DOCS_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_PROJECT_SKILLS_ROUTE,
  DEV_VISUALIZATION_ROUTE,
} from '../config/devRoutes.mjs'
import {
  AGENT_ROLES_LOCATION,
  resolveEngineeringDocumentView,
  resolveVisualizationDocumentView,
} from '../config/devWorkspaceDocumentViews.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'

const DOCUMENT_ROUTES = new Set([
  DEV_DOCS_ROUTE,
  DEV_PROJECT_SKILLS_ROUTE,
  DEV_VISUALIZATION_ROUTE,
])

const PROJECT_DOCUMENT_HOME = buildDevDocsLocation({ path: DEV_DOCS_HOME_PATH })

export default function DevWorkspaceDocuments() {
  const { location, routedPathname, currentPathname, currentTool, routePending, reading } = useDevWorkspaceNavigation()
  const { pathname, search, hash } = location
  const params = new URLSearchParams(search)
  const documentPath = params.get('path')
  const reader = routedPathname === DEV_DOCS_ROUTE
  const engineering = routedPathname === DEV_PROJECT_SKILLS_ROUTE
  const lastProjectDocument = useRef(PROJECT_DOCUMENT_HOME)
  const [viewTools, setViewTools] = useState(null)

  useLayoutEffect(() => {
    if (reader && documentPath) {
      lastProjectDocument.current = { pathname, search, hash }
    }
  }, [documentPath, hash, pathname, reader, search])

  if (reading && reader) return <Outlet />
  const projectLocation = reader ? location : lastProjectDocument.current
  const getViewLocation = (view) => view.sourceKey === 'docs' ? projectLocation : undefined
  const documentWorkspace = currentTool?.tool.key === 'docs'
  const title = documentWorkspace ? currentTool.tool.label : DEV_PAGE_TITLE_BY_ROUTE[DEV_VISUALIZATION_ROUTE]
  const inlineRouteTransition = DOCUMENT_ROUTES.has(currentPathname)
  const loading = <Loading title="正在打开文档与规范" description={null} />
  const secondaryView = engineering
    ? resolveEngineeringDocumentView(params)
    : resolveVisualizationDocumentView(params.get('view')).value
  const contentKey = reader ? 'project-document' : 'reference'

  return (
    <div className={`erp-dev-document-workspace erp-dev-workspace-page erp-dev-tool-page${reader ? ' erp-dev-docs-page' : ''}`}>
      <DevPageNav inlineRouteTransition={inlineRouteTransition} />
      <DevPageHeader
        className="erp-dev-document-workspace__header"
        title={<h1>{title}</h1>}
        workspaceViewLocation={getViewLocation}
      />
      <div className="erp-dev-document-workspace__view" aria-busy={routePending || undefined}>
        {reader ? null : (
          <DevWorkspaceDocumentNav
            engineering={engineering}
            value={secondaryView}
            toolsRef={secondaryView === AGENT_ROLES_LOCATION || (!engineering && secondaryView === 'directory' && !params.has('figure')) ? setViewTools : undefined}
          />
        )}
        <Suspense fallback={loading}>
          {routePending && inlineRouteTransition ? loading : <Outlet key={contentKey} context={viewTools} />}
        </Suspense>
      </div>
    </div>
  )
}

import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { VISUALIZATION_DOCUMENT_VIEWS } from '../config/devWorkspaceDocumentViews.mjs'
import { returnToDevReadingSource } from './DevReadingNavigation.jsx'

const PROJECT_DOCUMENT_VIEWS = [
  { value: 'read', label: '文档阅读' },
  { value: 'map', label: '目录图' },
]

function DocumentViewTabs({ ariaLabel, views, value, onChange, onReselect, prefix, toolsRef, children }) {
  return (
    <WorkbenchSurface kind="operations" className="erp-dev-document-workspace__subnav">
      <WorkbenchToolbar
        className={prefix ? 'erp-dev-visualization__view-bar' : ''}
        tools={toolsRef ? <div ref={toolsRef} className="erp-dev-visualization__tools" /> : null}
        view={(
          <>
            {prefix ? <span>{prefix}</span> : null}
            <SlidingTabList
              boxed
              aria-label={ariaLabel}
              options={views}
              value={value}
              onChange={onChange}
              onReselect={onReselect}
            />
          </>
        )}
      >
        {children}
      </WorkbenchToolbar>
    </WorkbenchSurface>
  )
}

export function DevProjectDocumentNav({ hidden, mapOpen, onMapChange, children }) {
  if (hidden) return null
  return (
    <DocumentViewTabs
      ariaLabel="项目文档内容"
      views={PROJECT_DOCUMENT_VIEWS}
      value={mapOpen ? 'map' : 'read'}
      onChange={(value) => onMapChange(value === 'map')}
    >
      {children}
    </DocumentViewTabs>
  )
}

export default function DevWorkspaceDocumentNav({ value, toolsRef }) {
  const navigate = useNavigate()
  const location = useLocation()
  const currentParams = new URLSearchParams(location.search)
  const readingFigure = currentParams.has('figure')
  const select = (key) => {
    const params = new URLSearchParams(currentParams)
    if (key === 'directory') {
      const frames = location.state?.flowReturnFrames || []
      const directoryIndex = frames.findLastIndex((frame) => {
        if (frame.pathname !== location.pathname) return false
        const search = new URLSearchParams(frame.search)
        return !search.has('figure') && !search.has('view')
      })
      if (directoryIndex >= 0) {
        returnToDevReadingSource(navigate, { ...location.state, flowReturnFrames: frames.slice(0, directoryIndex + 1) })
        return
      }
      params.delete('view')
    } else {
      params.set('view', key)
    }
    if (readingFigure) params.delete('figure')
    navigate({ pathname: location.pathname, search: params.toString() }, { state: location.state })
  }
  return (
    <DocumentViewTabs
      ariaLabel="可视化内容"
      views={VISUALIZATION_DOCUMENT_VIEWS}
      toolsRef={toolsRef}
      value={value}
      onChange={select}
      onReselect={readingFigure ? select : undefined}
      prefix="可视化"
    />
  )
}

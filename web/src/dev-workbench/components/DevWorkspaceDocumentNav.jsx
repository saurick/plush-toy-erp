import React, { useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { ENGINEERING_DOCUMENT_VIEWS, VISUALIZATION_DOCUMENT_VIEWS } from '../config/devWorkspaceDocumentViews.mjs'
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
        view={(
          <>
            {prefix ? <span>{prefix}</span> : null}
            <SlidingTabList
              boxed={Boolean(prefix)}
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
        {!prefix && toolsRef ? <div ref={toolsRef} className="erp-dev-skills-roles__tools" /> : null}
      </WorkbenchToolbar>
      {prefix && toolsRef ? <div ref={toolsRef} /> : null}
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

export default function DevWorkspaceDocumentNav({ engineering = false, value, toolsRef }) {
  const navigate = useNavigate()
  const location = useLocation()
  const currentParams = new URLSearchParams(location.search)
  const readingPositions = useRef(new Map())
  const readingFigure = !engineering && currentParams.has('figure')
  const views = engineering ? ENGINEERING_DOCUMENT_VIEWS : VISUALIZATION_DOCUMENT_VIEWS
  const select = (key) => {
    if (engineering) {
      readingPositions.current.set(value, location.pathname + location.search + location.hash)
      navigate(readingPositions.current.get(key) || key)
      return
    }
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
      ariaLabel={engineering ? '工程规范内容' : '可视化内容'}
      views={views}
      toolsRef={toolsRef}
      value={value}
      onChange={select}
      onReselect={readingFigure ? select : undefined}
      prefix={engineering ? undefined : '可视化'}
    />
  )
}

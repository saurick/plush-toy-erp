import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { ENGINEERING_DOCUMENT_VIEWS, VISUALIZATION_CHOICES_VIEW, VISUALIZATION_DOCUMENT_VIEWS } from '../config/devWorkspaceDocumentViews.mjs'
import { returnToDevReadingSource } from './DevReadingNavigation.jsx'

const PROJECT_DOCUMENT_VIEWS = [
  { value: 'read', label: '文档阅读' },
  { value: 'map', label: '目录图' },
]

function DocumentViewTabs({ ariaLabel, views, value, onChange, onReselect, prefix }) {
  return (
    <div className={`erp-dev-document-workspace__subnav${prefix ? ' erp-dev-visualization__view-bar' : ''}`}>
      {prefix ? <span>{prefix}</span> : null}
      <SlidingTabList
        boxed={Boolean(prefix)}
        aria-label={ariaLabel}
        options={views}
        value={value}
        onChange={onChange}
        onReselect={onReselect}
      />
    </div>
  )
}

export function DevProjectDocumentNav({ mapOpen, onMapChange }) {
  return (
    <DocumentViewTabs
      ariaLabel="项目文档内容"
      views={PROJECT_DOCUMENT_VIEWS}
      value={mapOpen ? 'map' : 'read'}
      onChange={(value) => onMapChange(value === 'map')}
    />
  )
}

export default function DevWorkspaceDocumentNav({ engineering = false, value }) {
  const navigate = useNavigate()
  const location = useLocation()
  const currentParams = new URLSearchParams(location.search)
  const readingFigure = !engineering && currentParams.has('figure')
  const readingChoice = !engineering && currentParams.get('view') === VISUALIZATION_CHOICES_VIEW
  const views = engineering ? ENGINEERING_DOCUMENT_VIEWS : VISUALIZATION_DOCUMENT_VIEWS
  const select = (key) => {
    const target = views.find((item) => item.value === key)
    if (!target) return
    if (!engineering || (value !== 'skills' && key !== 'skills')) {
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
    } else {
      navigate(target.to)
    }
  }
  return (
    <DocumentViewTabs
      ariaLabel={engineering ? '工程规范内容' : '可视化内容'}
      views={views}
      value={value}
      onChange={select}
      onReselect={readingFigure || readingChoice ? select : undefined}
      prefix={engineering ? undefined : '可视化'}
    />
  )
}

import React, { Suspense, useEffect, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import { Button, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Loading } from '@/common/components/loading'
import { lazyWithDynamicImportRetry } from '@/common/utils/lazyImportRetry.mjs'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import { ERP_DESIGN_PREVIEW_ENTRIES, erpDesignPreviewLocation, erpDesignPreviewParams } from '../config/devERPDesignPreview.mjs'

const DevERPDesignPreview = lazyWithDynamicImportRetry(
  () => import('../components/DevERPDesignPreview.jsx')
)
const DevUIDesignReading = lazyWithDynamicImportRetry(
  () => import('./DevUIDesignReading.jsx')
)
const DevControlStandards = lazyWithDynamicImportRetry(
  () => import('../components/DevControlStandards.jsx')
)

const READING_VIEWS = [
  { key: 'specification', label: '设计说明' },
  { key: 'rationale', label: '设计依据' },
]

const SAMPLES_LABEL = '组件样例'
const VIEWS = [
  { key: 'preview', label: '可交互设计' },
  { key: 'samples', label: SAMPLES_LABEL },
  { key: 'specification', label: '设计规范' },
]
const READING_PARAMS = ['topic', 'chapter', 'read', 'point', 'q']
const PREVIEW_PARAMS = ['view', 'page', 'erp', 'role', 'from', 'legalFrom']
function viewFromParams(params) {
  const reading = READING_VIEWS.find(({ key }) => key === params.get('view'))
  return reading?.key ?? (params.get('page') === 'controls' ? 'samples' : 'preview')
}

export default function DevUIDesignPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const requestedPage = searchParams.get('page')
  const requestedView = searchParams.get('view')
  const readingView = READING_VIEWS.find(({ key }) => key === requestedView)?.key
  const invalidView = Boolean(requestedView && requestedView !== 'preview' && !readingView)
  const view = viewFromParams(searchParams)
  const previewActive = view === 'preview'
  const previewSelection = erpDesignPreviewLocation(searchParams)
  const [previewVisited, setPreviewVisited] = useState(previewActive)
  const [controlsVisited, setControlsVisited] = useState(view === 'samples')
  const lastReading = useRef(readingView)
  const [controlRevisions, setControlRevisions] = useState({})
  const readingLocations = useRef({})
  const lastPreview = useRef(null)
  const previewPaths = useRef({})
  if (readingView) lastReading.current = readingView
  const controlKey = searchParams.get('control') ?? 'components'
  if (previewActive) {
    lastPreview.current = Object.fromEntries(PREVIEW_PARAMS.map((key) => [key, searchParams.get(key)]))
    previewPaths.current[previewSelection.mode] = previewSelection.path
  }
  if (readingView && !['results', 'search-rule'].includes(searchParams.get('read'))) {
    readingLocations.current[readingView] = {
      ...Object.fromEntries(READING_PARAMS.map((param) => [param, searchParams.get(param)])),
      page: requestedPage,
      hash: location.hash,
    }
  }

  useEffect(() => {
    if (!invalidView && !['screen', 'field', 'annotations'].some((key) => searchParams.has(key))) return
    const next = new URLSearchParams(searchParams)
    if (invalidView) next.delete('view')
    for (const key of ['screen', 'field', 'annotations']) next.delete(key)
    setSearchParams(next, { replace: true })
  }, [invalidView, searchParams, setSearchParams])

  useEffect(() => {
    if (view === 'samples') setControlsVisited(true)
  }, [view])
  useEffect(() => {
    if (previewActive) setPreviewVisited(true)
  }, [previewActive])
  const updateQuery = (updates, hash = '', replace = false, state = null) => {
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    navigate({ pathname: location.pathname, search: `?${next}`, hash }, { preventScrollReset: true, replace, state })
  }
  const clearReading = Object.fromEntries(READING_PARAMS.map((key) => [key, null]))
  const openPreview = (mode, path, { from, legalFrom, replace = false } = {}) => updateQuery({
    ...clearReading,
    view: null,
    ...erpDesignPreviewParams(mode, path, from, legalFrom),
  }, '', replace)
  const openPreviewMode = (mode) => {
    const selected = erpDesignPreviewLocation(new URLSearchParams({ page: mode }))
    openPreview(mode, mode === 'login' ? selected.path : previewPaths.current[mode] ?? selected.path)
  }
  const reflectPreviewLocation = (mode, path, details) => {
    const current = new URLSearchParams(window.location.search)
    if (viewFromParams(current) === 'preview') openPreview(mode, path, details)
  }
  const openView = (key, guide) => {
    if (key === 'samples') {
      updateQuery({
        ...clearReading,
        ...Object.fromEntries(PREVIEW_PARAMS.map((param) => [param, null])),
        page: 'controls',
      })
      return
    }
    if (key === 'preview') {
      if (lastPreview.current) updateQuery({ ...clearReading, ...lastPreview.current })
      else openPreview(previewSelection.mode, previewSelection.path, previewSelection)
      return
    }
    if (readingView && (guide || searchParams.has('topic') || (!searchParams.has('chapter') && !location.hash))) {
      const results = searchParams.get('read') === 'results'
      const reading = results ? {} : { topic: guide, chapter: '', read: searchParams.has('q') ? 'search-rule' : '' }
      updateQuery({ ...reading, view: key }, '', false, location.state)
      return
    }
    const destination = !readingView && lastReading.current ? lastReading.current : key
    const { hash = '', ...stored } = readingLocations.current[destination] ?? {}
    updateQuery({ ...clearReading, view: destination, ...stored }, hash)
  }

  return (
    <div className="erp-dev-ui-design-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-ui-design-header"
        title={
          <Typography.Title level={1}>
            设计与组件
          </Typography.Title>
        }
        primaryNavigation
        navigation={
          <DevTaskNav
            ariaLabel="设计与组件视图"
            compact
            wrap
            level="primary"
            items={VIEWS.map(({ key, label }) => ({ value: key, label }))}
            value={readingView ? 'specification' : view}
            onChange={(key) => {
              // A lazy reader can still be on screen after the URL changes.
              if (key === 'specification' && readingView) return
              if (key !== view || key !== viewFromParams(new URLSearchParams(window.location.search))) openView(key)
            }}
          />
        }
        tools={view === 'samples' && controlKey !== 'components' ? (
          <Button
            icon={<ReloadOutlined aria-hidden="true" />}
            onClick={() => {
              if (searchParams.get('controlSection') === 'columns') updateQuery({ controlSection: '' }, '', true)
              setControlRevisions((current) => ({ ...current, [controlKey]: (current[controlKey] ?? 0) + 1 }))
            }}
          >
            重置演示
          </Button>
        ) : null}
      />

      <div className="erp-dev-ui-design-preview-shell" hidden={Boolean(readingView)}>
        {previewVisited || previewActive ? (
          <Suspense fallback={previewActive ? <Loading title="正在加载交互设计" /> : null}>
            <DevERPDesignPreview
              navigation={(
                <div className="erp-dev-ui-design-preview-navigation" hidden={view !== 'preview'}>
                  <Segmented
                    aria-label="设计预览界面"
                    hierarchy="secondary"
                    options={ERP_DESIGN_PREVIEW_ENTRIES}
                    value={previewSelection.mode}
                    onChange={openPreviewMode}
                  />
                </div>
              )}
              active={previewActive}
              selection={previewSelection}
              label={ERP_DESIGN_PREVIEW_ENTRIES.find(({ value }) => value === previewSelection.mode).label}
              onLocation={reflectPreviewLocation}
              onRole={(path) => openPreview('mobile-tasks', path)}
            />
          </Suspense>
        ) : null}
        {controlsVisited || view === 'samples' ? (
          <section className="erp-dev-ui-design-reader" aria-label={SAMPLES_LABEL} hidden={view !== 'samples'}>
            <Suspense fallback={<Loading title="正在加载组件设计" />}>
              <DevControlStandards active={view === 'samples'} revision={controlRevisions[controlKey] ?? 0} />
            </Suspense>
          </section>
        ) : null}
      </div>
      <div className="erp-dev-ui-design-reading-shell" hidden={!readingView}>
        <Suspense fallback={readingView ? <Loading title="正在加载设计说明" /> : null}>
          {lastReading.current && (
            <DevUIDesignReading view={lastReading.current} active={Boolean(readingView)}>
              {(guide) => (
                <Segmented
                  aria-label="设计规范内容"
                  hierarchy="secondary"
                  options={READING_VIEWS.map(({ key, label }) => ({ value: key, label }))}
                  value={lastReading.current}
                  onChange={(key) => { if (key !== readingView) openView(key, guide) }}
                />
              )}
            </DevUIDesignReading>
          )}
        </Suspense>
      </div>
    </div>
  )
}

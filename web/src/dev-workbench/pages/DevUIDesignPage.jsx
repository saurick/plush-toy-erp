import React, { Suspense, useEffect, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import { Button, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { DEV_PAGE_TITLE_BY_ROUTE, DEV_UI_DESIGN_ROUTE } from '../config/devRoutes.mjs'
import { Loading } from '@/common/components/loading'
import { lazyWithDynamicImportRetry } from '@/common/utils/lazyImportRetry.mjs'
import Tabs from '@/common/components/navigation/SlidingTabs'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { resolveUIDesignPreviewMode, resolveUIDesignPreviewPage, UI_DESIGN_PREVIEW_MODES } from '../config/devUIDesign.mjs'

const DevUIDesignPreview = lazyWithDynamicImportRetry(
  () => import('./DevUIDesignPreview.jsx')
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
  ...READING_VIEWS,
]
const READING_PARAMS = ['topic', 'chapter', 'read', 'point', 'q']
const WORK_CENTER_TOPICS = new Set([
  'task-cards', 'task-handling', 'work-progress', 'work-tracking',
  'work-exceptions', 'work-results', 'work-overview', 'mobile-entry',
])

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
  const activePage = view === 'preview' ? resolveUIDesignPreviewPage(requestedPage) : null
  const activeMode = activePage ? resolveUIDesignPreviewMode(activePage) : null
  const [visited, setVisited] = useState({ mode: 'workspace', pages: {} })
  const [controlsVisited, setControlsVisited] = useState(view === 'samples')
  const [readingVisited, setReadingVisited] = useState(() => readingView ? [readingView] : [])
  const [controlRevisions, setControlRevisions] = useState({})
  const [fullscreen, setFullscreen] = useState(false)
  const [previewTools, setPreviewTools] = useState(null)
  const readingLocations = useRef({})
  const workCenterOrigin = useRef(null)
  const controlKey = searchParams.get('control') ?? 'components'
  if (readingView) {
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
    if (readingView) setReadingVisited((current) => current.includes(readingView) ? current : [...current, readingView])
  }, [readingView])

  useEffect(() => {
    if (!activePage) {
      setFullscreen(false)
      return
    }
    setVisited((current) => current.mode === activeMode && current.pages[activeMode] === activePage
      ? current
      : { mode: activeMode, pages: { ...current.pages, [activeMode]: activePage } })
  }, [activeMode, activePage])

  const updateQuery = (updates, hash = '', replace = false) => {
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    navigate({ pathname: location.pathname, search: `?${next}`, hash }, { preventScrollReset: true, replace })
  }
  const clearReading = Object.fromEntries(READING_PARAMS.map((key) => [key, null]))
  const openPage = (page, { replace } = {}) => updateQuery({
    ...clearReading,
    view: null,
    page: page === 'workspace' ? null : page,
  }, '', replace)
  const openMode = (mode) => openPage(visited.pages[mode] ?? mode)
  const switchEntry = (source, target) => {
    if (source === 'login' || target === 'login') {
      // 在下次打开时按可见画布重新初始化登录表单或已退出的岗位。
      setVisited((current) => {
        const pages = { ...current.pages }
        delete pages[source]
        return { ...current, pages }
      })
    }
    if (source === activeMode) openMode(target)
  }
  const openView = (key) => {
    if (key === 'samples') {
      openPage('controls')
      return
    }
    if (key === 'preview') {
      openPage(visited.pages[visited.mode] ?? resolveUIDesignPreviewPage(requestedPage))
      return
    }
    const pendingLocation = !readingView && !readingLocations.current[key] && searchParams.has('topic')
      ? { topic: searchParams.get('topic'), point: searchParams.get('point'), hash: location.hash }
      : {}
    const { hash = '', ...stored } = readingLocations.current[key] ?? pendingLocation
    const topic = searchParams.get('topic')
    const workCenterRule = location.hash === '#work-center-rationale' || searchParams.get('chapter') === 'work-center-rationale'
    const sharedTopic = readingView && topic && !WORK_CENTER_TOPICS.has(topic) && !['layout', 'spacing', 'surfaces'].includes(topic)
    const scope = readingView === 'specification' && searchParams.get('read') !== 'results' && (WORK_CENTER_TOPICS.has(topic) || !topic && !location.hash && !searchParams.get('chapter'))
      ? { topic: '', read: '', chapter: 'work-center-rationale', point: '' }
      : readingView === 'rationale' && workCenterRule && !workCenterOrigin.current
        ? { topic: 'task-cards', read: '', chapter: '任务卡片的条件差异', point: '' }
        : sharedTopic ? { topic, read: '', chapter: '', point: '' } : null
    if (readingView === 'specification' && scope?.chapter === 'work-center-rationale') workCenterOrigin.current = readingLocations.current.specification
    if (readingView === 'rationale' && workCenterRule && workCenterOrigin.current) {
      const { hash: originHash, ...origin } = workCenterOrigin.current
      workCenterOrigin.current = null
      updateQuery({ ...clearReading, view: key, ...origin }, originHash)
      return
    }
    const next = scope && (stored.topic !== scope.topic || (stored.chapter || '') !== scope.chapter) ? scope : null
    updateQuery({ ...clearReading, view: key, ...stored, ...next }, next ? '' : hash)
  }

  return (
    <div className="erp-dev-ui-design-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-ui-design-header"
        title={
          <Typography.Title level={1}>
            {DEV_PAGE_TITLE_BY_ROUTE[DEV_UI_DESIGN_ROUTE]}
          </Typography.Title>
        }
        navigation={
          <Tabs
            activeKey={view}
            items={VIEWS}
            onChange={openView}
            onTabClick={(key) => {
              // A lazy reader can leave the previous tab visible while its URL is already active.
              if (key === view && key !== viewFromParams(new URLSearchParams(window.location.search))) openView(key)
            }}
          />
        }
        tools={view === 'preview' ? <div ref={setPreviewTools} /> : view === 'samples' && controlKey !== 'components' ? (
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
        <div className="erp-dev-ui-design-preview-navigation" hidden={view !== 'preview'}>
          <Segmented
            aria-label="设计预览界面"
            hierarchy="secondary"
            options={UI_DESIGN_PREVIEW_MODES}
            value={activeMode ?? visited.mode}
            onChange={openMode}
          />
        </div>
        <Suspense fallback={activePage ? <Loading title="正在加载交互设计" /> : null}>
          {UI_DESIGN_PREVIEW_MODES.map(({ value }) => {
            const active = activeMode === value
            const page = active ? activePage : visited.pages[value]
            return page ? (
              <DevUIDesignPreview
                key={value}
                active={active}
                page={page}
                onModeChange={(target) => switchEntry(value, target)}
                onPageChange={openPage}
                headerTools={previewTools}
                fullscreen={active && fullscreen}
                setFullscreen={setFullscreen}
              />
            ) : null
          })}
        </Suspense>
        {controlsVisited || view === 'samples' ? (
          <section className="erp-dev-ui-design-reader" aria-label={SAMPLES_LABEL} hidden={view !== 'samples'}>
            <Suspense fallback={<Loading title="正在加载组件设计" />}>
              <DevControlStandards active={view === 'samples'} revision={controlRevisions[controlKey] ?? 0} />
            </Suspense>
          </section>
        ) : null}
      </div>
      <Suspense fallback={readingView ? <Loading title="正在加载设计说明" /> : null}>
        {READING_VIEWS.filter(({ key }) => key === readingView || readingVisited.includes(key)).map(({ key }) => (
          <DevUIDesignReading key={key} view={key} active={key === readingView} />
        ))}
      </Suspense>
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import DiagramViewControls from '@/common/components/diagram/DiagramViewControls.jsx'
import { DEFAULT_DIAGRAM_ZOOM_MODE, fitNativeDiagramZoom, MERMAID_ZOOM, normalizeMermaidZoom } from '@/common/components/diagram/mermaidViewport.mjs'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'
import { ArchitectureIntegrationScenario } from './DevArchitectureIntegration.jsx'
import { DevDocsDiagram } from './DevDocsDiagram.jsx'
import { useDevDocumentReading } from './useDevDocumentReading.js'
import { DevDocumentFigureLink } from './DevReadingNavigation.jsx'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'
import { documentFigures } from '../config/devDocumentFigureSources.mjs'
import { INTEGRATION_API_DOCUMENT, INTEGRATION_GUIDE_DOCUMENT } from '../config/devIntegration.mjs'
import { DEV_VISUALIZATION_ROUTE } from '../config/devRoutes.mjs'

const initialView = { mode: DEFAULT_DIAGRAM_ZOOM_MODE, zoom: 1 }
const integrationGuide = { path: INTEGRATION_GUIDE_DOCUMENT, headingId: '系统接入边界--integration-boundary' }
const partnerContract = { path: INTEGRATION_API_DOCUMENT, headingId: '合作方身份与订单只读边界' }
const qmsContract = { path: INTEGRATION_GUIDE_DOCUMENT, headingId: 'integration-exchange-contracts' }

export default function DevDocumentFigure({ figureKey }) {
  const { key, state } = useLocation()
  const { from, restored, remember, goBack } = useDevDocumentReading()
  const figure = documentFigures.get(figureKey)
  const [selected, setSelected] = useState(() => restored?.figureLayer)
  const [path, setPath] = useState(() => restored?.figurePath === 'adapter' ? 'adapter' : 'direct')
  const [qmsResult, setQmsResult] = useState(() => restored?.figureQmsResult === 'passed' ? 'passed' : 'pending')
  const root = useRef(null)
  const surface = useRef(null)
  const viewport = useRef(null)
  const sheet = useRef(null)
  const fullscreenButton = useRef(null)
  const scenarioHeading = useRef(null)
  const inlineViewport = useRef(null)
  const pendingPosition = useRef(restored?.figureViewport)
  const [view, setView] = useState(() => restored?.figureViewport?.view ?? initialView)
  const [size, setSize] = useState(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const { panning, resetPan, pointerHandlers } = useDiagramPan()
  const selectedLayer = figure?.diagram.layers?.find(({ title }) => title === selected)
  const integration = figure?.diagram.integration
  const fromDocument = from?.kind === 'document'
  const measured = Boolean(size?.width && size?.height)
  const { figureFocus, figureTop } = restored ?? {}

  useLayoutEffect(() => {
    const area = viewport.current
    const drawing = sheet.current
    if (!area || !drawing) return undefined
    const measure = () => {
      const style = getComputedStyle(area)
      const natural = getComputedStyle(drawing)
      const next = {
        width: parseFloat(natural.width),
        height: parseFloat(natural.height),
        viewportWidth: area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        viewportHeight: style.getPropertyValue('--erp-doc-figure-fit-height').trim() === 'none'
          ? Infinity
          : area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
      }
      setSize((previous) => previous && Object.keys(next).every((key) => previous[key] === next[key]) ? previous : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(drawing)
    measure()
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const position = pendingPosition.current
    if (!size || !position) return
    pendingPosition.current = null
    viewport.current.scrollTo(position.left, position.top)
  }, [size, fullscreen, view])

  useEffect(() => {
    const handleFullscreen = () => {
      const expanded = Boolean(document.fullscreenElement && document.fullscreenElement === surface.current)
      const previous = inlineViewport.current
      if (!expanded && !previous) return
      setFullscreen(expanded)
      if (expanded) setView(initialView)
      else {
        pendingPosition.current = previous
        inlineViewport.current = null
        setView(previous.view)
      }
      requestAnimationFrame(() => fullscreenButton.current?.focus({ preventScroll: true }))
    }
    document.addEventListener('fullscreenchange', handleFullscreen)
    return () => document.removeEventListener('fullscreenchange', handleFullscreen)
  }, [])

  useLayoutEffect(() => {
    if (!root.current || !figureFocus || !measured) return undefined
    const trigger = [...root.current.querySelectorAll('[data-figure-focus]')].find(({ dataset }) => dataset.figureFocus === figureFocus)
    const scrollRoot = document.scrollingElement ?? document.documentElement
    const inputs = ['wheel', 'pointerdown', 'keydown']
    const deadline = performance.now() + 3000
    // On history return the canvas may still be expanding to its measured height.
    let frame = window.requestAnimationFrame(restore)
    function stop() {
      window.cancelAnimationFrame(frame)
      inputs.forEach((event) => window.removeEventListener(event, stop, true))
    }
    function restore() {
      const available = scrollRoot.scrollHeight - scrollRoot.clientHeight
      if (available + 1 < figureTop && performance.now() < deadline) {
        frame = window.requestAnimationFrame(restore)
        return
      }
      window.scrollTo({ top: figureTop, behavior: 'instant' })
      trigger?.focus({ preventScroll: true })
      stop()
    }
    inputs.forEach((event) => window.addEventListener(event, stop, true))
    return stop
  }, [key, measured, figureFocus, figureTop])

  if (!figure) {
    if (restored?.figureFocus) return <Navigate to={DEV_VISUALIZATION_ROUTE} replace state={{ documentFigureUnavailable: true }} />
    return <WorkbenchNotice tone="error" title="图示暂不可用" description={<Link to={{ search: '' }}>查看图形目录</Link>} />
  }

  const zoom = size && view.mode === DEFAULT_DIAGRAM_ZOOM_MODE ? fitNativeDiagramZoom(size)
    : size && view.mode === 'fit-width' ? fitNativeDiagramZoom({ ...size, viewportHeight: Infinity })
      : view.zoom
  const readViewport = () => inlineViewport.current ?? { view, left: viewport.current.scrollLeft, top: viewport.current.scrollTop }
  const changeView = (mode, scale = 1) => {
    resetPan()
    setView({ mode, zoom: normalizeMermaidZoom(scale) })
    if (mode !== 'manual') viewport.current.scrollTo(0, 0)
  }
  const toggleFullscreen = async () => {
    setFullscreenError(false)
    resetPan()
    try {
      if (fullscreen) await document.exitFullscreen()
      else {
        inlineViewport.current = readViewport()
        await surface.current.requestFullscreen()
      }
    } catch {
      if (!fullscreen) inlineViewport.current = null
      setFullscreenError(true)
    }
  }

  const captureReading = (event) => ({
    figureFocus: event.currentTarget.dataset.figureFocus,
    figureLayer: selected,
    figurePath: path,
    figureQmsResult: qmsResult,
    figureTop: window.scrollY,
    figureViewport: readViewport(),
  })
  const sourceLink = (focus, label, source) => (
    <DevDocumentFigureLink
      figureKey={figureKey}
      toSource={!source}
      source={source}
      className="erp-dev-reading-link"
      data-figure-focus={focus}
      capture={captureReading}
    >
      {label}
    </DevDocumentFigureLink>
  )
  const selectLayer = (title) => {
    remember({ figureLayer: title })
    setSelected(title)
  }
  const back = fromDocument ? (
    <Button type="link" className="erp-dev-visualization__back" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={goBack}>返回原文</Button>
  ) : !from && !state?.flowReturnFrames?.length ? <Link className="erp-dev-visualization__back" to={{ search: '' }}>查看图形目录</Link> : null
  const tools = (
    <DiagramViewControls
      label={figure.diagram.title}
      zoom={zoom}
      zoomMode={view.mode}
      minZoom={MERMAID_ZOOM.min}
      maxZoom={MERMAID_ZOOM.max}
      onFit={changeView}
      onZoom={(scale) => changeView('manual', scale)}
      onReset={() => changeView('reset')}
      fullscreen={fullscreen}
      fullscreenButtonRef={fullscreenButton}
      onFullscreen={toggleFullscreen}
    />
  )

  return (
    <main className="erp-dev-visualization" ref={root}>
      <WorkbenchSection
        title={integration ? <>{figure.diagram.title}<span className="erp-dev-visualization__figure-note" aria-hidden="true"> · {integration.title}</span></> : figure.diagram.title}
        className="erp-dev-visualization__detail"
        tools={(integration || !fromDocument) && <>{!fromDocument && sourceLink('source', '查看原文')}{integration && sourceLink('guide', '接入指引', integrationGuide)}</>}
      >
        {!integration && back}
        <div ref={surface} className="erp-dev-visualization__figure" data-integration={Boolean(integration) || undefined}>
          {integration ? <div className="erp-dev-visualization__figure-toolbar">{back}{tools}</div> : tools}
          {fullscreenError && <p role="alert">当前浏览器无法切换全屏。</p>}
          {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 画布可聚焦，便于使用键盘滚动。 */}
          <div
            ref={viewport}
            className="erp-dev-visualization__figure-viewport"
            role="region"
            aria-label={`${figure.diagram.title}画布`}
            tabIndex={0}
            data-panning={panning}
            {...pointerHandlers}
          >
            <div
              className="erp-dev-visualization__figure-stage"
              style={size ? {
                '--erp-doc-figure-width': `${size.width * zoom}px`,
                '--erp-doc-figure-height': `${size.height * zoom}px`,
                '--erp-doc-figure-zoom': zoom,
              } : undefined}
            >
              <div ref={sheet} className="erp-dev-visualization__figure-sheet">
                <DevDocsDiagram
                  source={figure.source}
                  selectedLayer={selected}
                  showCaption={false}
                  onSelectLayer={selectLayer}
                  activePath={path}
                  onPathChange={(nextPath) => {
                    remember({ figurePath: nextPath })
                    setPath(nextPath)
                  }}
                  onShowScenario={() => {
                    scenarioHeading.current?.focus({ preventScroll: true })
                    scenarioHeading.current?.scrollIntoView({ block: 'start' })
                  }}
                />
              </div>
            </div>
          </div>
          {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
        </div>
        {integration ? (
          <div className="erp-dev-visualization__figure-details">
            <section className="erp-dev-visualization__figure-detail" aria-label="所选职责">
              <header>
                <span className="erp-dev-visualization__figure-note">职责说明</span>
                <h3>{selectedLayer?.title || '六层概览'}</h3>
                {sourceLink('layer-source', '来源 · 六层职责')}
              </header>
              <p>{selectedLayer?.summary || '岗位在授权入口办理，所属领域核验条件并写入正式业务记录。'}</p>
              <p className="erp-dev-visualization__figure-note">{selectedLayer?.boundary || '选择职责可查阅该层的责任边界。'}</p>
            </section>
            <ArchitectureIntegrationScenario
              path={path}
              pathDefinition={integration.paths[path]}
              source={path === 'adapter' ? sourceLink('qms', '来源 · 接入任务与责任', qmsContract) : sourceLink('partner', '来源 · 合作方只读合同', partnerContract)}
              headingRef={scenarioHeading}
              qmsResult={qmsResult}
              onQmsChange={(result) => {
                remember({ figureQmsResult: result })
                setQmsResult(result)
              }}
            />
          </div>
        ) : selectedLayer && (
          <section aria-label="所选职责">
            <strong>{selectedLayer.title}</strong>
          </section>
        )}
      </WorkbenchSection>
    </main>
  )
}

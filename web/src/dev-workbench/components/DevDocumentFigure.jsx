import { useLayoutEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import { ArchitectureIntegrationScenario } from './DevArchitectureIntegration.jsx'
import { DevDocsDiagram } from './DevDocsDiagram.jsx'
import { useDevDocumentReading } from './useDevDocumentReading.js'
import { DevDocumentFigureLink } from './DevReadingNavigation.jsx'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'
import { documentFigures } from '../config/devDocumentFigureSources.mjs'
import { INTEGRATION_API_DOCUMENT, INTEGRATION_GUIDE_DOCUMENT } from '../config/devIntegration.mjs'
import { DEV_VISUALIZATION_ROUTE } from '../config/devRoutes.mjs'

const integrationGuide = { path: INTEGRATION_GUIDE_DOCUMENT, headingId: '系统接入边界--integration-boundary' }
const partnerContract = { path: INTEGRATION_API_DOCUMENT, headingId: '合作方身份与订单只读边界' }
const qmsContract = { path: INTEGRATION_GUIDE_DOCUMENT, headingId: 'integration-exchange-contracts' }

export default function DevDocumentFigure({ figureKey, ViewControls }) {
  const { key, state } = useLocation()
  const { from, restored, remember } = useDevDocumentReading()
  const figure = documentFigures.get(figureKey)
  const [selected, setSelected] = useState(() => restored?.figureLayer)
  const [path, setPath] = useState(() => restored?.figurePath === 'adapter' ? 'adapter' : 'direct')
  const [qmsResult, setQmsResult] = useState(() => restored?.figureQmsResult === 'passed' ? 'passed' : 'pending')
  const root = useRef(null)
  const canvas = useRef(null)
  const scenarioHeading = useRef(null)
  const [measured, setMeasured] = useState(false)
  const selectedLayer = figure?.diagram.layers?.find(({ title }) => title === selected)
  const integration = figure?.diagram.integration
  const fromDocument = from?.kind === 'document'
  const { figureFocus, figureTop } = restored ?? {}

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

  const captureReading = (event) => ({
    figureFocus: event.currentTarget.dataset.figureFocus,
    figureLayer: selected,
    figurePath: path,
    figureQmsResult: qmsResult,
    figureTop: window.scrollY,
    figureViewport: canvas.current.readViewport(),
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
  const back = !from && !state?.flowReturnFrames?.length ? <Link className="erp-dev-visualization__back" to={{ search: '' }}>查看图形目录</Link> : null

  return (
    <main className="erp-dev-visualization" ref={root}>
      <WorkbenchSection
        title={integration ? <>{figure.diagram.title}<span className="erp-dev-visualization__figure-note" aria-hidden="true"> · {integration.title}</span></> : figure.diagram.title}
        className="erp-dev-visualization__detail"
        tools={(integration || !fromDocument) && <>{!fromDocument && sourceLink('source', '查看原文')}{integration && sourceLink('guide', '接入指引', integrationGuide)}</>}
      >
        {!integration && back}
        <WorkbenchDiagramCanvas
          ViewControls={ViewControls}
          title={figure.diagram.title}
          layout={integration ? 'integration' : 'fixed'}
          directionBreakpoint={integration ? 720 : 592}
          back={integration && back}
          initialViewport={restored?.figureViewport}
          viewportRef={canvas}
          onMeasured={setMeasured}
        >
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
        </WorkbenchDiagramCanvas>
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

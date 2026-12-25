import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CloseOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useLocation } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { useDevReadingHistory } from './useDevReadingHistory.js'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { downloadMermaidSvg } from '@/common/components/diagram/mermaidSvg.mjs'
import { DEFAULT_DIAGRAM_ZOOM_MODE, fitNativeDiagramZoom, MERMAID_ZOOM, normalizeMermaidZoom } from '@/common/components/diagram/mermaidViewport.mjs'
import { useDiagramLegendVisibility } from '@/common/components/diagram/DiagramConnections.jsx'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'

import { centeredIntegrationSvg, renderIntegrationArchitectureSvg } from '../config/devIntegrationArchitectureSvg.mjs'
import { layoutRequestSequence } from '../config/devIntegrationArchitecture.mjs'
import { preferredIntegrationDirection } from '../config/devIntegrationDiagramLayout.mjs'
import { DEV_INTEGRATION_ROUTE, devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import '../styles/dev-integration-architecture.css'

const initialView = { mode: DEFAULT_DIAGRAM_ZOOM_MODE, zoom: 1 }
const directoryKey = 'directory'
const sourceKey = 'graph-source'

function describeDiagram(diagram) {
  const nodes = diagram.nodes || []
  const nodeLabels = new Map(nodes.map(({ key, label, name }) => [key, name || label]))
  const relations = (diagram.relations || []).map((item) => ({
    ...item, name: `${nodeLabels.get(item.from)} → ${nodeLabels.get(item.to)} · ${item.fullLabel || item.label}`,
  }))
  const items = [...nodes, ...relations, ...(diagram.messages || [])]
  for (const node of nodes) {
    for (const field of node.allFields || node.visibleFields || []) {
      items.push({
        ...node,
        key: `field:${node.key}.${field.name}`,
        label: `${node.label} · ${field.name}`,
        detail: field.description,
        field,
      })
    }
  }
  return { items: new Map(items.map((item) => [item.key, item])), nodes, relations }
}

function DiagramDetail({ item, onInspect, captureReading, contractRpc, children }) {
  const location = useLocation()
  const document = item.document && buildDevDocsLocation({ path: item.document, headingId: item.anchor })
  const documentHref = document && `${document.pathname}${document.search}${document.hash}`
  const contract = new URLSearchParams(location.search)
  if (item.rpc) {
    contract.set('view', 'inventory')
    contract.set('rpc', item.rpc)
    contract.delete('detail')
    contract.delete('section')
  }
  const methodHref = item.rpc && item.rpc !== contractRpc ? `${DEV_INTEGRATION_ROUTE}?${contract}` : ''
  const { field } = item
  return (
    <div className="erp-integration-diagram__details">
      {item.detail ? <p>{item.detail}</p> : null}
      {field ? (
        <WorkbenchFacts
          items={[
            { label: '字段', value: <code>{field.name}</code> },
            { label: 'PostgreSQL 类型', value: field.postgresType },
            { label: 'Ent 类型', value: field.entType },
            { label: '可空', value: field.nullable ? '是' : '否' },
            ...(field.primary ? [{ label: '约束', value: '主键' }] : []),
            ...(field.foreign ? [{ label: 'Ent 字典关联', value: field.foreign.parent }] : []),
          ]}
        />
      ) : item.visibleFields?.length ? (
        <section aria-label="图中核心字段">
          <h3>{item.allFields ? '数据字典字段' : '核心字段'}</h3>
          <ul className="erp-integration-diagram__directory">
            {(item.allFields || item.visibleFields).map((entry) => (
              <li key={entry.name}>
                <ToolbarButton size="small" onClick={() => onInspect(`field:${item.key}.${entry.name}`)}>
                  <code>{entry.name}</code> · {entry.type}{entry.nullable ? '?' : ''}
                </ToolbarButton>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {item.fieldGroups?.length ? (
        <section aria-label="读写字段">
          <h3>读写字段</h3>
          <ul className="erp-integration-diagram__directory">
            {item.fieldGroups.map(({ table, label, fields }) => (
              <li key={table}><strong>{label}</strong> <code>{fields.join(' · ')}</code></li>
            ))}
          </ul>
        </section>
      ) : null}
      {item.actionKeys?.length ? (
        <WorkbenchFacts
          items={[
            { label: '受控动作', value: <code>{item.actionKeys.join(' · ')}</code> },
            ...(item.transitions.length ? [{ label: '状态流转', value: item.transitions.join('、') }] : []),
            ...(item.outcomes.length ? [{ label: '结果', value: item.outcomes.join('、') }] : []),
          ]}
        />
      ) : null}
      {documentHref || methodHref || item.chain ? (
        <div className="erp-integration-diagram__detail-links">
          {documentHref ? <DevReadingLink buttonType="default" to={documentHref} fromLabel="架构与数据" directoryDestination={(href) => href === documentHref} captureSourceContext={captureReading}>查看{item.sourceTitle}字段与约束</DevReadingLink> : null}
          {methodHref ? <DevReadingLink buttonType="default" to={methodHref} directoryDestination={(href) => href === methodHref} fromLabel={contractRpc ? '操作时序' : '数据血缘'} captureSourceContext={captureReading} underline={false}>查看方法合同</DevReadingLink> : null}
          {item.chain ? <DevReadingLink buttonType="default" to={devFlowExplorerChainURL('purchase_to_inventory', item.chain)} fromLabel="数据血缘" captureSourceContext={captureReading}>在采购链中定位本节点</DevReadingLink> : null}
        </div>
      ) : null}
      {children}
    </div>
  )
}

function DiagramDirectory({ graph, onInspect }) {
  return (
    <div className="erp-integration-diagram__details">
      {[['节点', graph.nodes, false], ['关系', graph.relations, true]].map(([label, entries, relations]) => (
        <section key={label} aria-label={label}>
          <h3>{label}</h3>
          <ul className="erp-integration-diagram__directory">
            {entries.map((entry) => (
              <li key={entry.key}>
                <ToolbarButton
                  size="small"
                  data-architecture-relation={relations ? entry.key : undefined}
                  onClick={() => onInspect(entry.key)}
                >
                  {entry.name || entry.label}
                </ToolbarButton>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default function DevIntegrationDiagram({
  ViewControls, contractRpc,
  diagram: sourceDiagram, selectedKey, onSelect, readingKey = sourceDiagram.key, presentation, sourceInfo = sourceDiagram.sourceInfo,
  entryItem = '', entryIdentity = '', renderItemActions, renderSourceActions, renderFooterActions,
}) {
  const { state } = useLocation()
  const graph = useMemo(() => describeDiagram(sourceDiagram), [sourceDiagram])
  const reading = state?.flowRestoreFrame?.sourceContext?.integrationDiagram
  const restoredReading = reading?.key === readingKey ? reading : null
  const returned = restoredReading ?? presentation?.current
  const hasEntry = graph.items.has(entryItem) && !restoredReading && entryIdentity !== returned?.entryIdentity
  const returnedItem = returned && (
    returned.item === directoryKey || returned.item === sourceKey || graph.items.has(returned.item)
  ) ? returned.item : null
  // 合同本身占用右栏，消息详情留在图内，避免替换正在阅读的接口。
  const inline = Boolean(contractRpc) || (Boolean(presentation) && sourceDiagram.key !== 'sequence')
  const titleId = useId()
  const inspectorId = useId()
  const legendId = useId()
  const { visible: legendVisible } = useDiagramLegendVisibility()
  const host = useRef(null)
  const viewport = useRef(null)
  const drawing = useRef(null)
  const fullscreenButton = useRef(null)
  const directoryButton = useRef(null)
  const sourceButton = useRef(null)
  const inspector = useRef(null)
  const closeButton = useRef(null)
  const triggerItem = useRef('')
  const restore = useRef(null)
  const readingRestore = useRef(returned)
  const [size, setSize] = useState({ width: 0, height: 0, hostWidth: 0 })
  const [explicitDirection, setDirection] = useState(() => returned?.direction || '')
  const [view, setView] = useState(() => returned?.view ?? initialView)
  const [fullscreen, setFullscreen] = useState(false)
  const [open, setOpen] = useState(hasEntry ? entryItem : returnedItem)
  const [selectedItem, setSelectedItem] = useState(() => hasEntry ? entryItem : returned?.selected || '')
  const [fromDirectory, setFromDirectory] = useState(Boolean(!hasEntry && returnedItem && returned?.fromDirectory))
  const [error, setError] = useState('')
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  const { panning, resetPan, pointerHandlers } = useDiagramPan()
  const { layouts } = sourceDiagram
  // Inspector width changes the fit, while the chart's reading direction uses the full canvas area.
  const direction = layouts ? explicitDirection || preferredIntegrationDirection(layouts, size.hostWidth - 16, size.height - 16) : ''
  const nextDirection = layouts && (direction === 'LR' ? 'TB' : 'LR')
  const embedded = Boolean(contractRpc) && !fullscreen
  const compactSequence = embedded && size.hostWidth < sourceDiagram.width
  const diagram = useMemo(() => {
    if (compactSequence) return layoutRequestSequence(sourceDiagram, true)
    return direction ? { ...sourceDiagram, ...layouts[direction] } : sourceDiagram
  }, [sourceDiagram, layouts, direction, compactSequence])
  const markup = useMemo(() => centeredIntegrationSvg(renderIntegrationArchitectureSvg(diagram)), [diagram])
  const { width, height } = diagram
  const system = diagram.kind === 'system'
  const fit = (viewportHeight) => fitNativeDiagramZoom({ width, height, viewportWidth: size.width - 16, viewportHeight })
  const zoom = view.mode === 'fit-all' ? fit(size.height - 16) : view.mode === 'fit-width' ? fit() : view.zoom
  const active = open === directoryKey ? null : graph.items.get(open)
  const highlighted = active?.key || selectedItem || selectedKey || (diagram.key === 'entities' ? graph.nodes[0]?.key : '')
  const captureReading = useCallback(() => ({
    integrationDiagram: {
      key: readingKey,
      viewportWidth: viewport.current.clientWidth,
      windowWidth: window.innerWidth,
      item: open,
      selected: selectedItem,
      fromDirectory,
      entryIdentity,
      direction: explicitDirection,
      ...(restore.current ?? {
        view,
        left: viewport.current.scrollLeft,
        top: viewport.current.scrollTop,
      }),
    },
  }), [entryIdentity, explicitDirection, fromDirectory, open, readingKey, selectedItem, view])

  const rememberTrigger = useCallback((trigger) => {
    triggerItem.current = trigger.dataset.architectureItem || ''
    remember(trigger)
  }, [remember])

  const rememberPresentation = useCallback(() => {
    if (presentation && !readingRestore.current) {
      presentation.current = captureReading().integrationDiagram
    }
  }, [captureReading, presentation])

  useLayoutEffect(() => {
    const element = viewport.current
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element
      const hostWidth = host.current.clientWidth
      setSize((previous) => previous.width === width && previous.height === height && previous.hostWidth === hostWidth
        ? previous : { width, height, hostWidth })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    observer.observe(host.current)
    measure()
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    for (const element of drawing.current.querySelectorAll('[data-architecture-item]')) {
      element.setAttribute('aria-pressed', String(element.dataset.architectureItem === highlighted))
    }
  }, [highlighted, markup])
  useLayoutEffect(() => {
    if (!triggerItem.current) return
    const trigger = [...drawing.current.querySelectorAll('[data-architecture-item]')]
      .find((element) => element.dataset.architectureItem === triggerItem.current)
    if (trigger) remember(trigger)
  }, [markup, remember])

  // 同一画布在查阅栏打开期间保持挂载，分栏缩窄时浏览器可能截断原滚动量。
  useLayoutEffect(() => {
    if (restoredReading) readingRestore.current = restoredReading
  }, [restoredReading])

  useLayoutEffect(() => {
    const snapshot = readingRestore.current
    if (!snapshot || !size.width || !size.height) return
    const element = viewport.current
    // 回到仍挂载的画布时，外栏和内栏依次复位。在原视口下保留快照，直到两栏都恢复。
    if (snapshot.windowWidth === window.innerWidth && snapshot.viewportWidth !== element.clientWidth &&
        (element.closest('.app-side-source')?.parentElement.dataset.splitLayout === 'right' ||
         snapshot.left > element.scrollWidth - element.clientWidth || snapshot.top > element.scrollHeight - element.clientHeight)) return
    readingRestore.current = null
    element.scrollTo(snapshot.left, snapshot.top)
    const item = hasEntry ? entryItem : returnedItem
    if (!item) return
    let trigger = sourceButton.current
    if ((!hasEntry && snapshot.fromDirectory) || item === directoryKey) trigger = directoryButton.current
    else if (item !== sourceKey) {
      const marks = [...drawing.current.querySelectorAll('[data-architecture-item]')]
      trigger = marks.find((element) => element.dataset.architectureItem === item) || directoryButton.current
    }
    if (trigger) rememberTrigger(trigger)
  }, [entryItem, hasEntry, rememberTrigger, restoredReading, returnedItem, size.height, size.width])
  useLayoutEffect(rememberPresentation, [rememberPresentation])

  useEffect(() => {
    const sync = () => {
      const expanded = document.fullscreenElement === host.current
      setFullscreen(expanded)
      if (expanded) {
        setView({ mode: 'fit-all', zoom: 1 })
        requestAnimationFrame(() => fullscreenButton.current?.focus({ preventScroll: true }))
      } else if (restore.current) {
        const previous = restore.current
        restore.current = null
        setView(previous.view)
        requestAnimationFrame(() => {
          viewport.current?.scrollTo(previous.left, previous.top)
          fullscreenButton.current?.focus({ preventScroll: true })
        })
      }
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const changeView = (mode, scale = 1) => {
    resetPan()
    setView({ mode, zoom: normalizeMermaidZoom(scale) })
    if (mode !== 'manual') viewport.current?.scrollTo(0, 0)
  }
  const switchLayout = () => {
    if (restore.current) restore.current = { view: initialView, left: 0, top: 0 }
    setDirection(nextDirection)
    changeView('fit-all')
  }
  const toggleFullscreen = async () => {
    setError('')
    try {
      if (fullscreen) {
        await document.exitFullscreen()
        return
      }
      restore.current = { view, left: viewport.current.scrollLeft, top: viewport.current.scrollTop }
      await host.current.requestFullscreen()
    } catch {
      if (!fullscreen) restore.current = null
      setError('当前浏览器无法切换全屏。')
    }
  }
  const exportSvg = () => {
    setError('')
    try {
      downloadMermaidSvg(markup, diagram.title, 'light')
    } catch {
      setError('SVG 导出失败，请重试。')
    }
  }
  const rememberDiagram = useDevReadingHistory(
    () => ({ open, selectedItem, fromDirectory }),
    (frame) => {
      setOpen(frame.open)
      setSelectedItem(frame.selectedItem)
      setFromDirectory(frame.fromDirectory)
    }
  )
  const inspect = (key, trigger, directory = false) => {
    if (trigger) rememberTrigger(trigger)
    if (inline && key === open && trigger) {
      close()
      triggerItem.current = ''
      setOpen(null)
      return
    }
    const item = graph.items.get(key)
    const selectsNode = item && graph.nodes.includes(item) && onSelect
    const drillDown = directory && open !== key
    if (drillDown) rememberDiagram({}, { navigates: Boolean(selectsNode) })
    if (selectsNode) onSelect(item.key, drillDown)
    if (item && inline) setSelectedItem(key)
    setFromDirectory(directory)
    setOpen(key)
    if (inline && trigger) requestAnimationFrame(() => closeButton.current?.focus({ preventScroll: true }))
  }
  const inspectMark = (event) => {
    const item = event.target.closest('[data-architecture-item]')
    if (!item) return
    const { architectureItem } = item.dataset
    if (event.type === 'keydown') {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
    }
    inspect(architectureItem, item)
  }
  const onClose = useCallback(() => {
    close()
    triggerItem.current = ''
    setOpen(null)
    setFromDirectory(false)
  }, [close])
  useLayoutEffect(() => {
    // 单击消息到焦点移入详情之间，Escape 仍可能来自画布。
    const element = contractRpc && (open || fullscreen) ? host.current : inspector.current
    if (!element) return undefined
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.stopPropagation()
      if (!open) return
      event.preventDefault()
      onClose()
    }
    element.addEventListener('keydown', closeOnEscape)
    return () => element.removeEventListener('keydown', closeOnEscape)
  }, [contractRpc, fullscreen, onClose, open])
  let closeTitle = active?.name || active?.label || '图中详情'
  if (open === directoryKey) closeTitle = '节点与关系'
  if (open === sourceKey) closeTitle = '图源说明'
  let details
  if (open === directoryKey) {
    details = <DiagramDirectory graph={graph} onInspect={(key) => inspect(key, null, true)} />
  } else if (open === sourceKey && sourceInfo) {
    details = (
      <div className="erp-integration-diagram__details">
        <p>{sourceInfo.description}</p>
        {renderSourceActions?.(sourceInfo, captureReading)}
      </div>
    )
  } else if (active) {
    details = (
      <DiagramDetail item={active} contractRpc={contractRpc} onInspect={(key) => inspect(key, null, fromDirectory)} captureReading={captureReading}>
        {renderItemActions?.(active, captureReading)}
        {system && graph.nodes.includes(active) ? (
          <div className="erp-integration-diagram__detail-links">
            {graph.relations.filter(({ from, to }) => from === active.key || to === active.key).map((relation) => (
              <ToolbarButton size="small" key={relation.key} onClick={() => inspect(relation.key, null, fromDirectory)}>
                {relation.name}
              </ToolbarButton>
            ))}
          </div>
        ) : null}
      </DiagramDetail>
    )
  }

  return (
    <div ref={host} className="erp-integration-diagram" data-integration-diagram={diagram.key} data-diagram-direction={direction || undefined} data-system-diagram={system || undefined} data-contract-sequence={embedded || undefined}>
      <WorkbenchSection
        className="erp-dev-integration__surface erp-integration-diagram__section"
        aria-label={diagram.title}
        tools={(
          <>
            <ViewControls
              label={diagram.title}
              heading={{ title: diagram.subject || diagram.title }}
              zoom={zoom}
              zoomMode={view.mode}
              minZoom={MERMAID_ZOOM.min}
              maxZoom={MERMAID_ZOOM.max}
              onFit={changeView}
              nextLayoutDirection={nextDirection}
              fixedLayoutReason={layouts ? undefined : system ? '系统架构按固定层级阅读' : '此图按固定顺序阅读'}
              onSwitchLayout={switchLayout}
              onZoom={(scale) => changeView('manual', scale)}
              onReset={() => changeView('reset')}
              fullscreen={fullscreen}
              fullscreenButtonRef={fullscreenButton}
              onFullscreen={toggleFullscreen}
              legendId={legendId}
              exportAction={{ onClick: exportSvg }}
            />
            {graph.nodes.length ? <ToolbarButton ref={directoryButton} aria-expanded={open === directoryKey} onClick={(event) => inspect(directoryKey, event.currentTarget)}>节点与关系</ToolbarButton> : null}
          </>
        )}
        footer={(
          <>
            <div className="erp-integration-diagram__footer">
              <p id={legendId} data-diagram-legend-target hidden={!legendVisible} className="erp-integration-diagram__legend">
                {system ? <span>{graph.nodes.length} 个节点 · {graph.relations.length} 条关系 · </span> : null}
                {diagram.legend}
              </p>
              {sourceInfo ? (
                <ToolbarButton ref={sourceButton} size="small" aria-expanded={open === sourceKey} onClick={(event) => inspect(sourceKey, event.currentTarget)}>图源说明</ToolbarButton>
              ) : null}
            </div>
            {renderFooterActions?.(captureReading)}
          </>
        )}
      >
        {diagram.description && <div className="erp-workbench-section__description">{diagram.description}</div>}
        {error ? <p className="erp-integration-diagram__message" role="alert">{error}</p> : null}
        <SplitLayout
          className="erp-integration-diagram__body"
          resizable
          active={!embedded}
          resizeRight
          label="调整图中详情宽度"
          controls={inspectorId}
          storageKey="plush_dev_integration_inspector_width"
          initial={(width) => Math.min(390, width * 0.29)}
          min={260}
          max={560}
          minOther={345}
          stackAt={620}
        >
          {/* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- 可聚焦画布用于滚动，事件委托给图中可用键盘操作的按钮。 */}
          <div
            ref={viewport}
            className="erp-integration-diagram__viewport erp-diagram-canvas"
            aria-label={`${diagram.title}画布`}
            role="region"
            tabIndex={0}
            data-panning={panning || undefined}
            data-integration-zoom={zoom}
            {...pointerHandlers}
            onClick={inspectMark}
            onKeyDown={inspectMark}
            onScroll={presentation ? rememberPresentation : undefined}
          >
            <div
              ref={drawing}
              className="erp-integration-diagram__drawing"
              style={{
                width: width * zoom,
                height: height * zoom,
                visibility: size.width && size.height ? undefined : 'hidden',
              }}
              // eslint-disable-next-line react/no-danger -- 本地图形渲染器转义所有内容，并复用相同 SVG 导出。
              dangerouslySetInnerHTML={{ __html: markup }}
            />
          </div>
          {/* eslint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
          {inline && open ? (
            <aside id={inspectorId} ref={inspector} className="erp-integration-diagram__inspector" role="dialog" aria-labelledby={titleId}>
              <header className="erp-integration-diagram__inspector-header">
                <h3 id={titleId}>{closeTitle}</h3>
                <Button ref={closeButton} type="text" size="small" icon={<CloseOutlined />} aria-label="关闭图中详情" onClick={onClose} />
              </header>
              <div className="erp-integration-diagram__inspector-body">{details}</div>
            </aside>
          ) : null}
        </SplitLayout>
      </WorkbenchSection>
      {inline ? null : (
        <AppPanel
          title={closeTitle}
          width="min(490px, 100vw)"
          open={Boolean(open)}
          closable={{ placement: 'end', 'aria-label': '关闭图中详情' }}
          onClose={onClose}
          afterOpenChange={afterOpenChange}
          getContainer={fullscreen ? () => host.current : undefined}
          destroyOnHidden
        >
          {details}
        </AppPanel>
      )}
    </div>
  )
}

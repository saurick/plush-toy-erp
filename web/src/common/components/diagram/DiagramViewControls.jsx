import React, { useRef, useState } from 'react'
import {
  ArrowsAltOutlined,
  ColumnWidthOutlined,
  DownloadOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  OneToOneOutlined,
  SwapOutlined,
  UnorderedListOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons'
import { Tooltip } from 'antd'
import { useDiagramLegendVisibility } from './useDiagramLegend.mjs'
import { DiagramHeading } from './DiagramNotationHelp.jsx'
import { DEFAULT_DIAGRAM_ZOOM_MODE, stepDiagramZoom } from './mermaidViewport.mjs'
import './diagramCanvas.css'

function DiagramControlButton({ tooltip, buttonRef, tooltipProps, children, ...buttonProps }) {
  const button = (
    <button
      ref={buttonRef}
      type="button"
      className="erp-diagram-view-controls__button"
      {...buttonProps}
    >
      {children}
    </button>
  )
  // Keep the popup anchored during toolbar reflow and inside the fullscreen surface.
  return (
    <Tooltip
      {...tooltipProps}
      title={tooltip}
      trigger={['hover', 'focus']}
      placement="bottom"
      getPopupContainer={(trigger) => trigger}
    >
      <span className="erp-diagram-view-controls__trigger">
        {button}
      </span>
    </Tooltip>
  )
}

export default function DiagramViewControls({
  label,
  notation,
  heading,
  zoom,
  zoomMode = DEFAULT_DIAGRAM_ZOOM_MODE,
  readingViewport,
  drawing,
  minZoom,
  maxZoom,
  onFit,
  nextLayoutDirection,
  fixedLayoutReason,
  onSwitchLayout,
  onZoom,
  proportionalZoom = false,
  onReset,
  exportAction,
  fullscreenControl,
  fullscreenButtonRef,
  fullscreenLabel = `全屏查看${label}`,
  exitFullscreenLabel = `退出${label}全屏`,
  disabled = false,
  fitDisabled = false,
}) {
  const { active: fullscreen, pane, toggle, error } = fullscreenControl
  // 工具栏换位前收起旧提示，不让它随按钮从原位置飞到全屏位置。
  const [hint, setHint] = useState(null)
  const action = pane ? (fullscreen ? '收起本栏图形' : '本栏展开') : (fullscreen ? '退出全屏' : '进入全屏')
  const legend = useDiagramLegendVisibility()
  // 全图没有滚动距离。记录同一张图的相对位置，让连续放大仍能看到刚才查阅的首末节点。
  const origin = useRef(null)
  const position = (viewport) => {
    const saved = origin.current
    const previous = saved?.drawing === drawing && saved?.fullscreen === fullscreen && saved?.nextLayoutDirection === nextLayoutDirection ? saved : null
    const width = viewport.scrollWidth - viewport.clientWidth
    const height = viewport.scrollHeight - viewport.clientHeight
    return {
      drawing,
      fullscreen,
      nextLayoutDirection,
      left: width ? viewport.scrollLeft / width : previous?.left ?? 0,
      top: height ? viewport.scrollTop / height : previous?.top ?? 0,
    }
  }
  const fit = (mode) => {
    if (readingViewport.current) origin.current = position(readingViewport.current)
    onFit(mode)
  }
  const zoomIn = (event) => {
    const pointer = event.detail > 0
    const area = readingViewport.current
    if (!area) return
    const point = position(area)
    changeZoom(1)
    requestAnimationFrame(() => {
      const viewport = readingViewport.current
      if (viewport !== area) return
      if (pointer) viewport.focus({ preventScroll: true })
      const selected = viewport.querySelector(
        '[data-design-node][data-selected], :is([data-graph-node], [data-map-node], [data-stage], [data-architecture-item], .node)[aria-pressed="true"]'
      )
      if (!selected) {
        viewport.scrollTo(point.left * (viewport.scrollWidth - viewport.clientWidth),
          point.top * (viewport.scrollHeight - viewport.clientHeight))
        return
      }
      const node = selected.getBoundingClientRect()
      const frame = viewport.getBoundingClientRect()
      viewport.scrollBy(node.left + node.width / 2 - frame.left - frame.width / 2,
        node.top + node.height / 2 - frame.top - frame.height / 2)
    })
  }
  if (!readingViewport || !onZoom) {
    throw new Error('图形工具栏需要缩放操作和画布定位目标。')
  }
  if (!exportAction?.onClick || !(fixedLayoutReason || (nextLayoutDirection && onSwitchLayout))) {
    throw new Error('图形工具栏需要导出操作，以及方向切换操作或固定方向说明。')
  }
  const legendVisible = legend.visible
  const legendLabel = legendVisible ? '隐藏图例' : '显示图例'
  const nextLayout = ['LR', 'RL'].includes(nextLayoutDirection) ? '横向' : '纵向'
  const changeZoom = (direction) => onZoom(stepDiagramZoom(zoom, direction, {
    min: minZoom,
    max: maxZoom,
    proportional: proportionalZoom,
  }))
  const exportLabel = exportAction.label || '导出 SVG'
  return (
    <div
      className="erp-diagram-view-controls"
      role="group"
      aria-label={`${label}视图操作`}
      data-diagram-mode={zoomMode}
      data-diagram-zoom={zoom}
      data-fullscreen={fullscreen ? 'true' : 'false'}
      data-diagram-scope={pane ? 'pane' : 'screen'}
    >
      {error && <span role="alert">{error}</span>}
      {notation && (
        <DiagramHeading {...heading} title={heading?.title || label} notation={notation} />
      )}
      <div className="erp-diagram-view-controls__actions">
        <div>
          <DiagramControlButton
            tooltip={fixedLayoutReason || `切换为${nextLayout}布局`}
            data-diagram-layout-action="toggle"
            aria-label={fixedLayoutReason ? `${label}：${fixedLayoutReason}` : `切换${label}为${nextLayout}布局`}
            disabled={disabled || fitDisabled || Boolean(fixedLayoutReason)}
            onClick={onSwitchLayout}
          >
            <SwapOutlined aria-hidden="true" />
          </DiagramControlButton>
          <DiagramControlButton
            tooltip="适应全图"
            data-diagram-zoom-action="fit-all"
            aria-label={`适应${label}全图`}
            aria-pressed={zoomMode === 'fit-all'}
            disabled={disabled || fitDisabled}
            onClick={() => fit('fit-all')}
          >
            <FullscreenOutlined aria-hidden="true" />
          </DiagramControlButton>
          <DiagramControlButton
            tooltip="适配宽度"
            data-diagram-zoom-action="fit"
            aria-label={`适配${label}宽度`}
            aria-pressed={zoomMode === 'fit-width'}
            disabled={disabled || fitDisabled}
            onClick={() => fit('fit-width')}
          >
            <ColumnWidthOutlined aria-hidden="true" />
          </DiagramControlButton>
        </div>
        <div>
          <DiagramControlButton
            tooltip="缩小"
            data-diagram-zoom-action="zoom-out"
            aria-label={`缩小${label}`}
            disabled={disabled || zoom <= minZoom}
            onClick={() => changeZoom(-1)}
          >
            <ZoomOutOutlined aria-hidden="true" />
          </DiagramControlButton>
          <span className="erp-diagram-view-controls__zoom-label" data-diagram-zoom-label>
            {Number((zoom * 100).toFixed(zoom < 0.01 ? 2 : 0))}%
          </span>
          <DiagramControlButton
            tooltip="放大"
            data-diagram-zoom-action="zoom-in"
            aria-label={`放大${label}`}
            disabled={disabled || zoom >= maxZoom}
            onClick={zoomIn}
          >
            <ZoomInOutlined aria-hidden="true" />
          </DiagramControlButton>
          <DiagramControlButton
            tooltip="重置 100%"
            data-diagram-zoom-action="reset"
            aria-label={`重置${label}为 100%`}
            aria-pressed={zoomMode === 'reset'}
            disabled={disabled}
            onClick={onReset}
          >
            <OneToOneOutlined aria-hidden="true" />
          </DiagramControlButton>
        </div>
        <div>
          <DiagramControlButton
            tooltip={legendLabel}
            aria-label={legendLabel}
            aria-pressed={legendVisible}
            data-diagram-legend-action="legend"
            buttonRef={legend.buttonRef}
            aria-controls={legend.legendId}
            disabled={disabled}
            onClick={() => {
              legend.setVisible(!legend.visible)
              onFit(DEFAULT_DIAGRAM_ZOOM_MODE)
            }}
          >
            <UnorderedListOutlined aria-hidden="true" />
          </DiagramControlButton>
          <DiagramControlButton
            tooltip={exportLabel}
            buttonRef={exportAction.buttonRef}
            data-diagram-export-action={exportAction.opensDialog ? 'options' : 'svg'}
            aria-label={exportLabel}
            aria-haspopup={exportAction.opensDialog ? 'dialog' : undefined}
            disabled={disabled || exportAction.disabled}
            onClick={exportAction.onClick}
          >
            <DownloadOutlined aria-hidden="true" />
          </DiagramControlButton>
          <DiagramControlButton
            buttonRef={fullscreenButtonRef}
            tooltip={action}
            tooltipProps={{
              open: hint === action,
              onOpenChange: (open) => setHint(open ? action : null),
              transitionName: '',
            }}
            data-diagram-fullscreen-action={fullscreen ? 'close' : 'open'}
            aria-label={pane ? action : fullscreen ? exitFullscreenLabel : fullscreenLabel}
            aria-pressed={fullscreen}
            onClick={() => {
              setHint(null)
              toggle()
            }}
          >
            {fullscreen ? <FullscreenExitOutlined aria-hidden="true" /> : <ArrowsAltOutlined aria-hidden="true" />}
          </DiagramControlButton>
        </div>
      </div>
    </div>
  )
}

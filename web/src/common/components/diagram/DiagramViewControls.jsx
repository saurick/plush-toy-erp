import React, { useRef } from 'react'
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
import { DEFAULT_DIAGRAM_ZOOM_MODE, DIAGRAM_READING_MODE, diagramReadingZoom, stepDiagramZoom } from './mermaidViewport.mjs'
import { useDiagramFont } from './useDiagramReadingZoom.js'
import './diagramCanvas.css'

function DiagramControlButton({ tooltip, buttonRef, children, ...buttonProps }) {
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
  readingCanvas,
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
  fullscreen,
  onFullscreen,
  fullscreenButtonRef,
  fullscreenLabel = `全屏查看${label}`,
  exitFullscreenLabel = `退出${label}全屏`,
  disabled = false,
  fitDisabled = false,
}) {
  const legend = useDiagramLegendVisibility()
  const fitting = zoomMode === 'fit-all' || zoomMode === 'fit-width'
  const { font } = useDiagramFont(readingCanvas, drawing, fitting && !disabled, zoom, fullscreen)
  const readingZoom = diagramReadingZoom(font * zoom, zoom)
  // 只有同一张图、同一方向和全屏状态下的滚动坐标可以复用。
  const origin = useRef(null)
  const fit = (mode) => {
    const viewport = readingViewport.current
    if (zoomMode === DIAGRAM_READING_MODE && viewport) {
      origin.current = { drawing, fullscreen, nextLayoutDirection, left: viewport.scrollLeft, top: viewport.scrollTop }
    }
    onFit(mode)
  }
  const read = () => {
    onFit(DIAGRAM_READING_MODE)
    requestAnimationFrame(() => {
      const viewport = readingViewport.current
      if (!viewport) return
      viewport.focus({ preventScroll: true })
      const selected = viewport.querySelector(
        '[data-design-node][data-selected], :is([data-graph-node], [data-map-node], [data-stage], [data-architecture-item], .node)[aria-pressed="true"]'
      )
      if (!selected) {
        const saved = origin.current
        if (saved && saved.drawing === drawing && saved.fullscreen === fullscreen && saved.nextLayoutDirection === nextLayoutDirection) {
          viewport.scrollTo(saved.left, saved.top)
        } else viewport.scrollTo(0, 0)
        return
      }
      const node = selected.getBoundingClientRect()
      const frame = viewport.getBoundingClientRect()
      viewport.scrollBy(node.left + node.width / 2 - frame.left - frame.width / 2,
        node.top + node.height / 2 - frame.top - frame.height / 2)
    })
  }
  if (!readingCanvas || !readingViewport) {
    throw new Error('图形工具栏需要用于测量字号的画布和放大阅读时的焦点目标。')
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
      data-fullscreen={fullscreen ? 'true' : 'false'}
    >
      {notation && (
        <DiagramHeading {...heading} title={heading?.title || label} notation={notation}>
          {/* 放大后保留工具位置，避免旁边的记法帮助移到指针下方挡住画布。 */}
          {!fitting && font && (
            <span className="erp-diagram-view-controls__read" aria-hidden="true">放大阅读</span>
          )}
          {fitting && !disabled && readingZoom && zoom < maxZoom && (
            <button
              type="button"
              className="erp-diagram-view-controls__read"
              data-diagram-reading-action="read"
              aria-label={`放大阅读${label}`}
              onClick={read}
            >
              放大阅读
            </button>
          )}
        </DiagramHeading>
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
            onClick={() => changeZoom(1)}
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
            tooltip={fullscreen ? '退出全屏' : '进入全屏'}
            data-diagram-fullscreen-action={fullscreen ? 'close' : 'open'}
            aria-label={fullscreen ? exitFullscreenLabel : fullscreenLabel}
            aria-pressed={fullscreen}
            onClick={onFullscreen}
          >
            {fullscreen ? <FullscreenExitOutlined aria-hidden="true" /> : <ArrowsAltOutlined aria-hidden="true" />}
          </DiagramControlButton>
        </div>
      </div>
    </div>
  )
}

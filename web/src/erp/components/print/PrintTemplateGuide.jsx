import React, { memo, useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { MinusOutlined, PlusOutlined } from '@ant-design/icons'
import MaterialPurchaseContractPaper from './MaterialPurchaseContractPaper.jsx'
import ProcessingContractPaper from './ProcessingContractPaper.jsx'
import { MaterialDetailPaper } from './MaterialDetailPaper.jsx'
import { ColorCardPaper } from './ColorCardPaper.jsx'
import { WorkInstructionPaper } from './WorkInstructionPaper.jsx'
import { computeMaterialPurchaseTotals } from '../../utils/materialPurchaseContractEditor.mjs'
import { printGuideSample } from './printGuideSamples.mjs'
import DocumentGuide, { DocumentGuideAnnotations } from '../DocumentGuide.jsx'
import { measureDocumentGuideRegion } from '../documentGuideGeometry.mjs'

const engineeringPapers = {
  'engineering-material-detail': MaterialDetailPaper,
  'engineering-color-card': ColorCardPaper,
  'engineering-work-instruction': WorkInstructionPaper,
}
const ignorePreviewChange = () => {}

function TemplatePaper({ template }) {
  if (template.key === 'material-purchase-contract') {
    return (
      <MaterialPurchaseContractPaper
        draft={template.sample}
        templateModesActive
        totals={computeMaterialPurchaseTotals(template.sample.lines, {
          merges: template.sample.merges,
        })}
      />
    )
  }
  if (template.key === 'processing-contract') {
    return (
      <ProcessingContractPaper contract={template.sample} lineSelectionMode />
    )
  }
  const Paper = engineeringPapers[template.key]
  return (
    <Paper
      draft={printGuideSample(template)}
      onFieldChange={ignorePreviewChange}
      onInstructionRowImageInputRef={ignorePreviewChange}
    />
  )
}

const TemplatePaperPreview = memo(TemplatePaper)

export function PrintDirectoryPaper({ template }) {
  return (
    <div className="erp-template-miniature" inert="" aria-hidden="true">
      <div className="erp-template-miniature__page">
        <TemplatePaperPreview template={template} />
      </div>
    </div>
  )
}

export default function PrintTemplateGuide({ template, action, children }) {
  const viewportRef = useRef(null)
  const paperRef = useRef(null)
  const anchor = useRef(null)
  const [layout, setLayout] = useState(null)
  const [zoom, setZoom] = useState(null)

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const paper = paperRef.current
    const updateLayout = () => {
      const width = paper.offsetWidth
      const height = paper.offsetHeight
      const style = getComputedStyle(viewport.firstElementChild)
      const availableWidth =
        viewport.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight)
      const availableHeight =
        viewport.clientHeight -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom)
      if (!width || !height || availableWidth <= 0 || availableHeight <= 0) {
        return
      }
      const scale =
        zoom ?? Math.min(availableWidth / width, availableHeight / height, 1)
      const paperRect = paper.getBoundingClientRect()
      const regions = template.guide.map(({ selector, separateTargets }) =>
        measureDocumentGuideRegion(
          paperRect,
          [...paper.querySelectorAll(selector)].map((target) =>
            target.getBoundingClientRect()
          ),
          separateTargets
        )
      )
      setLayout({
        fitWidth: width * Math.min(availableHeight / height, 1) + parseFloat(style.paddingRight),
        horizontal: width * scale > availableWidth + 1,
        width: width * scale,
        height: height * scale,
        scale,
        regions,
      })
    }
    updateLayout()
    const observer = new ResizeObserver(updateLayout)
    observer.observe(viewport)
    observer.observe(paper)
    template.guide.forEach(({ selector }) => {
      paper
        .querySelectorAll(selector)
        .forEach((target) => observer.observe(target))
    })
    return () => observer.disconnect()
  }, [template, zoom])

  useLayoutEffect(() => {
    anchor.current = null
    viewportRef.current.scrollTo(0, 0)
  }, [template])

  useLayoutEffect(() => {
    if (!anchor.current || layout?.scale !== zoom) return
    const viewport = viewportRef.current
    const bounds = viewport.getBoundingClientRect()
    const paper = paperRef.current.getBoundingClientRect()
    const { x, y } = anchor.current
    anchor.current = null
    viewport.scrollBy(
      paper.left + x * paper.width - bounds.left - viewport.clientWidth / 2,
      paper.top + y * paper.height - bounds.top - viewport.clientHeight / 2
    )
  }, [layout, zoom])

  const revealRegion = (index) => {
    const region = layout?.regions[index]
    if (!region) return
    const viewport = viewportRef.current
    const paper = paperRef.current.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    const shift = (start, end, space, edge) => {
      if (start >= 0 && end <= space) return 0
      // 条款占满矮屏时，仍须把同一分区末尾的签字与日期带入视口。
      if (end - start > space) return edge === 'end' ? end - space : start
      return start < 0 ? start : end - space
    }
    const dx = paper.left - bounds.left
    const dy = paper.top - bounds.top
    viewport.scrollBy(
      paper.width * (region.right - region.left) / 100 > viewport.clientWidth
        ? -viewport.scrollLeft
        : shift(dx + paper.width * region.left / 100, dx + paper.width * region.right / 100, viewport.clientWidth),
      shift(
        dy + paper.height * region.top / 100,
        dy + paper.height * region.bottom / 100,
        viewport.clientHeight,
        template.guide[index].revealEdge
      )
    )
  }

  const changeZoom = (direction) => {
    const viewport = viewportRef.current
    const bounds = viewport.getBoundingClientRect()
    const paper = paperRef.current.getBoundingClientRect()
    anchor.current = {
      x: (bounds.left + viewport.clientWidth / 2 - paper.left) / paper.width,
      y: (bounds.top + viewport.clientHeight / 2 - paper.top) / paper.height,
    }
    const current = layout?.scale ?? 1
    const step =
      direction > 0
        ? Math.floor(current * 4 + 0.001) + 1
        : Math.ceil(current * 4 - 0.001) - 1
    setZoom(Math.min(1.5, Math.max(0.25, step / 4)))
  }

  return (
    <section
      className="erp-template-guide"
      aria-label={`${template.title}模板说明`}
    >
      <div data-toolbar-surface="" className="erp-template-guide__toolbar" data-page-area="operations">
        <div className="erp-template-guide__heading">
          <h3 className="erp-template-guide__title">{template.title}</h3>
          <span>A4 纵向</span>
          <span>版式示意</span>
          <span className="erp-template-guide__summary">{template.summary}</span>
        </div>
        <div className="erp-print-center-heading-actions">
          <div
            className="erp-template-guide__zoom-controls"
            role="group"
            aria-label="纸面缩放"
          >
            <Button
              icon={<MinusOutlined aria-hidden="true" />}
              aria-label="缩小纸面"
              disabled={!layout || layout.scale <= 0.25}
              onClick={() => changeZoom(-1)}
            />
            <output aria-label="纸面缩放比例">
              {Math.round((layout?.scale ?? 1) * 100)}%
            </output>
            <Button
              icon={<PlusOutlined aria-hidden="true" />}
              aria-label="放大纸面"
              disabled={!layout || layout.scale >= 1.5}
              onClick={() => changeZoom(1)}
            />
            {zoom !== null && layout?.horizontal && (
              <>
                <Button onClick={() => viewportRef.current.scrollTo({ left: 0 })}>查看左侧</Button>
                <Button onClick={() => viewportRef.current.scrollTo({ left: viewportRef.current.scrollWidth })}>查看右侧</Button>
              </>
            )}
            <Button
              aria-pressed={zoom === null}
              onClick={() => {
                anchor.current = null
                viewportRef.current.scrollTo(0, 0)
                setZoom(null)
              }}
            >
              适合整页
            </Button>
          </div>
          {action}
        </div>
      </div>
      <div className="erp-print-center-workbench erp-print-center-workbench-card" data-page-area="content">
        {children}
        <div className="erp-print-center-preview-panel">
          <DocumentGuide
            fill
            parts={template.guide}
            fitLayout={zoom === null ? layout : null}
            onPartSelect={revealRegion}
          >
            {({ activeIndex, onSelect }) => (
              <div className="erp-template-guide__viewport" ref={viewportRef}>
                <div className="erp-document-guide__frame">
                  <div
                    className="erp-template-guide__thumbnail"
                    style={
                      layout
                        ? { width: layout.width, height: layout.height }
                        : undefined
                    }
                  >
                    {/* 复用正式纸面；inert 同时禁止鼠标、键盘和上传入口进入预览。 */}
                    <div
                      ref={paperRef}
                      className="erp-template-guide__paper"
                      inert=""
                      aria-hidden="true"
                      style={{
                        transform: `scale(${layout?.scale ?? 1})`,
                        visibility: layout ? 'visible' : 'hidden',
                      }}
                    >
                      <TemplatePaperPreview template={template} />
                    </div>
                    {layout && (
                      <DocumentGuideAnnotations
                        parts={template.guide}
                        regions={layout.regions}
                        activeIndex={activeIndex}
                        onSelect={onSelect}
                      />
                    )}
                  </div>
                </div>
              </div>
            )}
          </DocumentGuide>
        </div>
      </div>
    </section>
  )
}

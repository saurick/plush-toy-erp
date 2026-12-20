import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import AppModal from '@/common/components/modal/AppModal'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { downloadDiagramSvg } from '@/common/components/diagram/mermaidSvg.mjs'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import BusinessConnectionDiagram from './flow-state/BusinessConnectionDiagram.jsx'
import './flow-state/businessConnectionRules.css'

function Example({ title, children, controls }) {
  return (
    <section className="erp-interaction-example" aria-label={title}>
      <strong>{title}</strong>
      <div className="erp-interaction-example__stage">{children}</div>
      <div className="erp-interaction-example__controls">{controls}</div>
    </section>
  )
}

function SelectionExample({ rule, wire = false }) {
  const [selected, setSelected] = useState(null)
  const toggle = (item) => setSelected(item === selected ? null : item)
  const selection = wire ? { path: selected, onPath: toggle } : { node: selected, onNode: toggle }
  const feedback = wire
    ? selected && `${selected.label} → ${selected.to}`
    : selected && `已选中 · ${selected}`
  return (
    <Example
      title={wire ? '连线查看' : '节点选择'}
      controls={<span role="status">{feedback || (wire ? '点选连线查看条件' : '点选任一节点')}</span>}
    >
      <BusinessConnectionDiagram rule={rule} interaction={selection} />
    </Example>
  )
}

function RouteExample({ title, rule, trace = false }) {
  const [index, setIndex] = useState(0)
  const routes = trace ? [rule.paths[2], rule.paths[0]] : rule.paths
  const options = routes.map((path, value) => ({
    value, label: trace ? ['上游', '下游'][value] : path.label,
  }))
  return (
    <Example
      title={title}
      controls={<Segmented aria-label={title} options={options} value={index} onChange={setIndex} />}
    >
      <BusinessConnectionDiagram rule={rule} interaction={{ path: routes[index] }} />
    </Example>
  )
}

function ExpandExample({ rule }) {
  const [expanded, setExpanded] = useState(false)
  const [first] = rule.paths
  const overview = {
    ...rule,
    paths: [{ ...first, from: `${rule.paths.length} 项前置` }],
    example: `${rule.paths.length} 项前置（${first.label}）→ ${first.to}`,
  }
  return (
    <Example
      title="展开与收起"
      controls={(
        <Button size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起前置' : '展开前置'}
        </Button>
      )}
    >
      <BusinessConnectionDiagram rule={expanded ? rule : overview} />
    </Example>
  )
}

function LocateExample({ rule }) {
  const [zoom, setZoom] = useState(1)
  const viewport = useRef(null)
  const { pointerHandlers, panning } = useDiagramPan()
  const target = rule.paths[0].to
  const located = zoom > 1
  useLayoutEffect(() => {
    const area = viewport.current
    if (located) area.scrollLeft = area.scrollWidth - area.clientWidth
    if (zoom === 1) area.scrollTo(0, 0)
  }, [located, zoom])
  const controls = (
    <Button size="small" onClick={() => setZoom(located ? 1 : 2)}>
      {located ? '复位图形' : `定位${target}`}
    </Button>
  )
  return (
    <Example title="定位与复位" controls={controls}>
      <div
        ref={viewport}
        role="group"
        aria-label="节点定位"
        tabIndex={zoom > 1 ? 0 : undefined}
        className="erp-interaction-example__viewport"
        data-pan={zoom > 1 ? (panning ? 'dragging' : 'ready') : undefined}
        {...pointerHandlers}
      >
        <div style={{ width: `${zoom * 100}%` }}>
          <BusinessConnectionDiagram rule={rule} interaction={{ node: located ? target : null }} />
        </div>
      </div>
    </Example>
  )
}

// Export the preview with resolved theme colors so the file can be opened outside the workbench.
function exportExample(svg, title) {
  const copy = svg.cloneNode(true)
  const targets = copy.querySelectorAll('*')
  svg.querySelectorAll('*').forEach((element, index) => {
    const style = getComputedStyle(element)
    for (const key of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linejoin',
      'font-size', 'font-family', 'text-anchor', 'dominant-baseline']) {
      targets[index].style.setProperty(key, style.getPropertyValue(key))
    }
  })
  copy.setAttribute('width', svg.viewBox.baseVal.width)
  copy.setAttribute('height', svg.viewBox.baseVal.height)
  copy.style.backgroundColor = getComputedStyle(svg.parentElement).backgroundColor
  downloadDiagramSvg(copy, title)
}

function ExportExample({ rule }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const preview = useRef(null)
  const download = () => {
    try {
      exportExample(preview.current.querySelector('svg'), rule.label)
      setOpen(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <Example
      title="图形导出"
      controls={(
        <Button size="small" icon={<DownloadOutlined aria-hidden="true" />} onClick={() => { setFailed(false); setOpen(true) }}>
          预览导出
        </Button>
      )}
    >
      <BusinessConnectionDiagram rule={rule} />
      <AppModal title={`导出预览 · ${rule.label}`} open={open} onCancel={() => setOpen(false)} onOk={download} okText="下载 SVG" cancelText="取消">
        <div ref={preview} className="erp-interaction-example__preview">
          <BusinessConnectionDiagram rule={rule} />
        </div>
        {failed && <p role="alert">图形导出失败，请重试。</p>}
      </AppModal>
    </Example>
  )
}

function InteractionGallery({ ViewControls }) {
  if (!businessConnectionRules.size) return <p role="status">连线示例暂不可用，请核对业务节点驱动规范。</p>
  return (
    <section className="erp-interaction-gallery" aria-label="交互示例">
      <div className="erp-interaction-gallery__grid">
        <SelectionExample rule={businessConnectionRules.get('sequence')} />
        <SelectionExample rule={businessConnectionRules.get('branch')} wire />
        <RouteExample title="条件分支" rule={businessConnectionRules.get('branch')} />
        <RouteExample title="上下游追踪" rule={businessConnectionRules.get('loop')} trace />
        <RouteExample title="异常回接" rule={businessConnectionRules.get('exception-return')} />
        <ExpandExample rule={businessConnectionRules.get('join')} />
        <Example title="缩放与平移">
          <WorkbenchDiagramCanvas ViewControls={ViewControls} layout="example" title="缩放与平移" fixedLayoutReason="此示例按固定方向阅读">
            <BusinessConnectionDiagram rule={businessConnectionRules.get('supply')} />
          </WorkbenchDiagramCanvas>
        </Example>
        <LocateExample rule={businessConnectionRules.get('reference')} />
        <ExportExample rule={businessConnectionRules.get('parallel')} />
      </div>
    </section>
  )
}

export default function DevInteractionExamples() {
  return <DiagramViewer renderer={InteractionGallery} />
}

import { useRef, useState } from 'react'
import { Button } from 'antd'
import { ArrowsAltOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppModal from '@/common/components/modal/AppModal'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { bpmnSymbolTypes } from './flow-state/BpmnLegend.jsx'
import { ConnectionSample } from '@/common/components/diagram/DiagramConnections.jsx'
import { FLOW_LABELS } from '@/common/components/diagram/diagramConnections.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { downloadDiagramSvg } from '@/common/components/diagram/mermaidSvg.mjs'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import { useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import { BUSINESS_CONNECTION_RULES_ANCHOR } from '../config/devBusinessConnectionRules.mjs'
import { RuleSource } from './flow-state/BusinessConnectionRules.jsx'
import BusinessConnectionDiagram, { isLineageLink } from './flow-state/BusinessConnectionDiagram.jsx'
import { BUSINESS_EXAMPLE } from '../config/devVisualization.mjs'
import { ExampleHeading, ExampleLabel, ProjectConvention } from './LegendPurpose.jsx'
import DevConnectionDirections from './DevConnectionDirections.jsx'

const rules = [...businessConnectionRules.values()]
const processes = rules.filter((rule) => !isLineageLink(rule))
const relations = rules.filter(isLineageLink)
const prompts = {
  sequence: '点选节点或连线',
  parallel: '点选分支查看各自去向',
  join: '点选前置，核对同批汇合条件',
  'exception-return': '点选路径核对回接或终止',
  supply: '点选虚线查看供给内容',
  reference: '点选箭头追溯来源',
  correction: '点选连线查看纠正方式',
}

function pathOptions(rule) {
  if (rule.key === 'loop') {
    return [
      { value: 2, label: '上游' },
      { value: 0, label: '下游' },
      { value: 1, label: rule.paths[1].label },
    ]
  }
  if (['branch', 'exception-return'].includes(rule.key)) {
    return rule.paths.map(({ label }, value) => ({ value, label }))
  }
  return []
}

function describeSelection(paths, node, path) {
  if (path) return `${path.from} · ${path.label} → ${path.to}`
  if (!node) return ''
  const outgoing = paths.filter((item) => item.from === node)
  const incoming = paths.filter((item) => item.to === node)
  return [
    incoming.map((item) => item.from).join('、'),
    node,
    outgoing.map((item) => item.to).join('、'),
  ].filter(Boolean).join(' → ')
}

export function RuleExample({ rule, onOpen, current }) {
  const related = rule.key === current ||
    (current === 'parallel' && rule.key === 'join') ||
    (current === 'exclusive' && ['branch', 'loop', 'exception-return'].includes(rule.key)) ||
    (current === 'end' && rule.key === 'exception-return')
  const choices = pathOptions(rule)
  const [selection, setSelected] = useState()
  const recovery = rule.key === 'exception-return'
  const initial = recovery ? rule.paths.findIndex((path) => path.to === rule.paths[0].from) : choices[0]?.value
  const selected = selection === undefined ? initial : selection
  const node = typeof selected === 'string' ? selected : null
  const path = typeof selected === 'number' ? rule.paths[selected] : null
  const toggle = (value) => setSelected((current) => current === value ? null : value)
  const feedback = selection === undefined
    ? (recovery ? `返工子批回到${path.to}` : '')
    : describeSelection(rule.paths, node, path)
  const clear = (event) => {
    if (event.key === 'Escape' && selected !== null) {
      event.stopPropagation()
      setSelected(null)
    }
  }
  return (
    <div className="erp-interaction-example" role="region" aria-label={rule.label} data-related={related || undefined}>
      <dt data-connection-rule={rule.key}>
        <RuleSource anchor={rule.anchor}>{rule.label}</RuleSource>
        {onOpen && <Button
          size="small"
          type="text"
          icon={<ArrowsAltOutlined />}
          aria-label={`在查看器中打开${rule.label}`}
          aria-haspopup="dialog"
          onClick={() => onOpen({ rule, interaction: { node, path } })}
        />}
      </dt>
      <dd className="erp-interaction-example__stage">
        <BusinessConnectionDiagram
          rule={rule}
          interaction={{ node, path, onKeyDown: clear, onNode: toggle, onPath: (item) => toggle(rule.paths.indexOf(item)) }}
        />
      </dd>
      <dd className="erp-interaction-example__controls">
        {choices.length > 0 && (
          <Segmented
            aria-label={rule.label}
            size="small"
            options={choices}
            value={path ? selected : null}
            onKeyDown={clear}
            onChange={setSelected}
          />
        )}
        <span role="status" data-has-selection={Boolean(feedback)}>{feedback || prompts[rule.key]}</span>
      </dd>
    </div>
  )
}

// Export the preview with resolved theme colors so the file can be opened outside the workbench.
function exportExample(svg, title) {
  const copy = svg.cloneNode(true)
  const targets = copy.querySelectorAll('*')
  svg.querySelectorAll('*').forEach((element, index) => {
    const style = getComputedStyle(element)
    for (const key of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linejoin',
      'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline']) {
      targets[index].style.setProperty(key, style.getPropertyValue(key))
    }
  })
  // 独立打开 SVG 时仍能辨识示例，给标题留出画布外的空间，不改变图内坐标。
  const { x, y, width, height } = svg.viewBox.baseVal
  const headroom = 24
  copy.setAttribute('viewBox', `${x} ${y - headroom} ${width} ${height + headroom}`)
  copy.setAttribute('width', width)
  copy.setAttribute('height', height + headroom)
  const heading = document.createElementNS(copy.namespaceURI, 'text')
  heading.setAttribute('x', x + width / 2)
  heading.setAttribute('y', y - 8)
  heading.setAttribute('text-anchor', 'middle')
  heading.setAttribute('font-size', '12')
  heading.setAttribute('fill', getComputedStyle(svg).color)
  heading.textContent = `${BUSINESS_EXAMPLE} · ${title}`
  copy.prepend(heading)
  copy.style.backgroundColor = getComputedStyle(svg.parentElement).backgroundColor
  const description = document.createElementNS(copy.namespaceURI, 'desc')
  description.textContent = `${FLOW_LABELS[copy.dataset.notation]} · ${title}`
  copy.prepend(description)
  downloadDiagramSvg(copy, title)
}

function exampleLegend(rule) {
  if (isLineageLink(rule)) {
    return [{ label: rule.label, sample: <ConnectionSample kind={rule.key} notation="lineage" /> }]
  }
  const items = [{ label: '顺序流 · 办理方向', sample: <ConnectionSample kind="main" notation="bpmn" /> }]
  if (rule.paths.length > 1) {
    const gateway = ['parallel', 'join'].includes(rule.key) ? bpmnSymbolTypes.parallel : bpmnSymbolTypes.exclusive
    items.push({ label: gateway.name, sample: gateway.sample })
  }
  return items
}

export function ConnectionExampleViewer({ rule, interaction }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const preview = useRef(null)
  const exportTrigger = useRef(null)
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  const diagram = <BusinessConnectionDiagram rule={rule} interaction={interaction} />
  const closePreview = () => {
    close()
    setOpen(false)
  }
  const download = () => {
    try {
      exportExample(preview.current.querySelector('svg'), rule.label)
      closePreview()
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <DiagramViewer
        renderer={WorkbenchDiagramCanvas}
        diagramKind="gallery"
        legendItems={exampleLegend(rule)}
        notation={isLineageLink(rule) ? 'lineage' : 'bpmn'}
        layout="example"
        exportTriggerRef={exportTrigger}
        title={rule.label}
        heading={{ title: <><ExampleLabel /> {rule.label}</> }}
        fixedLayoutReason="此示例按固定方向阅读"
        download={() => {
          remember(exportTrigger.current)
          setFailed(false)
          setOpen(true)
        }}
      >
        {diagram}
      </DiagramViewer>
      <p className="erp-rule-description">{rule.description}</p>
      <AppModal
        title={<><ExampleLabel /> 导出预览 · {rule.label}</>}
        open={open}
        getContainer={document.fullscreenElement ?? undefined}
        onCancel={closePreview}
        focusTriggerAfterClose={false}
        afterOpenChange={afterOpenChange}
        onOk={download}
        okText="下载 SVG"
        cancelText="取消"
      >
        <div ref={preview} className="erp-interaction-example__preview">{diagram}</div>
        {failed && <p role="alert">图形导出失败，请重试。</p>}
      </AppModal>
    </>
  )
}

export default function DevInteractionExamples({ topic, current, buttonProps, onReset }) {
  const process = topic.value === 'bpmn'
  const flowLabel = FLOW_LABELS[topic.value]
  const [version, reset] = useState(0)
  const [example, setExample] = useState(null)
  if (!rules.length) return <p role="status">连线示例暂不可用，请核对业务节点驱动规范。</p>
  return (
    <>
      {!process && <DevConnectionDirections />}
      <section
        className="erp-connection-rule-list"
        data-gallery
        aria-label="连线规则"
        data-outcome-focus={current?.startsWith('outcome:') ? current.slice('outcome:'.length) : undefined}
      >
        <header>
          <ExampleHeading>
            {flowLabel} · {process ? `BPMN 流程片段 · ${processes.length} 类` : `数据血缘 · ${relations.length} 类`}
          </ExampleHeading>
          <span className="erp-rule-guide">
            {process && (
              <>
                <ProjectConvention>{topic.convention}</ProjectConvention>
                <button type="button" className="erp-rule-guide__key erp-rule-guide__pass" {...buttonProps('outcome:success')}>通过或恢复</button>
                <button type="button" className="erp-rule-guide__key erp-rule-guide__wait" {...buttonProps('outcome:warning')}>条件不足</button>
                <button type="button" className="erp-rule-guide__key erp-rule-guide__stop" {...buttonProps('outcome:danger')}>拒收或终止</button>
              </>
            )}
            点选节点或连线看去向
          </span>
          <RuleSource anchor={BUSINESS_CONNECTION_RULES_ANCHOR}>业务节点驱动规范</RuleSource>
          <ToolbarButton size="small" onClick={() => { onReset(); reset(version + 1) }}>重置示例</ToolbarButton>
        </header>
        <dl aria-label={process ? 'BPMN 流程片段' : '数据血缘'} key={version}>
          {(process ? processes : relations).map((item) => <RuleExample key={item.key} rule={item} current={current} onOpen={setExample} />)}
        </dl>
      </section>
      <AppModal
        title={example?.rule.label}
        open={Boolean(example)}
        onCancel={() => setExample(null)}
        width={720}
        footer={null}
        destroyOnHidden
      >
        {example && <ConnectionExampleViewer {...example} />}
      </AppModal>
    </>
  )
}

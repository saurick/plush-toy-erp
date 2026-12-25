import { useRef, useState } from 'react'
import { Button } from 'antd'
import { ArrowsAltOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppModal from '@/common/components/modal/AppModal'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { downloadDiagramSvg } from '@/common/components/diagram/mermaidSvg.mjs'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import { BUSINESS_CONNECTION_RULES_ANCHOR } from '../config/devBusinessConnectionRules.mjs'
import { RuleSource } from './flow-state/BusinessConnectionRules.jsx'
import BusinessConnectionDiagram, { isLineageLink } from './flow-state/BusinessConnectionDiagram.jsx'
import DevConnectionDirections from './DevConnectionDirections.jsx'

const rules = [...businessConnectionRules.values()]
const processes = rules.filter((rule) => !isLineageLink(rule))
const relations = rules.filter(isLineageLink)
const prompts = {
  sequence: '点选节点或连线',
  parallel: '点选分支查看各自去向',
  join: '点选前置，核对同批汇合条件',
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
  if (outgoing.length) return `${node} → ${outgoing.map((item) => item.to).join('、')}`
  return `${paths.filter((item) => item.to === node).map((item) => item.from).join('、')} → ${node}`
}

function RuleExample({ rule, onOpen }) {
  const choices = pathOptions(rule)
  const [selection, setSelected] = useState()
  const selected = selection === undefined ? choices[0]?.value : selection
  const node = typeof selected === 'string' ? selected : null
  const path = typeof selected === 'number' ? rule.paths[selected] : null
  const toggle = (value) => setSelected((current) => current === value ? null : value)
  const feedback = selection === undefined ? '' : describeSelection(rule.paths, node, path)
  const clear = (event) => {
    if (event.key === 'Escape' && selected !== null) {
      event.stopPropagation()
      setSelected(null)
    }
  }
  return (
    <div className="erp-interaction-example" role="region" aria-label={rule.label}>
      <dt data-connection-rule={rule.key}>
        <RuleSource anchor={rule.anchor}>{rule.label}</RuleSource>
        <Button
          size="small"
          type="text"
          icon={<ArrowsAltOutlined />}
          aria-label={`在查看器中打开${rule.label}`}
          aria-haspopup="dialog"
          onClick={() => onOpen({ rule, interaction: { node, path } })}
        />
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
  copy.setAttribute('width', svg.viewBox.baseVal.width)
  copy.setAttribute('height', svg.viewBox.baseVal.height)
  copy.style.backgroundColor = getComputedStyle(svg.parentElement).backgroundColor
  downloadDiagramSvg(copy, title)
}

function ExampleViewer({ rule, interaction }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const preview = useRef(null)
  const diagram = <BusinessConnectionDiagram rule={rule} interaction={interaction} />
  const download = () => {
    try {
      exportExample(preview.current.querySelector('svg'), rule.label)
      setOpen(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <DiagramViewer
        renderer={WorkbenchDiagramCanvas}
        diagramKind="gallery"
        notation={isLineageLink(rule) ? 'lineage' : 'bpmn'}
        layout="example"
        title={rule.label}
        fixedLayoutReason="此示例按固定方向阅读"
        download={() => { setFailed(false); setOpen(true) }}
      >
        {diagram}
      </DiagramViewer>
      <p className="erp-rule-description">{rule.description}</p>
      <AppModal
        title={`导出预览 · ${rule.label}`}
        open={open}
        getContainer={document.fullscreenElement ?? undefined}
        onCancel={() => setOpen(false)}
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

export default function DevInteractionExamples({ process }) {
  const [version, reset] = useState(0)
  const [example, setExample] = useState(null)
  if (!rules.length) return <p role="status">连线示例暂不可用，请核对业务节点驱动规范。</p>
  return (
    <>
      {!process && <DevConnectionDirections />}
      <section className="erp-connection-rule-list" data-gallery aria-label="连线规则">
        <header>
          <h3>{process ? `BPMN 流程片段 · ${processes.length} 类` : `数据血缘 · ${relations.length} 类`}</h3>
          <span className="erp-rule-guide">
            {process && (
              <>
                <span className="erp-rule-guide__pass">通过或恢复</span>
                <span className="erp-rule-guide__wait">条件不足</span>
                <span className="erp-rule-guide__stop">拒收或终止</span>
              </>
            )}
            点选节点或连线看去向
          </span>
          <RuleSource anchor={BUSINESS_CONNECTION_RULES_ANCHOR}>业务节点驱动规范</RuleSource>
          <ToolbarButton size="small" onClick={() => reset(version + 1)}>重置示例</ToolbarButton>
        </header>
        <dl aria-label={process ? 'BPMN 流程片段' : '数据血缘'} key={version}>
          {(process ? processes : relations).map((item) => <RuleExample key={item.key} rule={item} onOpen={setExample} />)}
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
        {example && <ExampleViewer {...example} />}
      </AppModal>
    </>
  )
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConnectionSample, StaticConnectionPath } from '@/common/components/diagram/DiagramConnections.jsx'
import { FLOW_LABELS } from '@/common/components/diagram/diagramConnections.mjs'
import { diagramNotations } from '@/common/components/diagram/diagramNotation.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import {
  architectureKeys,
  associationKeys,
  decisionKeys,
  entityKeys,
  materialReview,
  messageKeys,
  stateKeys,
  symbolKeys,
  transitionExample,
} from '../config/devLegendExamples.mjs'
import { integrationERD } from '../config/devIntegrationErdSource.mjs'
import { NotationMark } from './flow-state/BusinessChainSymbol.jsx'
import { BusinessChainLegendReference } from './flow-state/BusinessChainLegend.jsx'
import BpmnLegend, { bpmnSymbolTypes } from './flow-state/BpmnLegend.jsx'
import DevInteractionExamples from './DevInteractionExamples.jsx'
import { ExampleHeading, LegendGuideHeading } from './LegendPurpose.jsx'
import DevStateLegend from './DevStateLegend.jsx'
import { WorkbenchNotice } from './WorkbenchPattern.jsx'
import '../styles/dev-legend-examples.css'

const approvalKinds = new Set(materialReview.edges.map((edge) => edge.kind))
const bpmnExamples = {
  sequence: ['登记采购到货', '按实收行', '逐行待检'],
  conditional: ['核对齐套', '可领', '领料'],
  message: ['供应商', '发货通知', '采购方'],
  dataassociation: ['原采购订单', '作为输入', '登记到货'],
  association: ['入库条件', '说明对象', '仓库入库'],
  start: '收到采购申请',
  intermediate: '等待到货通知',
  end: '本次收货结束',
  task: '核对到货',
  user: '仓库登记实收',
  service: '系统计算待检数量',
  manual: '现场清点实物',
  subprocess: '逐行验收入库',
  timer: '等待约定交期',
  messageevent: '收到发货通知',
  boundary: '等待超时转人工跟进',
  exclusive: '按检验结果选择放行或拒收',
  parallel: '同时核对包装与数量',
  inclusive: '按需复核外观、尺寸或两者',
  pool: '供应商',
  lane: '仓库员',
  object: '采购到货单',
  store: '库存台账',
  annotation: '仅核对本次到货行',
}

export function examplesFor(topic, wires) {
  switch (topic) {
    case 'bpmn':
      if (!Object.keys(bpmnSymbolTypes).length) return []
      return Object.entries(bpmnExamples).map(([key, sample]) => ({
        key,
        ...bpmnSymbolTypes[key],
        ...(Array.isArray(sample) ? { from: sample[0], action: sample[1], to: sample[2] } : { example: sample }),
        notation: 'bpmn',
      }))
    case 'state':
      return stateKeys
    case 'symbols':
      return symbolKeys
    case 'drd':
      return decisionKeys()
    case 'entities':
      return entityKeys(integrationERD)
    case 'sequence':
      return messageKeys
    case 'system':
      return architectureKeys
    case 'lineage': {
      if (!wires.length || !businessConnectionRules.size) return []
      const data = wires.map(({ kind, label, appearance, meaning }) => {
        const rule = businessConnectionRules.get(kind)
        const [path] = rule.paths
        return {
          key: kind,
          kind,
          name: label,
          appearance,
          hint: meaning,
          notation: 'lineage',
          from: path.from,
          action: path.label,
          to: path.to,
          detail: rule.description,
        }
      })
      return [...data, ...associationKeys]
    }
    default:
      throw new Error('未登记的图例主题')
  }
}

function Sample({ item }) {
  if (item.sample) return item.sample
  if (item.example) return <NotationMark kind={item.key} />
  const line = <ConnectionSample kind={item.kind} notation={item.notation} />
  return item.appearance ? (
    <span role="img" aria-label={item.appearance} data-wire={item.kind}>
      {line}
    </span>
  ) : (
    line
  )
}

function Messages({ buttonProps, current }) {
  const [call] = messageKeys
  const area = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(area.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="erp-legend-plot erp-legend-messages">
      <strong className="erp-legend-lane">{call.from}</strong>
      <strong className="erp-legend-lane">{call.to}</strong>
      {messageKeys.map((item) => (
        <button
          type="button"
          key={item.key}
          data-returned={item.from === call.to}
          {...buttonProps(item.key)}
          data-lit={current === item.key}
        >
          <span className="erp-legend-message-label">{item.action}</span>
          <svg width="100%" height="16" ref={item === call ? area : undefined} aria-hidden="true">
            {width > 0 && <StaticConnectionPath edge={item} d={`M0 8 H${width}`} strokeWidth="1.7" />}
          </svg>
        </button>
      ))}
    </div>
  )
}

function Example({ item, reset, buttonProps, current }) {
  const state = item.notation === 'state'
  const sample = state ? transitionExample(item.kind) : item
  const field = item.notation === 'entities' && item.kind === 'main'
  return (
    <>
      <header>
        <ExampleHeading>{sample.source || item.name}</ExampleHeading>
        <span>{item.hint}</span>
        <ToolbarButton size="small" onClick={reset}>
          {state ? '返回工程用料审批' : '重置示例'}
        </ToolbarButton>
      </header>
      {item.notation === 'sequence' ? (
        <Messages buttonProps={buttonProps} current={current} />
      ) : (
        <div className="erp-legend-plot erp-legend-pair" data-example-type={item.notation} data-sample={item.key} data-related={current === item.key || undefined}>
          {item.example ? (
            <>
              <Sample item={item} />
              <strong className="erp-legend-pair__node">{item.example}</strong>
            </>
          ) : (
            <>
              <strong className="erp-legend-pair__node">
                {sample.from}
                {field && <small>PK 订单 ID</small>}
              </strong>
              <span className="erp-legend-link">
                {sample.action}
                <Sample item={item} />
              </span>
              <strong className="erp-legend-pair__node">
                {sample.to}
                {field && <small>FK 订单 ID</small>}
              </strong>
            </>
          )}
        </div>
      )}
      {!item.example && <p>{sample.detail || diagramNotations[item.notation].scope}</p>}
    </>
  )
}

export default function DevLegendExamples({ topic, wires }) {
  const type = topic.value
  const items = useMemo(() => examplesFor(type, wires), [type, wires])
  const process = type === 'bpmn'
  const state = type === 'state'
  const [selection, setSelection] = useState([])
  const [preview, setPreview] = useState(null)
  const [focus, setFocus] = useState(null)
  const root = useRef(null)
  const current = preview ?? selection[0]
  const selected = items.find((item) => item.key === current)
  const approval = state && (!selected || approvalKinds.has(current))
  const sample = selected || (type === 'sequence' ? items[0] : null)
  const reset = () => {
    // 返回按钮和独立示例会被卸载，先把键盘焦点还给发起选择的线样。
    const panel = root.current
    if (panel?.querySelector('.erp-legend-example')?.contains(document.activeElement) && !approval) {
      panel.querySelector('[data-legend-key][aria-pressed="true"]')?.focus({ preventScroll: true })
    }
    setPreview(null)
    setSelection([])
    setFocus(null)
  }
  const pick = (key) => {
    setFocus(null)
    setPreview(null)
    setSelection(!focus && selection.includes(key) ? selection.filter((item) => item !== key) : [key])
  }
  const togglePath = (key) => {
    // 点选单条线期间，原来的多选只留给 Esc 恢复。主动选分类时按当前可见勾选处理。
    if (focus || !approvalKinds.has(key) || selection.some((kind) => !approvalKinds.has(kind))) {
      pick(key)
      return
    }
    setPreview(null)
    setSelection(selection.includes(key) ? selection.filter((value) => value !== key) : [...selection, key])
  }
  const buttonProps = (key, choose = pick) => ({
    'aria-pressed': !focus && selection.includes(key),
    'data-related': preview === key || undefined,
    onPointerEnter: (event) => { if (event.pointerType !== 'touch') setPreview(key) },
    onPointerLeave: () => setPreview(null),
    onFocus: (event) => { if (event.currentTarget.matches(':focus-visible')) setPreview(key) },
    onBlur: () => setPreview(null),
    onClick: () => choose(key),
  })
  // 悬停不移动焦点，Esc 可能从图例之外发出。
  useEffect(() => {
    if (!preview) return
    const cancel = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setPreview(null)
      setFocus(null)
      setSelection([])
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [preview])
  const clear = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    // 方向示例、流程片段和弹窗各自管理退出，不清除上方图例的选择。
    if (!event.currentTarget.contains(event.target) || !event.target.closest('.erp-legend-panel, .erp-bpmn-legend, .erp-rule-guide')) return
    if (focus && !preview) setFocus(null)
    else reset()
  }
  if (!items.length) {
    return (
      <WorkbenchNotice tone="error" title={`${topic.label}图例暂不可用`} description="请核对图例规范和来源资料。" />
    )
  }
  return (
    <div ref={root} className="erp-notation-guide" data-topic={type} onKeyDown={clear}>
      {process ? (
        <BpmnLegend buttonProps={buttonProps} />
      ) : (
        <section className="erp-legend-panel" aria-label={type === 'lineage' ? '基础线型' : `${topic.label}图例`}>
          <LegendGuideHeading topic={topic} notation={selected?.notation || type}>
            {type === 'lineage' && (
              <>
                <strong>{FLOW_LABELS.lineage} · 基础线型 · {wires.length} 种</strong>
                <span>对象关联与待核对 · {associationKeys.length} 种</span>
              </>
            )}
          </LegendGuideHeading>
          <div className="erp-legend-keys" style={{ '--legend-columns': Math.min(items.length, 5) }}>
            {items.map((item) => (
              <button
                type="button"
                key={item.key}
                data-legend-key={item.key}
                {...buttonProps(item.key)}
              >
                <span>
                  <Sample item={item} />
                  <strong>{item.name}</strong>
                </span>
                <small>{item.hint}</small>
              </button>
            ))}
          </div>
        </section>
      )}
      {(state || sample) && (
        <div
          className="erp-legend-panel erp-legend-example"
          data-example-key={approval ? 'review' : sample.key}
          data-preview={preview || undefined}
          data-locked={selection.join(' ') || undefined}
        >
          {state ? (
            <DevStateLegend
              selection={selection}
              preview={preview}
              buttonProps={buttonProps}
              focus={focus}
              select={(key) => setFocus(key === focus ? null : key)}
              toggle={togglePath}
              reset={reset}
            >
              {!approval && <Example item={sample} reset={reset} buttonProps={buttonProps} current={current} />}
            </DevStateLegend>
          ) : (
            <Example item={sample} reset={reset} buttonProps={buttonProps} current={current} />
          )}
        </div>
      )}
      {(process || type === 'lineage') && <DevInteractionExamples topic={topic} current={current} buttonProps={buttonProps} onReset={reset} />}
      {type === 'symbols' && <BusinessChainLegendReference />}
    </div>
  )
}

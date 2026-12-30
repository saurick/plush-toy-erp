import { useId, useRef, useState } from 'react'
import { ExampleLabel } from './LegendPurpose.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { StaticConnectionPath } from '@/common/components/diagram/DiagramConnections.jsx'

const directions = [
  {
    key: 'one',
    title: '单向',
    from: '申请人',
    to: '审批人',
    kind: 'main',
    hint: '沿箭头看去向',
    action: '提交',
    detail: '申请人把申请交给审批人。这条线只表示提交。',
  },
  {
    key: 'both',
    title: '双向',
    from: '系统甲',
    to: '系统乙',
    kind: 'main',
    bidirectional: true,
    hint: '同一动作往来',
    action: '同步',
    detail: '两套系统都可以向对方同步商品资料。两个方向都表示同步，可以共用一条线。',
  },
  {
    key: 'round',
    title: '往返分开画',
    from: '申请人',
    to: '审批人',
    kind: 'main',
    hint: '提交与退回',
    action: '提交',
    back: { key: 'reject', kind: 'exception', action: '退回' },
    detail: '申请人提交申请，审批人可以退回给申请人修改。提交和退回各有自己的条件，分开画。',
  },
  {
    key: 'none',
    title: '无向',
    from: '采购',
    to: '质检',
    kind: 'association',
    hint: '关联无先后',
    action: '协作',
    detail: '采购与质检有协作关系。无箭头实线不指定办理顺序，也不表示双方互传数据。',
  },
  {
    key: 'pending',
    title: '待核对',
    from: '到货单',
    to: '采购单',
    kind: 'pending',
    hint: '关系待确认',
    action: '待核对',
    detail: '还需核实到货单是否对应这张采购单。确认前，不能沿点线判断来源或去向。',
  },
]

function DirectionSketch({ item, detailed = false }) {
  const width = detailed ? 116 : 48
  const height = detailed ? 52 : 32
  const y = item.back ? height / 4 : height / 2
  return (
    <span className="erp-direction__sketch" data-detailed={detailed || undefined}>
      <span>{item.from}</span>
      <span className="erp-direction__wire">
        {detailed && <small>{item.action}</small>}
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <StaticConnectionPath edge={item} d={`M0 ${y} H${width}`} strokeWidth="1.8" />
          {item.back && <StaticConnectionPath edge={item.back} d={`M${width} ${height - y} H0`} strokeWidth="1.8" />}
        </svg>
        {detailed && item.back && <small>{item.back.action}</small>}
      </span>
      <span>{item.to}</span>
    </span>
  )
}

export default function DevConnectionDirections() {
  const [active, setActive] = useState(null)
  const [preview, setPreview] = useState(null)
  const shown = preview || active
  const trigger = useRef(null)
  const id = useId()
  const close = () => {
    if (active) trigger.current?.focus({ preventScroll: true })
    setPreview(null)
    setActive(null)
  }
  const onKeyDown = (event) => {
    if (shown && event.key === 'Escape') {
      event.stopPropagation()
      close()
    }
  }
  return (
    <section className="erp-direction" aria-label="箭头怎么读">
      <header>
        <ExampleLabel />
        <strong>箭头怎么读</strong>
        <span>点选图示核对方向与含义</span>
      </header>
      <div className="erp-direction__row">
        {directions.map((item) => (
          <button
            key={item.key}
            type="button"
            className="erp-direction__item"
            aria-controls={shown === item ? id : undefined}
            data-related={preview === item || undefined}
            onPointerEnter={(event) => { if (event.pointerType !== 'touch') setPreview(item) }}
            onPointerLeave={() => setPreview(null)}
            onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setPreview(item) }}
            onBlur={() => setPreview(null)}
            aria-pressed={active === item}
            aria-expanded={shown === item}
            onKeyDown={onKeyDown}
            onClick={(event) => {
              setPreview(null)
              trigger.current = event.currentTarget
              setActive(active === item ? null : item)
            }}
          >
            <strong>{item.title}</strong>
            <DirectionSketch item={item} />
            <span className="erp-direction__hint">{item.hint}</span>
          </button>
        ))}
      </div>
      {shown && (
        <div id={id} className="erp-direction__detail" aria-live="polite">
          <DirectionSketch detailed item={shown} />
          <p>{shown.detail}</p>
          <ToolbarButton onKeyDown={onKeyDown} onClick={close}>收起</ToolbarButton>
        </div>
      )}
    </section>
  )
}

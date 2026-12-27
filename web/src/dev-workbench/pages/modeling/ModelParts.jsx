import { useRef, useLayoutEffect } from 'react'
import { RightOutlined } from '@ant-design/icons'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'

export const opts = (items) => items.map(([value, label]) => ({ value, label }))
export const options = (items) => items.map((x) => ({ value: x.key, label: x.label }))
export const LinkRow = ({ children, sub, onClick, extra, ...rest }) => (
  <button type="button" {...rest} className="erp-model-link" onClick={onClick}>
    <span>
      {children}
      {sub && <small>{sub}</small>}
    </span>
    {extra}
    <RightOutlined />
  </button>
)
export const Slice = ({ title, children, more }) => (
  <section className="erp-model-slice">
    <div className="erp-model-row erp-model-apart">
      <h3>{title}</h3>
      {more}
    </div>
    {children}
  </section>
)
export const TextRow = ({ title, children }) => (
  <div className="erp-model-fact">
    <span>{title}</span>
    <div>{children}</div>
  </div>
)
export function Split({ left, children, width = 316, archive = false }) {
  return (
    <SplitLayout
      resizable
      data-workbench-area="content"
      className="erp-model-split"
      min={archive ? 314 : 236}
      max={archive ? 860 : 540}
      initial={archive ? null : width}
      initialRatio={archive ? 0.34 : undefined}
      stackAt={720}
      minOther={archive ? 415 : 460}
      label="调整目录宽度"
      controls="model-directory"
    >
      <aside
        className="erp-model-side"
        id="model-directory"
        aria-label={archive ? '建模清单' : undefined}
      >
        {left}
      </aside>
      <section className="erp-model-detail" data-pane="detail">
        {children}
      </section>
    </SplitLayout>
  )
}
export function ModelTopicDirectory({ items, value, onPick, title }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const area = ref.current
    const item = area?.querySelector('button[aria-pressed=true]')
    if (
      item &&
      (item.offsetTop < area.scrollTop ||
        item.offsetTop + item.clientHeight > area.scrollTop + area.clientHeight)
    ) {
      area.scrollTop = Math.max(0, item.offsetTop - area.clientHeight / 3)
    }
  }, [value])
  return (
    <>
      <div className="erp-model-row erp-model-apart erp-model-dir-head">
        <h3>{title}</h3>
        <small>{items.length} 项</small>
      </div>
      <div ref={ref} className="erp-model-directory" data-scroll="catalog">
        {items.map((item) => (
          <button
            type="button"
            aria-pressed={value === item.key}
            key={item.key}
            onClick={() => onPick(item.key)}
          >
            {item.label}
            {item.sub && <small>{item.sub}</small>}
          </button>
        ))}
      </div>
    </>
  )
}

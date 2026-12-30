import { useLayoutEffect, useRef } from 'react'
import { Tag } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { reviewStatuses } from '../../config/devModelReview.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'

export function Result({ status }) {
  const [label, color] = reviewStatuses[status]
  return <Tag color={color}>{label}</Tag>
}
export function ReviewSplit({ ratio, title, left, children, identity }) {
  const detail = useRef(null)
  useLayoutEffect(() => {
    detail.current?.scrollTo(0, 0)
  }, [identity])
  return (
    <SplitLayout
      resizable
      data-workbench-area="content"
      className="erp-model-split erp-review-split"
      min={385}
      max={1260}
      minOther={350}
      initialRatio={ratio}
      stackAt={765}
      label="调整核对分栏宽度"
      controls="review-list"
    >
      <section className="erp-model-side" id="review-list" aria-label={title}>
        {left}
      </section>
      <section ref={detail} className="erp-model-detail" aria-label="当前选择详情">
        {children}
      </section>
    </SplitLayout>
  )
}
export function ReviewTable({ label, columns, rows, active, onSelect, render }) {
  const scroller = useRef(null)
  useLayoutEffect(() => {
    const el = scroller.current
    const row = el.querySelector('[aria-selected="true"]')
    if (!row) {
      el.scrollTop = 0
      return
    }
    const box = el.getBoundingClientRect()
    const current = row.getBoundingClientRect()
    const top = box.top + el.querySelector('thead').offsetHeight
    if (current.top < top) el.scrollTop += current.top - top
    else if (current.bottom > box.bottom) el.scrollTop += current.bottom - box.bottom
  }, [active, rows.length])
  return (
    <div className="erp-review-scroll" ref={scroller}>
      <AppReadTable className="erp-review-table" aria-label={label}>
        <colgroup>
          {columns.map(([name, width]) => (
            <col key={name} style={width ? { width } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map(([name]) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={row.key}
              aria-selected={onSelect ? active === row.key : undefined}
              {...(onSelect ? recordRowAction(() => onSelect(row), { title: row.label }) : {})}
            >
              {render(row, i).map((value, j) => (
                <td key={columns[j][0]}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
}
export function NodeNames({ ids }) {
  if (!ids.length) return <span>没有直接登记的办理动作</span>
  const nodes = ids.map((id) => modelLibrary.byId.get(id))
  return nodes.map((node, index) => {
    if (!node) return '引用已失效'
    const repeated = nodes.some((other, i) => i !== index && other?.label === node.label)
    return repeated ? `${node.label}（${node.variantLabel || node.chainLabel}）` : node.label
  }).join('、')
}
export function ClearFilter({ onClear, children }) {
  return (
    <div className="erp-review-empty">
      <span>{children || '当前条件没有匹配项'}</span>
      <ToolbarButton onClick={onClear}>清除筛选</ToolbarButton>
    </div>
  )
}

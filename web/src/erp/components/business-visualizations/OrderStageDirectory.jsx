import React, { useLayoutEffect, useRef, useState } from 'react'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { activeFormSectionIndex } from '../../utils/businessFormSections.mjs'
import { progressStages } from '../../utils/businessProgress.mjs'

function stageBrief(stage, row, access) {
  switch (stage.key) {
    case 'engineering':
      return row.engineering_total ? `${row.engineering_ready}/${row.engineering_total}` : stage.text
    case 'materials':
      return access.production && row.material_total
        ? `${row.material_total - row.material_pending}/${row.material_total}`
        : stage.text
    case 'production':
      return access.production ? `${row.production_orders} 单` : stage.text
    case 'quality':
      if (!access.wip) return stage.text
      if (row.waiting_batches && row.rejected_batches) return `${row.waiting_batches + row.rejected_batches} 批需查`
      return row.waiting_batches || row.rejected_batches ? stage.text : ''
    case 'shipment':
      if (row.delivery_known && row.ordered_quantity === null && Number.isSafeInteger(row.delivered_line_count)) {
        return `${row.delivered_line_count}/${row.product_count}`
      }
      return stage.percent === undefined ? '' : `${Math.round(stage.percent)}%`
    default:
      return ''
  }
}

// 目录只定位业务追溯的现有段落。同单任务和流程使用独立页签。
export default function OrderStageDirectory({ data, scrollRef }) {
  const [current, setCurrent] = useState('engineering')
  const target = useRef(null)
  const { row, access } = data
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return undefined
    const nodes = [...scroll.querySelectorAll('[data-progress-stage]')]
    const update = () => {
      const { top } = scroll.getBoundingClientRect()
      const tops = nodes.map((n) => n.getBoundingClientRect().top - top + scroll.scrollTop)
      const index = activeFormSectionIndex(tops, scroll.scrollTop, scroll.clientHeight, scroll.scrollHeight)
      // 最后两个短段可能共用同一个滚动终点，保留明确点选的段落。
      if (target.current && Math.abs(target.current.top - scroll.scrollTop) < 1) return
      target.current = null
      if (nodes[index]) setCurrent(nodes[index].dataset.progressStage)
    }
    scroll.addEventListener('scroll', update)
    const observer = new ResizeObserver(update)
    observer.observe(scroll)
    nodes.forEach((node) => observer.observe(node))
    update()
    return () => {
      observer.disconnect()
      scroll.removeEventListener('scroll', update)
    }
  }, [data, scrollRef])
  const goTo = (key) => {
    const scroll = scrollRef.current
    const item = scroll?.querySelector(`[data-progress-stage="${key}"]`)
    if (!item) return
    scroll.scrollTop += item.getBoundingClientRect().top - scroll.getBoundingClientRect().top
    target.current = { top: scroll.scrollTop }
    setCurrent(key)
  }
  return (
    <Directory title={null} collapsible={false} aria-label="定位到阶段" className="erp-order-stage-directory">
      {progressStages(row, access).map((stage) => {
        const brief = stageBrief(stage, row, access)
        const tone = stage.key === 'quality' ? 'erp-progress-danger' : 'erp-progress-warning'
        return (
          <DirectoryItem
            key={stage.key}
            aria-current={current === stage.key ? 'location' : undefined}
            aria-label={`定位到${stage.label}`}
            onClick={() => goTo(stage.key)}
          >
            <span>{stage.label}</span>
            {brief && <small className={stage.tone === 'is-attention' ? tone : undefined}>{brief}</small>}
          </DirectoryItem>
        )
      })}
    </Directory>
  )
}

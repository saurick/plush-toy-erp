// 仅合并拖动范围内的辅助测量。左右栏与可见浮层仍逐帧响应。
const active = new Map()
export const SPLIT_RESIZE_START = 'app:split-resize-start'

export function beginSplitResize(root) {
  const pending = new Set()
  // 宽表本来就按内容宽度排版。拖动时让外框负责裁切，避免每帧通知所有单元格。
  // 已横向滚动、右侧有固定列或存在纵向滚动条时须保留原生滚动视口。
  const tables = []
  for (const table of root.querySelectorAll('[data-split-table] .ant-table')) {
    const body = table.querySelector('.ant-table-body, .ant-table-content')
    if (!body || !body.clientWidth || body.scrollLeft || body.scrollWidth <= body.clientWidth ||
      body.scrollHeight > body.clientHeight + 1 || table.querySelector('.ant-table-cell-fix-right')) continue
    tables.push({ table, minWidth: table.style.minWidth, width: body.scrollWidth })
  }
  for (const { table, width } of tables) table.style.minWidth = `${width}px`
  active.set(root, pending)
  root.dispatchEvent(new root.ownerDocument.defaultView.Event(SPLIT_RESIZE_START, { bubbles: true }))
  return () => {
    for (const { table, minWidth } of tables) table.style.minWidth = minWidth
    active.delete(root)
    for (const schedule of pending) schedule()
    pending.clear()
  }
}

export function deferSplitMeasure(node, schedule) {
  for (const [root, pending] of active) {
    if (node === root.ownerDocument || root.contains(node)) {
      pending.add(schedule)
      return true
    }
  }
  return false
}

// 保留行和单元格的表格语义，只有查阅记录才绑定。复制文字和操作内嵌控件不打开记录。
export function recordRowAction(open, { title = '单击或按 Enter、空格查看详情', popup = true } = {}) {
  return {
    tabIndex: 0,
    title,
    'data-row-action': true,
    'aria-haspopup': popup ? 'dialog' : undefined,
    onClick(event) {
      const row = event.currentTarget
      if (event.defaultPrevented || event.detail > 1 || event.target.closest('tr') !== row ||
        event.target.closest('button, a, input, label, select, textarea, summary, [contenteditable=true], [role=button], [role=checkbox], [role=combobox], .ant-table-selection-column') ||
        row.ownerDocument.getSelection()?.toString()) return
      // 分栏打开前记住实际发起行，供关闭时恢复焦点。
      row.focus({ preventScroll: true })
      open(row, event)
    },
    onKeyDown(event) {
      if (event.defaultPrevented || event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
      event.preventDefault()
      if (!event.repeat) open(event.currentTarget, event)
    },
  }
}

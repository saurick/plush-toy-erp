// Keep row shortcuts compatible with controls and text selection. The marked
// entry remains the keyboard and focus target when the details close.
export function openWorkflowTaskRow(event, onOpen) {
  const row = event.currentTarget
  // A click from portaled content can bubble through the React tree to the row.
  if (event.defaultPrevented || !row.contains(event.target)) return
  if (event.target.closest('button, a, input, textarea, select, label, summary, [role="button"], [role="link"], [role="combobox"], .erp-business-image-thumbnail, .erp-product-gallery')) return
  const selection = row.ownerDocument.getSelection()
  if (selection && !selection.isCollapsed && (row.contains(selection.anchorNode) || row.contains(selection.focusNode))) return
  row.querySelector('[data-task-entry]')?.focus({ preventScroll: true })
  onOpen()
}

// Keep row shortcuts compatible with controls and text selection. The marked
// entry remains the keyboard and focus target when the drawer closes.
export function openWorkflowTaskRow(event, onOpen) {
  const row = event.currentTarget
  // A click from portaled content can bubble through the React tree to the row.
  if (!row.contains(event.target) || event.target.closest('button, a, input, textarea, select, label, summary, [role="button"], [role="link"], [role="combobox"]')) return
  const selection = row.ownerDocument.getSelection()
  if (selection && !selection.isCollapsed && row.contains(selection.anchorNode)) return
  row.querySelector('[data-task-entry]')?.focus({ preventScroll: true })
  onOpen()
}

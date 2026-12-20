export async function selectLineItem(row) {
  const editor = row.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " erp-line-editor ")][1]')
  if (!(await editor.count()) || !(await row.getAttribute('tabindex'))) return null
  await row.locator('.erp-editable-line-group__sequence, .erp-task-line-card__heading').click({ position: { x: 2, y: 2 } })
  return editor
}

export async function clickLineItemAction(row, name, { exact = typeof name === 'string' } = {}) {
  const editor = await selectLineItem(row)
  const scope = editor ? editor.locator('.erp-line-editor__action-host') : row
  await scope.getByRole('button', { name, exact }).click()
}

export async function revealLineItemDetails(row) {
  const toggle = row.locator('.erp-line-editor__details-toggle[aria-expanded="false"]')
  if (await toggle.count()) await toggle.click()
  const details = row.locator('.erp-line-item-table__details-row, .erp-compact-field-table__details, .erp-contact-editor__note-editor, .erp-line-item-details').first()
  await details.waitFor({ state: 'visible' })
}

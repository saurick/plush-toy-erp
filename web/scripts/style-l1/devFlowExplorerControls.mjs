export const layoutTrigger = (scope) => scope.getByRole('button', { name: /^(展开后)?布局：/u })
export const grainControl = (scope) => scope.getByRole('radiogroup', { name: '展示粒度', exact: true })

export async function chooseGranularity(scope, name) {
  const radio = grainControl(scope).getByRole('radio', { name, exact: true })
  await radio.locator('xpath=ancestor::label[1]').click()
}

export async function chooseLayout(scope, label) {
  const trigger = layoutTrigger(scope)
  await trigger.click()
  const panel = trigger.page().getByRole('dialog', { name: /^(展开后)?布局$/u })
  await panel.getByRole('radio', { name: label, exact: true }).locator('xpath=ancestor::label[1]').click()
  await panel.getByRole('button', { name: '关闭布局面板' }).click()
  await panel.waitFor({ state: 'hidden' })
}

export async function chooseChainScope(page, label) {
  await page.getByRole('button', { name: /^流程范围：/u }).click()
  const panel = page.getByRole('dialog', { name: '选择流程范围', exact: true })
  await panel.getByRole('button', { name: label, exact: true }).click()
  await panel.waitFor({ state: 'hidden' })
}

export async function chooseExplorerAction(editor, name) {
  await editor.getByRole('button', { name, exact: true }).click()
}

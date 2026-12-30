import assert from 'node:assert/strict'

export async function returnFromMobileTaskAction(page) {
  await page.getByTestId('mobile-task-action-screen').waitFor()
  await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回任务详情', exact: true }).click()
  await page.getByTestId('mobile-task-detail-screen').waitFor()
}

export async function openMobileTaskView(page, name, gesture = 'click') {
  const tasks = page.getByTestId('mobile-role-nav-tasks')
  if (await tasks.getAttribute('aria-selected') !== 'true') await tasks[gesture]()
  const group = page.getByRole('tablist', { name: '任务状态', exact: true })
  const tab = group.getByRole('tab', { name: new RegExp(`^${name}`, 'u') })
  await tab[gesture]()
  assert.equal(await tab.getAttribute('aria-selected'), 'true')
  assert.equal(await tasks.getAttribute('aria-current'), 'page')
  assert.equal(await page.getByTestId('mobile-role-bottom-nav').getByRole('tab', { name: '风险' }).count(), 0)
}

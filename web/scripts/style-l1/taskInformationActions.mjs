import { waitForFiniteAnimations } from './browserReadiness.mjs'

export async function openTaskData(page) {
  const info = page.locator('.workflow-task-information:visible')
  const trigger = info.locator('button').filter({ hasText: /^任务资料$/u })
  await trigger.click()
  await info.getByRole('region', { name: '业务资料', exact: true }).waitFor()
  await info.locator('.workflow-task-info-card__details').waitFor()
  await waitForFiniteAnimations(page)
}

export async function returnFromTaskData(page, motionScope) {
  const info = page.locator('.workflow-task-information:visible')
  const tabs = info.getByRole('tablist', { name: '任务查阅', exact: true })
  if (await tabs.count()) {
    const history = tabs.getByRole('tab', { name: '任务追溯', exact: true })
    await history.click()
    await history.and(page.locator(':focus')).waitFor()
  } else {
    await page.getByRole('button', { name: '返回任务信息', exact: true }).first().click()
    await info.getByRole('button', { name: '任务资料', exact: true }).and(page.locator(':focus')).waitFor()
  }
  await waitForFiniteAnimations(page, motionScope)
}

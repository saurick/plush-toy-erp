import { waitForFiniteAnimations } from './browserReadiness.mjs'

export async function openTaskData(page) {
  const info = page.locator('.workflow-task-information:visible')
  const trigger = info.getByRole('button', { name: '任务资料', exact: true })
  await trigger.click()
  await info.getByRole('region', { name: '业务资料', exact: true }).waitFor()
  await info.locator('.workflow-task-info-card__details').waitFor()
  await waitForFiniteAnimations(page)
}

export async function returnFromTaskData(page, motionScope) {
  await page.getByRole('button', { name: '返回任务信息', exact: true }).first().click()
  const trigger = page.locator('.workflow-task-information:visible').getByRole('button', { name: '任务资料', exact: true })
  await trigger.and(page.locator(':focus')).waitFor()
  await waitForFiniteAnimations(page, motionScope)
}

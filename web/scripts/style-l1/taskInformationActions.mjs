import { waitForFiniteAnimations } from './browserReadiness.mjs'

export async function openTaskData(page) {
  const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
  await steps.getByRole('tab', { name: '任务详情', exact: true }).click()
  const info = page.locator('.workflow-task-information:visible')
  await info.getByRole('region', { name: '业务资料', exact: true }).waitFor()
  await info.locator('.workflow-task-info-card__details').waitFor()
  await waitForFiniteAnimations(page)
}

export async function returnFromTaskData(page, motionScope) {
  const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
  const history = steps.getByRole('tab', { name: '处理记录', exact: true })
  await history.click()
  await history.and(page.locator(':focus')).waitFor()
  await waitForFiniteAnimations(page, motionScope)
}

export function mobileListSearchToggle(scope) {
  return scope.getByTestId('mobile-list-search-toggle').filter({ visible: true })
}

export function mobileSearchPage(scope) {
  const page = typeof scope.page === 'function' ? scope.page() : scope
  return page.getByRole('region', { name: '顶栏搜索', exact: true })
}

export async function openMobileListSearch(scope) {
  if (!(await mobileSearchPage(scope).isVisible())) await mobileListSearchToggle(scope).click()
}

export async function cancelMobileListSearch(scope) {
  const search = mobileSearchPage(scope)
  await search.getByRole('button', { name: '取消', exact: true }).click()
  await search.waitFor({ state: 'hidden' })
}

export async function submitMobileListSearch(scope, input, keyword) {
  await openMobileListSearch(scope)
  await input.fill(keyword)
  await input.press('Enter')
}

export async function openDesignMobileSearch(scope, id) {
  const input = scope.locator(`#${id}`)
  if (!(await input.isVisible())) await scope.locator(`[data-mobile-search-target="${id}"]`).click()
}

export async function chooseMobileTaskDisplay(page, label, scope = page, history = false) {
  const trigger = scope.getByTestId(history ? 'mobile-history-filter-trigger' : 'mobile-task-list-filter-trigger')
  await trigger.click()
  const panel = page.getByRole('dialog', { name: history ? '筛选已办' : '筛选任务', exact: true })
  const display = panel.getByRole('group', { name: '显示方式', exact: true })
  await display.getByRole('button', { name: label, exact: true }).click()
  await display.getByRole('button', { name: label, exact: true, pressed: true }).waitFor()
  await panel.getByRole('button', { name: '关闭筛选', exact: true }).click()
  await panel.waitFor({ state: 'hidden' })
}

export async function scrollMobileTaskListToEnd(page) {
  await page.getByTestId('mobile-role-scroll').evaluate((node) => {
    node.scrollTop = node.scrollHeight
  })
}

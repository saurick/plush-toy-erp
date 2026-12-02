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

export async function domainTools(page) {
  const menu = page.locator('.erp-dev-workspace-nav__secondary:visible:has(a[aria-current="page"])')
  await menu.waitFor()
  return menu.getByRole('link').evaluateAll((links) => links.map((link) => ({
    label: link.textContent.trim(),
    href: link.getAttribute('href'),
    current: link.getAttribute('aria-current') === 'page',
  })))
}

export async function chooseWorkspaceTool(page, label) {
  const sidebar = page.getByRole('navigation', { name: '开发页面导航', exact: true })
  await sidebar.getByRole('link', { name: label, exact: true }).click()
}

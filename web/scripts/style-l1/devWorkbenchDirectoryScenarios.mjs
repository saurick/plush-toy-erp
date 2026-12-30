import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { assertReadingView, chooseDiagramOverview } from './diagramViewControlsAssertions.mjs'
import { measureWorkbenchAreas, workbenchAreas } from './pageLayoutAreas.mjs'
import { verifyReadingDivider } from './splitDividerAssertions.mjs'
import { DEV_DOCS_ROUTE, DEV_SECONDARY_NAV_ITEMS, DEV_WORKSPACE_NAV_ITEMS, DEV_VERSION_GUIDE_ROUTE } from '../../src/dev-workbench/config/devRoutes.mjs'
import { RPC_CONTRACT_REVIEW_API } from '../../src/dev-workbench/config/devRPCContractReview.mjs'
import { isWorkbenchImplementationLink } from '../../src/dev-workbench/pages/devDocsNavigation.mjs'
import { expectDefaultDesignSamples } from './devUIDesignNavigation.mjs'
import { installMissingCoverage } from './devTestingOverviewAssertions.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertDevDocsDirectorySpace, expectDevDocsLibrary, selectDevDocsFilter, verifyDevDocsScopeHelp, verifyDevDocsSidebarResize, withDevDocsFilters } from './devDocsLayoutAssertions.mjs'
import { verifyIntegrationArchitectureRoundTrip } from './devIntegrationArchitectureAssertions.mjs'

async function expectDrawingFits(surface, viewport, selector) {
  await chooseDiagramOverview(surface.locator('[data-diagram-zoom-action="fit-all"]'))
  await expect.poll(() => viewport.evaluate((area, selector) => {
    const drawing = area.querySelector(selector)?.getBoundingClientRect()
    const frame = area.getBoundingClientRect()
    return Boolean(drawing?.width && drawing.height &&
      drawing.left >= frame.left - 1 && drawing.top >= frame.top - 1 &&
      drawing.right <= frame.right + 1 && drawing.bottom <= frame.bottom + 1)
  }, selector), { message: '适应全图后完整绘制在可用画布内' }).toBe(true)
}

async function verifyArchitectureExchange(figure, { interactive = false, layout } = {}) {
  const layers = figure.locator('.erp-doc-diagram__layer')
  const extensions = ['录入方式', '角色模板', '交接条件', '领域动作', '关联关系', '索引']
  await expect(layers).toHaveCount(extensions.length)
  for (const [index, example] of extensions.entries()) {
    const extension = layers.nth(index).locator('[data-layer-extension]')
    await expect(extension).toBeVisible()
    await expect(extension).toContainText(example)
  }
  const integration = figure.getByRole('region', { name: '系统接入边界', exact: true })
  await expect(integration.locator('[data-exchange-path]')).toHaveCount(2)
  for (const [key, title, from, through, status] of [
    ['direct', '合同直连', '合作方人员', '遵守正式契约', '已有只读合同'],
    ['adapter', '按需翻译', '外部系统', '字段与语义转换', '按需适配 · 未接入'],
  ]) {
    const path = integration.locator(`[data-exchange-path="${key}"]`)
    for (const text of [title, from, through, status, '→']) await expect(path.getByText(text, { exact: true })).toBeVisible()
  }
  if (!interactive) await expect(integration.getByRole('button')).toHaveCount(0)
  await expect(integration.getByText('L4 业务能力', { exact: true })).toBeVisible()
  const modes = integration.getByRole('group', { name: '调用方式' })
  for (const text of ['直接调用 API', '或', '调用方 SDK', '可选 · 按需提取']) {
    await expect(modes.getByText(text, { exact: true })).toBeVisible()
  }
  await expect(integration.getByText('任一路径均经受控入口', { exact: false })).toBeVisible()
  const endpoints = integration.locator('[data-controlled]')
  await expect(endpoints.getByText('ERP 受控接口', { exact: true })).toBeVisible()
  await expect(endpoints.locator('[data-exchange-source]').getByText('ERP 领域用例', { exact: true })).toBeVisible()
  await expect(endpoints.getByText('←', { exact: true })).toBeVisible()
  await expect(figure.locator('[data-exchange-target]').getByText('业务能力', { exact: true })).toBeVisible()
  for (const text of ['已有实现', '模拟验证', '未来接入']) await expect(integration.getByText(text, { exact: true })).toBeVisible()
  await expect(figure.getByRole('region', { name: '贯穿各层', exact: true }).getByText('并发和幂等', { exact: true })).toBeVisible()
  await expect.poll(() => figure.evaluate((node, expectedLayout) => {
    const wide = node.clientWidth >= 45 * parseFloat(getComputedStyle(document.documentElement).fontSize)
    if (expectedLayout && (wide ? 'wide' : 'narrow') !== expectedLayout) return false
    const label = node.querySelector('.erp-doc-diagram__exchange-target')
    const line = node.querySelector('.erp-doc-diagram__exchange-connector path')
    const drawn = Boolean(line?.getAttribute('d') && line.getTotalLength() > 0)
    const labelVisible = Boolean(label?.getClientRects().length && getComputedStyle(label).visibility === 'visible' && label.textContent.includes('业务能力'))
    const lineVisible = drawn && line.getClientRects().length > 0 && getComputedStyle(line).visibility === 'visible'
    return wide ? lineVisible && !labelVisible : labelVisible && !drawn
  }, layout), { message: '连接按图的可用宽度显示为实际连线或可读的所属职责' }).toBe(true)
}

async function verifyStandaloneDocumentFigure(page, title, { fitAtNaturalSize = false } = {}) {
  const figure = page.locator('.erp-dev-visualization__figure')
  const viewport = page.getByRole('region', { name: `${title}画布`, exact: true })
  const reset = figure.getByRole('button', { name: `重置${title}为 100%`, exact: true })
  await expectDrawingFits(figure, viewport, '.erp-dev-visualization__figure-sheet')
  await reset.click()
  await expect(reset).toHaveAttribute('aria-pressed', 'true')
  await expect(figure.locator('[data-diagram-zoom-label]')).toHaveText('100%')
  if (page.viewportSize().width < 600) {
    const hasHorizontalOverflow = () => viewport.evaluate((area) => area.scrollWidth > area.clientWidth)
    await expect.poll(hasHorizontalOverflow).toBe(!fitAtNaturalSize)
    if (fitAtNaturalSize) {
      await figure.getByRole('button', { name: `放大${title}`, exact: true }).click()
      await expect.poll(hasHorizontalOverflow).toBe(true)
    }
  }
  await figure.getByRole('button', { name: `适应${title}全图`, exact: true }).click()
  await expectDrawingFits(figure, viewport, '.erp-dev-visualization__figure-sheet')
  return reset
}

async function verifyFullscreenDirectoryDrilldown(page) {
  await page.setViewportSize({ width: 1280, height: 720 })
  const address = new URL('/__dev/docs', page.url())
  address.search = new URLSearchParams({
    path: 'docs/design/可视化表达规范.md',
    library: 'core',
    directory: 'graph',
    folder: 'docs/business',
  })
  await page.goto(address.href)

  const graph = page.locator('.erp-dev-docs-map .erp-markdown-mermaid')
  const open = page.getByRole('button', { name: '全屏查看项目文档目录关系', exact: true })
  const dialog = page.getByRole('dialog', { name: '项目文档目录关系全屏查看', exact: true })
  const exit = dialog.getByRole('button', { name: '退出项目文档目录关系全屏', exact: true })
  const view = dialog.getByRole('region', { name: '项目文档目录关系画布', exact: true })
  const folder = (path) => dialog.getByRole('button', { name: `查看目录 docs/${path}/`, exact: true })
  const fileName = /^打开文档 可视化表达规范/u
  const file = dialog.getByRole('button', { name: fileName })
  const action = dialog.getByRole('button', { name: '打开正文', exact: true })
  const capture = () => view.evaluate((element) => ({
    left: element.scrollLeft,
    top: element.scrollTop,
    zoom: element.firstElementChild.dataset.mermaidZoom,
  }))
  const openMarkedGraph = async () => {
    await expect(graph).toHaveAttribute('data-mermaid-status', 'rendered')
    await graph.evaluate((node) => { node.dataset.testFullscreenInstance = 'original' })
    await open.click()
    await expect(exit).toBeFocused()
  }
  const expectSameFullscreen = async () => {
    await expect(graph).toHaveAttribute('data-test-fullscreen-instance', 'original')
    await expect(graph).toHaveAttribute('data-mermaid-fullscreen', 'true')
    await expect.poll(() => dialog.evaluate((node) => node.ownerDocument.fullscreenElement === node)).toBe(true)
  }
  await openMarkedGraph()
  await dialog.getByRole('button', { name: '切换项目文档目录关系为纵向布局', exact: true }).click()
  await folder('design').click()
  await expect(page).toHaveURL((url) => url.searchParams.get('folder') === 'docs/design')
  await expect(file).toBeVisible()
  await expect(folder('design')).toBeFocused()
  await expectSameFullscreen()
  await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
  await dialog.getByRole('button', { name: '重置项目文档目录关系为 100%', exact: true }).click()
  await view.evaluate((element) => element.scrollTo({ left: 80, top: 170, behavior: 'instant' }))
  await folder('engineering').focus()
  const before = await capture()
  expect(before.left + before.top).toBeGreaterThan(0)
  await folder('engineering').press('Enter')
  await expect(page).toHaveURL((url) => url.searchParams.get('folder') === 'docs/engineering')
  await expect(graph).toHaveAttribute('data-mermaid-status', 'rendered')
  await expectSameFullscreen()
  await assertReadingView(graph.locator('[data-diagram-zoom-action="fit-all"]'))
  await page.goBack()
  await expect(file).toBeVisible()
  await expect(folder('engineering')).toBeFocused()
  await expectSameFullscreen()
  await expect.poll(capture).toEqual(before)

  await file.click()
  await expect(file).toHaveAttribute('aria-pressed', 'true')
  await expect(action).toBeFocused()
  await page.mouse.move(8, 500, { steps: 16 })
  await page.waitForTimeout(220)
  await expect(action).toBeVisible()
  await expectSameFullscreen()
  await page.keyboard.press('Escape')
  await expect(action).toHaveCount(0)
  await expect(file).toBeFocused()
  await expectSameFullscreen()
  await file.press('Enter')
  await expect(action).toBeFocused()
  await action.click()
  await expect(page.locator('article').getByRole('heading', { name: /^可视化表达规范/u }).first()).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await page.goBack()
  await expect(graph.getByRole('button', { name: fileName })).toBeFocused()
  await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
  await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'reset')

  await page.goto(new URL('/__dev/docs?directory=graph&library=all&group=all', page.url()).href)
  await openMarkedGraph()
  const engineering = dialog.getByRole('button', { name: '查看 工程 分类', exact: true })
  await engineering.press('Enter')
  await expect(page).toHaveURL((url) => url.searchParams.get('group') === '工程')
  await expect(graph).toHaveAttribute('data-mermaid-status', 'rendered')
  await expectSameFullscreen()
  await expect(exit).toBeFocused()
  await page.goBack()
  await expect(engineering).toBeFocused()
  await expectSameFullscreen()
  await dialog.getByRole('button', { name: '查看 架构 分类', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('group') === '架构')
  await expect(dialog.getByRole('button', { name: /^打开文档 /u }).first()).toBeVisible()
  await expectSameFullscreen()
  await expect(exit).toBeFocused()
  await exit.click()
  await expect(open).toBeFocused()
}

async function showDocumentSearch(page, localSearch) {
  await page.locator('article.erp-dev-docs-markdown').waitFor()
  const searchPanel = page.getByRole('button', { name: '目录与搜索', exact: true })
  await expect(searchPanel).toHaveCount(0)
  await localSearch.waitFor()
}

async function verifyChapterDirectory(page, assertNoHorizontalOverflow, capturePath) {
  const original = page.url()
  const viewport = page.viewportSize()
  const skill = '.agents/skills/plush-chat-collaboration/SKILL.md'
  const anchor = 'chat-preauthorization'
  const link = new URL(DEV_DOCS_ROUTE, page.url())
  link.searchParams.set('path', skill)
  link.hash = anchor
  await page.goto(link.href)
  const currentDoc = page.locator('.erp-dev-docs-tree').locator(`[data-dev-doc-key="doc:${skill}"] [aria-current="true"]`)
  const readerTools = page.locator('.erp-dev-docs-reader__toolbar--document')
  const search = page.getByRole('textbox', { name: '搜索项目文档' })
  // 原文链接使用英文别名，目录按实际标题标出当前章节。
  const currentChapter = page.getByRole('navigation', { name: '文档章节' })
    .getByRole('button', { name: '项目预授权', exact: true }).and(page.locator('[aria-current="location"]'))
  const toggle = page.getByRole('button', { name: '目录与搜索', exact: true })
  const divider = page.getByRole('slider', { name: '调整文档列表宽度' })
  const checkDirectory = async () => {
    await expect(toggle).toBeHidden()
    await expect(search).toBeVisible()
    await expect(divider).toBeVisible()
    await expect(currentDoc).toBeInViewport()
    await expect(currentChapter).toBeInViewport()
    await expect(page.getByRole('heading', { name: /^项目预授权/u })).toBeInViewport()
  }
  const scope = readerTools.getByRole('radiogroup', { name: '阅读范围' })
  await expect(scope.getByRole('radio', { name: '本节' })).toBeChecked()
  await expect(readerTools.locator('.ant-btn-link')).toHaveCount(0)
  await expect(page).toHaveURL(link.href)
  await checkDirectory()
  await page.screenshot({ path: capturePath })
  await scope.getByText('全文', { exact: true }).click()
  await expect(scope.getByRole('radio', { name: '全文' })).toBeChecked()
  await checkDirectory()
  await scope.getByText('本节', { exact: true }).click()
  await expect(scope.getByRole('radio', { name: '本节' })).toBeChecked()
  await checkDirectory()
  await page.setViewportSize({ width: 1023, height: 900 })
  await expect(toggle).toHaveCount(0)
  await expect(divider).toBeHidden()
  await expect(search).toBeVisible()
  await page.setViewportSize({ width: 1024, height: 900 })
  await checkDirectory()
  await assertNoHorizontalOverflow(page, '章节链接从窄屏回到宽屏')
  await page.setViewportSize(viewport)
  await page.goto(original)
}

async function verifyDocumentWorkspaceViews(page, assert, assertNoHorizontalOverflow) {
  const verifyAreas = async () => {
    const root = page.locator('.erp-dev-document-workspace')
    await expect.poll(() => root.evaluate(measureWorkbenchAreas, { selectors: workbenchAreas })
      .then(({ errors }) => errors)).toEqual([])
  }
  const documentUrl = new URL('/__dev/docs?path=server%2FREADME.md', page.url())
  documentUrl.hash = '如何判断启动成功'
  await page.goto(documentUrl.href)
  const header = page.locator('.erp-dev-document-workspace__header')
  const primary = header.getByRole('tablist', { name: '文档与规范视图' })
  const project = primary.getByRole('tab', { name: '项目文档', exact: true })
  const visualization = primary.getByRole('tab', { name: '可视化', exact: true })
  const projectViews = page.getByRole('tablist', { name: '项目文档内容' })
  await expect(projectViews).toHaveClass(/erp-navigation-tabs--boxed/u)
  const reading = projectViews.getByRole('tab', { name: '文档阅读', exact: true })
  const map = projectViews.getByRole('tab', { name: '目录图', exact: true })
  const localSearch = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
  const globalSearch = header.getByRole('button', { name: '打开全局搜索', exact: true })
  const globalDialog = page.getByRole('dialog', { name: '全局搜索', exact: true })
  const globalField = globalDialog.getByRole('searchbox', { name: '搜索控制台', exact: true })
  const selected = (tab) => tab.and(page.locator('[aria-selected=true]')).waitFor()
  const verifyHeader = () => header.evaluate((element) => {
    const measure = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }
    const parts = [element, element.querySelector('[role=tablist]'), element.querySelector('.erp-dev-workspace-search__trigger')]
    if (!element.documentWorkspaceLayout) {
      element.documentWorkspaceLayout = parts.map((node) => ({ node, box: measure(node) }))
      return true
    }
    return parts.every((node, i) => {
      const saved = element.documentWorkspaceLayout[i]
      return node === saved.node && measure(node).every((value, j) => Math.abs(value - saved.box[j]) <= 1)
    })
  })
  const searchForGuide = async () => {
    await showDocumentSearch(page, localSearch)
    await selectDevDocsFilter(page, '仅标题')
    await localSearch.fill('可视化表达规范')
    await localSearch.press('Enter')
  }
  const verifySearchScopes = async () => {
    await expect(globalSearch).toHaveText('')
    await expect(globalSearch.locator('.anticon-search')).toBeVisible()
    await expect(header.locator('input')).toHaveCount(0)
    await expect(page.getByRole('textbox')).toHaveCount(1)
    await globalSearch.press('Enter')
    await expect(globalField).toBeFocused()
    await globalField.fill('规则与事实')
    await globalDialog.getByRole('link', { name: '规则与事实', exact: true }).waitFor()
    // 单栏时来源被隐藏，仍应保留原来的检索词，收起后再次检查可见输入框。
    await expect(page.locator('.erp-dev-document-workspace__subnav input[aria-label="搜索项目文档"]')).toHaveValue('可视化表达规范')
    await page.keyboard.press('Escape')
    await globalDialog.waitFor({ state: 'hidden' })
    await expect(globalSearch).toBeFocused()
    await expect(localSearch).toHaveValue('可视化表达规范')
  }

  await selected(project)
  await selected(reading)
  await verifyAreas()
  assert.deepEqual(await primary.getByRole('tab').allTextContents(), ['项目文档', '可视化'])
  assert.equal(await header.getByRole('tablist').count(), 1)
  await header.evaluate((element) => { element.setAttribute('data-document-header-instance', 'true') })
  await verifyHeader()
  await reading.press('ArrowRight')
  await selected(map)
  await page.getByRole('heading', { name: '项目文档目录图', exact: true }).waitFor()
  await verifyAreas()
  const mapUrl = page.url()
  const mapLocation = new URL(mapUrl)
  assert.equal(mapLocation.searchParams.get('directory'), 'graph')
  assert.equal(mapLocation.searchParams.get('path'), 'server/README.md')
  assert.equal(mapLocation.hash, documentUrl.hash)

  await project.press('ArrowRight')
  await selected(visualization)
  await expect(visualization).toBeFocused()
  await expect(page.getByRole('searchbox', { name: '搜索正式图形' })).toBeVisible()
  await verifyAreas()
  assert(await verifyHeader(), '切换到图例时同一页头、主导航与全局搜索保持原位')
  await project.click()
  await page.waitForURL(mapUrl)
  await selected(map)
  await page.goBack()
  await selected(visualization)
  await page.goForward()
  await page.waitForURL(mapUrl)
  await selected(map)
  await map.press('ArrowLeft')
  await selected(reading)
  await page.waitForURL(documentUrl.href)
  await page.getByRole('navigation', { name: '文档章节' }).getByRole('button', { name: '启动成功判据', exact: true }).and(page.locator('[aria-current=location]')).waitFor()

  await visualization.click()
  await selected(visualization)
  assert(await verifyHeader(), '进入可视化时同一页头、主导航与全局搜索按钮保持原位')
  const visualViews = page.getByRole('tablist', { name: '可视化内容' })
  const visualDirectory = visualViews.getByRole('tab', { name: '图形目录', exact: true })
  const semantics = visualViews.getByRole('tab', { name: '图例与交互', exact: true })
  await expect(visualViews.getByRole('tab')).toHaveCount(3)
  await selected(visualDirectory)
  const formalSearch = page.getByRole('searchbox', { name: '搜索正式图形', exact: true })
  await formalSearch.fill('实体')
  await page.waitForURL((url) => url.searchParams.get('q') === '实体')
  await semantics.click()
  await page.waitForURL((url) => url.pathname === '/__dev/visualization' && url.searchParams.get('view') === 'semantics')
  const examples = page.getByRole('region', { name: '连线规则', exact: true }).locator('svg.erp-rule-example')
  await expect(examples).toHaveCount(6)
  await verifyAreas()
  await page.getByRole('radio', { name: '血缘与关联', exact: true }).locator('..').click()
  await expect(examples).toHaveCount(3)
  await expect(page.getByRole('button', { name: /^在查看器中打开/u })).toHaveCount(3)
  await selected(visualization)
  await selected(semantics)
  await expect(page.locator('.erp-dev-docs-sidebar')).toHaveCount(0)
  await page.goBack()
  await selected(visualDirectory)
  await expect(formalSearch).toHaveValue('实体')
  await page.goForward()
  await selected(semantics)
  await expect(examples).toHaveCount(3)
  await visualDirectory.click()
  await expect(formalSearch).toHaveValue('实体')
  await project.click()
  await page.waitForURL(documentUrl.href)
  await selected(project)
  assert.equal(await header.getAttribute('data-document-header-instance'), 'true', '跨各个路由后复用同一个页头节点')
  assert(await verifyHeader(), '切回项目文档时主导航与全局搜索保持原位')

  await searchForGuide()
  await verifySearchScopes()
  await page.locator('.erp-dev-docs-list__open').filter({ hasText: '可视化表达规范' }).click()
  await page.waitForURL((url) => url.searchParams.get('path') === 'docs/design/可视化表达规范.md')
  await selected(project)
  await selected(reading)
  const visualGuideUrl = page.url()
  await page.goBack()
  await page.waitForURL(documentUrl.href)
  await page.getByRole('button', { name: '清除搜索', exact: true }).click()
  await showDocumentSearch(page, localSearch)
  assert.equal(await localSearch.inputValue(), '', '清空查阅词后恢复原正文')

  for (const width of [390, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await waitForFiniteAnimations(page)
    await verifyAreas()
    await assertNoHorizontalOverflow(page, `文档与规范 ${width}px`)
    assert(await primary.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), '主视图可以完整浏览')
    assert(await projectViews.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), '当前二级页签可以完整浏览')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await searchForGuide()
  await globalSearch.press('Enter')
  await globalField.waitFor()
  await page.keyboard.press('Escape')
  await globalDialog.waitFor({ state: 'hidden' })
  await expect(globalSearch).toBeFocused()
  await verifySearchScopes()
  await page.goto(`${visualGuideUrl}#visual-interaction`)
  await selected(project)
  await selected(reading)
  await page.getByRole('heading', { name: '图形与交互 / Presentation', exact: true }).waitFor()
}

async function verifyDevDocsDirectoryMap(page, assert, assertNoHorizontalOverflow) {
  const url = new URL('/__dev/docs', page.url())
  const selectedPath = 'docs/architecture/业务节点驱动规范.md'
  url.searchParams.set('path', selectedPath)
  url.searchParams.set('directory', 'graph')
  url.searchParams.set('group', 'all')
  url.searchParams.set('library', 'all')
  await page.goto(url.href)
  const map = page.locator('.erp-dev-docs-map')
  const viewer = map.locator('.erp-markdown-mermaid')
  const viewport = map.getByRole('region', { name: '项目文档目录关系画布' })
  const inspection = viewer.locator(':scope > .erp-markdown-mermaid__inline-inspection')
  const overview = map.getByRole('heading', { name: '项目文档目录图', exact: true })
  const input = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
  const results = page.locator('.erp-dev-docs-sidebar__section--results')
  const rows = results.locator('.erp-dev-docs-list__open')
  const mapButton = (name) => map.getByRole('button', { name, exact: true })
  const pickGroup = (name) => withDevDocsFilters(page, async (panel) => {
    await expect(panel.getByRole('group', { name: '文档核对范围' })).toHaveCount(0)
    const groups = panel.getByRole('combobox', { name: '文档分类', exact: true })
    await groups.press('ArrowDown')
    await groups.fill(name)
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText(name, { exact: true }).click()
    await expect(panel).toBeVisible()
  })
  const search = async (keyword) => {
    await input.fill(keyword)
    await input.press('Enter')
  }
  const ready = () => viewport.waitFor()
  const viewportLayout = () => viewport.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const parent = element.closest('.erp-markdown-mermaid').getBoundingClientRect()
    return { x: box.x - parent.x, y: box.y - parent.y, width: box.width, height: box.height }
  })
  const verifyInspection = async (text, stableViewport) => {
    await expect(inspection).toHaveText(text)
    await expect(page.locator('.ant-popover [aria-label="图形说明"]')).toHaveCount(0)
    const hint = await inspection.boundingBox()
    const box = await viewport.boundingBox()
    assert(hint && box && hint.y >= box.y + box.height - 1, '节点说明在画布下方')
    const layout = await viewportLayout()
    for (const edge of ['x', 'y', 'width', 'height']) {
      assert(Math.abs(layout[edge] - stableViewport[edge]) <= 1, `节点说明显隐时保持画布布局，${edge} ${stableViewport[edge]} → ${layout[edge]}`)
    }
  }
  const geometry = () => map.evaluate((root) => {
    const heading = root.querySelector('header').getBoundingClientRect()
    const panel = root.getBoundingClientRect()
    const viewport = root.querySelector('.erp-markdown-mermaid__viewport')
    const svg = viewport.querySelector('.erp-markdown-mermaid__canvas > svg').getBoundingClientRect()
    const view = viewport.getBoundingClientRect()
    return {
      headingInset: heading.left - panel.left,
      heightShare: view.height / panel.height,
      svgTop: svg.top - view.top,
      background: getComputedStyle(viewport).backgroundImage,
      canScroll: viewport.scrollWidth > viewport.clientWidth + 1 || viewport.scrollHeight > viewport.clientHeight + 1,
    }
  })

  await overview.waitFor()
  const architecture = mapButton('查看 架构 分类')
  await architecture.waitFor()
  await expectDrawingFits(viewer, viewport, '.erp-markdown-mermaid__canvas > svg')
  const overviewGeometry = await geometry()
  assert(overviewGeometry.headingInset >= 10 && overviewGeometry.heightShare >= 0.7, '目录图标题留白，画布利用阅读区的高度')
  assert.match(overviewGeometry.background, /radial-gradient/u)
  const overviewBox = await viewportLayout()
  const groupSummary = /^查看 架构 分类 · \d+ 篇$/u
  await architecture.focus()
  await verifyInspection(groupSummary, overviewBox)
  await page.keyboard.press('Escape')
  await expect(architecture).toBeFocused()
  await verifyInspection('', overviewBox)
  await architecture.hover()
  await verifyInspection(groupSummary, overviewBox)
  await overview.hover()
  await verifyInspection('', overviewBox)
  await pickGroup('工程')
  await page.waitForURL((address) => address.searchParams.get('group') === '工程' && address.searchParams.get('directory') === 'graph')
  await map.getByRole('heading', { name: '工程', exact: true }).waitFor()
  await expect(map.getByRole('button', { name: /^打开文档 文档阅读与维护规范/u })).toBeVisible()
  await withDevDocsFilters(page, async (panel) => {
    const group = panel.getByRole('combobox', { name: '文档分类' })
    await group.press('ArrowDown')
    await expect(group).toHaveAttribute('aria-expanded', 'true')
    await group.press('Escape')
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: '清空筛选' }).click()
    await expect(page).toHaveURL((url) => url.searchParams.get('group') === 'all' && !url.searchParams.has('library'))
    await expect(panel.getByRole('button', { name: '全部资料' })).toHaveAttribute('aria-pressed', 'true')
  })
  await overview.waitFor()

  await selectDevDocsFilter(page, '仅标题')
  await search('节点')
  await expect(rows).toHaveCount(2)
  await expect(rows.locator('.erp-dev-docs-list__tag')).toHaveCount(0)
  await expect(rows.first().locator('.erp-dev-docs-list__path')).toHaveCount(0)
  await expect(architecture).toBeVisible()
  await expect(rows.and(results.getByRole('button', { name: /节点可视化设计/u }))).toBeVisible()
  await expect(mapButton('查看 设计 分类')).toHaveCount(0)
  await expect(map).toContainText('“节点” · 1 篇')
  const filteredGeometry = await geometry()
  assert(filteredGeometry.svgTop >= 16 && filteredGeometry.svgTop <= 26, '少量命中也从画布顶部留白处开始阅读')

  await input.fill('尚未提交的查询')
  await expect(results.locator('.erp-dev-docs-list__query')).toHaveText('“节点”')
  await expect(rows).toHaveCount(2)
  await input.fill('')
  await overview.waitFor()
  await search('节点')
  await architecture.press('Enter')
  await page.waitForURL((address) => address.searchParams.get('group') === '架构' && address.searchParams.get('directory') === 'graph')
  const architectureHeading = map.getByRole('heading', { name: '架构', exact: true })
  await expect(architectureHeading.locator('span')).toBeFocused()
  await expect(map.locator('header')).toContainText('“节点” · 1 篇')
  await expect(rows).toHaveCount(1)
  const graphUrl = page.url()
  const mapModeSwitch = map.getByRole('group', { name: '目录图呈现方式', exact: true })
  const tableModeButton = mapModeSwitch.getByRole('button', { name: '归属明细表', exact: true })
  await tableModeButton.focus()
  await tableModeButton.press('Enter')
  const relations = map.getByRole('table', { name: '目录图节点与关系' })
  const businessNodeRow = relations.getByRole('rowheader', { name: '业务节点驱动规范', exact: true }).locator('..')
  await expect(businessNodeRow).toBeVisible()
  await expect(businessNodeRow).toContainText('架构')
  await expect(relations).not.toContainText(selectedPath)
  assert.equal(page.url(), graphUrl, '核对关系清单时保留目录图地址')
  const graphModeButton = mapModeSwitch.getByRole('button', { name: '关系图谱', exact: true })
  await graphModeButton.focus()
  await graphModeButton.press('Enter')
  await expect(relations).toHaveCount(0)
  await expect(inspection).toHaveText('')
  const documentNode = map.getByRole('button', { name: /^打开文档 业务节点驱动规范/u })
  await expect(documentNode).toHaveAttribute('aria-pressed', 'true')
  await documentNode.focus()
  await expect(documentNode).toHaveAttribute('data-graph-node', `doc:${selectedPath}`)
  await expect(inspection).toHaveText(`${await documentNode.getAttribute('aria-label')} · 架构`)
  const selectedStyle = await documentNode.evaluate((node) => {
    const shape = node.querySelector('.label-container')
    const focus = node.nextElementSibling?.querySelector('.erp-mermaid-focus-mark')
    return {
      focus: focus?.getClientRects().length ? focus.textContent : '',
      outline: getComputedStyle(shape).outlineStyle,
      fill: shape.style.fill,
    }
  })
  assert.equal(selectedStyle.outline, 'none', '选中的当前文档使用填色，与键盘焦点轮廓独立')
  assert.equal(selectedStyle.fill, 'var(--erp-primary-soft)')
  assert.equal(selectedStyle.focus, '焦点', '键盘焦点使用图上实际可见的标记')
  await documentNode.press('Enter')
  await expect(page.locator('article.erp-dev-docs-markdown')).toBeVisible()
  await expect(page.locator('.erp-dev-docs-reader__path')).not.toContainText(/\.md\b/u)
  await expect(page.locator('.erp-dev-docs-reader__path [aria-current="location"]')).toBeVisible()
  assert.equal(new URL(page.url()).searchParams.get('path'), selectedPath)
  assert.equal(new URL(page.url()).searchParams.get('directory'), null)
  assert.equal(new URL(page.url()).searchParams.get('group'), '架构')
  await page.getByRole('tab', { name: '目录图', exact: true }).click()
  await expect(documentNode).toBeFocused()
  await pickGroup('全部分类')
  await overview.waitFor()

  await input.fill('  ')
  await expect(input).toHaveValue('')
  await overview.waitFor()
  const longTitle = '页面来源生成入口规则'
  await search(longTitle)
  await pickGroup('业务')
  const longNode = map.getByRole('button', { name: new RegExp(`^打开文档 ${longTitle}`, 'u') })
  await page.setViewportSize({ width: 320, height: 844 })
  await expect(longNode.locator('foreignObject')).toHaveText(longTitle)
  await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-map' })
  const narrowBox = await viewportLayout()
  await longNode.focus()
  await expect(longNode).toHaveAttribute('data-graph-node', `doc:docs/business/${longTitle}.md`)
  await verifyInspection(`${await longNode.getAttribute('aria-label')} · 业务`, narrowBox)
  assert(await inspection.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element.lastChild)
    return range.getClientRects().length > 1 &&
      element.scrollWidth <= element.clientWidth + 1
  }), '窄屏文档标题与分类完整换行且没有横向裁切')
  await inspection.press('End')
  await expect.poll(() => inspection.evaluate((element) =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 1
  )).toBe(true)
  await inspection.press('Escape')
  await expect(longNode).toBeFocused()
  await verifyInspection('', narrowBox)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.getByRole('group', { name: '项目文档检索', exact: true }).getByRole('button', { name: '清除搜索', exact: true }).click()
  await pickGroup('全部分类')
  await overview.waitFor()
  await search('无匹配目录图回归用词')
  await expect(map).toContainText('标题中没有匹配文档')
  await expect(viewer).toHaveCount(0)
  await input.fill('')

  const sourceRequest = (url) => decodeURIComponent(url.pathname).endsWith('/docs/business/页面来源生成入口规则.md') && !url.search
  let resumeSource
  const heldSource = new Promise((resolve) => { resumeSource = resolve })
  await page.route(sourceRequest, async (route) => {
    await heldSource
    await route.continue()
  })
  const loading = map.getByText('正在检索完整正文', { exact: true })
  try {
    await selectDevDocsFilter(page, '全文搜索')
    const fullPath = 'docs/design/可视化表达规范.md'
    await search(fullPath)
    await expect(loading).toBeVisible()
    const match = results.locator(`[data-dev-doc-key="doc:${fullPath}"] .erp-dev-docs-list__open`)
    await expect(match.getByText('可视化表达规范', { exact: true })).toBeVisible()
    await expect(match).not.toContainText(fullPath)
  } finally {
    resumeSource()
    await page.unroute(sourceRequest)
  }
  await expect(loading).toBeHidden()
  await input.fill('')
  await architecture.waitFor()

  await page.setViewportSize({ width: 390, height: 844 })
  await ready()
  const beforeLayout = await viewport.boundingBox()
  await mapButton('切换项目文档目录关系为纵向布局').click()
  await expect(viewer).toHaveAttribute('data-mermaid-direction', 'TB')
  await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
  const afterLayout = await viewport.boundingBox()
  assert(Math.abs(beforeLayout.height - afterLayout.height) <= 1, '切换横竖方向保持画布高度')
  await mapButton('放大项目文档目录关系').click()
  assert((await geometry()).canScroll, '放大后的图在画布内滚动')
  await mapButton('适应项目文档目录关系全图').click()
  await assertNoHorizontalOverflow(page, '390px 项目文档目录图')

  const [download] = await Promise.all([page.waitForEvent('download'), mapButton('导出 SVG').click()])
  assert.equal(download.suggestedFilename(), '项目文档目录关系.svg')
  const fullscreen = mapButton('全屏查看项目文档目录关系')
  await fullscreen.press('Enter')
  const dialog = page.getByRole('dialog', { name: '项目文档目录关系全屏查看', exact: true })
  await dialog.waitFor()
  await expect(dialog.getByRole('button', { name: '退出项目文档目录关系全屏', exact: true })).toBeFocused()
  const expandedBox = await viewportLayout()
  await architecture.focus()
  await verifyInspection(groupSummary, expandedBox)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(architecture).toBeFocused()
  await verifyInspection('', expandedBox)
  await page.keyboard.press('Escape')
  await expect(fullscreen).toBeFocused()
}

export async function assertPlainDirectory(page, selector, assert, { minimumHeight = 40 } = {}) {
  await page.locator(selector).first().waitFor()
  await page.mouse.move(0, 0)
  await waitForFiniteAnimations(page, { selector: selector.replaceAll(':visible', '') })
  const rows = await page.locator(selector).evaluateAll((nodes) => nodes.map((node) => {
    const style = getComputedStyle(node)
    const decoration = ['::before', '::after'].some((selector) => {
      const pseudo = getComputedStyle(node, selector)
      return !['none', 'normal'].includes(pseudo.content) && pseudo.display !== 'none' &&
        pseudo.visibility !== 'hidden' && (
          pseudo.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          pseudo.backgroundImage !== 'none' ||
          pseudo.boxShadow !== 'none'
        )
    })
    return {
      text: node.textContent.trim(),
      current: node.matches('[aria-current]:not([aria-current="false"]), [aria-pressed="true"]'),
      category: node.classList.contains('erp-directory-group__link'),
      border: ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(style[`border${side}Width`]) > 0),
      shadow: style.boxShadow,
      decoration,
      background: style.backgroundColor,
      weight: style.fontWeight,
      height: node.getBoundingClientRect().height,
      fits: node.scrollWidth <= node.clientWidth + 1 || style.textOverflow === 'ellipsis',
    }
  }))
  for (const row of rows) {
    assert.equal(row.border, false, `${row.text}不应有独立卡片边框`)
    assert.equal(row.shadow, 'none', `${row.text}不应叠加阴影或选中底线`)
    assert.equal(row.decoration, false, `${row.text}不应叠加目录条目的装饰底色或短标记`)
    assert(row.height >= minimumHeight && row.fits, `${row.text}应有完整点击区域且文字不溢出`)
    if (!row.category) assert.equal(row.weight, row.current ? '600' : '400', `${row.text}只在当前项加粗`)
    if (!row.current) assert.equal(row.background, 'rgba(0, 0, 0, 0)', `${row.text}默认透明`)
    else assert.notEqual(row.background, 'rgba(0, 0, 0, 0)', `${row.text}选中后有浅底`)
  }
  return rows
}

export async function assertDirectoryBranches(page, groupSelector, assert, collapsible = true) {
  const groups = page.locator(groupSelector)
  await groups.first().waitFor()
  const geometry = await groups.evaluateAll((nodes) => nodes.map((group) => {
    const heading = group.firstElementChild
    const branch = group.querySelector(':scope > .erp-directory-branch')
    const row = branch?.querySelector('.erp-directory-item')
    const textStart = (item) => item.getBoundingClientRect().left + parseFloat(getComputedStyle(item).paddingInlineStart)
    return {
      title: heading.textContent.trim(),
      staticTitle: heading.matches('.erp-directory-group__label') && !heading.hasAttribute('aria-expanded'),
      expanded: heading.matches('button[aria-expanded="true"]') && heading.getAttribute('aria-controls') === branch?.id,
      directBranch: Boolean(branch && branch.checkVisibility()),
      guideWidth: branch ? parseFloat(getComputedStyle(branch).borderInlineStartWidth) : 0,
      indent: row ? textStart(row) - textStart(heading) : 0,
    }
  }))
  for (const group of geometry) {
    assert((collapsible ? group.expanded : group.staticTitle) && group.directBranch, `${group.title}及子项直接可见`)
    assert.equal(group.guideWidth, 1, `${group.title}下的层级线应为 1px`)
    assert(group.indent >= 12, `${group.title}的子项在标题右侧，实测 ${group.indent}px`)
  }
}

async function assertDevDocsTreeHierarchy(tree, assert) {
  const layout = await tree.evaluate((element) => {
    const titleStart = (node) => node.querySelector('.erp-dev-docs-tree__name, .erp-dev-docs-tree__doc-title').getBoundingClientRect().left
    const branches = [...element.querySelectorAll('.erp-directory-branch')].filter((group) => group.checkVisibility()).map((group) => {
      const header = group.previousElementSibling
      const folder = header.querySelector('[data-dev-doc-dir]') || header
      const childStarts = [...group.children].map(titleStart)
      return {
        path: folder.dataset.devDocDir,
        indent: Math.min(...childStarts) - titleStart(folder),
        spread: Math.max(...childStarts) - Math.min(...childStarts),
        guideWidth: Number.parseFloat(getComputedStyle(group).borderInlineStartWidth),
      }
    })
    return { branches, overflows: element.scrollWidth > element.clientWidth + 1 }
  })
  assert(layout.branches.length > 0, '目录直接列出子项')
  for (const { path, indent, spread, guideWidth } of layout.branches) {
    assert(Math.abs(indent - 16) <= 1, `${path} 的子项标题使用统一缩进，实测 ${indent}px`)
    assert(spread <= 1, `${path} 下的同层文件与子文件夹标题应对齐，实测偏差 ${spread}px`)
    assert(guideWidth > 0, `${path} 应有标示归属的引导线`)
  }
  assert.equal(layout.overflows, false, '目录树应在栏内换行或省略长标题')
}

export function installContractReviewFixture(page) {
  return page.route(`**${RPC_CONTRACT_REVIEW_API}?*`, (route) => route.fulfill({ json: reviewFixture() }))
}

function reviewFixture() {
  return {
    kind: 'plush.rpc-contract-review',
range: 'worktree',
base: 'a'.repeat(40),
    repository: { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: true },
    current: true,
readAt: '2026-10-23T04:00:00Z',
methodCount: 2,
    changes: ['查询库存批次', '查询采购收货及关联来源的完整明细'].map((label, index) => ({
      key: index ? 'purchase_receipt.list_receipts' : 'inventory.list_inventory_lots',
      label,
kind: 'implementation',
fields: [],
consumers: [],
    })),
    checks: ['catalog', 'generated', 'staging'].map((key) => ({ key, status: 'passed', message: '目录样式夹具' })),
    files: [],
execution: { status: 'missing', current: false, methods: [], registered: [] },
  }
}

export function createDevWorkbenchDirectoryScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  return [
    {
      name: 'dev-document-wire-selection',
      path: `${DEV_DOCS_ROUTE}?path=${encodeURIComponent('docs/architecture/主数据源单据事实边界评审.md')}`,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const figures = page.locator('article.erp-dev-docs-markdown .erp-markdown-mermaid')
        const diagram = figures.filter({ hasText: /产品共用资料|采购应付随待付余额流转/u })
        await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered')
        await waitForFiniteAnimations(page)
        const legend = diagram.getByRole('complementary', { name: '画布图例' })
        const wires = diagram.locator('path[data-graph-wire]')
        const lit = diagram.locator('path[data-graph-wire][data-connection-focus="lit"]')
        await page.screenshot({ path: path.join(outputDir, 'document-bom.png') })
        await expect(legend).toBeVisible()
        await expect(wires).toHaveCount(3)
        await expect(diagram.locator('.erp-connections__hit')).toHaveCount(3)
        const group = legend.getByRole('button', { name: '有向连接 3' })
        await group.click()
        await expect(lit).toHaveCount(3)
        await group.press('ArrowRight')
        await expect(legend).toContainText('产品共用资料 → 产品 SKU')
        await expect(legend).toContainText('显式规格')
        await group.press('Escape')
        await expect(lit).toHaveCount(3)
        await wires.first().press('ArrowRight')
        await expect(lit).toBeFocused()
        await expect(lit).toHaveCSS('outline-style', 'none')
        await expect(lit).toHaveCSS('stroke-width', '3px')
        await expect(legend).toContainText('按产品和版本管理')
        await expect(diagram.locator('g.node[data-connection-focus="lit"]')).toHaveCount(2)
        await diagram.screenshot({ path: path.join(outputDir, 'document-selected.png') })
        await wires.nth(1).press('ArrowRight')
        await expect(lit).toBeFocused()
        await expect(legend).toContainText('BOM 工程版本 → 用料与损耗明细')
        await legend.getByRole('button', { name: '清除', exact: true }).click()
        await expect(lit).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '文档正文选线')
        await diagram.getByText('显式规格', { exact: true }).click()
        await expect(lit).toHaveCount(1)
        await expect(legend).toContainText('产品共用资料 → 产品 SKU')
        await diagram.locator('[data-diagram-layout-action="toggle"]').click()
        await expect(diagram).toHaveAttribute('data-mermaid-direction', 'LR')
        await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered')
        await expect(lit).toHaveCount(1)
        await diagram.locator('[data-diagram-fullscreen-action="open"]').click()
        await expect(diagram).toHaveAttribute('data-mermaid-fullscreen', 'true')
        await expect(diagram.getByRole('slider', { name: '调整图例宽度' })).toBeVisible()
        const guide = diagram.getByRole('button', { name: '查看图形规范' })
        await guide.click()
        await expect(diagram.locator('.erp-diagram-notation:visible')).toBeInViewport({ ratio: 0.98 })
        await guide.press('Escape')
        await expect(guide).toHaveAttribute('aria-expanded', 'false')
        await expect(diagram).toHaveAttribute('data-mermaid-fullscreen', 'true')
        await group.press('ArrowRight')
        await expect(legend).toContainText('按产品和版本管理')
        await group.press('Escape')
        await expect(diagram).toHaveAttribute('data-mermaid-fullscreen', 'true')
        await group.press('Escape')
        await expect(diagram).toHaveAttribute('data-mermaid-fullscreen', 'false')
        const stateURL = new URL(DEV_DOCS_ROUTE, page.url())
        stateURL.searchParams.set('path', 'docs/business/finance/财务业务与核销.md')
        await page.goto(stateURL.href)
        await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered')
        await expect(wires).toHaveCount(3)
        const transition = legend.getByRole('button', { name: '状态转换 3' })
        await transition.press('ArrowLeft')
        await expect(legend).toContainText('已结清 → 已过账')
        await expect(lit).toHaveCount(1)
        const states = await diagram.locator('g.node').evaluateAll((groups) => groups.map((g) => g.dataset.graphNode))
        assert.deepEqual(states.sort(), ['draft', 'posted', 'settled'])
        await expect(diagram.locator('g.node[data-connection-focus="lit"]')).toHaveCount(2)
        await diagram.screenshot({ path: path.join(outputDir, 'document-state.png') })
        stateURL.searchParams.set('path', 'docs/architecture/状态工作流事实边界.md')
        await page.goto(stateURL.href)
        await expect(figures).toHaveCount(2)
        for (const figure of await figures.all()) {
          await expect(figure).toHaveAttribute('data-mermaid-status', 'rendered')
          await expect(figure.locator('path[data-graph-wire]')).toHaveCount(await figure.locator('g.edgePaths path[data-edge]').count())
        }
        await figures.first().locator('[data-line-kind="main"]').press('ArrowRight')
        await expect(figures.first().locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(1)
        await expect(figures.last().locator('[data-connection-focus]')).toHaveCount(0)
        await figures.last().locator('[data-line-kind="main"]').press('ArrowLeft')
        await expect(figures.last().locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(1)
        await expect(figures.first().locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(1)
        await page.setViewportSize({ width: 1280, height: 800 })
        await assertNoHorizontalOverflow(page, '同一文档多张图独立选线')
      },
    },
    {
      name: 'dev-project-handbooks',
      path: DEV_DOCS_ROUTE,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const tree = page.getByRole('region', { name: '项目文档目录树', exact: true })
        const manuals = tree.locator('[data-dev-doc-dir="docs/manuals"]')
        const reader = page.locator('article.erp-dev-docs-markdown')
        const search = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
        const results = page.getByRole('region', { name: '文档搜索结果', exact: true })
        const books = [
          ['业务使用手册', 'accessories-purchase', '采购订单', '采购订单'],
          ['管理员与实施手册', '实施准备--preparation', '实施准备 / Preparation'],
          ['技术维护与运维手册', '架构与真源--architecture', '架构与真源 / Architecture'],
        ]

        await expect(manuals).toHaveCount(0)
        await selectDevDocsFilter(page, '全部资料')
        await expect(manuals).toContainText('使用与实施手册')
        if (await manuals.getAttribute('aria-expanded') === 'false') await manuals.click()

        for (const [title, anchor, section, headingId = anchor] of books) {
          const documentPath = `docs/manuals/${title}.md`
          const document = `[data-dev-doc-key="doc:${documentPath}"]`
          await showDocumentSearch(page, search)
          await tree.locator(`${document} .erp-dev-docs-tree__doc`).click()
          await expect(reader.getByRole('heading', { level: 1, name: new RegExp(`^${title}`, 'u') })).toBeVisible()

          if (title === '管理员与实施手册') {
            const fullText = page.getByRole('radiogroup', { name: '阅读范围' }).getByText('全文', { exact: true })
            if (await fullText.isVisible()) await fullText.click()
            await expect(reader).toContainText('生成、重新生成和填入都不会改密')
          }
          await showDocumentSearch(page, search)
          await search.fill(title)
          await search.press('Enter')
          await results.locator(`${document} .erp-dev-docs-list__open`).click()
          await expect(page).toHaveURL((url) => url.searchParams.get('path') === documentPath)
          await page.getByRole('button', { name: '清除搜索', exact: true }).click()

          const bookmark = new URL(DEV_DOCS_ROUTE, page.url())
          bookmark.searchParams.set('path', documentPath)
          bookmark.searchParams.set('library', 'all')
          bookmark.hash = anchor
          await page.goto(bookmark.href)
          await page.reload()
          await expect(page).toHaveURL(bookmark.href)
          await expect(reader.getByRole('heading', { name: section, exact: true })).toBeInViewport()
          await expect(search).toBeVisible()
          await expect(tree.locator(`${document} [aria-current="true"]`)).toBeInViewport()
          await expect(page.locator(`.erp-dev-docs-toc [data-dev-doc-heading-id="${headingId}"][aria-current="location"]`)).toBeVisible()
        }
      },
    },
    {
      name: 'dev-document-directory-structure',
      path: '/__dev/docs',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const folder = 'docs/engineering'
        const documentPath = `${folder}/文档阅读与维护规范.md`
        const sidebar = page.getByRole('region', { name: '文档目录', exact: true })
        const tree = sidebar.getByRole('region', { name: '项目文档目录树', exact: true })
        const treeFolder = (path) => tree.locator(`[data-dev-doc-dir="${path}"]`)
        const treeDocument = tree.locator(`[data-dev-doc-key="doc:${documentPath}"] .erp-dev-docs-tree__doc`)
        const map = page.locator('.erp-dev-docs-map')
        const viewport = map.getByRole('region', { name: '项目文档目录关系画布', exact: true })
        const graph = map.locator('.erp-markdown-mermaid')
        const folderNode = (path) => map.getByRole('button', { name: `查看目录 ${path}/`, exact: true })
        const documentNode = map.getByRole('button', { name: /^打开文档 文档阅读与维护规范/u })
        const article = page.locator('article.erp-dev-docs-markdown')
        const readingTitle = article.getByRole('heading', { name: '文档阅读与维护规范', exact: true })
        const back = page.getByRole('button', { name: '返回目录图 · engineering/', exact: true })
        const query = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
        const captureCanvas = () => viewport.evaluate((node) => ({
          left: node.scrollLeft,
          top: node.scrollTop,
          zoom: node.firstElementChild.dataset.mermaidZoom,
        }))
        const captureDirectory = () => tree.evaluate((node) => ({
          folders: Array.from(node.querySelectorAll('[data-dev-doc-dir]'), (folder) => folder.dataset.devDocDir),
          top: node.scrollTop,
        }))

        await expectDevDocsLibrary(page, '业务与交付')
        await page.getByRole('tab', { name: '目录图', exact: true }).click()
        await expect(graph).toHaveAttribute('data-mermaid-detailed', 'true')
        await expect(page.locator('.erp-dev-document-workspace__subnav').getByRole('textbox', { name: '搜索项目文档' })).toBeVisible()
        await expect(viewport).toHaveCSS('background-image', /radial-gradient/u)
        await expectDevDocsLibrary(page, '全部资料')
        await expect(folderNode('server')).toBeVisible()
        await expect(folderNode('docs/architecture')).toBeVisible()
        await expect(documentNode).toHaveCount(0)
        await expect(treeFolder('docs')).toHaveAttribute('aria-current', 'location')
        await expectDrawingFits(map, viewport, '.erp-markdown-mermaid__canvas > svg')
        await tree.evaluate((node) => { node.dataset.testDirectoryInstance = 'original' })
        await page.screenshot({ path: path.join(outputDir, 'directory-overview.png') })

        const docsArrow = tree.getByRole('button', { name: '收起docs', exact: true })
        const mapURL = page.url()
        await docsArrow.click()
        await expect(treeFolder(folder)).toBeHidden()
        assert.equal(page.url(), mapURL, '文件夹箭头不切换目录图')
        await folderNode(folder).press('Enter')
        await expect(page).toHaveURL((url) => url.searchParams.get('folder') === folder)
        await expect(folderNode(folder)).toBeFocused()
        await expect(treeFolder(folder)).toHaveAttribute('aria-current', 'location')
        await expect(treeFolder(folder)).toBeVisible()
        await expect(folderNode('server')).toBeVisible()
        await expect(folderNode('docs/architecture')).toBeVisible()
        await expect(documentNode).toBeVisible()
        await expectDrawingFits(map, viewport, '.erp-markdown-mermaid__canvas > svg')
        const mapModeSwitch = map.getByRole('group', { name: '目录图呈现方式', exact: true })
        await mapModeSwitch.getByRole('button', { name: '归属明细表', exact: true }).click()
        const relations = map.getByRole('table', { name: '目录图节点与关系', exact: true })
        const documentRelation = relations.getByRole('rowheader', { name: '文档阅读与维护规范', exact: true }).locator('..')
        await expect(documentRelation).toContainText(`${folder}/`)
        await expect(documentRelation).not.toContainText(documentPath)
        await mapModeSwitch.getByRole('button', { name: '关系图谱', exact: true }).click()
        await expect(relations).toHaveCount(0)
        await expect(sidebar.getByRole('button', { name: '目录操作' })).toHaveCount(0)
        await selectDevDocsFilter(page, '仅标题')
        await query.fill('文档阅读与维护规范')
        await query.press('Enter')
        const results = page.getByRole('region', { name: '文档搜索结果', exact: true })
        await expect(results.getByText('文档阅读与维护规范', { exact: true })).toBeVisible()
        await expect(results).not.toContainText(documentPath)
        await expect(tree).toHaveAttribute('data-test-directory-instance', 'original')
        await map.getByRole('button', { name: '切换项目文档目录关系为纵向布局', exact: true }).click()
        await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
        await expect(graph).toHaveAttribute('data-mermaid-status', 'rendered')
        await map.getByRole('button', { name: '放大项目文档目录关系', exact: true }).click()
        await documentNode.focus()
        await viewport.evaluate((node) => node.scrollTo({ left: 180, top: 160, behavior: 'instant' }))
        await tree.evaluate((node) => node.scrollTo({ top: 95, behavior: 'instant' }))
        const before = { canvas: await captureCanvas(), directory: await captureDirectory() }
        assert(before.canvas.top > 0 || before.canvas.left > 0, '记录实际改变后的画布位置')
        assert(before.directory.top > 0, '记录实际改变后的目录树位置')

        await documentNode.press('Enter')
        await expect(readingTitle).toBeFocused()
        await expect(tree).toHaveAttribute('data-test-directory-instance', 'original')
        await expect(treeDocument).toHaveAttribute('aria-current', 'true')
        await expect(back).toHaveCount(0)
        await expect(page.getByRole('navigation', { name: '仓库路径' })).toHaveAttribute('title', documentPath.split('/').slice(0, -1).join('/'))
        await treeFolder('server').click()
        await expect(page).toHaveURL((url) => url.searchParams.get('path') === documentPath)
        await expect(readingTitle).toBeVisible()
        await page.screenshot({ path: path.join(outputDir, 'directory-document.png') })

        await page.goBack()
        await expect(documentNode).toBeFocused()
        await expect(query).toHaveValue('文档阅读与维护规范')
        await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
        await expect.poll(captureCanvas).toEqual(before.canvas)
        await expect.poll(captureDirectory).toEqual(before.directory)
        await page.goForward()
        await expect(readingTitle).toBeVisible()
        await page.goBack()
        await expect(documentNode).toBeFocused()
        await expect.poll(captureCanvas).toEqual(before.canvas)
        await page.getByRole('button', { name: '清除搜索', exact: true }).click()
        await expect(treeFolder(folder)).toHaveAttribute('aria-current', 'location')
        await expect(folderNode('server')).toBeVisible()
        await page.screenshot({ path: path.join(outputDir, 'directory-restored.png') })

        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          const address = new URL('/__dev/docs?directory=graph&library=all', page.url())
          address.searchParams.set('folder', folder)
          address.searchParams.set('path', width === 390 ? documentPath : 'server/README.md')
          await page.goto(address.href)
          const directoryToggle = page.getByRole('button', { name: '目录与搜索', exact: true })
          await expect(directoryToggle).toHaveCount(0)
          await expect(treeFolder(folder)).toBeVisible()
          await treeDocument.press('Enter')
          await expect(readingTitle).toBeVisible()
          await expect(directoryToggle).toHaveCount(0)
          await page.goBack()
          await expect(treeDocument).toBeFocused()
          await expect(directoryToggle).toHaveCount(0)
          await expect(page).toHaveURL((url) => url.searchParams.get('folder') === folder && url.searchParams.get('directory') === 'graph')
          await assertNoHorizontalOverflow(page, `${width}px 全局目录与原位返回`)
        }
        const fresh = await page.context().newPage()
        try {
          await fresh.setViewportSize({ width: 390, height: 844 })
          await fresh.goto(new URL(`/__dev/docs?directory=graph&folder=${encodeURIComponent(folder)}&library=all`, page.url()).href)
          const freshMap = fresh.locator('.erp-dev-docs-map')
          const freshViewport = freshMap.getByRole('region', { name: '项目文档目录关系画布', exact: true })
          await expectDrawingFits(freshMap, freshViewport, '.erp-markdown-mermaid__canvas > svg')
          await verifyFullscreenDirectoryDrilldown(fresh)
        } finally {
          await fresh.close()
        }
      },
    },
    {
      name: 'dev-document-reading-stale-source',
      path: '/__dev/docs?directory=graph&group=%E5%B7%A5%E7%A8%8B',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const article = page.locator('article.erp-dev-docs-markdown')
        const directory = page.locator('.erp-dev-docs-map')
        const sourceDoc = 'docs/engineering/文档阅读与维护规范.md'
        const sourceNode = directory.getByRole('button', { name: /^打开文档 文档阅读与维护规范/u })
        const catalogModule = (url) => url.pathname.endsWith('/@id/__x00__virtual:plush-workbench-documents')
        await sourceNode.press('Enter')
        await expect(article.getByRole('heading', { name: '文档阅读与维护规范', exact: true })).toBeVisible()
        let removedFromCatalog = false
        await page.route(catalogModule, async (route) => {
          const response = await route.fetch()
          const lines = (await response.text()).split('\n')
          const retained = lines.filter((line) => !line.startsWith(`${JSON.stringify(sourceDoc)}:`))
          removedFromCatalog ||= retained.length === lines.length - 1
          await route.fulfill({ response, body: retained.join('\n') })
        })
        await page.reload()
        await expect(page.getByText('当前控制台未收录此文档', { exact: true })).toBeVisible()
        assert(removedFromCatalog, '从已打开的控制台清单中移除一个浏览器夹具条目')
        await page.goBack()
        await expect(page).toHaveURL((url) => url.searchParams.get('group') === '工程' && url.searchParams.get('directory') === 'graph')
        await expect(directory.getByText('原目录节点已不可用', { exact: true })).toBeVisible()
        await expect(directory.getByRole('heading', { name: '工程', exact: true }).locator('span')).toBeFocused()
        await expect(sourceNode).toHaveCount(0)
        await expect(directory.getByRole('button', { name: /^打开文档 /u }).first()).toBeVisible()
        await page.screenshot({ path: path.join(outputDir, '06-stale-directory-node.png') })
        await page.unroute(catalogModule)

        await page.goto(new URL('/__dev/visualization?figure=erp-layers', page.url()).href)
        await expect(page.getByRole('heading', { name: 'ERP 的六层职责', exact: true })).toBeVisible()
        await page.getByRole('link', { name: '查看原文', exact: true }).click()
        await expect(page).toHaveURL(/#six-layers$/u)
        const originalFigure = (url) => url.pathname.endsWith('/docs/architecture/README.md') && url.searchParams.has('raw')
        let removedFigureSource = false
        await page.route(originalFigure, async (route) => {
          const response = await route.fetch()
          const script = await response.text()
          const changed = script.replace('id=\\"six-layers\\"', 'id=\\"old-layers\\"')
          removedFigureSource ||= script !== changed
          await route.fulfill({ response, body: changed })
        })
        await page.reload()
        await expect(article.getByRole('heading', { name: /^六层业务与系统职责/u })).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL((url) => url.pathname === '/__dev/visualization' && !url.searchParams.has('figure'))
        assert(removedFigureSource, '打开原文章节后仅在隔离浏览器中让原专题图源锚点失效')
        await expect(page.getByText('原专题图已不可用', { exact: true })).toBeVisible()
        await expect(page.getByRole('navigation', { name: '图形目录', exact: true })).toBeVisible()
        await page.screenshot({ path: path.join(outputDir, '07-stale-figure-catalog.png') })
        await page.unroute(originalFigure)

        await page.goto(new URL('/__dev/docs?path=docs%2Farchitecture%2Fold-note.md', page.url()).href)
        await expect(page.getByText('当前控制台未收录此文档', { exact: true })).toBeVisible()
        await page.getByRole('link', { name: '文档首页', exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('path') === 'docs/README.md')

        await page.goto(new URL('/__dev/docs?path=docs%2Farchitecture%2FREADME.md#old-heading', page.url()).href)
        await expect(page.getByText('原章节已不可用', { exact: true })).toBeVisible()
        await page.getByRole('button', { name: '查看文档顶部', exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('path') === 'docs/architecture/README.md' && !url.hash)
        await expect(article.getByRole('heading', { name: '架构边界', exact: true })).toBeVisible()
        await expect(page.getByText('原章节已不可用', { exact: true })).toHaveCount(0)
        await fs.writeFile(path.join(outputDir, 'stale-sources.json'), JSON.stringify({
          directory: { removedFromCatalog, opened: sourceDoc, fallback: '工程', focus: '工程', notice: '原目录节点已不可用' },
          figure: { removedFigureSource, original: '#six-layers', fallback: '/__dev/visualization', notice: '原专题图已不可用' },
          oldPath: { fallback: 'docs/README.md' },
          oldHeading: { fallback: 'docs/architecture/README.md', hash: '' },
        }, null, 2))
      },
    },
    {
      name: 'dev-document-reading-roundtrip',
      path: '/__dev/docs?directory=graph&group=all&library=all',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const map = page.locator('.erp-dev-docs-map')
        const view = map.getByRole('region', { name: '项目文档目录关系画布', exact: true })
        const graph = map.locator('.erp-markdown-mermaid')
        const query = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
        const original = map.getByRole('button', { name: /^打开文档 文档阅读与维护规范/u })
        const backToMap = page.getByRole('button', { name: '返回目录图 · 工程', exact: true })
        const article = page.locator('article.erp-dev-docs-markdown')
        const canvas = () => view.evaluate((element) => ({
          left: element.scrollLeft,
          top: element.scrollTop,
          zoom: element.firstElementChild.dataset.mermaidZoom,
        }))
        // 工程文档会按画布尺寸自动分列，宽屏下 140% 仍可能完整显示。
        // 用短桌面视口制造真实溢出，两次历史恢复均保持相同视口。
        const overviewViewport = page.viewportSize()
        await page.setViewportSize({ width: 1024, height: 540 })
        await map.getByRole('button', { name: '查看 工程 分类', exact: true }).press('Enter')
        await map.getByRole('heading', { name: '工程', exact: true }).waitFor()
        await query.fill('docs/engineering')
        await query.press('Enter')
        await expect(map.getByText('正在检索完整正文')).toHaveCount(0)
        await expect(page).toHaveURL(({ searchParams }) => searchParams.get('directory') === 'graph' &&
          searchParams.get('library') === 'all' && searchParams.get('group') === '工程')
        await expect(original).toBeVisible()
        await map.getByRole('button', { name: '切换项目文档目录关系为纵向布局' }).click()
        await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
        await expect(graph).toHaveAttribute('data-mermaid-status', 'rendered')
        await map.getByRole('button', { name: '重置项目文档目录关系为 100%', exact: true }).click()
        const zoomIn = map.getByRole('button', { name: '放大项目文档目录关系', exact: true })
        await zoomIn.click()
        await zoomIn.click()
        await expect(view.locator('.erp-markdown-mermaid__canvas')).toHaveAttribute('data-mermaid-zoom', '140')
        // 放大按钮在下一帧恢复取景和焦点，完成后再模拟用户滚动。
        await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-map' })
        const extent = await view.evaluate(({ scrollWidth, clientWidth, scrollHeight, clientHeight }) =>
          ({ scrollWidth, clientWidth, scrollHeight, clientHeight }))
        assert(extent.scrollWidth > extent.clientWidth || extent.scrollHeight > extent.clientHeight,
          `工程目录图在 140% 下必须有真实滚动空间：${JSON.stringify(extent)}`)
        await original.focus()
        await view.evaluate((element) => element.scrollTo({ left: 260, top: 180, behavior: 'instant' }))
        const before = await canvas()
        assert(before.left > 0 || before.top > 0, '原图需要真实画布位移')
        assert.equal(before.zoom, '140')
        await original.press('Enter')
        await expect(article.getByRole('heading', { name: '文档阅读与维护规范', exact: true })).toBeVisible()
        await expect(backToMap).toHaveCount(0)
        await page.screenshot({ path: path.join(outputDir, '01-reader-return-to-engineering.png') })
        await page.goBack()
        await expect(original).toBeFocused()
        await expect(original).toHaveAttribute('aria-pressed', 'true')
        await expect(query).toHaveValue('docs/engineering')
        await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
        await expect.poll(canvas).toEqual(before)
        const restored = await canvas()
        await page.screenshot({ path: path.join(outputDir, '02-engineering-map-restored.png') })
        await page.goForward()
        await expect(backToMap).toHaveCount(0)
        await page.goBack()
        await expect(original).toBeFocused()
        await expect.poll(canvas).toEqual(before)
        await page.goBack()
        await expect(map.getByRole('heading', { name: '项目文档目录图', exact: true })).toBeVisible()
        await page.setViewportSize(overviewViewport)

        await page.goto(new URL('/__dev/visualization', page.url()).href)
        await page.getByRole('searchbox', { name: '搜索正式图形' }).fill('系统分层职责与扩展边界')
        await page.getByRole('link', { name: 'ERP 六层职责图', exact: true }).click()
        const layerTitle = 'ERP 的六层职责'
        const layers = page.getByRole('heading', { name: layerTitle, exact: true })
        await expect(layers).toBeVisible()
        const sourceFigure = article.locator('figure[data-doc-diagram="architecture"]')
        const fullArchitecture = page.locator('figure[data-doc-diagram="architecture"]')
        await verifyArchitectureExchange(fullArchitecture, { interactive: true, layout: 'wide' })
        const integration = page.getByRole('region', { name: '系统接入边界', exact: true })
        const direct = integration.getByRole('button', { name: '合同直连', exact: true })
        const adapter = integration.getByRole('button', { name: '按需翻译', exact: true })
        const scenario = page.getByRole('region', { name: '接入场景说明' })
        const bPassed = scenario.getByRole('radio', { name: 'B 行已合格' })
        await expect(direct).toHaveAttribute('aria-pressed', 'true')
        await expect(scenario.getByText('partner.get_purchase_order', { exact: true })).toBeVisible()
        await expect(page.getByRole('region', { name: '贯穿各层', exact: true })).toBeVisible()
        const resetLayers = await verifyStandaloneDocumentFigure(page, layerTitle)
        const layer = page.getByRole('button', { name: '业务能力', exact: true })
        const layerSource = page.getByRole('link', { name: '查看原文', exact: true })
        await resetLayers.click()
        await integration.getByRole('button', { name: 'ERP 领域用例', exact: true }).click()
        await expect(layer).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByRole('region', { name: '所选职责' })).toContainText('领域用例核验办理条件，写入单据、库存或财务等正式记录')
        await adapter.click()
        await expect(adapter).toHaveAttribute('aria-pressed', 'true')
        await expect(scenario.getByRole('radio', { name: 'B 行待检' })).toBeChecked()
        await expect(scenario).toContainText('仅 A 行（3 件）')
        await expect(scenario).toContainText('整单受阻')
        await scenario.getByText('B 行已合格', { exact: true }).click()
        await expect(bPassed).toBeChecked()
        await expect(scenario).toContainText('A、B 两行共 5 件')
        await expect(scenario).toContainText('保存持久回执后才可交接')
        await direct.click()
        await expect(scenario.getByText('partner.get_purchase_order', { exact: true })).toBeVisible()
        await adapter.click()
        await expect(bPassed).toBeChecked()
        await page.screenshot({ path: path.join(outputDir, '03-formal-figure-source.png') })
        await layerSource.press('Enter')
        await expect(page).toHaveURL(/#six-layers$/u)
        await expect(article.getByRole('heading', { name: /^六层业务与系统职责/u })).toBeFocused()
        await verifyArchitectureExchange(sourceFigure, { layout: 'wide' })
        const inlineFigures = article.locator('.erp-dev-visualization__figure[data-layout="inline"]')
        await expect(inlineFigures).toHaveCount(2)
        for (const canvas of await inlineFigures.all()) {
          await expect(canvas.locator('.erp-diagram-view-controls')).toHaveCount(1)
          await expect(canvas.locator('.erp-connections > aside[data-diagram-legend-target]')).toBeVisible()
          await chooseDiagramOverview(canvas.locator('[data-diagram-zoom-action="fit-all"]'))
          await expect(canvas.locator('[data-diagram-zoom-label]')).toHaveText('100%')
        }
        const inlineLayers = inlineFigures.filter({ has: page.locator('figure[data-doc-diagram="architecture"]') })
        await inlineLayers.getByRole('button', { name: `放大${layerTitle}`, exact: true }).click()
        await expect(inlineLayers.locator('[data-diagram-zoom-label]')).not.toHaveText('100%')
        const inlineZoom = await inlineLayers.locator('[data-diagram-zoom-label]').textContent()
        const expand = inlineLayers.getByRole('button', { name: `全屏查看${layerTitle}`, exact: true })
        await expand.click()
        await expect(inlineLayers.locator('.erp-diagram-view-controls')).toHaveAttribute('data-fullscreen', 'true')
        await inlineLayers.getByRole('button', { name: `退出${layerTitle}全屏`, exact: true }).click()
        await expect(expand).toBeFocused()
        await expect(inlineLayers.locator('[data-diagram-zoom-label]')).toHaveText(inlineZoom)
        await inlineLayers.getByRole('button', { name: `重置${layerTitle}为 100%`, exact: true }).click()
        await expect(inlineLayers.locator('[data-diagram-zoom-label]')).toHaveText('100%')
        const backToFigure = page.getByRole('button', { name: '返回专题图', exact: true })
        await expect(backToFigure).toHaveCount(0)
        await expect(article.getByRole('link', { name: '查看完整图', exact: true })).toHaveCount(0)
        await page.screenshot({ path: path.join(outputDir, '04-source-chapter-return.png') })
        await page.goBack()
        await expect(layers).toBeVisible()
        await expect(layer).toHaveAttribute('aria-pressed', 'true')
        await expect(adapter).toHaveAttribute('aria-pressed', 'true')
        await expect(bPassed).toBeChecked()
        await expect(layerSource).toBeFocused()
        await expect(resetLayers).toHaveAttribute('aria-pressed', 'true')
        await page.goForward()
        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          await expect(backToFigure).toHaveCount(0)
          await verifyArchitectureExchange(sourceFigure, { layout: 'narrow' })
          for (const canvas of await inlineFigures.all()) {
            await expect(canvas.locator('.erp-connections[data-split-layout="stack"] > aside[data-diagram-legend-target]')).toBeVisible()
            const tools = canvas.locator('.erp-diagram-view-controls')
            if (await tools.getAttribute('data-diagram-mode') !== 'reset') {
              await assertReadingView(tools.locator('[data-diagram-zoom-action="fit-all"]'))
            }
            await expect(canvas.locator('[data-diagram-zoom-label]')).toHaveText('100%')
            await expect.poll(() => canvas.getByRole('region', { name: /画布$/u }).evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
          }
          await assertNoHorizontalOverflow(page, `${width}px 专题图回程`)
        }
        await page.screenshot({ path: path.join(outputDir, '05-mobile-source-return.png') })
        await page.goBack()
        await expect(layer).toHaveAttribute('aria-pressed', 'true')
        await expect(bPassed).toBeChecked()
        await expect(layerSource).toBeFocused()
        await verifyArchitectureExchange(fullArchitecture, { interactive: true, layout: 'narrow' })
        await assertNoHorizontalOverflow(page, '320px 六层职责专题图')
        await page.setViewportSize({ width: 390, height: 640 })
        await expect(integration.getByRole('button', { name: '场景说明', exact: true })).toHaveCount(0)
        await expect(scenario).toBeVisible()
        const qmsSource = scenario.getByRole('link', { name: '来源 · 接入任务与责任', exact: true })
        await qmsSource.scrollIntoViewIfNeeded()
        await expect(qmsSource).toBeInViewport()
        await expect(page.locator('.erp-dev-reference')).toHaveCount(0)
        const qmsSourceTop = await page.evaluate(() => window.scrollY)
        assert(qmsSourceTop > 0, '从窄屏下方场景的源链接发起回程')
        await qmsSource.press('Enter')
        await expect(page).toHaveURL(/#integration-exchange-contracts$/u)
        await page.goBack()
        await expect(qmsSource).toBeFocused()
        await expect(qmsSource).toBeInViewport()
        await expect.poll(() => page.evaluate((top) => Math.abs(window.scrollY - top), qmsSourceTop)).toBeLessThanOrEqual(1)
        await expect(adapter).toHaveAttribute('aria-pressed', 'true')
        await expect(bPassed).toBeChecked()
        await expect(layer).toHaveAttribute('aria-pressed', 'true')
        await page.goBack()
        await expect(page.getByRole('link', { name: 'ERP 六层职责图', exact: true })).toBeFocused()
        await expect(page.getByRole('searchbox', { name: '搜索正式图形' })).toHaveValue('系统分层职责与扩展边界')
        await page.getByRole('button', { name: '打开控制台导航', exact: true }).click()
        const navigation = page.getByRole('dialog', { name: '开发页面导航', exact: true })
        const navItem = navigation.getByRole('link', { name: '文档与规范', exact: true })
        await expect(navItem).toHaveAttribute('aria-current', 'page')
        await expect(navItem).toBeInViewport({ ratio: 1 })
        await expect.poll(() => navItem.evaluate((item) => {
          const bounds = item.getBoundingClientRect()
          const strips = [item.closest('.erp-dev-workspace-nav__secondary'), item.closest('.erp-dev-workspace-nav__routes')]
          return strips.every((strip) => {
            const frame = strip.getBoundingClientRect()
            return bounds.left >= frame.left - 1 && bounds.right <= frame.right + 1
          })
        })).toBe(true)
        await navigation.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(navigation).toBeHidden()
        await page.setViewportSize({ width: 1920, height: 1080 })
        await page.goto(new URL('/__dev/docs?path=docs%2Farchitecture%2FREADME.md#six-layers', page.url()).href)
        await expect(article.getByRole('heading', { name: /^六层业务与系统职责/u })).toBeVisible()
        await expect(backToFigure).toHaveCount(0)
        await expect(page.getByRole('button', { name: '查看所属目录图', exact: true })).toBeVisible()
        const fullFigure = article.getByRole('link', { name: '查看完整图', exact: true })
        await fullFigure.scrollIntoViewIfNeeded()
        const readingTop = await article.evaluate((element) => element.scrollTop)
        await fullFigure.click()
        await expect(layers).toBeVisible()
        await expect(layerSource).toHaveCount(0)
        await page.goBack()
        await expect(fullFigure).toBeFocused()
        await expect.poll(() => article.evaluate((element) => element.scrollTop)).toBe(readingTop)
        await expect(backToFigure).toHaveCount(0)
        await page.goto(new URL('/__dev/visualization?figure=purchase-inbound', page.url()).href)
        const purchaseFigureTitle = '采购入库确认的两个办理入口'
        await expect(page.getByRole('heading', { name: purchaseFigureTitle, exact: true })).toBeVisible()
        await verifyStandaloneDocumentFigure(page, purchaseFigureTitle)
        await page.getByRole('link', { name: '查看原文', exact: true }).click()
        await expect(page).toHaveURL(/#node-input-execution-output$/u)
        await expect(backToFigure).toHaveCount(0)
        await page.setViewportSize({ width: 390, height: 844 })
        for (const [figure, title] of [['erp-layers', layerTitle], ['purchase-inbound', purchaseFigureTitle]]) {
          await page.goto(new URL(`/__dev/visualization?figure=${figure}`, page.url()).href)
          await verifyStandaloneDocumentFigure(page, title, { fitAtNaturalSize: figure === 'erp-layers' })
          if (figure === 'erp-layers') await verifyArchitectureExchange(fullArchitecture, { interactive: true, layout: 'narrow' })
          await assertNoHorizontalOverflow(page, `390px ${title}`)
        }
        await page.goto(new URL('/__dev/visualization?figure=unregistered', page.url()).href)
        await expect(page.getByText('图示暂不可用', { exact: true })).toBeVisible()
        await expect(page.getByRole('link', { name: '查看图形目录', exact: true })).toBeVisible()
        await fs.writeFile(path.join(outputDir, 'roundtrip.json'), JSON.stringify({
          directory: { group: '工程', query: 'docs/engineering', direction: 'TB', before, restored },
          figure: { selected: '业务能力', source: 'docs/architecture/README.md#six-layers', readingTop, qmsSourceTop },
          mobileWidths: [390, 320],
        }, null, 2))
      },
    },
    {
      name: 'dev-workbench-contextual-reading-desktop',
      path: '/__dev/integration?view=architecture&architecture=lineage&chain=purchase_to_inventory',
      viewport: { width: 1440, height: 940 },
      beforeNavigate: installPermissionRelationshipMock,
      verify: async (page) => {
        await verifyIntegrationArchitectureRoundTrip(page)
        const visit = (route) => page.goto(new URL(route, page.url()).href)
        const graph = page.locator('[data-integration-diagram="lineage"]')
        const viewport = graph.getByRole('region', { name: /画布$/u })
        const node = graph.getByRole('button', { name: '生成采购应付草稿，查看详情', exact: true })
        const detail = page.getByRole('dialog', { name: '生成采购应付草稿', exact: true })
        const method = detail.getByRole('link', { name: '查看方法合同', exact: true })
        const contract = page.getByRole('dialog').filter({ has: page.getByRole('region', { name: '当前接口详情' }) })
        const returnToLineage = page.getByRole('button', { name: '返回 数据血缘', exact: true })
        const graphView = () => viewport.evaluate((element) => ({
          zoom: element.dataset.integrationZoom,
          left: element.scrollLeft,
          top: element.scrollTop,
        }))
        const readContract = async () => {
          await method.click()
          await expect(page).toHaveURL((url) => url.searchParams.get('rpc') === 'operational_fact.create_payable_from_purchase_receipt')
          await expect(contract.getByText('operational_fact.create_payable_from_purchase_receipt', { exact: true })).toBeVisible()
        }
        const enlarge = graph.getByRole('button', { name: /^放大/u })
        for (let step = 0; step < 6; step += 1) {
          await enlarge.click()
          if (await viewport.evaluate((element) => element.scrollHeight > element.clientHeight + 140)) break
        }
        await viewport.evaluate((element) => element.scrollTo(90, 140))
        await node.press('Enter')
        const before = await graphView()
        assert(before.top > 0, '节点下钻前有真实画布位移')
        await readContract()
        await expect(returnToLineage).toHaveCount(0)
        await page.goBack()
        await expect(detail).toBeVisible()
        await expect(method).toBeFocused()
        await expect.poll(graphView).toEqual(before)
        await readContract()
        await page.goBack()
        await expect(detail).toBeVisible()
        await expect(method).toBeFocused()
        await expect.poll(graphView).toEqual(before)
        await detail.getByRole('button', { name: '关闭图中详情', exact: true }).click()
        await expect(node).toBeFocused()

        const readSource = async (source, documentPath, headingId, returnLabel) => {
          await source.click()
          await expect(page.locator('.erp-dev-reference')).toBeVisible()
          await expect(page.locator('.erp-dev-reference .erp-dev-docs-sidebar, .erp-dev-reference .erp-dev-page-header')).toHaveCount(0)
          await expect(page).toHaveURL((url) => url.searchParams.get('path') === documentPath && decodeURIComponent(url.hash) === `#${headingId}`)
          await expect(page.locator(`[data-markdown-anchor][id=${JSON.stringify(headingId)}]`).first()).toBeAttached()
          const back = page.getByRole('button', { name: returnLabel, exact: true })
          await expect(back).toHaveCount(0)
          await page.goBack()
          await expect(source).toBeFocused()
        }
        await visit('/__dev/quality-gates?view=governance&filter=all&guide=review')
        await expect(page).toHaveURL(/filter=all&guide=flows/u)
        await expect(page.getByRole('heading', { name: '质量门禁', exact: true })).toBeFocused()
        const references = page.getByRole('navigation', { name: '执行流程参考文档' })
        for (const [name, path, anchor] of [
          ['自动化测试策略', 'docs/engineering/testing/自动化测试策略.md', '验证层级-t0-t8'],
          ['门禁选择与完整检查', 'scripts/qa/README.md', '门禁选择与完整检查'],
          ['发布门禁', 'docs/engineering/部署约定.md', '分层门禁'],
        ]) {
          await readSource(references.getByRole('link', { name, exact: true }), path, anchor, '返回 执行流程')
          await expect(page).toHaveURL(/filter=all&guide=flows/u)
        }
      },
    },
    {
      name: 'dev-workbench-all-page-menus',
      path: '/__dev',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await installMissingCoverage(page)
        await installDatabaseMigrationFixture(page)
      },
      verify: async (page) => {
        const routes = [...DEV_WORKSPACE_NAV_ITEMS, ...DEV_SECONDARY_NAV_ITEMS, { route: DEV_VERSION_GUIDE_ROUTE, label: '发布操作指引' }]
        const evidence = []
        for (const { route, label } of routes) {
          if (new URL(page.url()).pathname !== route) await page.goto(new URL(route, page.url()).href)
          await page.locator('h1').first().waitFor()
          if (route === '/__dev/project-skills') {
            const directory = page.getByRole('region', { name: '项目 Skill 目录', exact: true })
            await directory.locator('.erp-directory-header').getByRole('heading', { name: 'Skill 目录', exact: true }).waitFor()
            await directory.getByRole('navigation', { name: 'Skill 条目', exact: true }).getByRole('button').first().waitFor()
          }
          if (route === '/__dev/docs') await page.locator('.erp-dev-docs-tree__doc').first().waitFor()
          if (route === '/__dev/ui-design') await expectDefaultDesignSamples(page)
          const links = await page.locator('a[href]:visible').evaluateAll((nodes) => nodes.map((link) => link.getAttribute('href')))
          assert.deepEqual(links.filter(isWorkbenchImplementationLink), [], `${label}不提供仓库文件或补丁查阅入口`)
          assert.equal(await page.locator('.erp-markdown-mermaid__source, .erp-doc-diagram--invalid pre').count(), 0, `${label}图形失败不回显定义`)
          const navigation = await page.locator('.erp-dev-workspace-nav').evaluateAll((nodes) => nodes.flatMap((node) => [...node.querySelectorAll('a[aria-current="page"]')].map((link) => {
            const style = getComputedStyle(link)
            return {
              text: link.textContent.trim(),
              border: ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Color`] !== 'rgba(0, 0, 0, 0)'),
              shadow: style.boxShadow,
            }
          })))
          for (const current of navigation) {
            assert.equal(current.border, false, `${label}侧栏不叠加边框`)
            assert.equal(current.shadow, 'none', `${label}侧栏不叠加底线`)
          }
          assert(navigation.length <= 1, `${label}侧栏只有一个当前位置`)
          const selector = '.erp-directory-item:visible'
          const rows = await page.locator(selector).count() ? await assertPlainDirectory(page, selector, assert) : []
          await assertNoHorizontalOverflow(page, label)
          evidence.push({ route, label, title: await page.locator('h1').first().innerText(), currentNavigation: navigation, directoryRows: rows.length })
        }
        await fs.writeFile(path.join(outputDir, 'workbench-menu-page-audit.json'), JSON.stringify(evidence, null, 2))
      },
    },
    {
      name: 'dev-workbench-document-unified-search',
      path: DEV_DOCS_ROUTE,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const controls = page.getByRole('group', { name: '项目文档检索', exact: true })
        const search = controls.getByRole('textbox', { name: '搜索项目文档' })
        const clearSearch = controls.getByRole('button', { name: '清除搜索', exact: true })
        const directory = page.getByRole('region', { name: '文档目录', exact: true })
        const designDirectory = 'docs/design/ui-design'
        const spec = 'docs/design/可视化表达规范.md'
        const rationale = `${designDirectory}/交互设计说明.md`
        const waitForDocument = (path) => page.waitForURL((url) => url.searchParams.get('path') === path)
        const searchResult = (path) => page.locator(`[data-dev-doc-key="doc:${path}"] .erp-dev-docs-list__open`)
        await directory.waitFor()
        await assertDevDocsDirectorySpace(page, assert)
        await verifyDevDocsScopeHelp(page, assert)
        const readerTools = page.locator('.erp-dev-docs-reader__toolbar--document')
        const topAction = readerTools.getByRole('button', { name: '回到顶部', exact: true })
        await expect(topAction).toHaveAttribute('aria-disabled', 'true')
        assert((await readerTools.boundingBox()).height <= 40, '正文路径与操作保持在紧凑工具条内')
        await expect(controls.getByLabel('项目文档层级', { exact: true })).toHaveCount(0)

        const filterTrigger = controls.getByRole('button', { name: /^筛选/u })
        const clearFilters = controls.getByRole('button', { name: '清空筛选', exact: true })
        const chooseSync = async (name) => {
          await filterTrigger.click()
          const options = page.getByRole('group', { name: '文档核对范围', exact: true })
          await options.getByRole('button', { name }).click()
          await expect(options.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
          await expect(page.getByRole('group', { name: '项目文档目录范围' })).toHaveCount(0)
          await page.keyboard.press('Escape')
          await options.waitFor({ state: 'hidden' })
          await expect(filterTrigger).toBeFocused()
        }
        const label = readerTools.locator('[data-sync-state]')
        await chooseSync('自动生成')
        const manual = 'docs/manuals/业务使用手册.md'
        await searchResult(manual).click()
        await waitForDocument(manual)
        await expect(label).toContainText('自动生成')
        await chooseSync('混合维护')
        await waitForDocument('server/docs/api.md')
        await expect(label).toContainText('混合维护')
        await directory.getByRole('button', { name: '文档首页', exact: true }).click()
        await waitForDocument('docs/README.md')
        await expect(label).toHaveText('正式规范真源')
        assert.equal(new URL(page.url()).searchParams.has('sync'), false)
        await expect(page.locator('.erp-dev-docs-sidebar__section--results')).toHaveCount(0)

        await search.fill('统一界面的目标是让使用者快速识别当前对象')
        await search.press('Enter')
        await searchResult(rationale).waitFor()
        await expect(clearFilters).toHaveCount(0)
        await withDevDocsFilters(page, async (panel) => {
          const reset = panel.getByRole('button', { name: '清空筛选' })
          await expect(reset).toBeDisabled()
          await panel.getByRole('button', { name: '仅标题' }).click()
          await expect(searchResult(rationale)).toHaveCount(0)
          await panel.getByRole('button', { name: '全部资料' }).click()
          await expect(filterTrigger).toHaveAccessibleName('筛选，仅标题、全部资料，已应用 2 项')
          await reset.click()
          await expect(panel).toBeFocused()
          await expect(reset).toBeDisabled()
          await expect(panel.getByRole('button', { name: '全文搜索' })).toHaveAttribute('aria-pressed', 'true')
          await expect(panel.getByRole('button', { name: '业务与交付' })).toHaveAttribute('aria-pressed', 'true')
        })
        await searchResult(rationale).waitFor()
        await selectDevDocsFilter(page, '仅标题')
        const triggerBox = await filterTrigger.boundingBox()
        const clearBox = await clearFilters.boundingBox()
        assert.equal(triggerBox.height, clearBox.height, '筛选和直接清空按钮等高')
        assert.equal(triggerBox.y, clearBox.y, '筛选和直接清空按钮顶边对齐')
        await clearFilters.click()
        await expect(filterTrigger).toBeFocused()
        await expect(filterTrigger).toHaveAttribute('aria-expanded', 'false')
        await expect(clearFilters).toHaveCount(0)
        await expect(search).toHaveValue('统一界面的目标是让使用者快速识别当前对象')
        await searchResult(rationale).waitFor()
        await clearSearch.click()

        await selectDevDocsFilter(page, '仅标题')
        await search.fill('规范')
        await search.press('Enter')
        await searchResult(spec).waitFor()
        await searchResult(spec).click()
        await waitForDocument(spec)
        await clearSearch.click()
        await expect(filterTrigger).toHaveAccessibleName('筛选，仅标题，已应用 1 项')
        await directory.locator(`[data-dev-doc-dir="${designDirectory}"]`).waitFor()
        await directory.locator(`[data-dev-doc-key="doc:${rationale}"] .erp-dev-docs-tree__doc`).click()
        await waitForDocument(rationale)
        await page.goBack()
        await waitForDocument(spec)
        await page.goForward()
        await waitForDocument(rationale)

        const section = '设计资产维护--design-maintenance'
        const bookmark = new URL(DEV_DOCS_ROUTE, page.url())
        bookmark.searchParams.set('path', rationale)
        bookmark.hash = section
        await page.goto(bookmark.href)
        await page.reload()
        await page.getByRole('heading', { name: '设计资产维护 / Design Maintenance', exact: true }).waitFor()
        assert.equal(page.url(), bookmark.href)
        await expect(page.locator(`.erp-dev-docs-toc [data-dev-doc-heading-id="${section}"][aria-current="location"]`)).toBeVisible()
        await topAction.click()
        await expect(page).toHaveURL((url) => url.hash === '')
        await expect(topAction).toHaveAttribute('aria-disabled', 'true')
        await expect.poll(() => page.locator('.erp-dev-docs-markdown').evaluate((body) => body.scrollTop)).toBeLessThanOrEqual(1)

        await page.setViewportSize({ width: 390, height: 844 })
        await directory.waitFor()
        const row = await controls.evaluate((element) => {
          const input = element.querySelector('.erp-dev-docs-search').getBoundingClientRect()
          const filters = element.querySelector('.erp-anchored-control-trigger').getBoundingClientRect()
          return { gap: filters.left - input.right, offset: filters.top - input.top, width: input.width }
        })
        assert(row.gap > 0 && row.gap <= 12 && Math.abs(row.offset) <= 1 && row.width >= 200,
          `窄屏搜索框与筛选按钮同排且可用 ${JSON.stringify(row)}`)
        await withDevDocsFilters(page, async (panel) => {
          await expect(panel).toBeInViewport({ ratio: 1 })
          await expect(panel.getByRole('button', { name: '收起', exact: true })).toBeInViewport({ ratio: 1 })
          await expect(panel.getByRole('button', { name: /自动生成/u })).toBeVisible()
          assert(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth), '筛选浮层无横向溢出')
        })
        await assertNoHorizontalOverflow(page, '统一文档目录窄屏查阅')
        await expect(page.getByRole('button', { name: /更多文档操作|复制路径/u })).toHaveCount(0)
        await expect(page.getByRole('dialog', { name: '请手动复制文档路径' })).toHaveCount(0)
        await expect(page.locator('.erp-dev-docs-reader__path [aria-current="location"]')).toBeVisible()
      },
    },
    {
      name: 'dev-workbench-document-and-guide-menus',
      path: '/__dev/docs?path=server%2FREADME.md&focus=full',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        await verifyChapterDirectory(page, assertNoHorizontalOverflow, path.join(outputDir, 'skill-chapter-directory.png'))
        const toc = page.getByRole('navigation', { name: '文档章节', exact: true })
        const directory = page.locator('.erp-dev-docs-tree')
        const directoryRegion = page.getByRole('region', { name: '文档目录', exact: true })
        const directoryActions = directoryRegion.getByRole('button', { name: '目录操作', exact: true })
        const serverBranch = directory.locator('[data-dev-doc-dir="server"]')
        const docsBranch = directory.locator('[data-dev-doc-dir="docs"]')
        await directory.locator('[aria-current="true"]').waitFor()
        await expect(serverBranch).toBeVisible()
        await expect(docsBranch).toBeVisible()
        await expect(docsBranch.locator('.erp-dev-docs-tree__name')).toHaveText('docs/ · 项目文档')
        const architectureBranch = directory.locator('[data-dev-doc-dir="docs/architecture"]')
        await expect(architectureBranch.locator('.erp-dev-docs-tree__name')).toHaveText('architecture/ · 架构与领域边界')
        await expect(architectureBranch).toBeVisible()
        const chapter = toc.getByRole('button', { name: '快速开始', exact: true })
        const startup = toc.getByRole('button', { name: '启动成功判据', exact: true })
        await chapter.waitFor()
        await startup.waitFor()
        await chapter.click()
        await page.waitForURL((url) => decodeURIComponent(url.hash) === '#快速开始')
        await startup.click()
        await page.waitForURL((url) => decodeURIComponent(url.hash) === '#启动成功判据')
        await startup.and(toc.locator('[aria-current="location"]')).waitFor()
        const body = page.locator('.erp-dev-docs-markdown')
        assert((await body.evaluate((element) => element.scrollTop)) > 0)
        const urlAtSection = page.url()
        await expect(directoryActions).toHaveCount(0)
        const collapse = directoryRegion.getByRole('button', { name: '全部收起', exact: true })
        const expand = directoryRegion.getByRole('button', { name: '全部展开', exact: true })
        const beforeFold = await body.evaluate((node) => node.scrollTop)
        await collapse.press('Enter')
        await expect(expand).toBeFocused()
        await expect(architectureBranch).toBeHidden()
        await expect(serverBranch).toHaveAttribute('aria-current', 'location')
        await expect(directory.locator('[aria-expanded="true"]')).toHaveCount(0)
        await docsBranch.press('Space')
        await expect(architectureBranch).toBeVisible()
        await expect(architectureBranch).toHaveAttribute('aria-expanded', 'false')
        await expect(serverBranch).toHaveAttribute('aria-expanded', 'false')
        await expand.click()
        await expect(directory.locator('.erp-dev-docs-tree__doc[aria-current="true"]')).toBeInViewport()
        await toc.getByRole('button', { name: '全部收起', exact: true }).click()
        await expect(startup).toBeHidden()
        await expect(chapter).toBeVisible()
        assert.equal(page.url(), urlAtSection)
        assert.equal(await body.evaluate((node) => node.scrollTop), beforeFold, '目录开合不改变正文位置')
        await toc.getByRole('button', { name: '展开快速开始', exact: true }).click()
        await expect(startup).toBeVisible()
        await expect(startup).toHaveAttribute('aria-current', 'location')
        await page.reload()
        await startup.and(toc.locator('[aria-current="location"]')).waitFor()
        await expect(serverBranch).toBeVisible()
        await expect(docsBranch).toBeVisible()
        assert.equal(page.url(), urlAtSection)
        await expect(toc.getByRole('button', { name: '全部收起', exact: true })).toBeVisible()
        await assertPlainDirectory(page, '.erp-dev-docs-tree .erp-directory-item', assert)
        await directoryRegion.locator('.erp-directory-header').getByText('文档目录', { exact: true }).waitFor()
        assert.equal(await directory.locator('[aria-expanded="false"]').count(), 0)
        const viewport = page.viewportSize()
        await assertDevDocsTreeHierarchy(directory, assert)
        await page.setViewportSize({ width: 390, height: 844 })
        await directory.waitFor()
        await assertDevDocsTreeHierarchy(directory, assert)
        await assertNoHorizontalOverflow(page, '文档树窄屏常显')
        await page.setViewportSize(viewport)
        await assertDevDocsTreeHierarchy(directory, assert)
        const search = page.getByRole('textbox', { name: '搜索项目文档' })
        await search.fill('控制台')
        await search.press('Enter')
        const result = page.locator('.erp-dev-docs-list__open').first()
        await result.waitFor()
        await result.click()
        await page.locator('.erp-dev-docs-list__open[aria-current="true"]').waitFor()
        await assertPlainDirectory(page, '.erp-dev-docs-list__open', assert)
        const pin = page.locator('.erp-dev-docs-reader__toolbar').getByRole('button', { name: '置顶文档', exact: true })
        if (await pin.count()) await pin.click()
        await assertPlainDirectory(page, '.erp-dev-docs-pinned__open', assert)
        const resultPath = new URL(page.url()).searchParams.get('path')
        await search.fill('')
        await search.press('Enter')
        assert(resultPath)
        await expect(directory.locator(`[data-dev-doc-key="doc:${resultPath}"] [aria-current="true"]`)).toBeVisible()
        assert.equal(new URL(page.url()).searchParams.get('path'), resultPath, '清空搜索后仍定位选中的文档')
        const chapterLink = toc.locator('[data-dev-doc-heading-id]:not([aria-expanded])').nth(1)
        const chapterID = await chapterLink.getAttribute('data-dev-doc-heading-id')
        await chapterLink.press('Enter')
        await page.waitForFunction((id) => document.querySelector('.erp-dev-docs-toc [aria-current="location"]')?.dataset.devDocHeadingId === id, chapterID)
        assert.equal(await chapterLink.evaluate((node) => getComputedStyle(node).outlineWidth), '2px')
        await assertPlainDirectory(page, '.erp-dev-docs-toc__item', assert)
        const idleChapter = toc.locator('.erp-dev-docs-toc__item:not([aria-current])').first()
        const idleBackground = await idleChapter.evaluate((node) => getComputedStyle(node).backgroundColor)
        await idleChapter.hover()
        const hover = await idleChapter.evaluate((node) => ({
          background: getComputedStyle(node).backgroundColor,
          decoration: getComputedStyle(node.querySelector('span')).textDecorationLine,
        }))
        assert.equal(hover.decoration, 'none', '章节悬停时文字无下划线')
        assert.notEqual(hover.background, idleBackground, '章节悬停时用共享底色反馈')
        await verifyDevDocsSidebarResize(page, assert)
        await page.screenshot({ path: path.join(outputDir, 'documents-directory.png') })
        const url = page.url()
        await page.reload()
        await page.locator('.erp-dev-docs-toc [aria-current="location"]').waitFor()
        assert.equal(page.url(), url, '刷新恢复文档、检索条件与章节')
        await page.setViewportSize({ width: 1280, height: 800 })
        const compactChapter = toc.getByRole('button', { name: '章节目录', exact: true })
        if (await compactChapter.isVisible()) await compactChapter.click()
        await assertPlainDirectory(page, '.erp-dev-docs-list__open:visible, .erp-dev-docs-toc__item:visible', assert)
        await assertNoHorizontalOverflow(page)

        await page.setViewportSize(viewport)
        await verifyDocumentWorkspaceViews(page, assert, assertNoHorizontalOverflow)
        await page.setViewportSize(viewport)
        await verifyDevDocsDirectoryMap(page, assert, assertNoHorizontalOverflow)
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto(new URL(DEV_VERSION_GUIDE_ROUTE, page.url()).href)
        const guide = page.getByRole('navigation', { name: '发布指引章节目录' })
        await verifyReadingDivider(page, '调整发布指引目录宽度')
        await page.getByRole('heading', { name: '交付核验入口', exact: true }).waitFor()
        assert.equal(await page.locator('#dev-version-guide-ci').count(), 1)
        const guideSection = guide.getByRole('link', { name: 'Job 并行、汇总与等待', exact: true })
        const guideTitle = page.locator('#dev-version-guide-ci-parallel')
        const branchLayout = await guideSection.evaluate((link) => {
          const branch = link.closest('.erp-directory-branch')
          const groupRow = branch.previousElementSibling
          return {
            indent: link.getBoundingClientRect().left - groupRow.getBoundingClientRect().left,
            guideWidth: getComputedStyle(branch).borderInlineStartWidth,
          }
        })
        assert.deepEqual(branchLayout, { indent: 16, guideWidth: '1px' }, '操作指引目录使用同款层级线和缩进')
        await guideSection.click()
        await page.waitForURL((url) => url.hash === '#dev-version-guide-ci-parallel')
        await page.waitForFunction(() => {
          const { top } = document.getElementById('dev-version-guide-ci-parallel').getBoundingClientRect()
          return top >= 15 && top <= 17
        })
        await guide.locator('[aria-current="location"]').filter({ hasText: 'Job 并行、汇总与等待' }).waitFor()
        assert(await guideTitle.isVisible(), '正文和同章目录持续可见')
        await guide.getByRole('button', { name: '全部收起', exact: true }).click()
        await expect(guideSection).toBeHidden()
        await expect(guide.locator('button[aria-expanded="false"][aria-current="location"]')).toHaveCount(1)
        await guide.getByRole('button', { name: '全部展开', exact: true }).click()
        await expect(guideSection).toBeInViewport()
        await expect(guideSection).toHaveAttribute('aria-current', 'location')
        await page.reload()
        await guideSection.waitFor()
        assert.equal(new URL(page.url()).hash, '#dev-version-guide-ci-parallel')
        await guide.getByRole('link', { name: '本章开头 · CI/CD 流程与原理', exact: true }).click()
        await page.waitForURL((url) => url.hash === '#dev-version-guide-ci')

        const operationDirectory = guide
        const anchor = operationDirectory.getByRole('link', { name: '四处操作各管什么', exact: true })
        await anchor.click()
        await operationDirectory.locator('[aria-current="location"]').filter({ hasText: '四处操作各管什么' }).waitFor()
        await assertPlainDirectory(page, '.erp-dev-version-guide-toc .erp-directory-item', assert)
        const { hash } = new URL(page.url())
        await page.reload()
        await operationDirectory.locator('[aria-current="location"]').filter({ hasText: '四处操作各管什么' }).waitFor()
        assert.equal(new URL(page.url()).hash, hash)
        await anchor.press('Tab')
        await waitForFiniteAnimations(page, { selector: '.erp-dev-version-guide-toc .erp-directory-item' })
        assert.equal(await operationDirectory.locator('a:focus-visible').evaluate((node) => getComputedStyle(node).outlineWidth), '2px')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-workbench-reading-directory-states',
      path: '/__dev/product-core',
      viewport: { width: 1440, height: 900 },
      themeMode: 'light',
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: { status: 'missing', report: null } }))
      },
      verify: async (page) => {
        const { origin } = new URL(page.url())
        const grouped = [
          ['/__dev/integration?view=architecture&architectureTab=relationships', '项目关系主题'],
          ['/__dev/integration?view=architecture&architectureTab=relationships&catalog=models', '图模型分类'],
        ]
        const flat = [
          ['/__dev/testing?view=data-coverage', '业务链范围目录'],
          ['/__dev/permission-relationships?tab=access', '业务能力'],
        ]
        await page.goto(new URL('/__dev/visualization', origin).href)
        await expect(page.getByRole('navigation', { name: '图形目录', exact: true }).getByRole('button', { name: /ERP 六层职责图/u })).toBeVisible()
        await page.getByRole('button', { name: '用途速查', exact: true }).click()
        const figures = page.getByRole('table', { name: '正式控制台图形目录', exact: true })
        await expect(figures.getByRole('rowheader', { name: '系统分层职责与扩展边界', exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page, '正式图形目录')
        for (const [route, label] of [...grouped, ...flat]) {
          await page.goto(new URL(route, origin).href)
          const selector = `nav[aria-label="${label}"]`
          const directory = page.locator(selector)
          await directory.locator('.erp-directory-header').waitFor()
          if (label === '业务链范围目录') {
            const handle = page.getByRole('slider', { name: '调整业务链范围目录宽度' })
            const { width } = await directory.boundingBox()
            await handle.press('ArrowRight')
            await expect.poll(async () => (await directory.boundingBox()).width).toBeCloseTo(width + 20, 0)
            await page.setViewportSize({ width: 650, height: 900 })
            await expect(handle).toHaveCount(0)
            await assertNoHorizontalOverflow(page, '业务链范围目录窄栏')
            await page.setViewportSize({ width: 1440, height: 900 })
            await expect.poll(async () => (await directory.boundingBox()).width).toBeCloseTo(width + 20, 0)
            await handle.press('Enter')
          }
          const projectRelationships = route.includes('architectureTab=relationships')
          await assertPlainDirectory(page, `${selector} .erp-directory-item`, assert, { minimumHeight: projectRelationships ? 32 : 40 })
          if (grouped.some(([, name]) => name === label)) {
            const groups = `${selector} .erp-directory-group`
            await assertDirectoryBranches(page, groups, assert)
            await directory.getByRole('button', { name: '全部收起', exact: true }).click()
            await expect(directory.locator('.erp-directory-branch:visible')).toHaveCount(0)
            await directory.getByRole('button', { name: '全部展开', exact: true }).click()
            await page.setViewportSize({ width: 390, height: 844 })
            if (projectRelationships) await page.getByRole('button', { name: '目录', exact: true }).click()
            await assertDirectoryBranches(page, groups, assert)
            await assertNoHorizontalOverflow(page, label)
            await page.setViewportSize({ width: 1440, height: 900 })
          } else {
            assert.equal(await directory.getByRole('button', { name: /^全部(展开|收起)$/u }).count(), 0)
            const gap = await directory.locator('.erp-directory-list').evaluate((list) => getComputedStyle(list).rowGap)
            assert.equal(gap, '2px', `${label}使用统一条目间距`)
          }
          await assertNoHorizontalOverflow(page, label)
        }
        const capabilities = page.getByRole('navigation', { name: '业务能力', exact: true })
        const capability = capabilities.getByRole('button', { name: /项可用/u }).first()
        await capability.click()
        await capabilities.getByRole('button', { pressed: true }).waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        await assertPlainDirectory(page, 'nav[aria-label="业务能力"] .erp-directory-item', assert)
        await assertNoHorizontalOverflow(page, '权限明细')
      },
    },
    {
      name: 'dev-workbench-flow-and-contract-menus',
      path: '/__dev/business-rules?view=states',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await installMissingCoverage(page)
        await installContractReviewFixture(page)
      },
      verify: async (page) => {
        await page.locator('#dev-flow-state-select').click()
        const objects = page.getByRole('dialog', { name: '选择状态对象', exact: true })
        await objects.getByRole('searchbox', { name: '搜索对象名称或技术键' }).fill('source.sales_order')
        await objects.getByRole('button', { name: '销售订单', exact: true }).click()
        await expect(objects).toBeHidden()
        await expect(page.locator('[data-selected-flow="source.sales_order"]')).toBeVisible()

        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto(new URL('/__dev/quality', page.url()).href)
        await page.getByRole('link', { name: '接口与数据 · 接口变更', exact: true }).click()
        await page.getByRole('tab', { name: '接口变更', selected: true, exact: true }).waitFor()
        const method = page.getByRole('row', { name: /查询采购收货/ })
        await method.press('Enter')
        const detail = page.getByRole('dialog', { name: '查询采购收货及关联来源的完整明细 · 合同差异', exact: true })
        await detail.waitFor()
        const url = page.url()
        await page.reload()
        await detail.waitFor()
        assert.equal(page.url(), url)
        await detail.getByRole('button', { name: '关闭合同差异', exact: true }).click()
        await page.goBack()
        await assertNoHorizontalOverflow(page)
      },
    },
  ]
}

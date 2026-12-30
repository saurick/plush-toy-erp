import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export async function withDevDocsFilters(page, inspect) {
  const trigger = page.getByRole('group', { name: '项目文档检索', exact: true }).getByRole('button', { name: /^筛选/u })
  const panel = page.getByRole('dialog', { name: '筛选条件', exact: true })
  await trigger.click()
  await expect(panel).toBeVisible()
  await expect(trigger).toHaveAttribute('aria-controls', await panel.getAttribute('id'))
  await inspect(panel)
  await panel.getByRole('button', { name: '收起', exact: true }).click()
  await expect(panel).toBeHidden()
  await expect(trigger).toBeFocused()
}

export async function selectDevDocsFilter(page, name) {
  await withDevDocsFilters(page, async (panel) => {
    const option = panel.getByRole('button', { name, exact: true })
    await option.click()
    await expect(option).toHaveAttribute('aria-pressed', 'true')
  })
}

export async function expectDevDocsLibrary(page, name) {
  await withDevDocsFilters(page, async (panel) => {
    const group = panel.getByRole('group', { name: '项目文档目录范围' })
    await expect(group.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
  })
}

export async function verifyDevDocsSidebarResize(page, assert) {
  const divider = page.getByRole('slider', { name: '调整文档列表宽度', exact: true })
  const sidebar = page.locator('.erp-dev-docs-sidebar')
  const reader = page.locator('.erp-dev-docs-reader')
  const currentWidth = async () => (await sidebar.boundingBox()).width
  const readerWidth = async () => (await reader.boundingBox()).width
  const gripCenter = async () => {
    const grip = await divider.boundingBox()
    return { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }
  }
  const initialWidth = await currentWidth()
  const initialReader = await readerWidth()
  const url = page.url()
  const viewport = page.viewportSize()
  const { x, y } = await gripCenter()

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y)
  await page.evaluate(() => new Promise(requestAnimationFrame))
  assert.equal(await currentWidth(), initialWidth + 60, '拖动时左栏实时展开')
  assert.equal(await readerWidth(), initialReader - 60, '阅读区随拖动一起收缩')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.equal(await currentWidth(), initialWidth, 'Escape 恢复拖动前的宽度')
  assert.equal(await readerWidth(), initialReader)

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 200, y, { steps: 5 })
  const draggedWidth = initialWidth + 200
  await page.evaluate(() => new Promise(requestAnimationFrame))
  assert.equal(await currentWidth(), draggedWidth, '松手前已应用拖动宽度')
  assert.equal(Number(await divider.getAttribute('aria-valuenow')), draggedWidth)
  await page.mouse.up()
  assert.equal(await currentWidth(), draggedWidth, '松手后保持当前宽度')
  assert.equal(await readerWidth(), initialReader - 200, '两栏共享可用宽度')
  assert.equal(page.url(), url, '调宽时保持当前文档和章节')

  await divider.press('ArrowLeft')
  let preferredWidth = draggedWidth - 20
  assert.equal(await currentWidth(), preferredWidth, '聚焦分隔线后可用方向键调宽')
  for (const delta of [-0.5, 0.5, -0.5]) {
    const { x: startX, y: startY } = await gripCenter()
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    await page.mouse.move(startX + delta, startY)
    preferredWidth += delta
    await page.evaluate(() => new Promise(requestAnimationFrame))
    assert.equal(await currentWidth(), preferredWidth, `拖动 ${delta}px 时实时调整宽度`)
    await page.mouse.up()
    assert.equal(await currentWidth(), preferredWidth, `保留 ${delta}px 的小幅拖动`)
  }
  await page.reload()
  await divider.waitFor()
  assert.equal(await currentWidth(), preferredWidth, '刷新恢复左栏宽度')

  await page.setViewportSize({ width: 1024, height: 900 })
  await page.waitForFunction((width) => {
    const sidebar = document.querySelector('.erp-dev-docs-sidebar')
    const reader = document.querySelector('.erp-dev-docs-reader')
    return sidebar.getBoundingClientRect().width < width && reader.getBoundingClientRect().width >= 480
  }, preferredWidth)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '桌面宽度被正文约束限制')
  await page.setViewportSize({ width: 390, height: 844 })
  await divider.waitFor({ state: 'hidden' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '窄屏上下排列而且无横向溢出')

  await page.setViewportSize(viewport)
  await divider.waitFor({ state: 'visible' })
  assert.equal(await currentWidth(), preferredWidth, '窗口放宽后恢复原宽度偏好')
  await divider.dblclick()
  assert.equal(await currentWidth(), initialWidth, '双击分隔条还原文档默认宽度')
}

export async function assertDevDocsDirectorySpace(page, assert) {
  const tree = page.locator('.erp-dev-docs-tree')
  await tree.waitFor()
  await page.locator('.erp-dev-docs-markdown [data-mermaid-status="loading"]').first().waitFor({ state: 'hidden' })
  // 文档与图形会在目录之后挂载，等阅读区的滚动容器和分栏宽度一起稳定。
  await page.locator('.erp-dev-docs-reader__body .erp-dev-docs-document').first().waitFor()
  await page.waitForFunction(() => {
    const root = document.querySelector('.erp-dev-docs-page')
    const shell = root.querySelector('.erp-dev-docs-shell')
    const sidebar = root.querySelector('.erp-dev-docs-sidebar')
    const divider = root.querySelector('.erp-dev-docs-divider')
    const expected = Math.max(200, Math.min(Math.round((shell.clientWidth - divider.offsetWidth) / 4), shell.clientWidth - divider.offsetWidth - 480))
    return document.documentElement.scrollHeight <= innerHeight + 1 &&
      Math.abs(sidebar.getBoundingClientRect().width - expected) <= 1
  }, null, { timeout: 5000 })
  await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-shell' })
  const geometry = await page.locator('.erp-dev-docs-page').evaluate((root) => {
    const header = root.querySelector(':scope > .erp-dev-document-workspace__header')
    const headerBox = header.getBoundingClientRect()
    const views = header.querySelector('.erp-dev-workspace-tool-views')
    const viewsBox = views?.getBoundingClientRect()
    const subnav = root.querySelector('.erp-dev-document-workspace__subnav')
    const subnavBox = subnav.getBoundingClientRect()
    const fits = (box, parent) => box.width > 0 && box.height > 0 &&
      box.left >= parent.left - 1 && box.right <= parent.right + 1 &&
      box.top >= parent.top - 1 && box.bottom <= parent.bottom + 1
    const sidebar = root.querySelector('.erp-dev-docs-sidebar')
    const controls = subnav.querySelector('.erp-dev-docs-controls')
    const controlsBox = controls.getBoundingClientRect()
    const row = [subnav.querySelector('[role="tablist"]'), ...controls.children].map((item) => item.getBoundingClientRect())
    const shellBox = root
      .querySelector('.erp-dev-docs-shell')
      .getBoundingClientRect()
    const sidebarBox = sidebar.getBoundingClientRect()
    const readerBox = root
      .querySelector('.erp-dev-docs-reader')
      .getBoundingClientRect()
    const dividerBox = root
      .querySelector('.erp-dev-docs-divider')
      .getBoundingClientRect()
    const directory = sidebar.querySelector('.erp-dev-docs-sidebar__section--tree')
    const directoryBox = directory.getBoundingClientRect()
    const sidebarStyle = getComputedStyle(sidebar)
    const treeBox = directory
      .querySelector('.erp-dev-docs-tree')
      .getBoundingClientRect()
    const controlSelectors = [
      '.erp-dev-docs-search',
      '.erp-dev-docs-scope-switch',
      '.erp-dev-docs-quick-filter',
      '.erp-anchored-control-trigger',
      '.erp-filter-field, .app-select',
    ]
    return {
      shellWidth: shellBox.width,
      viewsFit: Boolean(viewsBox && fits(viewsBox, headerBox) && [...views.querySelectorAll('[role="tab"]')].every((tab) => fits(tab.getBoundingClientRect(), headerBox))),
      secondaryFits: [...subnav.querySelectorAll('[role="tab"]')].every((tab) => fits(tab.getBoundingClientRect(), subnavBox)),
      secondaryBelowHeader: subnavBox.top >= headerBox.bottom,
      controlsFit: fits(controlsBox, subnavBox) && row.every((box) => fits(box, subnavBox)),
      controlsAboveDirectory: controlsBox.bottom <= directoryBox.top,
      toolbarWidth: subnav.clientWidth - parseFloat(getComputedStyle(subnav).paddingInlineStart) - parseFloat(getComputedStyle(subnav).paddingInlineEnd),
      searchWidth: controls.querySelector('.erp-dev-docs-search').getBoundingClientRect().width,
      tabsAbove: row[0].bottom <= controlsBox.top,
      queryRow: row.slice(1).every((box, index) => !index || (row[index].right <= box.left &&
        Math.abs(box.top + box.height / 2 - row[1].top - row[1].height / 2) <= 1)),
      tabsInline: row[0].right <= row[1].left &&
        Math.abs(row[0].top + row[0].height / 2 - row[1].top - row[1].height / 2) <= 1,
      operationControls: controlSelectors.map((selector) => controls.querySelectorAll(selector).length),
      contentClearance: shellBox.top - subnavBox.bottom,
      sidebarWidth: sidebarBox.width,
      dividerWidth: dividerBox.width,
      readerWidth: readerBox.width,
      headerControls: header.querySelectorAll(controlSelectors.join(', ')).length,
      sidebarControls: controlSelectors.map((selector) => sidebar.querySelectorAll(selector).length),
      repeatedPaths: sidebar.querySelectorAll('.erp-dev-docs-tree__doc-path, .erp-dev-docs-pinned__path').length,
      readableDirectory: sidebar.querySelector('[data-dev-doc-dir="docs"]')?.textContent,
      treeRatio: treeBox.height / directoryBox.height,
      directoryTop: treeBox.top - directoryBox.top,
      directoryBottomDelta: sidebarBox.bottom - directoryBox.bottom -
        Number.parseFloat(sidebarStyle.paddingBottom) -
        Number.parseFloat(sidebarStyle.borderBottomWidth),
      bottomDelta:
        shellBox.bottom -
        root.getBoundingClientRect().bottom +
        Number.parseFloat(getComputedStyle(root).paddingBottom),
      readerBottomDelta: sidebarBox.bottom - readerBox.bottom,
      pageOverflowsVertically:
        document.documentElement.scrollHeight > innerHeight + 1,
    }
  })
  const availableWidth = geometry.shellWidth - geometry.dividerWidth
  const expectedSidebarWidth = Math.max(200, Math.min(Math.round(availableWidth / 4), availableWidth - 480))
  assert(geometry.viewsFit && geometry.secondaryFits && geometry.secondaryBelowHeader, `主视图和阅读模式各有一行：${JSON.stringify(geometry)}`)
  assert(geometry.controlsFit && geometry.controlsAboveDirectory, `检索控件完整位于二级操作区：${JSON.stringify(geometry)}`)
  assert(geometry.contentClearance >= 0, `阅读模式行与目录和正文留有间距，实测 ${geometry.contentClearance}px`)
  assert(
    Math.abs(geometry.sidebarWidth - expectedSidebarWidth) <= 1,
    `文档目录默认占可用宽度的四分之一，预期 ${expectedSidebarWidth}px，实测 ${geometry.sidebarWidth}px`
  )
  assert(geometry.readerWidth >= 480, '桌面为阅读区保留至少 480 像素')
  assert.equal(geometry.headerControls, 0, '控制台页头只保留自身导航和全局搜索')
  assert.deepEqual(geometry.sidebarControls, [0, 0, 0, 0, 0], '左栏不重复提供检索控件')
  assert.deepEqual(geometry.operationControls, [1, 1, 2, 1, 0], '检索区常驻搜索框、范围快切、高频快筛与筛选入口')
  assert(geometry.queryRow && geometry.searchWidth >= 248, `检索控件同排且搜索框可读：${JSON.stringify(geometry)}`)
  assert(geometry.toolbarWidth < 1000 ? geometry.tabsAbove : geometry.tabsInline, `窄栏页签另排，宽栏与检索同排：${JSON.stringify(geometry)}`)
  assert.equal(geometry.repeatedPaths, 0, '目录只展示标题，完整路径在提示和阅读栏中保留')
  assert(geometry.readableDirectory.includes('项目文档'), '目录以可读主题名导航')
  assert(geometry.treeRatio >= 0.78, `目录树应占据目录面板的主要高度，实测比例 ${geometry.treeRatio}`)
  assert(geometry.directoryTop <= 110, '目录树应紧接目录标题')
  assert(Math.abs(geometry.directoryBottomDelta) <= 1, '目录面板填满置顶区之外的侧栏空间')
  assert(Math.abs(geometry.bottomDelta) <= 1, '目录与正文应填满页头之外的视口')
  assert(Math.abs(geometry.readerBottomDelta) <= 1, '目录与正文底边应对齐')
  assert.equal(
    geometry.pageOverflowsVertically,
    false,
    '页头换行后仍由目录和正文各自滚动'
  )
}

export async function verifyDevDocsScopeHelp(page, assert) {
  const directory = page.getByRole('region', { name: '文档目录', exact: true })
  const trigger = directory.getByRole('button', { name: /收录范围/u })
  const help = page.getByText(/文档阅读默认看「业务与交付」.*「核心文档」涵盖首页、业务、架构、设计和工程。目录图默认看「全部资料」。手动选择随视图保留，搜索覆盖所有获准文档。/u)
  await trigger.waitFor()
  await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-page' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')

  await trigger.evaluate((button) => {
    const root = button.closest('.erp-dev-docs-page')
    const nodes = [
      ['收录范围', button],
      ['控制台页头', root.querySelector('.erp-dev-document-workspace__header')],
      ...['controls', 'search', 'sidebar', 'reader'].map((part) => [
        part,
        root.querySelector(`.erp-dev-docs-${part}`),
      ]),
    ]
    const read = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }
    const before = nodes.map(([, node]) => read(node))
    let frameId
    let frames = 0
    let shift = null
    const sample = () => {
      frames += 1
      for (const [index, [part, node]] of nodes.entries()) {
        const after = read(node)
        if (!node.isConnected || after.some((value, i) => Math.abs(value - before[index][i]) > 1)) {
          shift ??= { part, before: before[index], after }
          break
        }
      }
      frameId = requestAnimationFrame(sample)
    }
    frameId = requestAnimationFrame(sample)
    root.stopScopeHelpLayoutSample = () => {
      cancelAnimationFrame(frameId)
      delete root.stopScopeHelpLayoutSample
      return { frames, shift }
    }
  })

  let sample
  try {
    await trigger.click()
    await help.waitFor({ state: 'visible' })
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    await waitForFiniteAnimations(page, { selector: '.erp-supplemental-help-popover' })
    assert(await help.evaluate((element) => {
      const { left, right, top, bottom } = element.closest('.erp-supplemental-help-popover').getBoundingClientRect()
      return left >= -1 && right <= innerWidth + 1 && top >= -1 && bottom <= innerHeight + 1
    }), '收录范围浮层应在视口内完整显示')
    await trigger.click()
    await help.waitFor({ state: 'hidden' })

    const tabKey = process.platform === 'darwin' && page.context().browser().browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab'
    await directory.getByRole('button', { name: '文档首页', exact: true }).focus()
    await page.keyboard.press(`Shift+${tabKey}`)
    assert(await directory.getByRole('button', { name: '全部收起', exact: true }).evaluate((button) => button === document.activeElement))
    await page.keyboard.press(`Shift+${tabKey}`)
    await help.waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    await help.waitFor({ state: 'hidden' })
    assert(await trigger.evaluate((button) => document.activeElement === button), '关闭说明后键盘焦点应留在触发按钮')

    await trigger.click()
    await help.waitFor({ state: 'visible' })
    await page.getByRole('heading', { name: '文档与规范', level: 1, exact: true }).click()
    await help.waitFor({ state: 'hidden' })
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  } finally {
    sample = await page.locator('.erp-dev-docs-page').evaluate((root) => root.stopScopeHelpLayoutSample())
  }
  assert(sample.frames > 1, '收录范围开关期间应采到真实浏览器帧')
  assert.equal(sample.shift, null, `收录范围开关推动了布局：${JSON.stringify(sample.shift)}`)
}

export function createDevDocsReadingFixture(keyword) {
  const body = '示例正文，用于验证滚动定位与章节层级。'.repeat(45)
  return [
    '# 页面来源生成入口规则',
    keyword,
    '[跳到章节内的子标题](#阅读子标题)',
    ...Array.from({ length: 20 }, (_, index) => {
      const title = index === 4
        ? '阅读章节 5 的完整标题需要在狭窄的章节目录中分行显示'
        : `阅读章节 ${index + 1}`
      const chapter = `## ${title}\n\n${body}`
      if (index === 7) return `${chapter}\n\n### 另一个主章的小节\n\n${body}`
      if (index !== 4) return chapter
      return [
        `<!-- dev-docs:collapse -->\n${chapter}`,
        '### 5.1 有编号小节的完整标题需要在缩进后自然换行',
        body,
        '### 阅读子标题',
        body,
        '#### 深层说明',
        body,
        '##### 同节补充',
        '本段说明同一小节中的补充判断。',
      ].join('\n\n')
    }),
  ].join('\n\n')
}

export async function verifyDevDocsApiReading(page, assert) {
  const viewport = page.viewportSize()
  const sourcePath = 'server/docs/api.md'
  const methodId = '过账采购收货-purchasepost_purchase_receipt'
  const href = new URL('/__dev/docs', page.url())
  href.searchParams.set('path', sourcePath)
  const article = page.locator('.erp-dev-docs-document')
  const waitForSection = (id) => page.waitForURL((url) =>
    url.searchParams.get('path') === sourcePath && decodeURIComponent(url.hash) === `#${id}`
  )

  try {
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.goto(href.href)
    await article.locator('[data-docs-overview]').waitFor()
    assert.match(await article.textContent(), /统一入口.*鉴权规则.*默认返回结构/su)
    assert.equal(await article.locator('table').count(), 1)
    const methodSearch = page.getByRole('combobox', { name: '查找接口方法', exact: true })
    await methodSearch.fill('过账采购收货 purchase.post_purchase_receipt')
    await methodSearch.press('Enter')
    await waitForSection(methodId)
    await article.getByRole('heading', { name: '请求参数', exact: true }).waitFor()
    assert.match(await article.textContent(), /result\.data\.purchase_receipt\.items\[\]\.quantity/u)
    assert.equal(await article.locator('table').count(), 13)

    const resultId = await article.getByRole('heading', { name: '返回结果', exact: true }).getAttribute('id')
    assert.match(resultId, /^返回结果-\d+$/u)
    await article.getByRole('link', { name: '业务域规则与权限', exact: true }).click()
    await waitForSection('采购收货与退货-purchase')
    await article.getByText(/在收货单事务锁内筛选/u).waitFor()
    await page.goBack()
    await waitForSection(methodId)
    await article.getByRole('link', { name: '响应与错误码', exact: true }).click()
    await waitForSection('默认返回结构')
    await article.getByText('请求取消', { exact: true }).waitFor()
    await page.goBack()
    await waitForSection(methodId)

    await page.setViewportSize({ width: 390, height: 844 })
    href.hash = resultId
    await page.goto(href.href)
    await page.waitForFunction((id) => {
      const header = document.getElementById(id)
      return header && header.getBoundingClientRect().top >= 0 && header.getBoundingClientRect().bottom < innerHeight
    }, resultId)
    assert.equal(await article.getByRole('heading', { name: '返回结果', exact: true }).getAttribute('id'), resultId)
    assert.equal(await article.getByRole('heading', { name: /过账采购收货调整/u }).count(), 0)
    assert(await article.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    assert.equal(await page.getByRole('button', { name: /下载完整 Markdown/u }).count(), 0)
    await page.getByRole('navigation', { name: '相邻接口文档章节' }).getByRole('link', { name: /^下一节/u }).click()
    await article.getByRole('heading', { name: /过账采购收货调整/u }).first().waitFor()
    await page.goBack()
    await waitForSection(resultId)
  } finally {
    if (viewport) await page.setViewportSize(viewport)
  }
}

export async function verifyDevDocsLibrary(page, assert) {
  const href = new URL('/__dev/docs', page.url())
  const openDoc = (path, heading = '') => {
    href.searchParams.set('path', path)
    href.hash = heading
    return page.goto(href.href)
  }
  const documentBody = page.locator('.erp-dev-docs-document')
  const search = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
  const tree = page.getByRole('region', { name: '文档目录', exact: true })
  await openDoc('docs/README.md')
  const documentViews = page.getByRole('tablist', { name: '项目文档内容' })
  await documentViews.getByRole('tab', { name: '文档阅读', exact: true }).waitFor()
  assert.deepEqual(await documentViews.getByRole('tab').allTextContents(), ['文档阅读', '目录图'])
  await expectDevDocsLibrary(page, '业务与交付')
  await expect(tree.locator('[data-dev-doc-dir="docs/manuals"]')).toBeVisible()
  await expect(tree.locator('[data-dev-doc-dir="docs/design"]')).toHaveCount(0)
  assert.equal(await tree.locator('[data-dev-doc-dir="server"]').count(), 0)
  await page.getByRole('tab', { name: '目录图', exact: true }).click()
  await expectDevDocsLibrary(page, '全部资料')
  assert.equal(new URL(page.url()).searchParams.has('library'), false)
  await page.getByRole('tab', { name: '文档阅读', exact: true }).click()
  await withDevDocsFilters(page, async (panel) => {
    const core = panel.getByRole('button', { name: '核心文档', exact: true })
    const business = panel.getByRole('button', { name: '业务与交付', exact: true })
    await expect(business).toHaveAttribute('aria-pressed', 'true')
    assert.equal(new URL(page.url()).searchParams.has('library'), false)
    await panel.getByRole('button', { name: '全部资料', exact: true }).press('Enter')
    await tree.locator('[data-dev-doc-dir="server"]').waitFor()
    await core.press('Enter')
    await expect(core).toHaveAttribute('aria-pressed', 'true')
  })
  await page.getByRole('tab', { name: '目录图', exact: true }).click()
  await page.waitForURL((url) => url.searchParams.get('directory') === 'graph' && url.searchParams.get('library') === 'core')
  await page.goBack()
  await expectDevDocsLibrary(page, '核心文档')
  await search.fill('server/docs/api.md')
  await search.press('Enter')
  await page.getByText(/匹配 \/ 全库 \d+ 个获准入口/u).waitFor()
  const reference = page.locator('[data-dev-doc-key="doc:server/docs/api.md"] .erp-dev-docs-list__open')
  await reference.click()
  await documentBody.getByRole('heading', { name: 'JSON-RPC API 说明', exact: true }).waitFor()
  await page.getByRole('button', { name: '清除搜索', exact: true }).click()
  await documentBody.getByRole('heading', { name: 'JSON-RPC API 说明', exact: true }).waitFor()

  await selectDevDocsFilter(page, '仅标题')
  await search.fill('节点可视化设计')
  await search.press('Enter')
  const oldTitle = page.locator('[data-dev-doc-key="doc:docs/design/节点可视化设计.md"] .erp-dev-docs-list__open')
  await oldTitle.press('Enter')
  await page.waitForURL((url) => url.searchParams.get('path') === 'docs/design/可视化表达规范.md')
  await documentBody.getByRole('heading', { name: '可视化表达规范', exact: true }).waitFor()
  await oldTitle.and(page.locator('[aria-current="true"]')).waitFor()
  await page.getByRole('button', { name: '清除搜索', exact: true }).click()
  await documentBody.getByRole('heading', { name: '可视化表达规范', exact: true }).waitFor()

  for (const [path, scope] of [
    ['docs/manuals/业务使用手册.md', '业务与交付'],
    ['docs/design/可视化表达规范.md', '核心文档'],
    ['server/docs/api.md', '全部资料'],
  ]) {
    await openDoc(path)
    await expectDevDocsLibrary(page, scope)
    await expect(tree.locator(`[data-dev-doc-key="doc:${path}"] .erp-dev-docs-tree__doc`)).toHaveAttribute('aria-current', 'true')
  }
  await selectDevDocsFilter(page, '业务与交付')
  await page.getByRole('tab', { name: '目录图', exact: true }).click()
  await expectDevDocsLibrary(page, '业务与交付')
  await page.getByRole('tab', { name: '文档阅读', exact: true }).click()
  await expectDevDocsLibrary(page, '业务与交付')

  const legacyCases = [
    ['docs/engineering/研发效能工作台与CI-CD设计.md', '证据分层', 'docs/engineering/部署约定.md', '分层门禁'],
    ['docs/design/业务地图与流程探索.md', 'business-map-evidence', 'docs/architecture/业务链与运行轨迹边界.md', '目录同源与验证--catalog-and-evidence'],
    ['docs/design/节点可视化设计.md', 'node-visual-anatomy', 'docs/design/可视化表达规范.md', '完整节点图例--node-anatomy'],
  ]
  for (const [referencePath, referenceId, path, id] of legacyCases) {
    await openDoc(referencePath, referenceId)
    await page.waitForURL((url) => url.searchParams.get('path') === path && decodeURIComponent(url.hash) === `#${id}`)
    await documentBody.locator(`[id="${id}"]`).waitFor()
    assert.equal(await page.getByText('原章节已不可用', { exact: true }).count(), 0)
  }
}

async function verifyDocGuides(page, assert, openDocument) {
  const viewport = page.viewportSize()
  try {
    const path = 'docs/engineering/前端实现与交互约定.md'
    await page.setViewportSize({ width: 1920, height: 1080 })
    await openDocument(path)
    const article = page.locator('article.erp-dev-docs-markdown')
    await article.getByRole('link', { name: '排查菜单和输入框', exact: true }).press('Enter')
    await page.waitForURL((url) => decodeURIComponent(url.hash) === '#浮层输入与焦点')
    const steps = article.locator('[data-guide="steps"]').filter({ hasText: '按 Escape' })
    const paths = article.locator('[data-guide="paths"]').filter({ hasText: '侧栏触发' })
    const checks = article.locator('[data-guide="checks"]').filter({ hasText: '输入焦点' })
    const questions = article.locator('[data-guide="questions"]').filter({ hasText: '圆角在哪里改' })
    const stepPositions = () => steps.locator('li').evaluateAll((items) => items.map((item) => {
      const { x, y } = item.getBoundingClientRect()
      return { x, y }
    }))
    await steps.waitFor()
    await expect(steps.locator('ol')).toHaveCSS('grid-auto-flow', 'column')
    await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-reader' })
    const wide = await stepPositions()
    assert.equal(wide.length, 4)
    assert(wide.every(({ y }, i) => !i || (wide[i].x > wide[i - 1].x && Math.abs(y - wide[0].y) <= 1)))
    assert.equal(await paths.locator('.erp-doc-guide__row').count(), 3)
    const check = checks.getByRole('checkbox', { name: '输入焦点', exact: true })
    const reset = checks.getByRole('button', { name: '重置', exact: true })
    assert.equal(await reset.isDisabled(), true)
    await check.press('Space')
    assert.equal(await checks.getByRole('status').textContent(), '1 / 5')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(steps.locator('ol')).toHaveCSS('grid-auto-flow', 'row')
    await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-reader' })
    const narrow = await stepPositions()
    assert.equal(narrow.length, wide.length)
    assert(narrow.every(({ x }, i) => !i || (narrow[i].y > narrow[i - 1].y && Math.abs(x - narrow[0].x) <= 1)))
    assert(await check.isChecked())
    await reset.click()
    assert.equal(await checks.getByRole('status').textContent(), '0 / 5')
    await check.check()
    const filter = questions.getByRole('searchbox')
    await filter.fill('login.css')
    const visible = questions.locator('[data-reading-group]:visible')
    assert.equal(await visible.count(), 1)
    assert.equal(await visible.locator('details, summary').count(), 0)
    assert(await visible.locator('code').isVisible())
    await filter.fill('不存在的样式文件')
    await questions.getByRole('status').waitFor()
    await questions.getByRole('button', { name: '清除搜索' }).click()
    assert.equal(await visible.count(), 4)
    assert.equal(await page.getByRole('textbox', { name: '搜索项目文档', includeHidden: true }).inputValue(), '')
    assert(await article.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.reload()
    await check.waitFor()
    assert.equal(await check.isChecked(), false)
  } finally {
    await page.setViewportSize(viewport)
  }
}

export async function verifyDevDocsCardNavigation(page, assert) {
  const openDocument = (path, anchor = '', view = '') => {
    const url = new URL('/__dev/docs', page.url())
    url.searchParams.set('path', path)
    if (view) url.searchParams.set('view', view)
    url.hash = anchor
    return page.goto(url.href)
  }
  await verifyDocGuides(page, assert, openDocument)
  const cards = page.locator('.erp-dev-docs-markdown ul.erp-markdown-card-grid')
  const warehouse = 'docs/business/warehouse/仓库与品质业务.md'
  const nodeContracts = 'docs/architecture/业务节点驱动规范.md'
  const diagramInView = (title, headingId, wholeDiagram = true) => page.waitForFunction(({ title, headingId, wholeDiagram }) => {
    const article = document.querySelector('.erp-dev-docs-markdown')
    const heading = document.getElementById(headingId)
    const diagram = [...article?.querySelectorAll('.erp-markdown-mermaid__canvas > svg') ?? []]
      .find((svg) => svg.querySelector('title')?.textContent === title)
    if (!heading || !diagram) return false
    const bounds = article.getBoundingClientRect()
    const headingBox = heading.getBoundingClientRect()
    const diagramBox = diagram.getBoundingClientRect()
    const visibleBottom = Math.min(bounds.bottom, innerHeight)
    return headingBox.top >= 0 && diagramBox.top >= headingBox.bottom &&
      diagramBox.width > 0 && diagramBox.height > 0 &&
      (wholeDiagram ? diagramBox.bottom <= visibleBottom + 1 : diagramBox.top < visibleBottom)
  }, { title, headingId, wholeDiagram })
  const purchaseTitle = '采购收货逐行确认的三个去向'
  const narrowNodeInView = () => diagramInView(purchaseTitle, '采购入库确认--purchase-receipt-confirmation', false)

  await openDocument('docs/README.md', '文档地图--documentation-map')
  const businessLink = cards.getByRole('link', { name: '业务', exact: true })
  await businessLink.waitFor()
  assert.equal(await cards.locator(':scope > li').count(), 7)
  assert.equal(await businessLink.evaluate((link) => getComputedStyle(link).fontWeight), '600')
  await businessLink.press('Enter')
  await page.locator('.erp-dev-docs-markdown').getByRole('heading', { name: '工厂业务规则', exact: true }).waitFor()
  await page.goBack()
  await businessLink.waitFor()
  assert.equal(decodeURIComponent(new URL(page.url()).hash), '#文档地图--documentation-map')

  const viewport = page.viewportSize()
  try {
    await page.setViewportSize({ width: 1280, height: 720 })
    await openDocument('docs/README.md')
    const nodeLink = page.getByRole('link', { name: '采购入库的两条办理路径', exact: true })
    await nodeLink.press('Enter')
    await page.waitForURL((url) => url.searchParams.get('path') === nodeContracts && url.hash === '#node-input-execution-output')
    const node = page.locator('[data-doc-diagram="node"]')
    const checkDiagramTitle = async (figure, title) => {
      await figure.waitFor({ state: 'visible' })
      assert.equal(await figure.getAttribute('aria-label'), title)
      const viewer = page.locator('.erp-dev-visualization__figure').filter({ has: figure })
      await viewer.getByRole('heading', { name: title, exact: true }).waitFor({ state: 'visible' })
      assert.equal(await viewer.locator('[data-diagram-notation="structure"]').count(), 1)
      assert.equal(await figure.locator('figcaption').count(), 0, '共用工具栏只显示一次图名')
    }
    await checkDiagramTitle(node, '采购入库确认的两个办理入口')
    assert((await node.boundingBox()).y < 720, '打开规范直接显示结构图')
    assert.deepEqual(await node.locator('.erp-doc-diagram__entry-type').allTextContents(), ['人工办理', '受控系统'])
    assert.match(await node.locator('.erp-doc-diagram__shared').textContent(), /共同校验.*入口授权.*单内仓库范围.*收货单状态/su)
    const entrySurfaces = await node.locator('[data-entry-type]').evaluateAll((items) => items.map((item) => getComputedStyle(item).backgroundColor))
    assert.equal(new Set(entrySurfaces).size, 2, '实际人工、受控系统入口各有独立色面')
    assert.equal(await node.locator('[data-path-field="output"]').count(), 2)
    const paths = node.locator('.erp-doc-diagram__entry-path')
    const pathField = (index, field) => paths.nth(index).locator(`[data-path-field="${field}"]`).textContent()
    assert.match(await pathField(0, 'rules'), /合格或获让步放行且尚未入库/u)
    assert.match(await pathField(0, 'actions'), /写入库流水并更新库存余额/u)
    assert.match(await pathField(0, 'blocked'), /待检行留在原单.*拒收未处置的行继续等待处置/su)
    assert.match(await pathField(0, 'output'), /按收货行查入库流水.*无新可办行时，可读回既有入库/su)
    assert.doesNotMatch(await paths.nth(0).textContent(), /命令回执/u)
    assert.match(await pathField(1, 'rules'), /扣除已入库与拒收已全数处置行.*全单须有实际入库.*已有或本次落账/su)
    assert.match(await pathField(1, 'actions'), /同一事务保存命令回执/u)
    assert.match(await pathField(1, 'blocked'), /待检或拒收未处置则整单受阻/u)
    assert.match(await pathField(1, 'output'), /入库流水与命令回执.*事务提交后用于流程交接/su)

    await page.setViewportSize({ width: 1920, height: 995 })
    await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-reader' })
    await page.waitForFunction(() => {
      const [human, system] = document.querySelectorAll('[data-entry-paths] .erp-doc-diagram__entry')
      if (!human || !system) return false
      const first = human.getBoundingClientRect()
      const second = system.getBoundingClientRect()
      return first.right < second.left && Math.abs(first.top - second.top) <= 1
    })
    const lanePositions = await paths.evaluateAll((lists) => lists.map((list) => (
      [...list.querySelectorAll('dt')].map((term) => term.getBoundingClientRect().top)
    )))
    assert(lanePositions[0].length === 4 && lanePositions[0].every((top, index) => Math.abs(top - lanePositions[1][index]) <= 1), '桌面两条路径的条件、办理、暂停和读回逐行对齐')
    const fork = node.locator('[data-entry-path-count="2"]')
    assert(await fork.evaluate((list) => parseFloat(getComputedStyle(list, '::before').height) > 0 &&
      [...list.children].every((entry) => parseFloat(getComputedStyle(entry, '::before').width) > 40 &&
        parseFloat(getComputedStyle(entry, '::after').height) > 0)), '宽屏从共同校验分成两个出口')
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-reader' })
      assert(await node.evaluate((figure) => {
        const stages = [...figure.querySelectorAll('.erp-doc-diagram__entry')]
          .map((stage) => stage.getBoundingClientRect())
        return stages.length === 2 && stages[0].bottom < stages[1].top &&
          stages.every((stage) => stage.left >= 0 && stage.right <= innerWidth + 1) &&
          figure.scrollWidth <= figure.clientWidth + 1
      }), `${width}px 下两条路径各自完整叠放`)
      assert(await fork.evaluate((list) => parseFloat(getComputedStyle(list.firstElementChild, '::after').height) > 100 &&
        [...list.children].every((entry) => parseFloat(getComputedStyle(entry, '::before').width) > 0)), `${width}px 下同一侧线连接两条路径`)
    }
    await openDocument(nodeContracts)
    assert(await node.evaluate((figure) => figure.getBoundingClientRect().top < innerHeight), '明确手机文档地址打开时默认可见主图')
    assert(await page.locator('.erp-dev-docs-reader__path').evaluate((path) => {
      return !/\.md\b/u.test(path.textContent) && [...path.querySelectorAll('button')].every((segment) => {
        const text = document.createRange()
        text.selectNodeContents(segment)
        return text.getClientRects().length === 1
      })
    }), '手机文档阅读器只显示可进入的目录')

    await page.setViewportSize({ width: 1280, height: 820 })
    await openDocument('docs/architecture/README.md', 'six-layers')
    const layers = page.locator('[data-doc-diagram="architecture"]')
    await checkDiagramTitle(layers, 'ERP 的六层职责')
    assert.equal(await layers.locator('.erp-doc-diagram__layer').count(), 6)
    const ability = layers.locator('[data-emphasis="true"]')
    assert.match(await ability.textContent(), /领域用例核验办理条件.*写入单据、库存或财务等正式记录/su)
    assert.deepEqual(await ability.locator('.erp-doc-diagram__layer-examples li').allTextContents(), ['使销售订单生效', '确认采购入库', '确认实际出货'])
    assert.equal(await layers.getByRole('region', { name: '贯穿各层' }).count(), 1)
    assert.deepEqual(await layers.locator('.erp-doc-diagram__group-title').allTextContents(), ['交互与岗位', '协同与业务能力', '数据与持久化'])
    const groupSurfaces = await layers.locator('[data-layer-group]').evaluateAll((items) => items.map((item) => getComputedStyle(item).backgroundColor))
    assert.equal(new Set(groupSurfaces).size, 3, '六层按三个有文字标签的职责分组着色')
    const responsibilities = page.getByRole('table').filter({ hasText: '领域记录及读回' })
    assert.deepEqual(await responsibilities.locator('tbody tr > td:first-child a').evaluateAll((links) => (
      links.map((link) => new URL(link.href).searchParams.get('chain'))
    )), ['sales_to_production', 'purchase_to_inventory', 'outsourcing_to_inventory', 'production_to_inventory', 'delivery_to_settlement'])

    await page.setViewportSize({ width: 1920, height: 995 })
    await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-reader' })
    assert(await layers.evaluate((figure) => {
      const roles = figure.querySelector('.erp-doc-diagram__groups').parentElement.getBoundingClientRect()
      const exchange = figure.querySelector('.erp-doc-diagram__exchange').getBoundingClientRect()
      const limits = figure.querySelector('.erp-doc-diagram__crosscutting').getBoundingClientRect()
      return exchange.left > roles.right && Math.abs(roles.top - exchange.top) <= 1 &&
        limits.top > Math.max(roles.bottom, exchange.bottom) &&
        Math.abs(limits.left - roles.left) <= 1 && Math.abs(limits.right - exchange.right) <= 1
    }), '宽屏职责分层与系统接入并排齐顶，横切约束在下方覆盖两列')
    await responsibilities.getByRole('link', { name: '人工入库与读回', exact: true }).press('Enter')
    await page.waitForURL((url) => url.hash === '#purchase-inbound-responsibility')

    const architectureSearch = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
    await selectDevDocsFilter(page, '仅标题')
    await architectureSearch.fill('架构边界')
    await architectureSearch.press('Enter')
    const searchResults = page.getByRole('region', { name: '文档搜索结果' })
    await searchResults.locator('[data-dev-doc-key="doc:docs/architecture/README.md"]').waitFor()
    assert.equal(await searchResults.locator(`[data-dev-doc-key="doc:${nodeContracts}"]`).count(), 0)
    const receiptLink = page.getByRole('link', { name: '采购入库的两条办理路径', exact: true })
    const linkLocation = new URL(await receiptLink.getAttribute('href'), page.url())
    assert.equal(linkLocation.pathname, '/__dev/docs', '新标签和复制使用真实文档入口')
    assert.equal(linkLocation.searchParams.get('path'), nodeContracts)
    assert.equal(linkLocation.hash, '#node-input-execution-output')
    const reader = page.locator('.erp-dev-docs-markdown')
    const architectureGraphs = reader.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg')
    await expect(architectureGraphs).toHaveCount(3)
    await receiptLink.scrollIntoViewIfNeeded()
    const sourceTop = await reader.evaluate((article) => article.scrollTop)
    const linkTop = await receiptLink.evaluate((link) => link.getBoundingClientRect().top)
    await receiptLink.press('Enter')
    await reader.getByRole('heading', { name: /输入、办理、结果/u }).waitFor()
    await page.getByRole('radiogroup', { name: '阅读范围' }).getByText('全文', { exact: true }).click()
    await reader.getByRole('heading', { name: '业务节点驱动规范', exact: true }).waitFor()
    await page.waitForURL((url) => url.searchParams.get('path') === nodeContracts && url.hash === '#node-input-execution-output')
    assert.equal(await architectureSearch.inputValue(), '', '未命中原查询的链接仍打开实际正文')
    await page.goBack()
    const readingRange = page.getByRole('radiogroup', { name: '阅读范围' })
    await readingRange.getByText('本节', { exact: true }).waitFor()
    await readingRange.getByRole('radio', { name: '本节', checked: true }).waitFor({ state: 'attached' })
    await page.goBack()
    await reader.getByRole('heading', { name: '架构边界', exact: true }).waitFor()
    assert.equal(await architectureSearch.inputValue(), '架构边界', '后退恢复原检索结果和正文')
    await expect(architectureGraphs).toHaveCount(3)
    await expect.poll(async () => Math.max(
      Math.abs((await reader.evaluate((article) => article.scrollTop)) - sourceTop),
      Math.abs((await receiptLink.evaluate((link) => link.getBoundingClientRect().top)) - linkTop)
    ), { message: '图形加载完成后正文和原链接均恢复到原阅读位置' }).toBeLessThanOrEqual(2)

    await page.setViewportSize({ width: 390, height: 844 })
    await openDocument('docs/architecture/README.md', 'purchase-inbound-responsibility')
    assert(await layers.evaluate((figure) => {
      const roles = figure.querySelector('.erp-doc-diagram__groups').getBoundingClientRect()
      const exchange = figure.querySelector('.erp-doc-diagram__exchange').getBoundingClientRect()
      const limits = figure.querySelector('.erp-doc-diagram__crosscutting').getBoundingClientRect()
      const target = figure.querySelector('.erp-doc-diagram__exchange-target')
      return exchange.top > roles.bottom && limits.top > exchange.bottom &&
        target.clientHeight > 0 && target.textContent.includes('业务能力') && figure.scrollWidth <= figure.clientWidth + 1
    }), '窄屏依次展示职责、接入与约束，明确领域用例归属')
    const commandProof = page.getByRole('link', { name: '采购入库的两条办理路径', exact: true })
    await commandProof.scrollIntoViewIfNeeded()
    await commandProof.press('Enter')
    await page.waitForURL((url) => url.searchParams.get('path') === nodeContracts && url.hash === '#node-input-execution-output')
    await page.goBack()
    await page.waitForURL((url) => url.hash === '#purchase-inbound-responsibility')

    await openDocument('docs/design/ui-design/交互设计说明.md', '可见与可执行边界', 'atlas')
    const chapters = page.getByRole('navigation', { name: '文档章节' })
    const readingMode = page.getByRole('radiogroup', { name: '阅读模式' })
    const table = page.locator('[data-atlas-section="可见与可执行边界"] table')
    await table.waitFor()
    await page.locator('.erp-dev-docs-contract').waitFor()
    assert.equal(await chapters.count(), 0, '可视化图谱模式隐藏左侧章节栏以释放画布宽度')
    assert.match(await table.textContent(), /页面可见.*菜单可点.*动作可执行/su)
    assert((await table.boundingBox()).y < 844, '窄屏正文先显示实际判断规则')
    assert.equal(await table.getByRole('cell', { name: '动作可执行', exact: true }).evaluate((label) => {
      const text = document.createRange()
      text.selectNodeContents(label)
      return text.getClientRects().length
    }), 1, '窄屏首列标签完整显示在一行')
    await readingMode.getByText('原文底稿', { exact: true }).click()
    await chapters.locator('.erp-dev-docs-toc').waitFor()
    assert.equal(await chapters.locator('.erp-dev-docs-toc').isVisible(), true)
    await chapters.getByRole('button', { name: '运行时真源', exact: true }).press('Enter')
    await page.waitForURL((url) => decodeURIComponent(url.hash) === '#运行时真源')
    assert.equal(await chapters.locator('.erp-dev-docs-toc').isVisible(), true)
    await page.getByRole('radiogroup', { name: '阅读范围' }).getByText('全文', { exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get('focus') === 'full')
    // 全文与本节含同一张表，等全文的首节和定位目标同时挂载再操作。
    await page.locator('.erp-dev-docs-markdown table').filter({ hasText: '要查的任务' }).waitFor()
    await waitForFiniteAnimations(page, { selector: '.erp-dev-docs-reader' })
    const wideTable = page.locator('.erp-dev-docs-markdown table').filter({ hasText: '默认导航与分组' })
    await wideTable.and(page.locator('[tabindex="0"]')).waitFor()
    await wideTable.scrollIntoViewIfNeeded()
    await wideTable.focus()
    await expect(wideTable).toBeFocused()
    await wideTable.press('ArrowRight')
    await expect.poll(() => wideTable.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    assert(await wideTable.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '宽表只在所在容器横向滚动')
    await page.goBack()
    await page.waitForURL((url) => decodeURIComponent(url.hash) === '#运行时真源' && !url.searchParams.has('focus'))
    await page.goBack()
    await page.waitForURL((url) => decodeURIComponent(url.hash) === '#可见与可执行边界')
    assert.equal(await chapters.locator('.erp-dev-docs-toc').isVisible(), true)

    await page.setViewportSize({ width: 1280, height: 820 })

    await openDocument('deployments/yoyoosun/README.md')
    await page.locator('.erp-dev-docs-markdown').getByRole('link', { name: '必需秘密', exact: true }).press('Enter')
    await page.waitForURL((url) => url.searchParams.get('path') === 'deployments/yoyoosun/env/secrets.required.md')
    await page.getByText('当前控制台未收录此文档', { exact: true }).waitFor()
    await page.goBack()
    await page.waitForURL((url) => url.searchParams.get('path') === 'deployments/yoyoosun/README.md')
    await openDocument('docs/missing-example.md')
    await page.getByText('当前控制台未收录此文档', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('path'), 'docs/missing-example.md')
    await page.getByRole('link', { name: '文档首页', exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get('path') === 'docs/README.md')

    const openingDiagrams = [
      ['docs/architecture/主数据源单据事实边界评审.md', '权威关系', '主数据、源单和领域事实的权威关系', '领域用例'],
      ['docs/engineering/部署约定.md', '分层门禁', '发布证据的分层衔接', '客户验收'],
    ]
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      for (const [documentPath, heading, title, result] of openingDiagrams) {
        await openDocument(documentPath, heading)
        await diagramInView(title, heading, false)
        const primary = page.locator('.erp-dev-docs-markdown [data-docs-overview="mermaid"]')
        await primary.locator('[data-mermaid-status="rendered"]').waitFor()
        assert((await primary.textContent()).includes(result), documentPath)
        assert(await primary.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}px ${documentPath}`)
      }
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await openDocument(warehouse, 'purchase-receipt-node')
    await narrowNodeInView()
    const receiptDiagram = page.locator('.erp-dev-docs-markdown .erp-markdown-mermaid__canvas > svg', {
      has: page.locator('title', { hasText: purchaseTitle }),
    })
    await receiptDiagram.scrollIntoViewIfNeeded()
    assert(await receiptDiagram.evaluate((svg) => {
      const bounds = svg.closest('.erp-dev-docs-markdown').getBoundingClientRect()
      const rect = svg.getBoundingClientRect()
      return rect.top >= Math.max(0, bounds.top) - 1 && rect.bottom <= Math.min(innerHeight, bounds.bottom) + 1
    }), '窄屏可在正文阅读区滚到完整采购入库图')
    assert.deepEqual(await cards.locator('a').allTextContents(), ['输入', '入口', '规则与动作', '输出', '关联对象'])
    assert.equal(await cards.evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length), 1)
    await page.reload()
    await narrowNodeInView()
    await cards.getByRole('link', { name: '输入', exact: true }).press('Enter')
    await page.waitForURL((url) => decodeURIComponent(url.hash) === '#purchase-receipt-关系')
    await page.goBack()
    await page.waitForURL((url) => url.searchParams.get('path') === warehouse && url.hash === '#purchase-receipt-node')
    await receiptDiagram.waitFor()
    await cards.getByRole('link', { name: '输入', exact: true }).waitFor()
  } finally {
    await page.setViewportSize(viewport)
  }
}

async function waitForDevDocsHeadingLanding(page, headingId, currentId = headingId) {
  await page.waitForFunction(({ headingId, currentId }) => {
    const article = document.querySelector('.erp-dev-docs-markdown')
    const heading = document.getElementById(headingId)
    const target = heading?.closest('summary') ?? heading
    const current = document.querySelector('.erp-dev-docs-toc [aria-current="location"]')
    return current?.dataset.devDocHeadingId === currentId && target && article?.contains(target) &&
      Math.abs(target.getBoundingClientRect().top - article.getBoundingClientRect().top - 8) <= 1
  }, { headingId, currentId })
}

export async function verifyDevDocsReadingNavigation(page, assert) {
  await page
    .locator('.erp-dev-docs-list__open')
    .filter({ hasText: '页面来源生成入口规则' })
    .click()
  await page
    .locator('.erp-dev-docs-markdown')
    .getByRole('heading', { name: '页面来源生成入口规则', exact: true })
    .waitFor()
  const typography = await page.locator('.erp-dev-docs-document').evaluate((documentBody) => {
    const paragraph = documentBody.querySelector(':scope > p + p')
    const text = getComputedStyle(paragraph)
    return {
      gap: paragraph.getBoundingClientRect().top - paragraph.previousElementSibling.getBoundingClientRect().bottom,
      textWeight: Number(text.fontWeight),
      headingWeights: [...documentBody.querySelectorAll('h4, h5')].map((heading) => Number(getComputedStyle(heading).fontWeight)),
    }
  })
  assert(typography.gap >= 6, '相邻正文段落有可辨认的间距')
  assert(typography.headingWeights.length === 2 && typography.headingWeights.every((weight) => weight > typography.textWeight), '深层标题与正文可区分')
  const toc = page.locator('.erp-dev-docs-toc')
  const chapters = toc.locator('[data-dev-doc-heading-id]:not([aria-label^="本章开头"])')
  const navigation = page.getByRole('navigation', { name: '文档章节', exact: true })
  const collapseAll = navigation.getByRole('button', { name: '全部收起', exact: true })
  const expandAll = navigation.getByRole('button', { name: '全部展开', exact: true })
  const visibleSubsections = toc.locator('.erp-directory-branch [data-dev-doc-heading-id]:not([aria-label^="本章开头"]):visible')
  await visibleSubsections.last().waitFor()
  assert.equal(await visibleSubsections.count(), 3, '首次进入全部小节直接可见')
  const anotherChapter = toc.getByRole('button', { name: '阅读章节 8', exact: true })
  assert.equal(await anotherChapter.getAttribute('aria-expanded'), null)
  await toc.getByRole('button', { name: '另一个主章的小节', exact: true }).waitFor()
  assert.deepEqual(
    await chapters.evaluateAll((items) => items.map((item) => item.dataset.devDocHeadingId)),
    await page.locator('.erp-dev-docs-markdown :is(h2, h3)[data-markdown-anchor="heading"]')
      .evaluateAll((headings) => headings.map((heading) => heading.id)),
    '目录按正文顺序包含主章和小节，深层标题留在正文'
  )
  await collapseAll.click()
  assert.equal(await visibleSubsections.count(), 0)
  assert.equal(await anotherChapter.getAttribute('aria-expanded'), null, '章节标题只定位正文')
  await expandAll.click()
  assert.equal(await visibleSubsections.count(), 3, '标题与小节同时可见')
  const firstChapter = toc.getByRole('button', { name: /^阅读章节 5 的完整标题/u })
  assert.equal(await firstChapter.getAttribute('aria-expanded'), null)
  assert.equal(await anotherChapter.getAttribute('aria-expanded'), null)
  const top = page.getByRole('button', { name: '回到顶部', exact: true })
  await page.waitForFunction(
    () =>
      document
        .querySelector('.erp-dev-docs-reader__top')
        ?.getAttribute('aria-current') === 'location'
  )
  await navigation.waitFor()
  const chapterLayout = await toc.evaluate((element) => {
    const longTitle = element.querySelectorAll('[data-dev-doc-heading-id] > span:not([aria-hidden])')[4]
    const chapterBox = longTitle.getBoundingClientRect()
    const toggleBox = longTitle.closest('li').querySelector('button[aria-expanded]').getBoundingClientRect()
    const listBox = element.getBoundingClientRect()
    const branch = longTitle.closest('li').querySelector(':scope > ul')
    const subsectionTitles = [
      ...longTitle.closest('li').querySelectorAll(':scope > ul > li > [data-dev-doc-heading-id]:not([aria-label^="本章开头"]) > span:not([aria-hidden])'),
    ]
    const numberedTitle = subsectionTitles[0]
    element.scrollTop = element.scrollHeight
    return {
      wraps: chapterBox.height > Number.parseFloat(getComputedStyle(longTitle).lineHeight) + 1,
      subsectionWraps: numberedTitle.getBoundingClientRect().height >
        Number.parseFloat(getComputedStyle(numberedTitle).lineHeight) + 1,
      subsectionIndents: subsectionTitles.map((title) => title.getBoundingClientRect().left - chapterBox.left),
      branchGuideWidth: getComputedStyle(branch).borderInlineStartWidth,
      chapterControlFits: toggleBox.height >= 24 && toggleBox.left >= listBox.left - 1 &&
        toggleBox.right <= listBox.right + 1,
      chapterScroll: element.scrollTop,
      bodyScroll: document.querySelector('.erp-dev-docs-markdown').scrollTop,
      horizontalOverflow: element.scrollWidth > element.clientWidth + 1,
    }
  })
  assert(chapterLayout.wraps, '长章节标题可完整换行')
  assert(chapterLayout.subsectionWraps, '缩进的长小节标题可完整换行')
  assert.deepEqual(chapterLayout.subsectionIndents, [16, 16], '有编号和无编号的小节使用统一层级缩进')
  assert.equal(chapterLayout.branchGuideWidth, '1px', '小节使用共用的分支引导线')
  assert(chapterLayout.chapterControlFits, '目录内可完整操作主章开合按钮')
  assert(chapterLayout.chapterScroll > 0 && chapterLayout.bodyScroll === 0, '章节列表可独立滚到末尾')
  assert(!chapterLayout.horizontalOverflow, '长标题在章节栏内换行')
  const lastId = await chapters.last().getAttribute('data-dev-doc-heading-id')
  await chapters.last().click()
  await page.waitForURL((url) => decodeURIComponent(url.hash.slice(1)) === lastId)
  await page.waitForFunction(
    (id) =>
      document.querySelector('.erp-dev-docs-toc [aria-current="location"]')
        ?.dataset.devDocHeadingId === id,
    lastId
  )
  assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)), lastId)

  await top.click()
  await page.waitForURL((url) => url.hash === '')
  await page.waitForFunction(
    () =>
      document.querySelector('.erp-dev-docs-markdown').scrollTop <= 1 &&
      document
        .querySelector('.erp-dev-docs-reader__top')
        ?.getAttribute('aria-current') === 'location'
  )
  await page.waitForFunction(() => document.querySelector('.erp-dev-docs-toc').scrollTop <= 1)
  assert.equal(await top.getAttribute('aria-disabled'), 'true', '顶部动作保留位置并弱化为不可操作')

  const scrollRegion = page.locator('.erp-dev-docs-markdown')
  await scrollRegion.evaluate((node) => { node.scrollTop = 8 })
  await top.and(page.locator(':not([aria-disabled="true"])')).waitFor()
  await top.click()
  await page.waitForFunction(() => document.querySelector('.erp-dev-docs-markdown').scrollTop <= 1)
  assert.equal(await scrollRegion.locator('details').count(), 0)
  const chapter = chapters.nth(4)
  const chapterId = await chapter.getAttribute('data-dev-doc-heading-id')
  const numberedSubsection = toc.getByRole('button', { name: /^5\.1 有编号小节/u })
  const subsectionId = await numberedSubsection.getAttribute('data-dev-doc-heading-id')
  await numberedSubsection.click()
  await page.waitForURL((url) => decodeURIComponent(url.hash.slice(1)) === subsectionId)
  await waitForDevDocsHeadingLanding(page, subsectionId)
  assert.equal(await visibleSubsections.count(), 3)
  await toc.getByRole('button', { name: /^阅读章节 5/u }).click()
  await page.waitForURL((url) => decodeURIComponent(url.hash.slice(1)) === chapterId)
  await waitForDevDocsHeadingLanding(page, chapterId)

  const nextSubsectionId = '阅读子标题'
  const nextScrollDistance = await scrollRegion.evaluate(
    (article, id) => document.getElementById(id).getBoundingClientRect().top - article.getBoundingClientRect().top - 8,
    nextSubsectionId
  )
  await scrollRegion.hover()
  await page.mouse.wheel(0, nextScrollDistance)
  await waitForDevDocsHeadingLanding(page, nextSubsectionId)
  assert.equal(await visibleSubsections.count(), 3, '小节链接持续可见')
  assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)), chapterId, '阅读滚动保留显式跳转锚点')

  const nextChapter = toc.getByRole('button', { name: '阅读章节 6', exact: true })
  const nextChapterId = await nextChapter.getAttribute('data-dev-doc-heading-id')
  const chapterScrollDistance = await scrollRegion.evaluate((article, id) => {
    const heading = document.getElementById(id)
    const padding = Number.parseFloat(getComputedStyle(article).paddingBlockStart)
    return heading.getBoundingClientRect().top - article.getBoundingClientRect().top - padding - 4
  }, nextChapterId)
  await page.mouse.wheel(0, chapterScrollDistance)
  await page.waitForFunction((id) => {
    const current = document.querySelector('.erp-dev-docs-toc [aria-current="location"]')
    const title = document.getElementById(id)
    return current?.dataset.devDocHeadingId === id && title?.dataset.currentSectionTitle === 'true'
  }, nextChapterId)
  assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)), chapterId, '新主章进入阅读区顶部时接替上一小节，保留显式跳转锚点')

  await top.click()
  await page.waitForURL((url) => url.hash === '')
  await page.getByRole('link', { name: '跳到章节内的子标题', exact: true }).click()
  await page.waitForURL((url) => decodeURIComponent(url.hash.slice(1)) === nextSubsectionId)
  await waitForDevDocsHeadingLanding(page, nextSubsectionId)
  await page.reload()
  await waitForDevDocsHeadingLanding(page, nextSubsectionId)
  assert.equal(await visibleSubsections.count(), 3, '首次进入全部小节直接可见')
  const highlightedTitle = scrollRegion.locator('h2[data-current-section-title="true"]')
  assert.equal(await highlightedTitle.getAttribute('id'), chapterId, '刷新小节锚点后同步标示所属主章')

  const firstId = await chapters.first().getAttribute('data-dev-doc-heading-id')
  await chapters.first().press('Enter')
  await page.waitForURL((url) => decodeURIComponent(url.hash.slice(1)) === firstId)
  await page.waitForFunction(
    (id) =>
      document.querySelector('.erp-dev-docs-toc [aria-current="location"]')
        ?.dataset.devDocHeadingId === id,
    firstId
  )
  const focus = await chapters.first().evaluate((element) => ({
    width: getComputedStyle(element).outlineWidth,
    style: getComputedStyle(element).outlineStyle,
    active: document.activeElement === element,
    visible: element.matches(':focus-visible'),
  }))
  assert(
    Number.parseFloat(focus.width) >= 2 && focus.style !== 'none',
    `键盘定位章节应有清楚焦点：${JSON.stringify(focus)}`
  )
  const hashBeforeScroll = new URL(page.url()).hash
  const scrollDistance = await scrollRegion.evaluate((element) => element.scrollHeight * 0.55)
  await scrollRegion.hover()
  await page.mouse.wheel(0, scrollDistance)
  await page.waitForFunction((id) => {
    const selected = document.querySelector(
      '.erp-dev-docs-toc [aria-current="location"]'
    )
    return selected && selected.dataset.devDocHeadingId !== id
  }, firstId)
  assert.equal(
    new URL(page.url()).hash,
    hashBeforeScroll,
    '手工阅读不应生成章节浏览历史'
  )
  const visual = await toc.evaluate((element) => {
    const selected = element.querySelector('[aria-current="location"]')
    const idle = element.querySelector('button:not([aria-current])')
    const activeStyle = getComputedStyle(selected)
    const idleStyle = getComputedStyle(idle)
    const activeHeading = document.querySelector('.erp-dev-docs-markdown h2[data-current-section-title="true"]')
    const idleHeading = document.querySelector('.erp-dev-docs-markdown h2.erp-dev-docs-chapter-title:not([data-current-section-title])')
    const box = selected.getBoundingClientRect()
    const frame = element.getBoundingClientRect()
    return {
      selectedCount: element.querySelectorAll('[aria-current="location"]')
        .length,
      backgroundDistinct:
        activeStyle.backgroundColor !== idleStyle.backgroundColor,
      textDistinct: activeStyle.color !== idleStyle.color,
      shadow: activeStyle.boxShadow,
      weight: activeStyle.fontWeight,
      headingMatches: activeHeading?.id === selected.dataset.devDocHeadingId,
      headingHighlighted: activeHeading && idleHeading &&
        getComputedStyle(activeHeading).color !== getComputedStyle(idleHeading).color,
      headingHasNoBand: activeHeading && getComputedStyle(activeHeading).backgroundColor === 'rgba(0, 0, 0, 0)',
      headingAccentMatches: activeHeading && getComputedStyle(activeHeading).color === activeStyle.color,
      visible: box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1,
    }
  })
  assert.equal(visual.selectedCount, 1)
  assert(visual.headingMatches && visual.headingHighlighted && visual.headingAccentMatches && visual.headingHasNoBand, '正文章节随目录使用主题文字提示')
  assert(
    visual.backgroundDistinct && visual.textDistinct && visual.weight === '600',
    '当前章节以主题浅底和加粗文字突出'
  )
  assert.equal(visual.shadow, 'none', '章节目录不叠加选中底线')
  assert(visual.visible, '手工阅读时目录应自动滚动到当前章节')

  await page.goto(
    new URL(
      `/__dev/docs?focus=full&path=${encodeURIComponent('docs/engineering/部署约定.md')}`,
      page.url()
    ).href
  )
  await page.locator('.erp-dev-docs-markdown h1').waitFor()
  await navigation.waitFor()
  for (const width of [1920, 1280, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => document.fonts.ready)
    await waitForFiniteAnimations(page)
    await navigation.locator('.erp-dev-docs-toc').waitFor()
    const geometry = await page
      .locator('.erp-dev-docs-reader')
      .evaluate((root) => {
        const toolbar = root.querySelector('.erp-dev-docs-reader__toolbar')
        const path = root.querySelector('.erp-dev-docs-reader__path')
        const chapterNav = root.querySelector('.erp-dev-docs-toc-shell')
        const article = root.querySelector('.erp-dev-docs-markdown')
        const chapter = chapterNav.querySelector('[data-dev-doc-heading-id]')
        const toolbarBox = toolbar.getBoundingClientRect()
        const navBox = chapterNav.getBoundingClientRect()
        const articleBox = article.getBoundingClientRect()
        return {
          viewport: { width: innerWidth, height: innerHeight },
          documentSize: {
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          },
          toolbarHeight: toolbarBox.height,
          actionHeights: [...toolbar.querySelectorAll('.erp-business-toolbar-button')].map((button) => button.getBoundingClientRect().height),
          navHeight: navBox.height,
          articleWidth: articleBox.width,
          navLeftOfArticle: Math.abs(navBox.right - articleBox.left) <= 1 && Math.abs(navBox.top - articleBox.top) <= 1,
          navAboveArticle: Math.abs(navBox.bottom - articleBox.top) <= 1 && Math.abs(navBox.width - articleBox.width) <= 1,
          chapterHeight: chapter.getBoundingClientRect().height,
          titles: article.querySelectorAll('h1').length,
          directoryPath: !/\.md\b/u.test(path.title + path.textContent),
          fontSize: Number.parseFloat(getComputedStyle(chapter).fontSize),
          pathCopyControls: toolbar.querySelectorAll('.anticon-copy, [aria-label="更多文档操作"]').length,
          allControlsInside: [...toolbar.querySelectorAll('button')].every((button) => {
            const box = button.getBoundingClientRect()
            return (
              button.checkVisibility() && box.width > 0 && box.height > 0 &&
              box.left >= toolbarBox.left &&
              box.right <= toolbarBox.right &&
              box.top >= toolbarBox.top &&
              box.bottom <= toolbarBox.bottom
            )
          }),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
          verticalOverflow: document.documentElement.scrollHeight > innerHeight + 1,
        }
      })
    console.info(
      `[style:l1:docs-reader] width=${width} ${JSON.stringify(geometry)}`
    )
    assert(
      geometry.toolbarHeight <= (width === 1920 ? 50 : 90),
      '标题、路径和操作按可用宽度紧凑排列'
    )
    assert.deepEqual(geometry.actionHeights, Array(3).fill(width < 768 ? 44 : 36), '目录图、置顶与回到顶部使用等高标准按钮')
    assert(geometry.chapterHeight >= 40, '章节目录保留共享点击高度')
    assert.equal(geometry.pathCopyControls, 0, '阅读器在各个宽度都不提供文件路径复制')
    assert.equal(geometry.titles, 1, '正文保留单一主标题')
    assert(
      geometry.directoryPath,
      '目录定位不列出文档文件名'
    )
    assert(
      geometry.fontSize >= 14 &&
        geometry.allControlsInside &&
        !geometry.horizontalOverflow,
      `压缩后保留字号、完整操作且页面无横向溢出：${JSON.stringify(geometry)}`
    )
    if (width <= 1024) {
      assert(geometry.navAboveArticle && geometry.navHeight < 180, '阅读区较窄时章节目录限高，正文占满该行')
    } else {
      assert(geometry.navLeftOfArticle, '宽阅读区内章节目录与正文齐顶并排')
    }
    if (width <= 390) {
      await chapters.first().click()
      await page.waitForFunction(() => document.querySelector('.erp-dev-docs-markdown').scrollTop > 0)
    } else {
      assert(!geometry.verticalOverflow, '桌面目录与正文各自滚动')
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('textbox', { name: '搜索项目文档' }).fill('没有该标题 docs-governance')
  await page.getByRole('textbox', { name: '搜索项目文档' }).press('Enter')
  await page.getByText('没有匹配的文档，阅读操作已隐藏', { exact: true }).waitFor()
  assert.equal(await navigation.count(), 0, '无匹配文档时隐藏章节目录')
  await page.getByRole('button', { name: '文档首页', exact: true }).click()
  const home = page.locator('.erp-dev-docs-markdown').getByRole('heading', { name: '文档入口与治理', exact: true })
  await home.waitFor()
  await page.locator('.erp-dev-docs-contract').waitFor()
  assert.equal(await navigation.count(), 0, '文档首页默认进入可视化图谱并隐藏左侧章节栏')
  assert.equal(await page.getByRole('textbox', { name: '搜索项目文档' }).inputValue(), '')
  assert.equal(new URL(page.url()).searchParams.get('path'), 'docs/README.md')
  await page.reload()
  await home.waitFor()
  await page.locator('.erp-dev-docs-markdown').getByRole('link', { name: '架构', exact: true }).click()
  await page.locator('.erp-dev-docs-markdown').getByRole('heading', { name: '架构边界', exact: true }).waitFor()
  await page.goBack()
  await home.waitFor()
  const reader = page.locator('.erp-dev-docs-reader')
  await reader.getByRole('button', { name: '取消置顶', exact: true }).click()
  await page.reload()
  await home.waitFor()
  assert.equal(await reader.getByRole('button', { name: '置顶文档', exact: true }).getAttribute('aria-pressed'), 'false')
  await reader.getByRole('button', { name: '置顶文档', exact: true }).click()
  await page.setViewportSize({ width: 3840, height: 2160 })
  await waitForFiniteAnimations(page)
  await assertDevDocsDirectorySpace(page, assert)
  const atlasWidth = await page.locator('.erp-dev-docs-document').evaluate((el) => el.getBoundingClientRect().width)
  assert(atlasWidth > 960, `4K 下可视化图谱突破 56rem 限制，实测 ${atlasWidth}px`)
  await page.getByRole('radiogroup', { name: '阅读模式' }).getByText('原文底稿', { exact: true }).click()
  await navigation.waitFor()
  assert.equal(await collapseAll.count() + await expandAll.count(), 0, '一级目录直接展示主章跳转')
  const prose = await page.locator('.erp-dev-docs-document > p').first().evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    font: parseFloat(getComputedStyle(element).fontSize),
    line: parseFloat(getComputedStyle(element).lineHeight),
  }))
  assert(prose.font >= 14 && prose.width <= prose.font * 50 + 1 && prose.line >= prose.font * 1.8, `正文保持字号、适当行宽与行距：${JSON.stringify(prose)}`)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '4K 下正文与目录不造成页面横向溢出')

  await page.setViewportSize({ width: 1440, height: 900 })
  const bookmarkPath = 'docs/design/ui-design/交互设计说明.md'
  const bookmark = new URL('/__dev/docs', page.url())
  bookmark.searchParams.set('path', bookmarkPath)
  bookmark.searchParams.set('focus', 'full')
  bookmark.hash = 'ui-交互设计'
  const expectBookmarkedSection = async (anchor) => {
    await page.waitForFunction(() => {
      const reader = document.querySelector('.erp-dev-docs-markdown')
      const heading = document.getElementById('交互设计')
      if (!reader || !heading || !document.getElementById('ui-交互设计')) return false
      const frame = reader.getBoundingClientRect()
      const section = heading.getBoundingClientRect()
      return reader.scrollTop > 0 && section.top >= frame.top - 1 && section.bottom <= frame.bottom + 1
    })
    const url = new URL(page.url())
    assert.equal(url.searchParams.get('path'), bookmarkPath)
    assert.equal(decodeURIComponent(url.hash.slice(1)), anchor)
  }
  await page.goto(bookmark.href)
  await expectBookmarkedSection('ui-交互设计')
  await page.reload()
  await expectBookmarkedSection('ui-交互设计')
  await page.getByRole('button', { name: '文档首页', exact: true }).click()
  await home.waitFor()
  await page.goBack()
  await expectBookmarkedSection('ui-交互设计')
  await page.locator('.erp-dev-docs-toc').getByRole('button', { name: '交互设计', exact: true }).click()
  await expectBookmarkedSection('交互设计')
  await page.reload()
  await expectBookmarkedSection('交互设计')

  await verifyDevDocsSectionAnchors(page, assert)
}

async function verifyDevDocsSectionAnchors(page, assert) {
  const auditURL = new URL('/__dev/docs', page.url())
  auditURL.searchParams.set('path', 'docs/engineering/observability/日志链路追踪与审计.md')
  await page.goto(auditURL.href)
  await page.getByRole('radiogroup', { name: '阅读模式' }).getByText('原文底稿', { exact: true }).click()
  await page.getByRole('radiogroup', { name: '阅读范围' }).getByText('全文', { exact: true }).click()

  const article = page.locator('.erp-dev-docs-markdown')
  const chapters = page.getByRole('navigation', { name: '文档章节', exact: true })
  const disclosures = article.locator('details, summary')
  await article.locator('h2[id="模块级覆盖矩阵"]').waitFor()
  assert.equal(await disclosures.count(), 0)
  await article.getByRole('heading', { name: '关键原则', exact: true }).waitFor()

  for (const [tag, marker] of [['ol', 'decimal'], ['ul', 'disc']]) {
    const list = article.locator(`.erp-dev-docs-document > ${tag}`).first()
    const style = await list.evaluate((element) => ({
      marker: getComputedStyle(element.firstElementChild).listStyleType,
      indent: parseFloat(getComputedStyle(element).paddingInlineStart),
    }))
    assert.equal(style.marker, marker, `正文 ${tag} 应显示原生列表标记`)
    assert(style.indent > 0, `正文 ${tag} 需要留出标记空间`)
  }

  const expectLandingAt = (id) => page.waitForFunction((headingId) => {
    const heading = document.getElementById(headingId)
    if (!heading) return false
    const articleTop = heading.closest('.erp-dev-docs-markdown').getBoundingClientRect().top
    const target = heading
    return Math.abs(target.getBoundingClientRect().top - articleTop - 8) <= 2
  }, id)

  const matrix = chapters.getByRole('button', { name: '模块级覆盖矩阵', exact: true })
  assert.equal(await matrix.getAttribute('aria-expanded'), null)
  await chapters.getByRole('button', { name: '模块级覆盖矩阵', exact: true }).click()
  await expectLandingAt('模块级覆盖矩阵')

  auditURL.searchParams.set('focus', 'full')
  auditURL.hash = '库存'
  await page.goto(auditURL.href)
  await expectLandingAt('库存')
  await page.reload()
  await expectLandingAt('库存')

  const search = page.getByRole('textbox', { name: '搜索项目文档', exact: true })
  await search.fill('同粒度 ACTIVE 预留')
  await search.press('Enter')
  await page.locator('.erp-dev-docs-list__open').filter({ hasText: '业务公式与计算口径' }).click()
  await article.getByRole('heading', { name: /先看结论/u }).waitFor()
  await article.getByRole('heading', { name: /通用数值与舍入/u }).waitFor()
  assert.equal(await disclosures.count(), 0)

  const inventoryHeading = '库存预留与来源余量--inventory-and-capacity'
  const inventoryChapter = chapters.getByRole('button', { name: '库存、预留与来源余量', exact: true })
  await inventoryChapter.press('Enter')
  assert.equal(await inventoryChapter.getAttribute('aria-expanded'), null)
  await chapters.getByRole('button', { name: '库存、预留与来源余量', exact: true }).click()
  await expectLandingAt(inventoryHeading)
  await article.getByRole('heading', { name: '库存可用量（公式 F08）', exact: true }).waitFor()
}

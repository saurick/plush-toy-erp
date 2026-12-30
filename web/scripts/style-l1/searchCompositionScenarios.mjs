import { installChangeList } from './devBusinessNavigationAcceptance.mjs'

export function createSearchCompositionScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  const cases = [
    { name: 'design-reference', path: '/__dev/ui-design?view=specification&read=reference', label: '搜索图解、章节或正文', queryKey: 'q' },
    { name: 'design-guide', path: '/__dev/ui-design?view=rationale&read=guide', label: '搜索图解、章节或正文', queryKey: 'q', themeMode: 'dark' },
    { name: 'controls', path: '/__dev/ui-design?page=controls&control=components', label: '搜索组件设计', queryKey: 'controlq', width: 1280 },
    { name: 'skills', path: '/__dev/project-skills', label: '搜索任务或 Skill', queryKey: 'q' },
    { name: 'docs', path: '/__dev/docs', label: '搜索项目文档' },
    { name: 'integration', path: '/__dev/integration', label: '搜索接口名称、方法名或用途', queryKey: 'q' },
    { name: 'product', path: '/__dev/product-core', label: '搜索需求变更', beforeNavigate: installChangeList },
    { name: 'commands', path: '/__dev/testing?view=commands', label: '搜索项目文档', heading: '常用入口' },
    { name: 'presets', path: '/__dev/testing?view=guide&guide=presets', label: '搜索项目文档', heading: '日常入口' },
    { name: 'testing-flow', path: '/__dev/testing?view=guide', label: '搜索项目测试流程' },
    { name: 'rules', path: '/__dev/testing?view=coverage&coverage=rules', label: '搜索关键规则', queryKey: 'ruleQuery' },
    { name: 'quality', path: '/__dev/quality-gates?view=governance', label: '搜索门禁名称或风险', queryKey: 'q' },
    { name: 'version-history', path: '/__dev/version-center?view=history', label: '搜索版本、SHA 或操作 ID', queryKey: 'history_q' },
  ]
  return cases.map(({ name, label, queryKey, heading, width = 1920, ...options }) => ({
    ...options,
    name: `search-ime-${name}`,
    viewport: { width, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      if (heading) {
        await page.waitForURL((url) => url.pathname === '/__dev/docs' && decodeURIComponent(url.hash.slice(1)) === heading)
      }
      const input = page.getByRole('textbox', { name: label, exact: true })
      await input.waitFor()
      await input.click()
      const scope = name === 'controls'
        ? page.getByRole('tooltip').filter({ hasText: '可搜索：组件代码名' })
        : null
      if (scope) {
        await scope.waitFor({ state: 'visible' })
        assert.equal(await input.getAttribute('title'), null, '搜索范围只使用聚焦浮层，不重复原生 title')
      }
      const client = await page.context().newCDPSession(page)
      const compose = (text) => client.send('Input.imeSetComposition', {
        text, selectionStart: text.length, selectionEnd: text.length,
      })
      const assertQuery = async (value) => {
        if (!queryKey) return
        await page.waitForURL((url) => (url.searchParams.get(queryKey) || '') === value)
      }
      const control = input.locator('xpath=..')
      const assertTypingSpace = async () => {
        const metrics = await input.evaluate((node) => {
          const style = getComputedStyle(node)
          const width = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          return { width, font: parseFloat(style.fontSize), total: node.closest('.erp-search-input').offsetWidth }
        })
        assert(metrics.total >= 248 && metrics.width >= 8 * metrics.font - 1,
          `${label}应留出至少八个汉字的输入空间：${JSON.stringify(metrics)}`)
      }
      const searchButton = control.getByRole('button', { name: '搜索', exact: true })
      const clearButton = control.getByRole('button', { name: '清除搜索', exact: true })
      try {
        await searchButton.waitFor()
        assert.equal(await searchButton.count(), 1, 'one shared search button per field')
        await assertTypingSpace()
        const initialURL = page.url()
        await compose('xia')
        assert.equal(await input.inputValue(), 'xia')
        assert.equal(page.url(), initialURL, 'an unfinished syllable must not navigate')
        await compose('xiala')
        assert.equal(await input.inputValue(), 'xiala', 'IME composition replaces the previous syllable')
        await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 })
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 })
        await client.send('Input.insertText', { text: '下拉' })
        await assertQuery('')
        assert.equal(await input.inputValue(), '下拉')
        assert(await input.evaluate((node) => node === document.activeElement))
        await compose('caidan')
        assert.equal(await input.inputValue(), '下拉caidan')
        await client.send('Input.insertText', { text: '菜单' })
        assert.equal(await input.inputValue(), '下拉菜单')
        await assertQuery('')

        await clearButton.waitFor()
        await assertTypingSpace()
        await input.press('ArrowLeft')
        await input.press('ArrowLeft')
        await compose('xuanze')
        await client.send('Input.insertText', { text: '选择' })
        assert.equal(await input.inputValue(), '下拉选择菜单', 'editing in the middle preserves the remaining text')
        await assertQuery('')
        await searchButton.click()
        if (scope) await scope.waitFor({ state: 'hidden' })
        await assertQuery('下拉选择菜单')
        if (queryKey) {
          await page.reload()
          await input.waitFor()
          assert.equal(await input.inputValue(), '下拉选择菜单', 'refresh restores only the submitted query')
        }
        await input.fill('')
        await assertQuery('下拉选择菜单')
        await input.press('Enter')
        await assertQuery('')
        await input.click()
        await compose('zhong')
        await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
        assert(await input.isVisible(), 'cancelling a candidate must not close the surrounding view')
        await compose('')
        assert.equal(await input.inputValue(), '', 'cancelling composition restores preceding text')
        await assertQuery('')
        await input.fill('中文搜索恢复')
        await assertQuery('')
        await input.press('Enter')
        await assertQuery('中文搜索恢复')
        await input.fill('放弃草稿')
        await input.press('Escape')
        assert.equal(await input.inputValue(), '中文搜索恢复')
        await clearButton.click()
        await assertQuery('')
        assert.equal(await input.inputValue(), '')
        await input.click()
        await compose('caogao')
        await clearButton.click()
        assert.equal(await input.inputValue(), '', 'clear also discards unfinished composition')
        await assertQuery('')
        await assertNoHorizontalOverflow(page, `search-ime-${name}`)
        const geometry = await input.evaluate((node) => {
          const box = node.getBoundingClientRect()
          const control = node.closest('.erp-search-input')
          const bounds = control.getBoundingClientRect()
          const button = control.querySelector('.erp-search-submit').getBoundingClientRect()
          return { width: box.width, controlHeight: bounds.height, withinBounds: button.right <= bounds.right + 1, noOverlap: box.right <= button.left + 1 }
        })
        assert(geometry.width >= 80 && geometry.controlHeight >= 30 && geometry.withinBounds && geometry.noOverlap, `usable input and button geometry: ${JSON.stringify(geometry)}`)
        if (name === 'design-reference') {
          await input.click()
          await compose('xiala')
          await client.send('Input.insertText', { text: '下拉' })
          await searchButton.click()
          await assertQuery('下拉')
          await page.screenshot({ path: path.join(outputDir, 'search-ime-confirmed-chinese.png') })
        }
      } finally {
        await client.detach()
      }
    },
  }))
}

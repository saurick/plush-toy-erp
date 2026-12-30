import { openERPAppearance, setERPFormDisplay } from './themeAssertions.mjs'
import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ERP_ACCENTS } from '../../src/common/theme/erpAppearance.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertTableTopCorners } from './businessTableAssertions.mjs'
import { createDevVersionCenterScenarios } from './devVersionCenterScenarios.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { createBusinessProgressScenarios } from './businessProgressScenarios.mjs'
import { closeBusinessFormPage } from './businessFormPageAssertions.mjs'

async function selectSegment(dialog, name, label) {
  const control = dialog.getByRole('radiogroup', { name })
  await control.getByText(label, { exact: true }).click()
  await expect(control.getByRole('radio', { name: label, exact: true })).toBeChecked()
}

async function setTableLines(page, label) {
  // WebKit 的指针点击不保证按钮获得焦点；直接入口走键盘激活后核对恢复。
  const appearanceButton = page.getByRole('button', { name: '外观与密度', exact: true })
  const direct = await appearanceButton.isVisible()
  const trigger = direct ? appearanceButton : await openERPAppearance(page)
  if (direct) await trigger.press('Enter')
  const dialog = page.getByRole('dialog', { name: '外观与密度' })
  await dialog.waitFor()
  await waitForFiniteAnimations(page, { selector: '.ant-modal' })
  await selectSegment(dialog, '表格线条', label)
  await dialog
    .locator('.ant-modal-footer')
    .getByRole('button', { name: /^关\s*闭$/u })
    .press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await waitForFiniteAnimations(page)
  assert(await trigger.evaluate((node) => node === document.activeElement))
}

async function measure(table) {
  return table.evaluate((node) => {
    const lineMetrics = (cell) => {
      const style = getComputedStyle(cell)
      const insetLine = style.boxShadow.match(
        /^(.*?) -1px 0px 0px 0px inset$/u
      )
      return {
        width: insetLine ? '1px' : style.borderInlineEndWidth,
        color: insetLine ? insetLine[1] : style.borderInlineEndColor,
      }
    }
    const cells = [
      ...node.querySelectorAll(
        node.matches('table')
          ? ':scope > :is(thead, tbody, tfoot) > tr > :is(th, td)'
          : '.ant-table-tbody > .ant-table-row > td'
      ),
    ]
    return {
      text: cells.map((cell) => cell.textContent),
      cells: cells.map((cell) => ({
        width: cell.getBoundingClientRect().width,
        height: cell.getBoundingClientRect().height,
        verticalLine: lineMetrics(cell).width,
        lineColor: lineMetrics(cell).color,
        isLast: cell === cell.parentElement.lastElementChild,
      })),
      summary: [...node.querySelectorAll('.ant-table-summary > tr > td')].map(
        (cell) => ({
          line: lineMetrics(cell).width,
          isLast: cell === cell.parentElement.lastElementChild,
        })
      ),
    }
  })
}

function assertGrid(metric) {
  assert(metric.cells.length > 0, '需要已渲染的数据单元格')
  for (const cell of metric.cells.filter((item) => !item.isLast)) {
    assert.equal(cell.verticalLine, '1px', '每个相邻数据列都有淡分隔线')
  }
  for (const cell of metric.summary.filter((item) => !item.isLast)) {
    assert.equal(cell.line, '1px', '合计行沿真实单元格边界分隔')
  }
}

async function assertLineSwitchMotion(dialog, reduced = false) {
  await dialog.waitFor()
  await waitForFiniteAnimations(dialog.page(), { selector: '.ant-modal' })
  const control = dialog.getByRole('radiogroup', { name: '表格线条' })
  // 弹层缩放接近结束时，尺寸差已经小于 1px，仍需确认控件位置和尺寸均已稳定。
  await expect.poll(() => control.evaluate(async (node) => {
    const box = node.getBoundingClientRect()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const current = node.getBoundingClientRect()
    return Math.abs(box.width - node.offsetWidth) < 1 && Math.abs(box.height - node.offsetHeight) < 1 &&
      ['x', 'y', 'width', 'height'].every((key) => box[key] === current[key])
  })).toBe(true)
  const result = await control.evaluate(async (root) => {
    const group = root.querySelector('.ant-segmented-group')
    const target = group.lastElementChild
    const box = root.getBoundingClientRect().toJSON()
    const read = () => {
      const css = getComputedStyle(group, '::before')
      return {
        x: new DOMMatrixReadOnly(
          css.transform === 'none' ? undefined : css.transform
        ).m41,
        duration: css.transitionDuration,
      }
    }
    const first = read()
    const samples = []
    target.click()
    const start = document.timeline.currentTime
    await new Promise((resolve) => {
      const frame = (now) => {
        samples.push(read().x)
        if (now - start < 500) requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
    return {
      first,
      samples,
      final: read(),
      targetX: target.offsetLeft,
      mounted:
        group.isConnected &&
        root.querySelector('.ant-segmented-group') === group,
      before: box,
      after: root.getBoundingClientRect().toJSON(),
    }
  })
  assert(result.mounted, '切换时保留同一分段控件')
  assert.deepEqual(result.after, result.before, '切换不挤动控件')
  assert(Math.abs(result.final.x - result.targetX) < 1.5)
  if (reduced) {
    assert(
      result.final.duration
        .split(',')
        .every((duration) => Number.parseFloat(duration) === 0),
      '减少动态效果时所有过渡均关闭'
    )
  } else {
    assert(
      result.samples.some(
        (x) => x > result.first.x + 2 && x < result.targetX - 2
      ),
      '滑块有真实中间位置'
    )
  }
}

export function createTableLinesScenarios(deps) {
  const { outputDir, customerRuntimeEffectiveSession } = deps
  const fixtures = ['light', 'dark'].map((themeMode) => ({
    name: `table-lines-fixture-${themeMode}`,
    path: '/scripts/test/TableAlignmentFixture.html',
    themeMode,
    viewport: { width: 960, height: 1000 },
    verify: async (page) => {
      const business = page.locator('#business-table .app-table')
      const plain = page.locator('#plain-table .app-table')
      await business.locator('tr[data-row-key="1"]').waitFor()
      await setTableLines(page, '简洁')
      assert.equal(
        await page.locator('html').getAttribute('data-erp-table-lines'),
        'simple'
      )
      const before = await measure(business)
      const nativeName = page.getByRole('textbox', { name: '编辑品名', exact: true })
      const draftName = '手工输入的长名称产品'
      await nativeName.fill(draftName)
      const nativeInput = await nativeName.elementHandle()
      const nativeTables = page.locator('table:is([data-table-lines="appearance"], [data-business-line-table]):not([data-table-sticky-header] table)')
      // 同一个页面实测三种表格，避免仅检查类名而遗漏主题和加载顺序造成的差异。
      const headerStyle = (table) => table.locator('thead th').first().evaluate((cell) => {
        const css = getComputedStyle(cell)
        return [css.height, css.fontSize, css.fontWeight, css.color, css.backgroundColor, css.verticalAlign, css.padding, css.borderBottom, css.borderInlineEnd]
      })
      const reference = await headerStyle(business)
      for (const kind of ['read', 'matrix']) {
        const table = page.locator(`#merged-table > table[data-table-kind="${kind}"]`)
        await expect(table).toHaveCount(1)
        await assertTableTopCorners(table)
        await expect(table).toHaveCSS('border-radius', '10px')
        await expect(table).toHaveCSS('border-bottom-width', '1px')
        await expect(table.locator(':scope > :last-child > tr:last-child > td').last()).toHaveCSS('border-bottom-width', '0px')
        assert.deepEqual(await headerStyle(table), reference, `${kind} 表头与业务主表一致`)
        const fontAndSpacing = (cell) => cell.evaluate((el) => {
          const css = getComputedStyle(el)
          return [css.fontSize, css.fontWeight, css.lineHeight, css.padding, css.verticalAlign, css.borderBottom]
        })
        const body = await fontAndSpacing(business.locator('tr[data-row-key="1"] > td:not(.ant-table-selection-column)').first())
        for (const cell of ['th', 'td']) {
          assert.deepEqual(await fontAndSpacing(table.locator(`tbody ${cell}`).first()), body, `${kind} 正文及行名与业务主表一致`)
        }
      }
      const nativeMetricsBefore = await Promise.all(
        (await nativeTables.all()).map(measure)
      )
      const stickyContactHeader = page.locator('#contact-table [data-table-sticky-header] table')
      await stickyContactHeader.locator('th').first().waitFor({ state: 'attached' })
      assert((await measure(stickyContactHeader)).cells.every(({ verticalLine }) => verticalLine === '0px'))
      const fixedTable = page.locator('#nested-fixed-table')
      const nestedFixedBefore = await measure(fixedTable)
      const borderedBefore = await measure(
        page.locator('#material-table .app-table')
      )
      assert(before.cells.every((cell) => cell.verticalLine === '0px'))

      await openERPAppearance(page)
      const dialog = page.getByRole('dialog', { name: '外观与密度' })
      await waitForFiniteAnimations(page)
      await assertLineSwitchMotion(dialog)
      await dialog.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      await waitForFiniteAnimations(page)
      const grid = await measure(business)
      assertGrid(grid)
      assertGrid(await measure(plain))
      for (const [index, table] of (await nativeTables.all()).entries()) {
        const metric = await measure(table)
        assertGrid(metric)
        assert.deepEqual(metric.text, nativeMetricsBefore[index].text)
        assert.deepEqual(
          metric.cells.map(({ width, height }) => [width, height]),
          nativeMetricsBefore[index].cells.map(({ width, height }) => [width, height]),
          '原生表格切换网格保留列宽、行高与合并单元格'
        )
      }
      assertGrid(await measure(stickyContactHeader))
      assert(await nativeInput.evaluate((node) => node.isConnected), '切换列线不重新挂载录入字段')
      await nativeInput.dispose()
      assert.equal(await nativeName.inputValue(), draftName)
      assert.deepEqual(await measure(fixedTable), nestedFixedBefore, '嵌套固定表不继承外层列线')
      await page.getByRole('textbox', { name: '紧凑品名', exact: true }).fill('手工输入的长名称产品')
      await page.setViewportSize({ width: 700, height: 1000 })
      await page.locator('#native-table .erp-task-line-cards').waitFor()
      for (const section of ['#compact-table', '#contact-table']) {
        const cardTable = page.locator(`${section} table[data-business-line-table]`)
        assert.equal(await cardTable.evaluate((node) => getComputedStyle(node).display), 'block')
        assert((await measure(cardTable)).cells.every(({ verticalLine }) => verticalLine === '0px'), '窄容器转为卡片后不绘制表格列线')
      }
      await page.setViewportSize({ width: 960, height: 1000 })
      await page.locator('#native-table table[data-business-line-table]').waitFor()
      assert.equal(await nativeName.inputValue(), draftName, '从卡片恢复桌面明细保留草稿')
      assert.equal(await page.getByRole('textbox', { name: '紧凑品名', exact: true }).inputValue(), '手工输入的长名称产品')
      for (const table of await nativeTables.all()) assertGrid(await measure(table))
      assert.deepEqual(
        await measure(page.locator('#material-table .app-table')),
        borderedBefore,
        '网格偏好保留专用表格自身边框'
      )
      assert.deepEqual(grid.text, before.text, '线条切换保留长文本与数值')
      assert.deepEqual(
        grid.cells.map(({ width, height }) => [width, height]),
        before.cells.map(({ width, height }) => [width, height]),
        '线条不改变列宽与行高'
      )
      await business
        .locator('tr[data-row-key="1"]')
        .getByRole('checkbox')
        .check()
      await business.locator('tr[data-row-key="1"]').hover()
      assertGrid(await measure(business))
      assert.equal(await page.locator('#selection-count').textContent(), '1')

      await plain.locator('.ant-table-row-expand-icon').first().click()
      const expandedCell = plain.locator('.ant-table-expanded-row > td')
      await expandedCell.waitFor()
      assert.equal(
        await expandedCell.evaluate(
          (node) => getComputedStyle(node).borderInlineEndWidth
        ),
        '0px',
        '展开说明不增加虚构列线'
      )
      const scroll = business
        .locator('.ant-table-body, .ant-table-content')
        .first()
      const fixed = business.locator('tbody .ant-table-cell-fix-left').first()
      const fixedBefore = await fixed.boundingBox()
      await scroll.evaluate((node) => {
        node.scrollLeft = 240
      })
      assert(await scroll.evaluate((node) => node.scrollLeft > 0))
      assert(Math.abs((await fixed.boundingBox()).x - fixedBefore.x) < 1)
      assertGrid(await measure(business))
      await page.emulateMedia({ media: 'print' })
      for (const [index, table] of (await nativeTables.all()).entries()) {
        const metric = await measure(table)
        assert.deepEqual(
          metric.cells.map(({ verticalLine }) => verticalLine),
          nativeMetricsBefore[index].cells.map(({ verticalLine }) => verticalLine),
          '屏幕偏好不增加原生表格打印线条'
        )
      }
      assert(
        (await measure(business)).cells.every(
          (cell) => cell.verticalLine === '0px'
        ),
        '屏幕网格偏好不进入纸面'
      )
      await page.emulateMedia({ media: 'screen' })

      await page.reload()
      await business.locator('tr[data-row-key="1"]').waitFor()
      assert.equal(
        await page.locator('html').getAttribute('data-erp-table-lines'),
        'grid'
      )
      assertGrid(await measure(business))
      await setTableLines(page, '简洁')
      assert.deepEqual(await measure(business), before, '关闭网格恢复原样式')
      for (const [index, table] of (await nativeTables.all()).entries()) {
        assert.deepEqual(await measure(table), nativeMetricsBefore[index], '原生表格关闭网格后完整恢复')
      }
      assert.deepEqual(
        await measure(page.locator('#material-table .app-table')),
        borderedBefore,
        '已有边框表格保留原样式'
      )
      await page.locator('#toggle-empty').click()
      await business.getByText('暂无匹配记录', { exact: true }).waitFor()
      await setTableLines(page, '网格')
      assert.equal(
        await business
          .locator('.ant-table-placeholder > td')
          .evaluate((node) => getComputedStyle(node).borderInlineEndWidth),
        '0px'
      )
      await page.locator('#toggle-empty').click()
      assertGrid(await measure(business))
      await setTableLines(page, '简洁')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await openERPAppearance(page)
      await assertLineSwitchMotion(dialog, true)
      await dialog
        .locator('.ant-modal-footer')
        .getByRole('button', { name: /^关\s*闭$/u })
        .click()
      await writeFile(
        path.join(outputDir, `table-lines-${themeMode}-metrics.json`),
        JSON.stringify({ before, grid }, null, 2)
      )
    },
  }))
  const version = createDevVersionCenterScenarios(deps).find(
    (scenario) => scenario.name === 'dev-version-center-tabs-pagination-desktop'
  )
  const progressFixture = createBusinessProgressScenarios({ ...deps, assert })
    .find(({ name }) => name === 'erp-business-dashboard-desktop')
  assert(progressFixture, '需要进度看板的基础浏览器夹具')
  const progressScenarios = [
    { ...progressFixture, name: 'table-lines-progress-desktop' },
    { ...progressFixture, name: 'table-lines-progress-dark-desktop', themeMode: 'dark' },
    { ...progressFixture, name: 'table-lines-progress-narrow', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
  ]
    .map((scenario) => ({
      ...scenario,
      verify: async (page) => {
        const narrow = scenario.viewport.width < 720
        for (const [view, label] of [['orders', '订单交付'], ['production', '生产进度']]) {
          await page.getByRole('tab', { name: label, exact: true }).click()
          const table = page.getByRole('table', { name: `${label}紧凑总览`, exact: true })
          await table.locator('tbody tr').first().waitFor()
          await setTableLines(page, '简洁')
          const before = await measure(table)
          await setTableLines(page, '网格')
          const grid = await measure(table)
          if (narrow) assert(grid.cells.every((cell) => cell.verticalLine === '0px'), '卡片保留自身布局')
          else assertGrid(grid)
          assert.deepEqual(
            grid.cells.map(({ width, height }) => [width, height]),
            before.cells.map(({ width, height }) => [width, height]),
            '进度看板切换线条不挤动列宽和行高'
          )
          assert.deepEqual(grid.text, before.text)
          if (scenario.name === 'table-lines-progress-desktop') {
            await page.screenshot({ path: path.join(outputDir, `table-lines-progress-${view}.png`) })
          }
          await setTableLines(page, '简洁')
          assert.deepEqual(await measure(table), before, '切回简洁恢复进度看板')
        }
      },
    }))
  return [
    ...fixtures,
    ...progressScenarios,
    {
      name: 'table-lines-shipment-editor',
      path: '/erp/warehouse/shipments',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      themeMode: 'light',
      verify: async (page) => {
        await setERPFormDisplay(page, 'section')
        await page.getByRole('button', { name: '新建出货单' }).click()
        const editor = page.getByRole('region', { name: '新建出货单', exact: true })
        await editor.getByRole('tab', { name: '出货明细', exact: true }).click()
        await editor.getByRole('button', { name: '添加出货明细', exact: true }).click()
        const table = editor.getByRole('table', { name: '出货明细', exact: true })
        const row = table.getByRole('rowgroup', { name: '第 1 条明细', exact: true })
        const supplement = row.locator('.erp-line-item-table__details-row')
        const caseNumber = supplement.getByLabel('箱号', { exact: true })
        await caseNumber.fill('CASE-24')
        await waitForFiniteAnimations(page)

        const grid = await measure(table)
        assertGrid(grid)
        assert(grid.cells.filter(({ isLast }) => isLast).every(({ verticalLine }) => verticalLine === '0px'), '末列和跨列的补充资料不加竖线')
        const geometry = (metrics) => metrics.cells.map(({ width, height }) => [width, height])

        await setTableLines(page, '简洁')
        const simple = await measure(table)
        assert(simple.cells.every(({ verticalLine }) => verticalLine === '0px'), '简洁模式下表头与主行不加竖线')
        assert.deepEqual(geometry(simple), geometry(grid), '切换列线不改变列宽和行高')

        await setTableLines(page, '网格')
        assert.deepEqual(await measure(table), grid, '切回网格恢复表头与数据列线')
        assert.equal(await caseNumber.inputValue(), 'CASE-24', '切换外观保留明细草稿')
        assert.equal(await supplement.isVisible(), true, '切换外观保留补充资料展开状态')
        await page.screenshot({ path: path.join(outputDir, 'table-lines-shipment-editor-4k.png') })
        await closeBusinessFormPage(page, editor)
      },
    },
    {
      name: 'table-lines-business',
      path: '/erp/sales/project-orders/sales-orders',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      themeMode: 'light',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const table = page
          .locator('.erp-business-data-table-card .app-table')
          .first()
        await table.locator('.ant-table-row').first().waitFor()
        await setTableLines(page, '网格')
        for (const label of ['暗色', '浅色']) {
          await openERPAppearance(page)
          const dialog = page.getByRole('dialog', { name: '外观与密度' })
          await selectSegment(dialog, '主题模式', label)
          await dialog
            .getByRole('button', { name: ERP_ACCENTS.pink.label, exact: true })
            .click()
          await dialog
            .locator('.ant-modal-footer')
            .getByRole('button', { name: /^关\s*闭$/u })
            .click()
          await dialog.waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page)
          assertGrid(await measure(table))
          const primary = page.locator('.erp-business-list-toolbar__primary-action.ant-btn-primary').first()
          await primary.hover()
          await waitForFiniteAnimations(page)
          const paint = await primary.evaluate((node) => {
            const css = getComputedStyle(node)
            return { color: css.color, background: css.backgroundColor }
          })
          assertReadableOnBackground(paint.color, paint.background, `${label} 业务主按钮悬停文字`)
          await page.screenshot({
            path: path.join(
              outputDir,
              `table-lines-sales-${label === '暗色' ? 'dark' : 'light'}-4k.png`
            ),
          })
        }
        await openERPAppearance(page)
        const dialog = page.getByRole('dialog', { name: '外观与密度' })
        await selectSegment(dialog, '表格密度', '紧凑')
        await dialog
          .locator('.ant-modal-footer')
          .getByRole('button', { name: /^关\s*闭$/u })
          .click()
        await page.reload()
        await table.locator('.ant-table-row').first().waitFor()
        assertGrid(await measure(table))
        assert.equal(
          await page.locator('html').getAttribute('data-erp-density'),
          'compact'
        )
        assert.equal(
          await page.locator('html').getAttribute('data-erp-accent'),
          'pink'
        )
        await openERPAppearance(page)
        await dialog.waitFor()
        await waitForFiniteAnimations(page)
        assert(
          await dialog
            .getByRole('radio', { name: '网格', exact: true })
            .isChecked()
        )
        await page.screenshot({
          path: path.join(outputDir, 'table-lines-settings-4k.png'),
        })
        await dialog.screenshot({
          path: path.join(outputDir, 'table-lines-settings-detail.png'),
        })
        await selectSegment(dialog, '表格密度', '标准')
        await selectSegment(dialog, '表格线条', '简洁')
        await dialog.getByRole('button', { name: '蓝色', exact: true }).click()
        await dialog
          .locator('.ant-modal-footer')
          .getByRole('button', { name: /^关\s*闭$/u })
          .click()
        await dialog.waitFor({ state: 'hidden' })
        await waitForFiniteAnimations(page)
        assert(
          (await measure(table)).cells.every(
            (cell) => cell.verticalLine === '0px'
          )
        )
      },
    },
    {
      name: 'table-lines-dev-versions',
      // 切换线条只读取正常版本列表。503 由发布记录场景主动注入并核对。
      path: '/__dev/version-center?view=versions&target=demo-133',
      viewport: version.viewport,
      deviceScaleFactor: version.deviceScaleFactor,
      beforeNavigate: version.beforeNavigate,
      themeMode: 'light',
      verify: async (page) => {
        const table = page
          .locator('.erp-dev-version-workspace .app-table')
          .first()
        await table.locator('.ant-table-row').first().waitFor()
        await setTableLines(page, '简洁')
        const before = await measure(table)
        await setTableLines(page, '网格')
        assertGrid(await measure(table))
        await setTableLines(page, '简洁')
        assert.deepEqual(await measure(table), before)
      },
    },
  ]
}

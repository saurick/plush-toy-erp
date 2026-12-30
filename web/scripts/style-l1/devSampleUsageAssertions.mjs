import { expect } from 'playwright/test'
import { CONTROL_USAGE_LOCATIONS } from '../../src/dev-workbench/config/devControlUsageLocations.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { measureSampleOutline, missingOutlineEdges, waitForSampleOutlineGeometry } from './devSampleOutlineAssertions.mjs'

export const usageRow = (section, name) => section.getByRole('rowheader', { name, exact: true, includeHidden: true }).locator('..')

const tables = '.erp-control-usage:visible'
const selected = 'tr[data-usage-selected]'
const marker = [
  '[data-sample-usage-highlight]',
  '.erp-control-usage-highlight',
  '.erp-feedback-alert-part--frame',
  '.erp-feedback-alert-part--heading :is([data-app-alert-title], [data-app-alert-confirm])',
  '.erp-feedback-alert-part--message [data-app-alert-message]',
  '.erp-feedback-alert-part--action [data-app-alert-confirm]',
  '[data-usage-popover-part="trigger"] header > strong',
  '[data-usage-popover-part="fields"] .erp-filter-popover-panel__fields',
  '[data-usage-popover-part="actions"] :is(header button, footer button)',
  '.erp-dev-toolbar-example [data-toolbar-part][data-highlighted="true"]',
].join(',')
const dialogMarker = '.erp-control-usage-highlight'
const dialogPart = (target) => `${target}${dialogMarker}`
const overlayExpectations = {
  'business-form-modal': {
    标题: [dialogPart('.ant-modal-header')],
    编辑内容: [dialogPart('.ant-modal-body')],
    保存与关闭: [dialogPart('.ant-modal-footer')],
    离开保护: [dialogPart('.ant-modal-footer button'), dialogPart('.erp-feedback-note')],
    保存失败: [dialogPart('.ant-alert-error')],
    结果未知: [dialogPart('.ant-alert-warning')],
  },
  'app-modal': {
    标题与内容: [dialogPart('.ant-modal-header'), dialogPart('.ant-modal-body')],
    遮罩与焦点: [dialogPart('.ant-modal-content')],
    尺寸与页脚: [dialogPart('.ant-modal-content'), dialogPart('.ant-modal-footer button')],
  },
  'business-modal': {
    业务标题与正文: [dialogPart('.ant-modal-header'), dialogPart('.ant-modal-body')],
    业务尺寸: [dialogPart('.ant-modal-content')],
  },
  drawer: {
    附件预览: [dialogPart('.ant-modal-body')],
    逐层返回: [dialogPart('.ant-modal-footer button')],
    标题与上下文: [dialogPart('.app-panel-header'), dialogPart('[data-sample-part="attachment-source"]')],
    侧边展开: [dialogPart('.app-panel-content')],
    宽度与附加动作: [dialogPart('.app-panel-content'), dialogPart('.app-panel-header button')],
  },
  'alert-dialog': {
    提示名称与下一步: ['[data-app-alert-title]', '[data-app-alert-confirm]'],
    关闭与焦点: ['.erp-feedback-alert-part--frame'],
    补充说明: ['[data-app-alert-message]'],
    异步确认: ['[data-app-alert-confirm]'],
  },
  'filter-popover': {
    打开入口与面板名称: [dialogMarker, '.erp-filter-popover-panel > header > strong'],
    清空与收起: ['.erp-filter-popover-panel > header button', '.erp-filter-popover-panel > footer button'],
    筛选条件: ['.erp-filter-popover-panel__fields'],
  },
  filters: {
    结果范围: ['[data-filter-example-result]'],
    常用条件: ['[aria-label="演示风险筛选"]'],
    手机快捷项: ['.erp-control-filter-preview--mobile [aria-label="演示风险筛选"] .erp-filter-chip[aria-pressed="true"]'],
    主搜索: ['.erp-business-operation-panel__search, .erp-mobile-list-search-trigger'],
    次级条件: ['.erp-business-filter-popover .erp-filter-popover-panel__fields .erp-filter-chip', '.erp-business-filter-popover .erp-filter-popover-panel__fields .ant-select-selector'],
    面板清空: ['.erp-business-filter-popover [aria-label="清空筛选"]'],
  },
}
const toolbarPart = {
  内容切换: 'content',
  内容范围: 'content',
  展示方式: 'view',
  快捷条件: 'quick',
  关键词查询: 'query',
  表格工具: 'tools',
  主动作: 'primary',
  记录动作: 'record',
}

function expectedParts(control, table, name) {
  if (table === '工具栏职责标注') return [`[data-toolbar-part="${toolbarPart[name]}"]`]
  return CONTROL_USAGE_LOCATIONS[control]?.[name]?.anchors ?? overlayExpectations[control]?.[name]
}

async function assertFilterButtonPaint(page, assert) {
  const demo = page.getByRole('region', { name: '交互样例', exact: true })
  const usage = page.getByRole('region', { name: '用法要求', exact: true })
  const panel = page.getByRole('dialog', { name: '样例筛选条件', exact: true })
  const fields = panel.locator('.erp-filter-popover-panel__fields')
  const buttons = fields.getByRole('button')
  const paint = () => buttons.evaluateAll((elements) => elements.map((element) => {
    const style = getComputedStyle(element)
    const parent = element.closest('.erp-filter-popover-panel__fields').getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    return {
      background: style.backgroundColor,
      shadow: style.boxShadow,
      color: style.color,
      pressed: element.getAttribute('aria-pressed'),
      disabled: element.disabled,
      bounds: [bounds.x - parent.x, bounds.y - parent.y, bounds.width, bounds.height].map(Math.round),
    }
  }))
  const readSettledPaint = async () => {
    await buttons.first().waitFor()
    await waitForFiniteAnimations(page, { selector: '.erp-anchored-control-popover' })
    await expect.poll(() => panel.evaluate(async (node) => {
      const popup = node.closest('.erp-anchored-control-popover')
      const read = () => {
        if (!popup?.getClientRects().length) return null
        const style = getComputedStyle(popup)
        const transform = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform)
        // Zoom preparation can set the initial scale before getAnimations() sees motion.
        if (transform.a !== 1 || transform.d !== 1 || Number(style.opacity) !== 1) return null
        const box = popup.getBoundingClientRect()
        return [box.x, box.y, box.width, box.height]
      }
      const before = read()
      if (!before) return false
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const after = read()
      return Boolean(after && after.every((value, index) => Math.abs(value - before[index]) < 0.5))
    })).toBe(true)
    return paint()
  }
  const close = () => panel.getByRole('button', { name: '收起', exact: true }).click()
  await demo.getByRole('button', { name: '筛选', exact: true }).click()
  await page.mouse.move(0, 0)
  const neutral = await readSettledPaint()
  await close()
  await panel.waitFor({ state: 'hidden' })
  await usage.getByRole('rowheader', { name: '筛选条件', exact: true }).click()
  await page.mouse.move(0, 0)
  assert.deepEqual(await readSettledPaint(), neutral, '标注条件区域时保持按钮原有外观和相对位置')
  const outline = await fields.evaluate((element) => getComputedStyle(element).outlineOffset)
  assert(parseFloat(outline) > 0, '条件区域的标注应留在边界外侧')
  await panel.getByRole('button', { name: '启用', exact: true }).click()
  await waitForFiniteAnimations(page, { selector: '.ant-popover' })
  assert.notEqual((await paint())[0].background, neutral[0].background, '标注中仍可区分选中按钮')
}

export async function assertSampleUsageCatalog(page, assert, entries) {
  const { origin } = new URL(page.url())
  const receipts = []
  const selectedTheme = page.getByRole('radiogroup', { name: '组件样例主题' })
  for (const theme of ['浅色', '深色']) {
    const mode = theme === '深色' ? 'dark' : 'light'
    for (const { control, href, variant, names } of entries) {
      const url = new URL(href, origin).href
      const enter = async () => {
        await page.goto(url)
        await selectedTheme.getByText(theme, { exact: true }).click()
        await page.locator(`.erp-control-library-stage[data-erp-theme="${mode}"]`).waitFor()
        if (control === 'business-toolbar') await page.getByRole('region', { name: '工具栏职责标注', exact: true }).waitFor()
      }
      await enter()
      if (control === 'filter-popover') {
        await assertFilterButtonPaint(page, assert)
        await enter()
      }
      // 使用规则内的分类表属于说明，只有外层表格的行能定位样例。
      const listed = await page.locator(tables).locator('.erp-control-usage-table > tbody > tr').evaluateAll((rows) => rows.map((row) => ({
        table: row.closest('section').getAttribute('aria-label'),
        name: row.querySelector('th')?.textContent.trim(),
        locationKey: row.dataset.usageLocation,
        target: row.dataset.usageTarget,
      })))
      const checks = names ? listed.filter(({ name }) => names.includes(name)) : listed
      if (names) assert.deepEqual(checks.map(({ name }) => name).sort(), [...names].sort())
      const usage = page.getByRole('region', { name: '用法要求', exact: true })
      await usage.getByRole('columnheader', { name: '检查项', exact: true }).waitFor()
      for (const { table, name, locationKey, target } of checks) {
        const label = `${theme} · ${control} · ${name}`
        assert(name, label)
        const section = page.getByRole('region', { name: table, exact: true })
        const rule = usageRow(section, name)
        // 外层行的几何中心可能落在嵌套说明表内，点击直属行标题触发整行查阅。
        const heading = rule.locator(':scope > th')
        if (await rule.getAttribute('aria-current') === 'true') await heading.click()
        await heading.click()
        const outline = []
        let destination
        if (name === '带草稿的编辑') {
          await page.waitForURL((current) => current.searchParams.get('control') === 'business-form-modal')
          await usage.getByRole('rowheader', { name: '标题', exact: true }).waitFor()
          destination = { control: 'business-form-modal' }
          await enter()
        } else {
          const selectors = expectedParts(locationKey || control, table, locationKey ? target : name)
          if (control === 'business-form' && name === '失败与离开') {
            const editor = page.locator('.erp-control-business-editor:visible')
            await editor.getByRole('radio', { name: '首次失败后重试', exact: true }).locator('..').click()
            const subject = editor.getByLabel('草稿名称', { exact: true })
            await expect(subject).toBeEditable()
            assert(await subject.evaluate((node) => node.labels?.length === 1 &&
              document.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1), '每个变体的标签只指向本表单')
            await subject.fill('核对保存与离开')
            await editor.getByRole('button', { name: '保存', exact: true }).click()
            await editor.getByRole('alert').filter({ hasText: '演示保存失败' }).waitFor()
          }
          assert(selectors?.length, `${label} 缺少定位声明`)
          await page.waitForFunction(({ marker, selectors }) => {
            const visible = [...document.querySelectorAll(marker)].filter((element) => (
              element.getBoundingClientRect().width > 1 && element.getBoundingClientRect().height > 1 &&
              getComputedStyle(element).clipPath !== 'inset(50%)' && getComputedStyle(element).visibility !== 'hidden'
            ))
            return selectors.every((selector) => visible.some((element) => {
              if (!element.matches(selector)) return false
              const style = getComputedStyle(element)
              return element.matches(':focus-visible') || (style.outlineStyle === 'dashed' && style.outlineWidth === '2px')
            }))
          }, { marker, selectors }, { timeout: 4000 }).catch((error) => {
            throw new Error(`${label} 未定位到 ${selectors.join(' / ')}`, { cause: error })
          })
          const selectedRow = page.getByRole('region', { name: table, exact: true, includeHidden: true }).locator(selected)
          assert.equal(await selectedRow.count(), 1, label)
          assert.equal(await selectedRow.locator(':scope > th').innerText(), name, label)
          await waitForFiniteAnimations(page, { selector: '.ant-modal-wrap,.app-panel,.ant-popover,.ant-select-dropdown' })
          await waitForSampleOutlineGeometry(page, marker)
          const appliedVariant = new URL(page.url()).searchParams.get('example')
          if (appliedVariant && appliedVariant !== variant) destination = { control, variant: appliedVariant }
          const layouts = await page.locator(marker).filter({ visible: true }).evaluateAll((nodes, selectors) => nodes.map((node) => {
            const style = getComputedStyle(node)
            const filledShadow = style.boxShadow.split(/,(?![^()]*\))/u)
              .some((shadow) => shadow.includes('inset') && /(?:^|\s)\d{4,}(?:\.\d+)?px(?:\s|$)/u.test(shadow))
            return {
              target: node.getAttribute('class') ?? node.tagName,
              outline: style.outline,
              expected: selectors.some((selector) => node.matches(selector)),
              border: style.outlineStyle === 'dashed' && style.outlineWidth === '2px',
              focused: node.matches(':focus-visible'),
              overwrittenShadow: filledShadow,
            }
          }), selectors)
          assert(layouts.every((layout) => layout.border || layout.focused),
            `${label} 的目标应使用虚线框或保留当前键盘焦点：${JSON.stringify(layouts.filter((layout) => !layout.border && !layout.focused))}`)
          assert(layouts.every((layout) => !layout.overwrittenShadow), `${label} 不能使用内阴影覆盖控件外观`)
          if (CONTROL_USAGE_LOCATIONS[control] || control === 'filters') {
            assert(layouts.every((layout) => layout.expected), `${label} 保留了无关标注`)
          }
          const highlighted = await page.locator(marker).filter({ visible: true }).elementHandles()
          for (const target of highlighted) {
            const measurement = await measureSampleOutline(page, target)
            outline.push({ ...measurement, missing: missingOutlineEdges(measurement) })
            await target.dispose()
          }
          if (control === 'business-form' && name === '失败与离开') {
            const editor = page.locator('.erp-control-business-editor:visible')
            await editor.getByRole('button', { name: '保存', exact: true }).click()
            await editor.getByText(/上次保存成功.*核对保存与离开/).waitFor()
            await editor.getByLabel('草稿名称', { exact: true }).fill('未保存的内容')
            await page.getByRole('navigation', { name: '组件设计目录' }).getByRole('button', { name: '组件使用指南', exact: true }).click()
            const discard = page.getByRole('dialog', { name: /放弃未保存的修改/u })
            await discard.getByRole('button', { name: '放弃修改', exact: true }).click()
            await page.getByRole('heading', { name: '组件使用指南', exact: true }).waitFor()
            assert.equal(await editor.count(), 0)
            await discard.waitFor({ state: 'hidden' })
            await enter()
          }
          if (await page.locator('[role="dialog"]:visible,[role="alertdialog"]:visible').count() ||
            await page.locator('.ant-popover:visible').filter({ has: page.locator(marker) }).count()) await enter()
        }
        receipts.push({
          theme, control, ...(variant ? { variant } : {}), ...(destination ? { destination } : {}), table, name, outline,
        })
      }
    }
  }
  return receipts
}

export function assertSampleUsagePaint(assert, receipts) {
  const missing = receipts.flatMap(({ theme, control, variant, table, name, outline }) => outline
    .filter((sample) => sample.missing.length)
    .map(({ target, missing: sides }) => ({ theme, control, variant, table, name, target, sides })))
  assert.equal(missing.length, 0, `存在 ${missing.length} 个目标的边线缺失：${JSON.stringify(missing.slice(0, 12))}`)
}

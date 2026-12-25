import assert from 'node:assert/strict'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { checkTableDensity } from './tableDensity.mjs'

// 复用巡检正在显示的页面，避免为密度再跑一遍菜单或加入常驻场景。
export async function checkDensitySample(page, route, evidence) {
  const start = performance.now()
  if (route === '/erp/system/permissions') {
    evidence.erp = await checkTableDensity(page, '.erp-permission-matrix__row', 'ERP 权限矩阵', { verifyTokens: true })
  } else if (route === '/__dev/product-core') {
    evidence.workbench = await checkTableDensity(page, '.erp-dev-product-changes-results tbody tr[data-row-key]', '控制台需求变更', { verifyTokens: true })
  } else if (route === '/__dev/permission-relationships') {
    await page.locator('.erp-dev-permission-matrix__scroll button').first().click()
    evidence.drawer = await checkOverlay(page, 'drawer')
  } else if (route === '/__dev/infrastructure') {
    await page.getByRole('button', { name: '查看详情', exact: true }).click()
    evidence.modal = await checkOverlay(page, 'modal')
  } else if (route === '/__dev/ui-design') {
    const divider = page.getByRole('slider', { name: '调整组件目录宽度', exact: true })
    await divider.waitFor()
    await waitForFiniteAnimations(page)
    evidence.split = await divider.evaluate((handle) => {
      const side = handle.previousElementSibling
      const rect = side.getBoundingClientRect()
      const main = handle.nextElementSibling.getBoundingClientRect()
      const style = getComputedStyle(side)
      return {
        inset: parseFloat(style.paddingLeft),
        expected: parseFloat(style.getPropertyValue('--dev-workbench-panel-padding-inline')),
        width: rect.width,
        gap: main.left - rect.right,
        grip: handle.getBoundingClientRect().width,
        offset: Math.abs(rect.top - main.top),
      }
    })
    const { inset, expected, gap, grip, offset } = evidence.split
    assert(inset === expected && grip > 0 && Math.abs(gap - grip) <= 1 && offset <= 1, JSON.stringify(evidence.split))
  } else return
  evidence.durationMs += Math.round(performance.now() - start)
}

async function checkOverlay(page, kind) {
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await waitForFiniteAnimations(page)
  const result = await dialog.evaluate((root, kind) => {
    const prefix = kind === 'drawer' ? 'app-panel' : 'ant-modal'
    const element = (part) => root.querySelector(`.${prefix}-${part}`)
    const padding = (node) => {
      const style = getComputedStyle(node)
      return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat)
    }
    const header = element('header')
    const body = element('body')
    const rect = (element('content') || root).getBoundingClientRect()
    const style = getComputedStyle(document.documentElement)
    const block = parseFloat(style.getPropertyValue('--erp-panel-padding-block'))
    const inline = parseFloat(style.getPropertyValue('--erp-panel-padding-inline'))
    const footer = element('footer')
    return {
      width: rect.width,
      header: padding(header),
      body: padding(body),
      footer: footer && padding(footer),
      panel: [block, inline, block, inline],
      overflow: Math.max(-rect.left, rect.right - innerWidth, -rect.top, rect.bottom - innerHeight, body.scrollWidth - body.clientWidth),
      overlap: Math.max(header.getBoundingClientRect().bottom - body.getBoundingClientRect().top,
        footer ? body.getBoundingClientRect().bottom - footer.getBoundingClientRect().top : 0),
    }
  }, kind)
  assert(result.overflow <= 1 && result.overlap <= 1, JSON.stringify(result))
  if (kind === 'modal') {
    assert.deepEqual(result.header, result.panel)
    assert.deepEqual(result.footer, result.panel)
    assert.deepEqual(result.body, [0, 0, 0, 0], '详情正文由内层布局控制留白')
  } else {
    // 停靠详情使用共享 AppPanel 的标题栏和正文留白。
    assert.deepEqual(result.header, [10, 16, 10, 16])
    assert.deepEqual(result.body, [16, 16, 16, 16])
  }
  if (kind === 'drawer') await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  else await dialog.locator('.ant-modal-footer').getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  return result
}

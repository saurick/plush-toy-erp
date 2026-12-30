import assert from 'node:assert/strict'

// 只量有明确分组的独立按钮。连体控件、输入框、分段选择等会中断相邻关系。
export async function readButtonGroupSpacing(scope) {
  const selector = [
    '.erp-business-operation-panel__actions', '.erp-business-operation-panel__primary',
    '.erp-business-selection-action-bar__group-actions',
    '.erp-workbench-toolbar__actions', '.erp-workbench-toolbar__tools',
    '.erp-workbench-section__actions', '.erp-workbench-section__tools',
  ].join(',')
  const measurements = await scope.locator(selector).evaluateAll((groups) => groups.flatMap((group) => {
    if (!group.closest('.erp-business-operation-panel, .erp-business-selection-action-bar, [data-workbench-area="operations"], [data-demo-workbench-area="operations"]')) return []
    const result = []
    const compact = Boolean(group.closest('.erp-business-operation-panel--compact, [data-compact-canvas]'))
    let previous
    function visit(item) {
      const box = item.getBoundingClientRect()
      const style = getComputedStyle(item)
      if (style.display !== 'contents' && (!box.width || !box.height || style.visibility === 'hidden')) return
      if (item.matches('.ant-space, .ant-space-item, [data-selection-action-index], .erp-business-action-tooltip-anchor, [data-toolbar-part]')) {
        for (const child of item.children) visit(child)
        return
      }
      if (!item.matches('button, a.ant-btn')) {
        previous = null
        return
      }
      if (previous && previous.bottom > box.top && box.bottom > previous.top) {
        result.push({ gap: box.left - previous.right, compact })
      }
      previous = box
    }
    for (const child of group.children) visit(child)
    return result
  }))
  const errors = measurements.flatMap(({ gap, compact }, i) => gap < (compact ? 5.5 : 7.5) || gap > 8.5
    ? [`同组按钮 #${i + 1} 外缘间距 ${gap}px，应为 ${compact ? '6–8' : '8'}px`] : [])
  return { gaps: measurements.map(({ gap }) => gap), errors }
}

async function measureButtons(locator) {
  return locator.evaluateAll((buttons) =>
    buttons
      .filter((button) => {
        const rect = button.getBoundingClientRect()
        const style = window.getComputedStyle(button)
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== 'hidden' &&
          !button.classList.contains('ant-btn-icon-only')
        )
      })
      .map((button) => {
        const rect = button.getBoundingClientRect()
        const style = window.getComputedStyle(button)
        const content = Array.from(button.children)
          .filter((child) => child.getBoundingClientRect().width > 0)
          .map((child) => {
            const box = child.getBoundingClientRect()
            const childStyle = window.getComputedStyle(child)
            return {
              left: box.left - Number.parseFloat(childStyle.marginLeft),
              right: box.right + Number.parseFloat(childStyle.marginRight),
              top: box.top,
              bottom: box.bottom,
              // 加载图标旋转会扩大 scrollWidth，文案裁切只测文字容器。
              overflow: child.matches('.ant-btn-icon')
                ? 0
                : Math.max(0, child.scrollWidth - child.clientWidth),
            }
          })
        const left = Math.min(...content.map((child) => child.left))
        const right = Math.max(...content.map((child) => child.right))
        return {
          text: String(button.textContent || '').trim(),
          large: button.classList.contains('ant-btn-lg'),
          filterTrigger: button.matches('.erp-anchored-control-trigger') &&
            Boolean(button.closest('[data-relation-filters], .erp-business-filter-trigger-group')),
          width: rect.width,
          height: rect.height,
          top: rect.top,
          paddingLeft: Number.parseFloat(style.paddingLeft),
          paddingRight: Number.parseFloat(style.paddingRight),
          insetLeft:
            left - rect.left - Number.parseFloat(style.borderLeftWidth),
          insetRight:
            rect.right - right - Number.parseFloat(style.borderRightWidth),
          blockSpace: Math.min(
            Math.min(...content.map((child) => child.top)) -
              rect.top -
              Number.parseFloat(style.borderTopWidth) -
              Number.parseFloat(style.paddingTop),
            rect.bottom -
              Math.max(...content.map((child) => child.bottom)) -
              Number.parseFloat(style.borderBottomWidth) -
              Number.parseFloat(style.paddingBottom)
          ),
          contentOverflow: Math.max(
            0,
            ...content.map((child) => child.overflow)
          ),
        }
      })
  )
}

function spacingError(metric, contentSized = true) {
  const padding = metric.large ? 16 : 12
  if (metric.paddingLeft !== padding || metric.paddingRight !== padding) return `左右内边距应为 ${padding}px`
  if (!(metric.insetLeft >= padding - 1 && metric.insetRight >= padding - 1 &&
      metric.blockSpace >= -1 && metric.contentOverflow <= 1)) {
    return '图标和文案不得挤占留白或裁切'
  }
  if (contentSized && (metric.insetLeft > padding + 1 || metric.insetRight > padding + 1)) {
    return '操作按钮应按内容定宽，不能用固定宽度填充留白'
  }
  return null
}

export async function assertButtonSpacing(scope, scenarioName, { contentSized = true } = {}) {
  const metrics = await measureButtons(scope.locator('.ant-btn'))
  assert(metrics.length > 0, `${scenarioName} 应实际检查可见文字按钮`)
  for (const metric of metrics) {
    const error = spacingError(metric, contentSized)
    if (error) assert.fail(`${scenarioName} ${JSON.stringify(metric)} ${error}`)
  }
  return metrics
}

// 分区巡检只记录几何数据。整行按钮、行内链接和日期输入触发框有各自的宽度合同。
export async function readButtonSpacing(root, route) {
  const metrics = await measureButtons(root.locator(
    '.ant-btn:not(.ant-btn-block,.ant-btn-link,.ant-btn-text,.ant-btn-circle,.erp-filter-date-trigger)'
  ))
  const { errors } = await readButtonGroupSpacing(root)
  const buttons = []
  let measuredFilter = false
  for (const { text, ...metric } of metrics) {
    if (!text) continue
    measuredFilter ||= metric.filterTrigger
    buttons.push([metric.insetLeft, metric.insetRight])
    const error = spacingError(metric)
    if (error) errors.push(`文字按钮 #${buttons.length} ${error} ${JSON.stringify(metric)}`)
  }
  if (route?.split('?')[0] === '/__dev/business-rules') {
    if (measuredFilter) errors.push('规则与事实不应显示跨对象筛选')
    if (metrics.some(({ text }) => text === '导出')) errors.push('规则与事实不应显示视图导出')
    if (metrics.some(({ text }) => text === '搜索定义')) errors.push('规则与事实不应显示独立搜索定义按钮')
  }
  if (!measuredFilter && route === '/erp/purchase/accessories') {
    errors.push('未测到操作区的筛选按钮')
  }
  return { buttons, errors }
}

export async function verifyButtonSpacingGuards(page) {
  const fixture = await page.context().newPage()
  try {
    await fixture.setContent(`<style>
      .ant-btn { display:inline-flex; justify-content:center; padding:4px 12px; border:1px solid; gap:8px; font-size:12px }
      .ant-btn-lg { padding-inline:16px }
      .ant-btn-block { width:100% }
      </style><main>
      <button class="ant-btn"><span style="width:14px"></span><span style="width:28px">筛选</span></button>
      <button class="ant-btn ant-btn-lg"><span>确认</span></button>
      <button class="ant-btn ant-btn-block"><span>整行</span></button>
      <button class="ant-btn ant-btn-icon-only"><span>+</span></button>
      </main>`)
    const root = fixture.locator('main')
    const trigger = root.locator('button').first()
    const measure = async (style) => {
      await trigger.evaluate((button, css) => { button.style.cssText = css }, style)
      return readButtonSpacing(root)
    }
    const valid = await measure('')
    assert.deepEqual(valid, { buttons: [[12, 12], [16, 16]], errors: [] })
    const wide = await measure('min-width:100px')
    assert.deepEqual(wide.buttons[0], [24, 24])
    assert.match(wide.errors[0], /按内容定宽/u)
    const tight = await measure('padding-inline:8px')
    assert.match(tight.errors[0], /左右内边距/u)
    assert.deepEqual(await measure(''), valid)
    await fixture.setContent(`<main class="erp-business-operation-panel">
      <div class="erp-business-operation-panel__actions" style="display:flex;gap:8px;width:260px;flex-wrap:wrap">
        <button>导入</button><button hidden>编辑</button><button disabled>导出</button>
        <div class="ant-space-compact"><button>左</button><button>右</button></div>
      </div>
    </main>`)
    const group = root.locator('div').first()
    const measureGroup = async (gap, width, margin) => {
      await group.evaluate((node, style) => {
        node.style.gap = style.gap
        node.style.width = style.width
        node.querySelector('button:disabled').style.marginLeft = style.margin
      }, { gap, width, margin })
      return readButtonGroupSpacing(root)
    }
    const normal = await readButtonGroupSpacing(root)
    assert.deepEqual(normal, { gaps: [8], errors: [] })
    const optional = group.locator('button[hidden]')
    await optional.evaluate((button) => { button.hidden = false })
    assert.deepEqual(await readButtonGroupSpacing(root), { gaps: [8, 8], errors: [] })
    await group.locator('button').nth(1).evaluate((button) => button.remove())
    assert.deepEqual(await readButtonGroupSpacing(root), normal)
    const stretched = await measureGroup('8px', '260px', 'auto')
    assert.equal(stretched.errors.length, 1)
    const close = await measureGroup('4px', '260px', '0')
    assert.equal(close.errors.length, 1)
    assert.deepEqual(await measureGroup('6px', '60px', '0'), { gaps: [], errors: [] })
    assert.equal((await measureGroup('6px', '260px', '0')).errors.length, 1)
    await fixture.locator('main').evaluate((node) => node.classList.add('erp-business-operation-panel--compact'))
    assert.deepEqual(await measureGroup('6px', '260px', '0'), { gaps: [6], errors: [] })
    return { normal: valid.buttons, stretched: wide.buttons[0], tight: tight.buttons[0], groups: { normal, stretched, close } }
  } finally {
    await fixture.close()
  }
}

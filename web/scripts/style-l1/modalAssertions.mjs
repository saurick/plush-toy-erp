import assert from 'node:assert/strict'
import { assertBusinessFormPage } from './businessFormPageAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import {
  assertNoUnconfiguredFocusStyle,
  isAcceptedFocusBorder,
} from './colorAssertions.mjs'

export async function assertBusinessModalViewport(
  page,
  modal,
  { label, minWidthRatio = 0, maxWidth = Infinity, scrollable = false }
) {
  await modal.waitFor({ state: 'visible' })
  await modal.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      })
  )
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.ant-modal:has(.ant-modal-body)')]
      .filter(
        (node) =>
          getComputedStyle(node.closest('.ant-modal-wrap')).display !== 'none'
      )
      .every((node) =>
        [node, node.querySelector('.ant-modal-content')].every((element) => {
          const style = getComputedStyle(element)
          return (
            style.opacity === '1' &&
            style.transform === 'none' &&
            element
              .getAnimations()
              .every((animation) => animation.playState !== 'running')
          )
        })
      )
  )
  const metrics = await modal.evaluate((node) => {
    const box = (element) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }
    }
    const body = node.querySelector('.ant-modal-body')
    const scroller = [...body.querySelectorAll('[data-business-form-body]')]
      .find((element) => element.getClientRects().length) || body
    return {
      viewport: { width: innerWidth, height: innerHeight },
      dialog: box(node),
      body: {
        ...box(body),
        clientWidth: body.clientWidth,
        scrollWidth: body.scrollWidth,
        clientHeight: body.clientHeight,
        scrollHeight: body.scrollHeight,
      },
      verticalOverflow: scroller.scrollHeight - scroller.clientHeight,
      header: box(node.querySelector('.ant-modal-header')),
      footer: box(node.querySelector('.ant-modal-footer')),
    }
  })
  const { viewport, dialog, body, header, footer } = metrics
  assert.ok(
    dialog.left >= -1 && dialog.right <= viewport.width + 1,
    `${label}: dialog fits horizontally`
  )
  assert.ok(
    dialog.top >= -1 && dialog.bottom <= viewport.height + 1,
    `${label}: dialog fits vertically ${JSON.stringify(metrics)}`
  )
  assert.ok(
    dialog.width >= viewport.width * minWidthRatio &&
      dialog.width <= maxWidth + 1,
    `${label}: task-appropriate width ${dialog.width}`
  )
  assert.ok(
    body.scrollWidth <= body.clientWidth + 1,
    `${label}: horizontal scroll stays inside the table ${JSON.stringify(body)}`
  )
  if (header) {
    assert.ok(
      header.top >= 0 && header.bottom <= body.top + 1,
      `${label}: header remains visible`
    )
  }
  if (footer) {
    assert.ok(
      footer.top >= body.bottom - 1 && footer.bottom <= viewport.height,
      `${label}: footer remains visible`
    )
  }
  if (scrollable) {
    assert.ok(
      metrics.verticalOverflow > 10,
      `${label}: long content scrolls inside the body`
    )
  }
  console.log(`[modal-layout] ${label}: ${JSON.stringify(metrics)}`)
  return metrics
}

const assertAntdModalCentered = (...args) =>
  assertAntdModalCenteredImpl(...args)

async function assertAppAlertDialogLayout(
  page,
  { scenarioName, expectedMessage = '请先登录', exerciseEscape = false }
) {
  const surface = page.locator('.app-alert-dialog').last()
  const semanticDialog = page.getByRole('alertdialog').last()
  await surface.waitFor({ state: 'visible', timeout: 10_000 })
  await semanticDialog.waitFor({ state: 'visible', timeout: 10_000 })
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    const confirm = dialog?.querySelector('[data-app-alert-confirm]')
    return Boolean(confirm && document.activeElement === confirm)
  })

  const metrics = await page.evaluate(() => {
    const parseRgb = (value) => {
      const match = String(value || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i)
      if (!match) return null
      return match.slice(1, 4).map(Number)
    }
    const channel = (value) => {
      const normalized = value / 255
      return normalized <= 0.03928
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4
    }
    const luminance = (rgb) =>
      rgb
        ? 0.2126 * channel(rgb[0]) +
          0.7152 * channel(rgb[1]) +
          0.0722 * channel(rgb[2])
        : 0
    const contrastRatio = (foreground, background) => {
      const lighter = Math.max(luminance(foreground), luminance(background))
      const darker = Math.min(luminance(foreground), luminance(background))
      return (lighter + 0.05) / (darker + 0.05)
    }
    const rectOf = (element) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }
    }
    const visibleElement = (selector) =>
      Array.from(document.querySelectorAll(selector)).find((element) => {
        const rect = element.getBoundingClientRect()
        const style = window.getComputedStyle(element)
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden'
        )
      }) || null

    const dialog = visibleElement('.app-alert-dialog')
    const semanticDialog = dialog?.closest('[role="alertdialog"]') || null
    const modalRoot = semanticDialog?.closest('.ant-modal-root') || null
    const overlay = modalRoot?.querySelector('.ant-modal-wrap') || null
    const mask = modalRoot?.querySelector('.ant-modal-mask') || null
    const title = dialog?.querySelector('[data-app-alert-title]') || null
    const message = dialog?.querySelector('[data-app-alert-message]') || null
    const confirm = dialog?.querySelector('[data-app-alert-confirm]') || null
    const dialogStyle = dialog ? window.getComputedStyle(dialog) : null
    const titleStyle = title ? window.getComputedStyle(title) : null
    const messageStyle = message ? window.getComputedStyle(message) : null
    const confirmStyle = confirm ? window.getComputedStyle(confirm) : null
    const backgroundColor = parseRgb(dialogStyle?.backgroundColor)
    const outsideHitTarget = document.elementFromPoint(8, 8)
    const appRoot = document.getElementById('root')

    return {
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      overlay: {
        position: overlay ? window.getComputedStyle(overlay).position : '',
        width: overlay?.getBoundingClientRect().width || 0,
        height: overlay?.getBoundingClientRect().height || 0,
        pointerEvents: overlay
          ? window.getComputedStyle(overlay).pointerEvents
          : '',
        hasMask: Boolean(mask),
        outsideHitIsIsolated: Boolean(
          outsideHitTarget && modalRoot?.contains(outsideHitTarget)
        ),
      },
      background: {
        inert: appRoot?.hasAttribute('inert') === true,
        ariaHidden: appRoot?.getAttribute('aria-hidden') || '',
      },
      semantics: {
        role: semanticDialog?.getAttribute('role') || '',
        ariaModal: semanticDialog?.getAttribute('aria-modal') || '',
        labelledBy: semanticDialog?.getAttribute('aria-labelledby') || '',
        describedBy: semanticDialog?.getAttribute('aria-describedby') || '',
        titleId: title?.id || '',
        messageId: message?.id || '',
        activeIsConfirm: document.activeElement === confirm,
        nestedDialogCount: semanticDialog
          ? semanticDialog.querySelectorAll(
              '[role="dialog"], [role="alertdialog"]'
            ).length
          : 0,
      },
      dialog: rectOf(dialog),
      title: {
        rect: rectOf(title),
        text: title?.textContent?.trim() || '',
        fontSize: Number.parseFloat(titleStyle?.fontSize || '0'),
        contrast: contrastRatio(parseRgb(titleStyle?.color), backgroundColor),
        scrollWidth: title?.scrollWidth || 0,
        clientWidth: title?.clientWidth || 0,
      },
      message: {
        rect: rectOf(message),
        text: message?.textContent?.trim() || '',
        fontSize: Number.parseFloat(messageStyle?.fontSize || '0'),
        contrast: contrastRatio(parseRgb(messageStyle?.color), backgroundColor),
        scrollWidth: message?.scrollWidth || 0,
        clientWidth: message?.clientWidth || 0,
      },
      confirm: {
        rect: rectOf(confirm),
        text: confirm?.textContent?.trim() || '',
        fontSize: Number.parseFloat(confirmStyle?.fontSize || '0'),
        backgroundColor: confirmStyle?.backgroundColor || '',
        contrast: contrastRatio(
          parseRgb(confirmStyle?.color),
          parseRgb(confirmStyle?.backgroundColor)
        ),
        scrollWidth: confirm?.scrollWidth || 0,
        clientWidth: confirm?.clientWidth || 0,
      },
    }
  })

  assert(
    metrics.dialog,
    `${scenarioName} 缺少通用提示弹窗: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    metrics.semantics,
    {
      role: 'alertdialog',
      ariaModal: 'true',
      labelledBy: metrics.semantics.titleId,
      describedBy: metrics.semantics.messageId,
      titleId: metrics.semantics.titleId,
      messageId: metrics.semantics.messageId,
      activeIsConfirm: true,
      nestedDialogCount: 0,
    },
    `${scenarioName} 通用提示弹窗缺少 alertdialog 语义或初始焦点: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.semantics.titleId && metrics.semantics.messageId,
    `${scenarioName} 通用提示弹窗标题和说明必须有可关联 id: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.title.rect && metrics.message.rect && metrics.confirm.rect,
    `${scenarioName} 通用提示弹窗内部元素缺失: ${JSON.stringify(metrics)}`
  )
  assert.equal(metrics.title.text, '登录状态已失效')
  assert.equal(metrics.message.text, expectedMessage)
  assert.equal(metrics.confirm.text, '重新登录')
  assert.equal(
    metrics.overlay.position,
    'fixed',
    `${scenarioName} 遮罩层不再固定覆盖视口: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.overlay.width >= metrics.viewport.width &&
      metrics.overlay.height >= metrics.viewport.height,
    `${scenarioName} 遮罩层未覆盖移动视口: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.overlay.hasMask &&
      metrics.overlay.pointerEvents !== 'none' &&
      metrics.overlay.outsideHitIsIsolated,
    `${scenarioName} 弹窗背景仍可能接收点击: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    metrics.background,
    { inert: true, ariaHidden: 'true' },
    `${scenarioName} 弹窗背景缺少 inert/aria-hidden 隔离: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.dialog.width >= 320 &&
      metrics.dialog.width <= metrics.viewport.width - 24,
    `${scenarioName} 移动端弹窗宽度异常: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.dialog.height <= metrics.viewport.height - 48,
    `${scenarioName} 移动端弹窗高度溢出: ${JSON.stringify(metrics)}`
  )
  assert(
    Math.abs(
      metrics.dialog.left +
        metrics.dialog.width / 2 -
        metrics.viewport.width / 2
    ) <= 2 &&
      Math.abs(
        metrics.dialog.top +
          metrics.dialog.height / 2 -
          metrics.viewport.height / 2
      ) <= 8,
    `${scenarioName} 通用提示弹窗未上下左右居中: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.title.fontSize >= 20 && metrics.message.fontSize >= 14,
    `${scenarioName} 弹窗字号过小: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.title.contrast >= 7 && metrics.message.contrast >= 4.5,
    `${scenarioName} 弹窗文字对比度不足: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.confirm.contrast >= 4.5,
    `${scenarioName} 弹窗按钮文字对比度不足: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.title.scrollWidth <= metrics.title.clientWidth + 1 &&
      metrics.message.scrollWidth <= metrics.message.clientWidth + 1 &&
      metrics.confirm.scrollWidth <= metrics.confirm.clientWidth + 1,
    `${scenarioName} 弹窗文字出现横向溢出: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.title.rect.bottom < metrics.message.rect.top &&
      metrics.message.rect.bottom < metrics.confirm.rect.top,
    `${scenarioName} 弹窗内部文字和按钮发生重叠: ${JSON.stringify(metrics)}`
  )

  for (const key of ['Tab', 'Shift+Tab', 'Tab']) {
    await page.keyboard.press(key)
    const focusIsContained = await semanticDialog.evaluate(
      (node) =>
        document.activeElement instanceof Element &&
        node.contains(document.activeElement)
    )
    assert(focusIsContained, `${scenarioName} ${key} 后焦点逃出提示弹窗`)
  }

  if (exerciseEscape) {
    await page.keyboard.press('Escape')
    await semanticDialog.waitFor({ state: 'hidden', timeout: 10_000 })
    await page.waitForFunction(
      () => {
        const appRoot = document.getElementById('root')
        return (
          appRoot &&
          !appRoot.hasAttribute('inert') &&
          !appRoot.hasAttribute('aria-hidden')
        )
      },
      undefined,
      { timeout: 10_000 }
    )
  }
}

async function assertAdminRoleModalLayout(page, { scenarioName, title }) {
  const modal = page
    .locator('.erp-business-form-page:not([hidden])')
    .filter({ hasText: title })
    .last()
  await modal.waitFor({ state: 'visible', timeout: 10_000 })
  await assertBusinessFormPage(page, modal)

  const metrics = await modal.evaluate((node) => {
    const body = node.querySelector('.erp-business-form-page__body')
    const formItems = [...node.querySelectorAll('.ant-form-item')]
    // 逐项检查员工表单，避免把窄屏分区导航也当成登录字段。
    const controls = formItems.map((item) => {
      const control = item.querySelector('.ant-input-affix-wrapper, .ant-select-selector, .ant-input')
      const label = item.querySelector('.ant-form-item-label label')?.textContent?.trim()
      if (!control) throw new Error(`员工表单缺少控件：${label}`)
      const rect = control.getBoundingClientRect()
      const style = window.getComputedStyle(control)
      return {
        text: label,
        width: rect.width,
        height: rect.height,
        borderRadius: style.borderRadius,
        borderColor: style.borderColor,
      }
    })
    const bodyRect = body?.getBoundingClientRect()

    return {
      sections: [...node.querySelectorAll('.erp-business-action-form [data-form-section]')]
        .map((section) => section.dataset.formSection),
      body: bodyRect
        ? {
            width: bodyRect.width,
            height: bodyRect.height,
            scrollWidth: body.scrollWidth,
            scrollHeight: body.scrollHeight,
            clientHeight: body.clientHeight,
          }
        : null,
      formItemCount: formItems.length,
      hasRoleSelect: formItems.some((item) =>
        item.querySelector('.ant-form-item-label label')?.textContent?.trim() === '岗位' &&
        Boolean(item.querySelector('.ant-select-multiple input[role="combobox"]'))
      ),
      controls,
    }
  })

  assert(
    metrics.body,
    `${scenarioName} 缺少员工表单正文: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.formItemCount === 5 && metrics.hasRoleSelect,
    `${scenarioName} 创建员工账号应保留姓名、手机号、账号、密码、岗位五项: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    metrics.sections,
    ['员工资料', '登录与岗位'],
    `${scenarioName} 创建页使用业务表单分区`
  )
  assert(
    metrics.body.scrollWidth <= metrics.body.width + 8,
    `${scenarioName} 创建员工账号页面出现横向滚动: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.controls.every(
      (control) => control.width >= 120 && control.height >= 30
    ),
    `${scenarioName} 创建员工账号页面控件尺寸异常: ${JSON.stringify(metrics)}`
  )
  const controlRadii = [
    ...new Set(metrics.controls.map((control) => control.borderRadius)),
  ]
  assert(
    controlRadii.length === 1 &&
      Number.parseFloat(controlRadii[0] || '0') === 8,
    `${scenarioName} 创建员工账号页面输入框圆角不一致: ${JSON.stringify(metrics)}`
  )
}

async function assertAntdModalCenteredImpl(page, modalLocator, scenarioName) {
  await modalLocator.waitFor({ state: 'visible', timeout: 10_000 })
  const modalHandle = await modalLocator.elementHandle()
  assert(modalHandle, `${scenarioName} 缺少可等待动画结束的 Ant Design 弹窗`)
  try {
    await page.waitForFunction(
      (modal) => {
        if (!(modal instanceof HTMLElement) || !modal.isConnected) return false
        const rect = modal.getBoundingClientRect()
        const style = window.getComputedStyle(modal)
        const className = String(modal.className || '')
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          !className.includes('ant-zoom-enter') &&
          !className.includes('ant-zoom-appear')
        )
      },
      modalHandle,
      { timeout: 10_000 }
    )
  } finally {
    await modalHandle.dispose()
  }

  const metrics = await modalLocator.evaluate((node) => {
    const modal =
      node instanceof HTMLElement && node.classList.contains('ant-modal')
        ? node
        : node.closest('.ant-modal')
    const wrap = modal?.closest('.ant-modal-wrap')
    const modalRect = modal?.getBoundingClientRect()
    const wrapRect = wrap?.getBoundingClientRect()

    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      wrap: wrapRect
        ? {
            left: wrapRect.left,
            top: wrapRect.top,
            bottom: wrapRect.bottom,
            width: wrapRect.width,
            height: wrapRect.height,
          }
        : null,
      wrapClassName: String(wrap?.className || ''),
      modalClassName: String(modal?.className || ''),
      modalTitle: String(
        modal?.querySelector('.ant-modal-title')?.textContent || ''
      ).trim(),
      modalStyle: modal?.getAttribute('style') || '',
      modal: modalRect
        ? {
            left: modalRect.left,
            right: modalRect.right,
            top: modalRect.top,
            bottom: modalRect.bottom,
            width: modalRect.width,
            height: modalRect.height,
            centerX: modalRect.left + modalRect.width / 2,
            centerY: modalRect.top + modalRect.height / 2,
          }
        : null,
    }
  })

  assert(
    metrics.modal && metrics.wrap,
    `${scenarioName} 缺少可验证的 Ant Design 弹窗: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.wrapClassName.includes('ant-modal-centered'),
    `${scenarioName} Ant Design 弹窗未启用 centered: ${JSON.stringify(metrics)}`
  )
  const horizontalCenterTolerance =
    metrics.modal.width >= metrics.wrap.width * 0.85 ? 20 : 3
  assert(
    Math.abs(metrics.modal.centerX - (metrics.wrap.left + metrics.wrap.width / 2)) <=
      horizontalCenterTolerance,
    `${scenarioName} 弹窗未水平居中: ${JSON.stringify(metrics)}`
  )
  assert(
    Math.abs(metrics.modal.centerY - (metrics.wrap.top + metrics.wrap.height / 2)) <= 8,
    `${scenarioName} 弹窗未垂直居中: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.modal.top >= metrics.wrap.top - 1 &&
      metrics.modal.bottom <= metrics.wrap.bottom + 1,
    `${scenarioName} 弹窗垂直居中后溢出可用区: ${JSON.stringify(metrics)}`
  )
}

async function assertVisibleModalInputFocusStyle(
  page,
  { scenarioName, modalText }
) {
  const activeModal = page
    .locator('.ant-modal:visible')
    .filter({ hasText: modalText })
    .last()
  await activeModal.waitFor({ state: 'visible', timeout: 10_000 })

  const focusTargets = [
    {
      label: '弹窗文本输入框',
      selector: 'input.ant-input:not([disabled])',
      action: 'focus',
    },
    {
      label: '弹窗多行输入框',
      selector: 'textarea.ant-input:not([disabled])',
      action: 'focus',
    },
    {
      label: '弹窗数字输入框',
      selector: '.ant-input-number-input:not([disabled])',
      action: 'focus',
    },
    {
      label: '弹窗下拉框',
      selector: '.ant-select-selector',
      action: 'click',
    },
  ]

  const checked = []
  for (const target of focusTargets) {
    const locator = activeModal.locator(target.selector).first()
    if ((await locator.count()) === 0) {
      continue
    }

    if (target.action === 'click') {
      await locator.click()
    } else {
      await locator.focus()
    }
    await waitForFiniteAnimations(page)
    const metrics = await locator.evaluate((node, label) => {
      const sourceStyle = window.getComputedStyle(node)
      const focusedControl =
        node.matches('.ant-select-selector') ||
        node.matches('.ant-input-affix-wrapper')
          ? node
          : node.closest('.ant-input-affix-wrapper') ||
            node.closest('.ant-input-number') ||
            node.closest('.ant-picker') ||
            node
      const style = window.getComputedStyle(focusedControl)
      return {
        label,
        tagName: focusedControl.tagName,
        className: String(focusedControl.className || ''),
        borderColor: style.borderColor,
        expectedFocusBorder: getComputedStyle(document.documentElement).getPropertyValue('--erp-primary').trim(),
        boxShadow: style.boxShadow,
        sourceBorderColor: sourceStyle.borderColor,
        sourceBoxShadow: sourceStyle.boxShadow,
      }
    }, target.label)
    checked.push(metrics)
    const selectSearchMetrics = await readActiveSelectSearchFocusMetric(
      page,
      target.label
    )
    if (selectSearchMetrics) {
      checked.push(selectSearchMetrics)
    }
    if (target.action === 'click') {
      await page.keyboard.press('Escape').catch(() => {})
    }
  }

  assert(
    checked.length > 0,
    `${scenarioName} 未找到可验证 focus 的弹窗输入控件`
  )
  checked.forEach((metrics) => {
    assert(
      isAcceptedFocusBorder(metrics),
      `${scenarioName} ${metrics.label} focus 边框未统一到当前主题色: ${JSON.stringify(metrics)}`
    )
    assertNoUnconfiguredFocusStyle(metrics, scenarioName)
  })
}

async function readActiveSelectSearchFocusMetric(page, label) {
  return page.evaluate((sourceLabel) => {
    const { activeElement } = document
    if (
      !activeElement?.classList?.contains('ant-select-selection-search-input')
    ) {
      return null
    }

    const style = window.getComputedStyle(activeElement)
    return {
      label: `${sourceLabel}内部搜索输入`,
      tagName: activeElement.tagName,
      className: String(activeElement.className || ''),
      borderColor: style.borderColor,
      boxShadow: style.boxShadow,
      allowTransparentBorder: true,
      skipBorderColor: true,
    }
  }, label)
}
export {
  assertAntdModalCentered,
  assertAppAlertDialogLayout,
  assertAdminRoleModalLayout,
  assertVisibleModalInputFocusStyle,
}

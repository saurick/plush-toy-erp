import { isBusinessActionColumn } from '../../src/erp/utils/businessMainTableColumns.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { assertDateFilterPanelFits, dateFilterButton, manualDateInputs, openDateFilter, waitForFilterPanelLayout } from './dateFilterActions.mjs'
import { openBusinessTableTool } from './businessTableTools.mjs'
import { assertAntdModalCentered } from './modalAssertions.mjs'
import {
  expectHeading,
  expectText,
  assertTextAbsent,
  assertButtonDisabled,
} from './pageAssertions.mjs'

export async function assertCompactBusinessFilter(trigger) {
  const geometry = await trigger.evaluate((button) => {
    const pixels = (value) => parseFloat(value) || 0
    const style = getComputedStyle(button)
    const buttonBox = button.getBoundingClientRect()
    const content = [...button.children].map((child) => child.getBoundingClientRect().width).filter(Boolean)
    const expectedWidth = content.reduce((total, width) => total + width, 0) +
      (content.length - 1) * pixels(style.columnGap) +
      pixels(style.paddingLeft) + pixels(style.paddingRight) +
      pixels(style.borderLeftWidth) + pixels(style.borderRightWidth)
    const group = button.closest('.erp-business-filter-trigger-group')
    const command = group.closest('.erp-business-operation-panel__command')
    const next = command.querySelector(':scope > .erp-business-operation-panel__toolbar, :scope > [data-table-scroll-toolbar]:not(:empty)')
    const commandStyle = getComputedStyle(command)
    const rightEdge = next ? next.getBoundingClientRect().left : command.getBoundingClientRect().right
    return {
      width: buttonBox.width,
      expectedWidth,
      groupWidth: group.getBoundingClientRect().width,
      rightGap: rightEdge - buttonBox.right,
      expectedGap: pixels(next ? commandStyle.columnGap : commandStyle.paddingRight),
    }
  })
  assert.ok(
    Math.abs(geometry.width - geometry.expectedWidth) <= 1 &&
    Math.abs(geometry.groupWidth - geometry.width) <= 1 &&
    Math.abs(geometry.rightGap - geometry.expectedGap) <= 1,
    `默认筛选应按内容定宽，右侧使用工具栏标准间距 ${JSON.stringify(geometry)}`
  )
}

export async function assertBusinessTableEmptyState(page, { scenarioName, emptyText, staleText }) {
  await page
    .waitForFunction(
      ({ expectedEmptyText }) => {
        const tableCard = document.querySelector(
          '.erp-business-module-table-card'
        )
        const placeholder = tableCard?.querySelector('.ant-table-placeholder')
        const dataRows = Array.from(
          tableCard?.querySelectorAll(
            '.ant-table-tbody > tr.ant-table-row'
          ) || []
        ).filter((row) => !row.classList.contains('ant-table-placeholder'))
        return (
          placeholder?.textContent?.includes(expectedEmptyText) &&
          dataRows.length === 0
        )
      },
      { expectedEmptyText: emptyText },
      { timeout: 10_000 }
    )
    .catch((error) => {
      throw new Error(
        `${scenarioName} 等待表格空态“${emptyText}”超时: ${error.message}`
      )
    })

  const metrics = await page.evaluate(
    ({ expectedEmptyText, previousText }) => {
      const actionBar = document.querySelector(
        '.erp-business-module-current-action:not([hidden])'
      )
      const tableCard = document.querySelector(
        '.erp-business-module-table-card'
      )
      const placeholder = tableCard?.querySelector('.ant-table-placeholder')
      const dataRows = Array.from(
        tableCard?.querySelectorAll('.ant-table-tbody > tr.ant-table-row') ||
          []
      ).filter((row) => !row.classList.contains('ant-table-placeholder'))
      const actionBarRect = actionBar?.getBoundingClientRect()
      const tableRect = tableCard?.getBoundingClientRect()
      return {
        actionText: actionBar?.textContent?.replace(/\s+/g, ' ').trim() || '',
        actionHasEmptyClass:
          actionBar?.classList.contains(
            'erp-business-selection-action-bar--empty'
          ) || false,
        actionHasActiveClass:
          actionBar?.classList.contains(
            'erp-business-selection-action-bar--active'
          ) || false,
        placeholderText:
          placeholder?.textContent?.replace(/\s+/g, ' ').trim() || '',
        dataRowCount: dataRows.length,
        staleTextInAction:
          actionBar?.textContent?.includes(previousText) || false,
        staleTextInTable:
          tableCard?.textContent?.includes(previousText) || false,
        documentOverflow:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
        actionBottom: actionBarRect?.bottom || 0,
        tableTop: tableRect?.top || 0,
        expectedEmptyText,
      }
    },
    { expectedEmptyText: emptyText, previousText: staleText }
  )

  assert(
    metrics.placeholderText.includes(emptyText),
    `${scenarioName} 表格空态文案异常: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.dataRowCount,
    0,
    `${scenarioName} 空结果时不应保留数据行: ${JSON.stringify(metrics)}`
  )
  assert(
    !metrics.actionText && !metrics.actionHasActiveClass,
    `${scenarioName} 空结果后应收起记录操作条: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.staleTextInAction,
    false,
    `${scenarioName} 空结果后当前操作条不应保留旧选中记录: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.staleTextInTable,
    false,
    `${scenarioName} 空结果表格不应保留旧记录文本: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.documentOverflow,
    0,
    `${scenarioName} 空态不应造成页面级横向溢出: ${JSON.stringify(metrics)}`
  )
  return metrics
}

export function createBusinessListAssertions({ outputDir }) {
  async function assertOrderLifecycleActionsConsolidated(
    page,
    {
      scenarioName,
      primaryActionLabel,
      menuActionLabels = [],
      absentButtonLabels = [],
    }
  ) {
    const compactText = (value) => String(value || '').replace(/\s+/gu, '')
    const looseTextPattern = (value) =>
      new RegExp(
        `^\\s*${String(value || '')
          .split('')
          .map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('\\s*')}\\s*$`,
        'u'
      )
    const actionBar = page
      .locator('.erp-business-module-current-action')
      .first()
    await actionBar.waitFor({ state: 'visible', timeout: 10_000 })
    const primaryButton = actionBar.getByRole('button', {
      name: looseTextPattern(primaryActionLabel),
    })
    try {
      await primaryButton.waitFor({ state: 'visible', timeout: 10_000 })
    } catch (_error) {
      const currentMetrics = await actionBar.evaluate((element) => ({
        textContent: String(element.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        buttons: Array.from(element.querySelectorAll('button')).map(
          (button) => ({
            text: String(button.textContent || '')
              .replace(/\s+/g, ' ')
              .trim(),
            disabled: button.disabled,
            ariaLabel: button.getAttribute('aria-label') || '',
          })
        ),
        tags: Array.from(element.querySelectorAll('.ant-tag')).map((tag) =>
          String(tag.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
        ),
      }))
      throw new Error(
        `${scenarioName} 未找到主状态动作“${primaryActionLabel}”: ${JSON.stringify(
          currentMetrics
        )}`
      )
    }

    const directButtonTexts = (
      await actionBar.evaluate((element) =>
        Array.from(element.querySelectorAll('button')).map((button) =>
          String(button.textContent || '')
        )
      )
    ).map(compactText)
    for (const label of absentButtonLabels) {
      assert.equal(
        directButtonTexts.includes(compactText(label)),
        false,
        `${scenarioName} 不应继续把“${label}”作为横排状态按钮展示: ${JSON.stringify(
          directButtonTexts
        )}`
      )
    }

    const moreButton = actionBar.getByRole('button', { name: /更多操作/ })
    await moreButton.click()
    const menuDropdown = page.locator('.erp-business-selection-action-menu')
    await menuDropdown.waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(
      await menuDropdown.getByRole('button', { name: /其他状态操作/u }).count(),
      0,
      `${scenarioName} 状态动作应直接显示，不再套二次下拉`
    )
    for (const label of menuActionLabels) {
      await menuDropdown
        .getByRole('button', { name: looseTextPattern(label) })
        .waitFor({ state: 'visible', timeout: 10_000 })
    }

    const metrics = await actionBar.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const buttons = Array.from(element.querySelectorAll('button')).map(
        (button) => {
          const buttonRect = button.getBoundingClientRect()
          return {
            text: String(button.textContent || '')
              .replace(/\s+/g, ' ')
              .trim(),
            disabled: button.disabled,
            width: buttonRect.width,
            height: buttonRect.height,
            left: buttonRect.left,
            right: buttonRect.right,
          }
        }
      )
      return {
        width: rect.width,
        height: rect.height,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        buttons,
      }
    })

    assert(
      metrics.scrollWidth <= metrics.clientWidth + 2,
      `${scenarioName} 状态动作收口后不应造成横向溢出: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.buttons.every((item) => item.width > 0 && item.height > 0),
      `${scenarioName} 状态动作按钮应保持可见尺寸: ${JSON.stringify(metrics)}`
    )
    await moreButton.press('Escape')
    await menuDropdown.waitFor({ state: 'hidden' })
  }

  async function _assertBusinessSelectionActionBarBoxModel(
    page,
    { scenarioName, expectedMode }
  ) {
    const metrics = await page.evaluate(() => {
      const rectOf = (selector, root = document) => {
        const element = typeof selector === 'string' ? root.querySelector(selector) : selector
        if (!(element instanceof HTMLElement)) return null
        const rect = element.getBoundingClientRect()
        const style = window.getComputedStyle(element)
        return {
          className: element.className,
          text: element.textContent?.replace(/\s+/g, ' ').trim() || '',
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          overflowX: style.overflowX,
          overflowY: style.overflowY,
          display: style.display,
          alignItems: style.alignItems,
          flexWrap: style.flexWrap,
        }
      }
      const actionBar = document.querySelector(
        '.erp-business-module-current-action:not([hidden])'
      )
      const actionBarMetrics =
        actionBar instanceof HTMLElement
          ? {
              ...rectOf(actionBar),
              hasEmptyClass: actionBar.classList.contains(
                'erp-business-selection-action-bar--empty'
              ),
              hasActiveClass: actionBar.classList.contains(
                'erp-business-selection-action-bar--active'
              ),
              enabledCommands: [...actionBar.querySelectorAll('button')].filter((button) => button.checkVisibility() && !button.disabled && !button.classList.contains('erp-business-selection-action-bar__compact-more')).length,
            }
          : null

      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        documentWidth: document.documentElement.scrollWidth,
        actionBar: actionBarMetrics,
        row: actionBar
          ? rectOf('.erp-business-selection-action-bar__row', actionBar)
          : null,
        copy: actionBar
          ? rectOf('.erp-business-selection-action-bar__copy', actionBar)
          : null,
        tag: actionBar
          ? rectOf('.erp-business-selection-action-bar__tag', actionBar)
          : null,
        primary: actionBar
          ? rectOf('.erp-business-selection-action-bar__primary', actionBar)
          : null,
        actions: actionBar
          ? rectOf('.erp-business-selection-action-bar__actions', actionBar)
          : null,
        tableCard: rectOf('.erp-business-module-table-card'),
        selectable: Boolean(document.querySelector('.erp-business-module-table-card .ant-table-tbody .ant-table-selection-column input:not(:disabled)')),
      }
    })

    if (expectedMode === 'empty') {
      if (metrics.selectable) {
        assert(metrics.actionBar?.hasEmptyClass && !metrics.actionBar.hasActiveClass, `${scenarioName} 未选择时保留常驻操作栏`)
        assert.match(metrics.actionBar.text, /请选择一条记录/u)
        assert(metrics.actions, `${scenarioName} 未选择时保留动作入口`)
        assert.equal(metrics.actionBar.enabledCommands, 0, `${scenarioName} 未选择时动作不可执行`)
      } else {
        assert.equal(metrics.actionBar, null, `${scenarioName} 无可选记录时不留操作占位`)
      }
      assert(metrics.tableCard, `${scenarioName} 未选择时仍保留表格`)
      return
    }
    assert(
      metrics.actionBar,
      `${scenarioName} 缺少业务选中操作条: ${JSON.stringify(metrics)}`
    )
    assert(
      expectedMode === 'empty'
        ? metrics.actionBar.hasEmptyClass && !metrics.actionBar.hasActiveClass
        : metrics.actionBar.hasActiveClass,
      `${scenarioName} 选中操作条状态类异常: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.row?.flexWrap === 'nowrap' || metrics.row?.display === 'flex',
      `${scenarioName} 选中操作条行布局异常: ${JSON.stringify(metrics)}`
    )
    if (metrics.viewport.width > 768) {
      assert.equal(
        metrics.row?.alignItems,
        'center',
        `${scenarioName} 桌面当前操作行左右区域应上下居中对齐: ${JSON.stringify(metrics)}`
      )
    }
    assert(
      metrics.actionBar.scrollWidth <= metrics.actionBar.clientWidth + 2,
      `${scenarioName} 选中操作条出现横向溢出: ${JSON.stringify(metrics)}`
    )
    assert(
      !metrics.actions ||
        metrics.actions.scrollWidth <= metrics.actions.clientWidth + 2,
      `${scenarioName} 选中操作按钮区出现横向溢出: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.documentWidth <= metrics.viewport.width + 2,
      `${scenarioName} 页面出现横向滚动: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.tableCard?.top > metrics.actionBar.bottom,
      `${scenarioName} 表格卡片与选中操作条发生重叠: ${JSON.stringify(metrics)}`
    )
  }

  async function assertBusinessListEmptySearchState(
    page,
    { scenarioName, searchPlaceholder, emptyText, staleText }
  ) {
    await page.getByText(staleText, { exact: false }).first().click()
    await _assertBusinessSelectionActionBarBoxModel(page, {
      scenarioName: `${scenarioName}-selected`,
      expectedMode: 'active',
    })

    const searchInput = page.getByPlaceholder(searchPlaceholder).first()
    await searchInput.fill(`NO-MATCH-${scenarioName}`)
    await searchInput.press('Enter')
    await page.keyboard.press('Enter')
    const metrics = await assertBusinessTableEmptyState(page, { scenarioName, emptyText, staleText })
    assert(
      metrics.tableTop > metrics.actionBottom,
      `${scenarioName} 空态表格不应覆盖当前操作条: ${JSON.stringify(metrics)}`
    )

    await searchInput.fill('')
    await searchInput.press('Enter')
    await page.keyboard.press('Enter')
    await expectText(page, staleText)
  }

  async function assertShellRefreshButton(
    page,
    { scenarioName, expectVisible }
  ) {
    const metrics = await page.evaluate(() => {
      const isVisible = (node) => {
        if (!(node instanceof HTMLElement)) return false
        const rect = node.getBoundingClientRect()
        const style = window.getComputedStyle(node)
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0
        )
      }
      const buttons = Array.from(
        document.querySelectorAll('.erp-page-actions button')
      ).filter(
        (button) =>
          isVisible(button) &&
          String(
            button.getAttribute('aria-label') || button.textContent || ''
          ).trim() === '刷新当前页'
      )

      return {
        count: buttons.length,
        hasIcon: buttons.some((button) =>
          Boolean(button.querySelector('.anticon'))
        ),
      }
    })

    if (!expectVisible) {
      assert.equal(
        metrics.count,
        0,
        `${scenarioName} 当前页面不应显示刷新按钮: ${JSON.stringify(metrics)}`
      )
      return
    }

    assert.equal(
      metrics.count,
      1,
      `${scenarioName} 壳层刷新按钮数量异常: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.hasIcon,
      `${scenarioName} 壳层刷新按钮缺少图标: ${JSON.stringify(metrics)}`
    )
  }

  async function assertNoDuplicatedAdminPageTitle(page, { scenarioName }) {
    const metrics = await page.evaluate(() => {
      const isVisible = (node) => {
        if (!(node instanceof HTMLElement)) return false
        const rect = node.getBoundingClientRect()
        const style = window.getComputedStyle(node)
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0
        )
      }
      const visiblePageHeads = Array.from(
        document.querySelectorAll('.erp-admin-page-head')
      )
        .filter(isVisible)
        .map((node) =>
          String(node.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
        )
      const outletErpLabels = Array.from(
        document.querySelectorAll('.erp-admin-outlet *')
      )
        .filter(isVisible)
        .map((node) =>
          String(node.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter((text) => /^ERP\s*\//u.test(text))

      return {
        visiblePageHeads,
        outletErpLabels,
      }
    })

    assert.equal(
      metrics.visiblePageHeads.length,
      0,
      `${scenarioName} 自包含页面不应再渲染共享 page-head: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.outletErpLabels.length,
      0,
      `${scenarioName} 页面内容区不应重复渲染 ERP 面包屑式小标题: ${JSON.stringify(metrics)}`
    )
  }

  async function verifyBusinessModuleColumnOrderDialog(
    page,
    {
      moduleKey = 'project-orders',
      heading = '订单/款式立项',
      headerMenuTargetLabel = '',
    } = {}
  ) {
    const storageKey = `erp.module.column-order.${moduleKey}`
    await page.evaluate((key) => {
      window.localStorage.removeItem(key)
    }, storageKey)
    await verifyBusinessModuleColumnSettings(page, {
      storageKey,
      targetLabel: headerMenuTargetLabel,
    })
    await openBusinessTableTool(page, '列设置')
    const dialog = page.locator('.erp-business-action-modal--columns:visible')
    await dialog.waitFor({ state: 'visible', timeout: 10_000 })
    await assertAntdModalCentered(page, dialog, 'business-column-order-modal')
    assert.match(
      await dialog.locator('.erp-business-action-modal__title small').innerText(),
      /仅对当前账号生效/u
    )
    await dialog.screenshot({
      path: path.resolve(outputDir, 'business-column-order-modal.png'),
    })
    await page.evaluate((key) => {
      window.localStorage.removeItem(key)
    }, storageKey)

    const moveFirstButtons = dialog.locator('button[aria-label$="移到最前"]')
    const moveUpButtons = dialog.locator('button[aria-label$="上移"]')
    const moveDownButtons = dialog.locator('button[aria-label$="下移"]')
    const moveLastButtons = dialog.locator('button[aria-label$="移到最后"]')
    const buttonCount = await moveFirstButtons.count()
    assert(buttonCount >= 2, '列顺序面板未渲染“移到最前”按钮')
    assert.equal(
      await moveUpButtons.count(),
      buttonCount,
      '列顺序面板“上移”按钮数量不完整'
    )
    assert.equal(
      await moveDownButtons.count(),
      buttonCount,
      '列顺序面板“下移”按钮数量不完整'
    )
    assert.equal(
      await moveLastButtons.count(),
      buttonCount,
      '列顺序面板“移到最前/最后”按钮数量不一致'
    )
    assert(
      await moveFirstButtons.nth(0).isDisabled(),
      '首列“移到最前”边界禁用异常'
    )
    assert(await moveUpButtons.nth(0).isDisabled(), '首列“上移”边界禁用异常')
    assert(
      await moveDownButtons.nth(buttonCount - 1).isDisabled(),
      '末列“下移”边界禁用异常'
    )
    assert(
      await moveLastButtons.nth(buttonCount - 1).isDisabled(),
      '末列“移到最后”边界禁用异常'
    )

    const moveFirstLabel = await moveFirstButtons
      .nth(1)
      .getAttribute('aria-label')
    assert(Boolean(moveFirstLabel), '未读取到可移动列的“移到最前”标签')
    await moveFirstButtons.nth(1).click()
    await page.waitForFunction((label) => {
      const target = [...document.querySelectorAll('button[aria-label]')].find(
        (button) => button.getAttribute('aria-label') === label
      )
      return Boolean(target?.disabled)
    }, moveFirstLabel)

    const enabledMoveLastButton = dialog
      .locator('button[aria-label$="移到最后"]:not([disabled])')
      .first()
    await enabledMoveLastButton.waitFor({ state: 'visible', timeout: 10_000 })
    const moveLastLabel = await enabledMoveLastButton.getAttribute('aria-label')
    assert(Boolean(moveLastLabel), '未读取到可移动列的“移到最后”标签')
    await enabledMoveLastButton.click()
    await page.waitForFunction((label) => {
      const target = [...document.querySelectorAll('button[aria-label]')].find(
        (button) => button.getAttribute('aria-label') === label
      )
      return Boolean(target?.disabled)
    }, moveLastLabel)

    const storedOrderBeforeDone = await page.evaluate((key) => {
      return window.localStorage.getItem(key)
    }, storageKey)
    assert.equal(
      storedOrderBeforeDone,
      null,
      '列顺序面板点击移动后不应在完成前写入本地缓存'
    )

    const finishButtons = dialog
      .locator('.ant-modal-footer button')
      .filter({ hasText: /完\s*成/u })
    assert.equal(
      await finishButtons.count(),
      1,
      '列顺序弹窗应只有一个“完成”按钮'
    )
    assert.equal(
      await finishButtons.first().isDisabled(),
      false,
      '列顺序弹窗“完成”按钮不应处于禁用态'
    )
    const finishButtonBox = await finishButtons.first().boundingBox()
    assert(
      finishButtonBox &&
        finishButtonBox.width > 0 &&
        finishButtonBox.height > 0,
      `列顺序弹窗“完成”按钮不可见: ${JSON.stringify(finishButtonBox)}`
    )
    await finishButtons.first().click()
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 })

    const storedOrder = await page.evaluate((key) => {
      return window.localStorage.getItem(key)
    }, storageKey)
    assert.equal(storedOrder, null, '列设置应只保存账号偏好，不使用跨账号的本地兜底')

    await openBusinessTableTool(page, '列设置')
    await dialog.waitFor({ state: 'visible', timeout: 10_000 })
    const persistedDialogBoundaryLabels = await page.evaluate(() => {
      return {
        firstDisabled:
          document
            .querySelector('button[aria-label$="移到最前"]:disabled')
            ?.getAttribute('aria-label') || '',
        lastDisabled:
          document
            .querySelector('button[aria-label$="移到最后"]:disabled')
            ?.getAttribute('aria-label') || '',
      }
    })
    assert(
      persistedDialogBoundaryLabels.firstDisabled &&
        persistedDialogBoundaryLabels.lastDisabled,
      '列顺序面板未读取到当前边界列标签'
    )

    await dialog.locator('.ant-modal-close').click()
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 })

    await page.evaluate((key) => {
      window.localStorage.removeItem(key)
    }, storageKey)
    await page.reload({ waitUntil: 'networkidle' })
    await expectHeading(page, heading)
    await openBusinessTableTool(page, '列设置')
    await dialog.waitFor({ state: 'visible', timeout: 10_000 })
    await assertAntdModalCentered(
      page,
      dialog,
      'business-column-order-modal-restored'
    )

    const restoredBoundaryLabels = await page.evaluate(() => {
      return {
        firstDisabled:
          document
            .querySelector('button[aria-label$="移到最前"]:disabled')
            ?.getAttribute('aria-label') || '',
        lastDisabled:
          document
            .querySelector('button[aria-label$="移到最后"]:disabled')
            ?.getAttribute('aria-label') || '',
      }
    })
    assert.equal(
      restoredBoundaryLabels.firstDisabled,
      persistedDialogBoundaryLabels.firstDisabled,
      '清空本地缓存后未从账号偏好恢复首列顺序'
    )
    assert.equal(
      restoredBoundaryLabels.lastDisabled,
      persistedDialogBoundaryLabels.lastDisabled,
      '清空本地缓存后未从账号偏好恢复末列顺序'
    )
    await dialog.locator('.ant-modal-close').click()
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 })
  }

  async function verifyBusinessModuleColumnSettings(
    page,
    { storageKey, targetLabel = '' }
  ) {
    const headerLabelsBefore = await readBusinessModuleHeaderLabels(page)
    assert(
      headerLabelsBefore.length >= 2,
      `列设置缺少可调整列样本: ${JSON.stringify(headerLabelsBefore)}`
    )
    assert(
      !headerLabelsBefore.some((title) => isBusinessActionColumn({ title })),
      `正式业务页列表不应展示操作或下一步指引列: ${JSON.stringify(headerLabelsBefore)}`
    )

    assert.equal(
      await page.locator('.erp-module-column-header-trigger').count(),
      0,
      '表头不应重复提供列设置按钮'
    )
    const requestedTargetIndex = targetLabel
      ? headerLabelsBefore.indexOf(targetLabel)
      : 1
    const targetIndex = requestedTargetIndex > 0 ? requestedTargetIndex : 1
    const expectedFirstLabel = headerLabelsBefore[targetIndex]
    assert(
      expectedFirstLabel,
      `列设置未找到可移动目标列: ${JSON.stringify({ targetLabel, headerLabelsBefore })}`
    )
    await openBusinessTableTool(page, '列设置')
    const dialog = page.getByRole('dialog', { name: /^列设置/u })
    await dialog
      .getByRole('button', {
        name: `${expectedFirstLabel} 移到最前`,
        exact: true,
      })
      .click()
    const headerColumnOrderSync = waitForAdminColumnOrderSync(page)
    await dialog.getByRole('button', { name: /^完\s*成$/u }).click()
    await headerColumnOrderSync
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(
      ({ expectedFirstLabel }) => {
        const firstLabel = document.querySelector(
          '.erp-business-data-table-card .erp-module-column-header-text'
        )
        return (
          String(firstLabel?.textContent || '').trim() === expectedFirstLabel
        )
      },
      { expectedFirstLabel }
    )

    const storedOrder = await page.evaluate((key) => {
      return window.localStorage.getItem(key)
    }, storageKey)
    assert.equal(storedOrder, null, '列设置应只保存账号偏好')
  }

  function waitForAdminColumnOrderSync(page) {
    return page.waitForResponse((response) => {
      if (!response.url().includes('/rpc/admin')) {
        return false
      }
      try {
        return (
          response.request().postDataJSON()?.method === 'set_erp_column_order'
        )
      } catch {
        return false
      }
    })
  }

  async function readBusinessModuleHeaderLabels(page) {
    return page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '.erp-business-data-table-card .erp-module-column-header-text'
        )
      )
        .map((node) => String(node.textContent || '').trim())
        .filter(Boolean)
    )
  }

  async function verifySourceImportPicker(
    page,
    {
      parentModal,
      triggerButton,
      titleText,
      expectedTexts = [],
      emptyDescriptionText = '暂无可导入记录',
      collapseSelectTexts = [],
      selectText,
      importAndExpectText,
      selectedNoun = '来源',
      scenarioName,
    }
  ) {
    const trigger = parentModal
      .getByRole('button', { name: triggerButton })
      .first()
    await trigger.focus()
    await page.keyboard.press('Enter')
    const picker = page
      .locator('.erp-source-import-picker-modal.ant-modal:visible')
      .last()
    await picker.waitFor({ state: 'visible', timeout: 10_000 })
    await expectText(page, titleText)
    await page.waitForFunction(
      (text) => {
        const modals = Array.from(
          document.querySelectorAll('.erp-source-import-picker-modal.ant-modal')
        ).filter((node) => {
          const rect = node.getBoundingClientRect()
          const style = window.getComputedStyle(node)
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            node.textContent?.includes(text)
          )
        })
        const modalNode = modals.at(-1)
        const root = modalNode?.closest('.ant-modal-root') || modalNode
        return (
          modalNode &&
          document.activeElement instanceof Element &&
          root?.contains(document.activeElement) &&
          document.activeElement !== document.body
        )
      },
      titleText,
      { timeout: 2_000 }
    )
    const metrics = await picker.evaluate((node) => {
      const body = node.querySelector('.ant-modal-body')
      const table = node.querySelector('.ant-table')
      const root = node.closest('.ant-modal-root') || node
      const { activeElement } = document
      const dialog = node.closest('[role="dialog"]') || node
      const visibleModals = Array.from(
        document.querySelectorAll('.ant-modal')
      ).filter((modal) => {
        const rect = modal.getBoundingClientRect()
        const style = window.getComputedStyle(modal)
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden'
        )
      }).length
      return {
        textContent: node.textContent?.replace(/\s+/g, ' ').trim() || '',
        body: body
          ? {
              clientWidth: body.clientWidth,
              scrollWidth: body.scrollWidth,
            }
          : null,
        hasTable: Boolean(table),
        hasEllipsisCell: Boolean(
          node.querySelector('.ant-table-cell-ellipsis')
        ),
        hasPagination: Boolean(
          node.querySelector('.erp-source-import-picker__pagination')
        ),
        hasPageControls: Boolean(node.querySelector('.ant-pagination')),
        selectionTop: node
          .querySelector('.erp-source-import-picker__selection')
          ?.getBoundingClientRect?.().top,
        tableTop: table?.getBoundingClientRect?.().top,
        visibleModalCount: visibleModals,
        ariaModal:
          dialog.getAttribute('aria-modal') ||
          node.getAttribute('aria-modal') ||
          '',
        activeTagName: activeElement?.tagName || '',
        activeClassName: String(activeElement?.className || ''),
        activeInsidePicker:
          activeElement instanceof Element && root.contains(activeElement),
        activeIsBody: activeElement === document.body,
      }
    })
    assert.equal(
      metrics.ariaModal,
      'true',
      `${scenarioName} 来源导入选择器应声明 aria-modal=true: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.activeInsidePicker && !metrics.activeIsBody,
      `${scenarioName} 来源导入选择器打开后焦点未进入弹窗: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.body && metrics.body.scrollWidth <= metrics.body.clientWidth + 1,
      `${scenarioName} 来源导入选择器出现横向溢出: ${JSON.stringify(metrics)}`
    )
    assert(metrics.hasTable, `${scenarioName} 来源导入选择器缺少表格`)
    assert.equal(
      metrics.hasEllipsisCell,
      false,
      `${scenarioName} 来源导入表格不应默认省略关键列: ${JSON.stringify(metrics)}`
    )
    assert(metrics.hasPagination, `${scenarioName} 来源导入选择器缺少分页`)
    await expectText(picker, '已选 0 条')
    await expectText(picker, `请先选择${selectedNoun}`)
    assert.equal(
      await picker.getByRole('button', { name: '清空已选' }).count(),
      0,
      `${scenarioName} 未选择来源时不应显示清空已选按钮`
    )
    assert(
      metrics.selectionTop > 0 &&
        metrics.tableTop > 0 &&
        metrics.selectionTop < metrics.tableTop,
      `${scenarioName} 默认已选摘要应固定在表格上方: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.textContent.includes('共') && metrics.textContent.includes('条'),
      `${scenarioName} 来源导入分页应显示总数: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.visibleModalCount <= 2,
      `${scenarioName} 来源导入不应超过两层弹窗: ${JSON.stringify(metrics)}`
    )
    for (const expectedText of expectedTexts) {
      assert(
        metrics.textContent.includes(expectedText),
        `${scenarioName} 来源导入选择器缺少 ${expectedText}: ${JSON.stringify(metrics)}`
      )
    }

    const selectedSummaryVisibleLimit = 2
    const findSourceRow = async (rowText) => {
      const firstPageButton = picker.locator('.ant-pagination-item-1').first()
      if ((await firstPageButton.count()) > 0) {
        await firstPageButton.click({ force: true })
      }
      for (let pageIndex = 0; pageIndex < 12; pageIndex += 1) {
        const row = picker
          .locator('.ant-table-row')
          .filter({ hasText: rowText })
          .first()
        if ((await row.count()) > 0 && (await row.isVisible())) {
          return row
        }
        const nextButton = picker.locator('.ant-pagination-next').first()
        const nextDisabled =
          (await nextButton.count()) === 0 ||
          (await nextButton.evaluate((node) =>
            node.classList.contains('ant-pagination-disabled')
          ))
        if (nextDisabled) break
        await nextButton.click({ force: true })
      }
      throw new Error(`${scenarioName} 来源导入分页中找不到 ${rowText}`)
    }

    const assertCollapsedSelectionPopover = async (expectedSelectedTexts) => {
      await expectText(page, `已选 ${expectedSelectedTexts.length} 条`)
      await expectText(
        page,
        `+${expectedSelectedTexts.length - selectedSummaryVisibleLimit}`
      )

      const moreTag = picker
        .locator('.erp-source-import-picker__selection-more')
        .last()
      await moreTag.click()
      const selectedPopover = page
        .locator('.erp-source-import-picker__selected-popover')
        .last()
      await selectedPopover.waitFor({ state: 'visible', timeout: 10_000 })
      const popoverMetrics = await selectedPopover.evaluate((node) => ({
        textContent: node.textContent?.replace(/\s+/g, ' ').trim() || '',
        itemCount: node.querySelectorAll(
          '.erp-source-import-picker__selected-popover-item'
        ).length,
        clientWidth: node.clientWidth,
        scrollWidth: node.scrollWidth,
      }))
      assert.equal(
        popoverMetrics.itemCount,
        expectedSelectedTexts.length,
        `${scenarioName} +N 弹层应显示全部已选项: ${JSON.stringify(
          popoverMetrics
        )}`
      )
      assert(
        popoverMetrics.scrollWidth <= popoverMetrics.clientWidth + 1,
        `${scenarioName} +N 弹层出现横向溢出: ${JSON.stringify(popoverMetrics)}`
      )
      for (const expectedSelectedText of expectedSelectedTexts) {
        assert(
          popoverMetrics.textContent.includes(expectedSelectedText),
          `${scenarioName} +N 弹层缺少 ${expectedSelectedText}: ${JSON.stringify(
            popoverMetrics
          )}`
        )
      }

      await picker.locator('.ant-input').first().click({ force: true })
      await selectedPopover.waitFor({ state: 'hidden', timeout: 10_000 })
    }

    if (collapseSelectTexts.length > selectedSummaryVisibleLimit) {
      for (const [index, collapseSelectText] of collapseSelectTexts.entries()) {
        const sourceRow = await findSourceRow(collapseSelectText)
        await sourceRow
          .locator('.ant-checkbox-wrapper, .ant-radio-wrapper')
          .first()
          .click()
        if (index === selectedSummaryVisibleLimit) {
          await assertCollapsedSelectionPopover(
            collapseSelectTexts.slice(0, selectedSummaryVisibleLimit + 1)
          )
        }
      }

      await assertCollapsedSelectionPopover(collapseSelectTexts)
      await picker.getByRole('button', { name: '清空已选' }).click({
        force: true,
      })
      await assertTextAbsent(page, `已选 ${collapseSelectTexts.length} 条`)
      await expectText(picker, '已选 0 条')
    }

    if (selectText) {
      const sourceRow = await findSourceRow(selectText)
      const selectorControl = sourceRow
        .locator('.ant-checkbox-wrapper, .ant-radio-wrapper')
        .first()
      await selectorControl.click()
      await expectText(page, '已选 1 条')
      await expectText(page, '清空已选')
      const clearSelectionButton = picker.getByRole('button', {
        name: '清空已选',
      })
      const clearSelectionBorder = await clearSelectionButton.evaluate(
        (button) => {
          const style = window.getComputedStyle(button)
          return {
            borderColor: style.borderColor,
            borderWidth: style.borderWidth,
            boxShadow: style.boxShadow,
          }
        }
      )
      assert(
        (clearSelectionBorder.borderColor === 'rgba(0, 0, 0, 0)' ||
          clearSelectionBorder.borderColor === 'transparent') &&
          clearSelectionBorder.boxShadow === 'none',
        `${scenarioName} 清空已选按钮默认不应显示边框: ${JSON.stringify(
          clearSelectionBorder
        )}`
      )
      await clearSelectionButton.hover()
      const clearSelectionHoverBorder = await clearSelectionButton.evaluate(
        (button) => {
          const style = window.getComputedStyle(button)
          return {
            borderColor: style.borderColor,
            borderWidth: style.borderWidth,
            boxShadow: style.boxShadow,
          }
        }
      )
      const hasVisibleHoverFrame =
        clearSelectionHoverBorder.boxShadow !== 'none' ||
        (clearSelectionHoverBorder.borderWidth !== '0px' &&
          clearSelectionHoverBorder.borderColor !== 'rgba(0, 0, 0, 0)' &&
          clearSelectionHoverBorder.borderColor !== 'transparent')
      assert(
        hasVisibleHoverFrame,
        `${scenarioName} 清空已选按钮 hover 时应显示边框: ${JSON.stringify(
          clearSelectionHoverBorder
        )}`
      )
      const selectedMetrics = await picker.evaluate((node) => {
        const selection = node.querySelector(
          '.erp-source-import-picker__selection'
        )
        const table = node.querySelector('.ant-table')
        return {
          selectionTop: selection?.getBoundingClientRect().top || 0,
          tableTop: table?.getBoundingClientRect().top || 0,
        }
      })
      assert(
        selectedMetrics.selectionTop > 0 &&
          selectedMetrics.tableTop > 0 &&
          selectedMetrics.selectionTop < selectedMetrics.tableTop,
        `${scenarioName} 已选摘要应在表格上方: ${JSON.stringify(selectedMetrics)}`
      )
      const importButton = picker
        .locator('.erp-source-import-picker__footer-actions .ant-btn-primary')
        .last()
      const importDisabled = await importButton.evaluate(
        (button) => button.disabled
      )
      assert.equal(importDisabled, false, `${scenarioName} 导入按钮不应禁用`)
      await clearSelectionButton.click()
      await assertTextAbsent(page, '已选 1 条')
      assert.equal(
        await picker.getByRole('button', { name: '清空已选' }).count(),
        0,
        `${scenarioName} 清空已选后按钮应从来源选择器中移除`
      )
      await expectText(picker, '已选 0 条')
      const clearedImportDisabled = await importButton.evaluate(
        (button) => button.disabled
      )
      assert.equal(
        clearedImportDisabled,
        true,
        `${scenarioName} 清空已选后导入按钮应禁用`
      )
      const searchInput = picker.locator('.ant-input').first()
      await searchInput.fill('NO-SOURCE-IMPORT-RESULT')
      await searchInput.press('Enter')
      let pickerTextAfterEmptySearch = ''
      for (let attempt = 0; attempt < 40; attempt += 1) {
        pickerTextAfterEmptySearch = await picker.evaluate((node) =>
          String(node.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
        )
        if (pickerTextAfterEmptySearch.includes(emptyDescriptionText)) {
          break
        }
        await delay(250)
      }
      assert(
        pickerTextAfterEmptySearch.includes(emptyDescriptionText),
        `${scenarioName} 来源导入搜索空结果应显示空态“${emptyDescriptionText}”: ${pickerTextAfterEmptySearch}`
      )
      const emptyPaginationMetrics = await picker.evaluate((node) => ({
        hasPagination: Boolean(
          node.querySelector('.erp-source-import-picker__pagination')
        ),
        hasPageControls: Boolean(node.querySelector('.ant-pagination')),
        textContent: node.textContent?.replace(/\s+/g, ' ').trim() || '',
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      }))
      assert(
        emptyPaginationMetrics.hasPagination,
        `${scenarioName} 来源导入空结果仍应保留分页: ${JSON.stringify(
          emptyPaginationMetrics
        )}`
      )
      assert(
        emptyPaginationMetrics.textContent.includes('共 0 条'),
        `${scenarioName} 来源导入空结果分页应显示共 0 条: ${JSON.stringify(
          emptyPaginationMetrics
        )}`
      )
      assert(
        emptyPaginationMetrics.scrollWidth <=
          emptyPaginationMetrics.clientWidth + 1,
        `${scenarioName} 来源导入空结果出现横向溢出: ${JSON.stringify(
          emptyPaginationMetrics
        )}`
      )
      await searchInput.fill('')
      await searchInput.press('Enter')
      await picker.locator('.ant-table-row').first().waitFor({ state: 'visible' })
      const sourceRowAfterEmptySearch = await findSourceRow(selectText)
      const selectorControlAfterEmptySearch = sourceRowAfterEmptySearch
        .locator('.ant-checkbox-wrapper, .ant-radio-wrapper')
        .first()
      await selectorControlAfterEmptySearch.click()
      await expectText(page, '已选 1 条')
      await importButton.click({ force: true })
      await picker.waitFor({ state: 'hidden', timeout: 10_000 })
      if (importAndExpectText) {
        await expectText(page, importAndExpectText)
      }
      await parentModal.waitFor({ state: 'visible', timeout: 10_000 })
      const parentFocusMetric = await parentModal.evaluate((node) => {
        const root = node.closest('.ant-modal-root') || node
        return {
          activeInsideParent:
            document.activeElement instanceof Element &&
            root.contains(document.activeElement),
          activeIsBody: document.activeElement === document.body,
          activeTagName: document.activeElement?.tagName || '',
          activeText:
            document.activeElement?.textContent?.replace(/\s+/g, ' ').trim() ||
            '',
        }
      })
      assert(
        parentFocusMetric.activeInsideParent && !parentFocusMetric.activeIsBody,
        `${scenarioName} 来源导入完成后焦点未回到父级业务弹窗: ${JSON.stringify(parentFocusMetric)}`
      )
      return
    }

    await picker
      .locator('.erp-source-import-picker__footer-actions .ant-btn')
      .first()
      .focus()
    await page.keyboard.press('Enter')
    await picker.waitFor({ state: 'hidden', timeout: 10_000 })
    await parentModal.waitFor({ state: 'visible', timeout: 10_000 })
    let triggerFocusMetric = null
    for (let i = 0; i < 12; i += 1) {
      triggerFocusMetric = await trigger.evaluate((node) => ({
        activeIsTrigger: document.activeElement === node,
        activeText: document.activeElement?.textContent?.replace(/\s+/g, ' '),
        buttonText: node.textContent?.replace(/\s+/g, ' '),
      }))
      if (triggerFocusMetric.activeIsTrigger) break
      await page.waitForTimeout(50)
    }
    assert(
      triggerFocusMetric.activeIsTrigger,
      `${scenarioName} 来源导入选择器关闭后焦点未回到触发按钮: ${JSON.stringify(triggerFocusMetric)}`
    )
  }

  async function assertBusinessToolbarDisabledButtons(
    page,
    { scenarioName, labels = [] }
  ) {
    const toolbar = page
      .locator('.erp-business-operation-panel__toolbar')
      .first()
    await toolbar.waitFor({ state: 'visible', timeout: 10_000 })
    const metrics = await toolbar.evaluate((node, expectedLabels) => {
      const buttons = Array.from(node.querySelectorAll('button')).map(
        (button) => ({
          text: String(button.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
          disabled: button.disabled,
        })
      )
      return {
        buttons,
        expected: expectedLabels.map((label) => {
          const matched = buttons.find((button) => button.text === label)
          return {
            label,
            found: Boolean(matched),
            disabled: matched?.disabled === true,
          }
        }),
      }
    }, labels)

    assert.deepEqual(
      metrics.expected.filter((item) => !item.found || !item.disabled),
      [],
      `${scenarioName} 工具条弱动作应保持禁用: ${JSON.stringify(metrics)}`
    )
  }

  async function assertBusinessPageRefreshEntrypoint(page, { scenarioName }) {
    const metrics = await page.evaluate(() => {
      const isVisible = (node) => {
        if (!(node instanceof HTMLElement)) return false
        const rect = node.getBoundingClientRect()
        const style = window.getComputedStyle(node)
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0
        )
      }
      const allButtons = Array.from(document.querySelectorAll('button')).filter(
        isVisible
      )
      const refreshButtons = allButtons.filter(
        (button) =>
          String(
            button.getAttribute('aria-label') || button.textContent || ''
          ).trim() === '刷新当前页'
      )
      const operationRefreshButtons = allButtons.filter(
        (button) =>
          button.closest('.erp-business-operation-panel') &&
          /^刷新(?:当前页)?$/.test(String(button.textContent || '').trim())
      )
      const contentRefreshButtons = allButtons.filter(
        (button) =>
          button.closest('.erp-admin-content') &&
          !button.closest('.erp-page-actions') &&
          String(button.textContent || '').trim() === '刷新'
      )
      const headerButtons = refreshButtons.filter((button) =>
        button.closest('.erp-page-actions')
      )

      return {
        refreshButtonCount: refreshButtons.length,
        headerRefreshButtonCount: headerButtons.length,
        headerRefreshHasIcon: headerButtons.some((button) =>
          Boolean(button.querySelector('.anticon'))
        ),
        operationRefreshButtonCount: operationRefreshButtons.length,
        operationRefreshButtonText: operationRefreshButtons.map((button) =>
          String(button.textContent || '').trim()
        ),
        contentRefreshButtonCount: contentRefreshButtons.length,
        contentRefreshButtonText: contentRefreshButtons.map((button) =>
          String(button.textContent || '').trim()
        ),
      }
    })

    assert.equal(
      metrics.refreshButtonCount,
      1,
      `${scenarioName} 业务页应只保留一个刷新当前页入口: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.headerRefreshButtonCount,
      1,
      `${scenarioName} 业务页应在页面操作区复用刷新按钮: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.operationRefreshButtonCount,
      0,
      `${scenarioName} 业务操作盒不应重复显示刷新按钮: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.contentRefreshButtonCount,
      0,
      `${scenarioName} 业务内容区不应重复显示局部刷新按钮: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.headerRefreshHasIcon,
      `${scenarioName} 业务页壳层刷新按钮缺少图标: ${JSON.stringify(metrics)}`
    )
  }

  async function assertBusinessModuleToolbarControlStyle(page, { scenarioName, requireSearch = true }) {
    const trigger = page.locator('.erp-business-operation-panel button[aria-haspopup="dialog"]')
    const dialog = page.getByRole('dialog', { name: '筛选条件' })
    const opened = !(await dialog.isVisible())
    if (opened) await trigger.click()
    await dialog.waitFor()
    await waitForFilterPanelLayout(page, dialog)
    assert.equal(await dialog.getByRole('button', { name: '搜索', exact: true }).count(), 0)
    assert.equal(await dialog.locator('.erp-filter-date-trigger').count(), 1, `${scenarioName} 日期范围使用一个共享入口`)
    const metrics = await dialog.evaluate((panel) => {
      const selector = '.erp-business-operation-panel__filters :is(.ant-select-selector, .ant-input-affix-wrapper)'
      return {
        search: Boolean(document.querySelector('.erp-business-operation-panel__search .ant-input-affix-wrapper')),
        status: Boolean(document.querySelector('.erp-business-filter-control--status, .erp-business-operation-panel__quick .ant-segmented')),
        action: Boolean(document.querySelector('.erp-business-operation-panel__toolbar .ant-btn, .erp-business-module-toolbar .ant-btn')),
        controls: [...panel.querySelectorAll(selector)].filter((node) => node.checkVisibility()).map((node) => ({
          height: node.getBoundingClientRect().height,
          radius: getComputedStyle(node).borderRadius,
        })),
      }
    })
    assert(!requireSearch || metrics.search, `${scenarioName} 保留主要搜索入口`)
    assert(metrics.status && metrics.action, `${scenarioName} 保留状态筛选与表格工具`)
    assert(metrics.controls.every(({ height, radius }) => Math.abs(height - 34) <= 0.5 && radius === '8px'), JSON.stringify(metrics.controls))
    const date = await dialog.locator('.erp-filter-date-trigger').evaluate((node) => {
      const style = getComputedStyle(node)
      return { height: node.getBoundingClientRect().height, min: parseFloat(style.minHeight), radius: style.borderRadius }
    })
    assert(date.height >= date.min && date.radius === '8px', `日期摘要可换行并沿用普通筛选控件边框 ${JSON.stringify(date)}`)
    await assertBusinessDateRangePickerOrderGuard(page, { scenarioName })
    if (opened) {
      await dialog.getByRole('button', { name: '收起', exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
    }
  }

  async function assertBusinessDateRangePickerOrderGuard(page, { scenarioName }) {
    const overview = page.getByRole('dialog', { name: '筛选条件' })
    const dates = await openDateFilter(page, overview)
    await assertDateFilterPanelFits(page, dates)
    assert.equal(await dates.locator('.erp-filter-date-days:visible').count(), 2)
    assert.equal(await dates.locator('.erp-filter-date-panel input').count(), 0)
    const { from, to } = await manualDateInputs(dates)
    const bounds = await Promise.all([from, to].map((input) => input.boundingBox()))
    assert(bounds.every((box) => box.width >= 132) && Math.abs(bounds[0].y - bounds[1].y) <= 1, `${scenarioName} 起止输入应并排且完整可读`)
    await from.fill('2026-10-17')
    await to.fill('2026-10-05')
    assert.equal(await dateFilterButton(dates, '应用日期').isDisabled(), true)
    assert.equal(await dates.getByRole('status').innerText(), '结束日期不能早于开始日期')
    await dateFilterButton(dates, '取消').click()
    await overview.waitFor()
    const dateTrigger = await overview.locator('.erp-filter-date-trigger').elementHandle()
    try { await page.waitForFunction((button) => button === document.activeElement, dateTrigger) } finally { await dateTrigger.dispose() }
  }

  async function assertPaginationSizeChangerFocusStyle(page, { scenarioName }) {
    const sizeChanger = page
      .locator('.ant-pagination-options .ant-select')
      .first()
    await sizeChanger.waitFor({ state: 'visible', timeout: 10_000 })
    await sizeChanger.click()
    const popup = page.locator(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden)'
    )
    await popup.waitFor({ state: 'visible', timeout: 10_000 })
    await page.waitForTimeout(150)

    const metrics = await page.evaluate(() => {
      const readElement = (element) => {
        if (!element) return null
        const rect = element.getBoundingClientRect()
        const style = window.getComputedStyle(element)
        return {
          boxShadow: style.boxShadow,
          borderColor: style.borderTopColor,
          outlineStyle: style.outlineStyle,
          ringColor: style.getPropertyValue('--tw-ring-color').trim(),
          width: rect.width,
          height: rect.height,
          centerY: rect.top + rect.height / 2,
          active: element === document.activeElement,
        }
      }
      const select = document.querySelector(
        '.ant-pagination-options .ant-select'
      )
      const selector = select?.querySelector('.ant-select-selector')
      const selectedItem = select?.querySelector('.ant-select-selection-item')
      const arrow = select?.querySelector('.ant-select-arrow')
      const searchInput = select?.querySelector(
        '.ant-select-selection-search-input'
      )
      const dropdown = document.querySelector(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden)'
      )

      return {
        selector: readElement(selector),
        selectedItem: readElement(selectedItem),
        arrow: readElement(arrow),
        searchInput: readElement(searchInput),
        dropdown: readElement(dropdown),
      }
    })

    assert(
      metrics.selector &&
        metrics.selectedItem &&
        metrics.arrow &&
        metrics.searchInput &&
        metrics.dropdown,
      `${scenarioName} 分页条数选择器缺少可检查节点: ${JSON.stringify(metrics)}`
    )
    assert(
      Math.abs(metrics.selectedItem.centerY - metrics.selector.centerY) <= 1 &&
        Math.abs(metrics.arrow.centerY - metrics.selector.centerY) <= 1,
      `${scenarioName} 分页条数和箭头必须上下居中: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.searchInput.active,
      true,
      `${scenarioName} 分页条数选择器内部 input 未获得焦点，无法验证焦点态: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.searchInput.boxShadow,
      'none',
      `${scenarioName} 分页条数选择器内部 input 暴露了 Tailwind 蓝色焦点框: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.searchInput.outlineStyle,
      'none',
      `${scenarioName} 分页条数选择器内部 input 暴露了浏览器 outline: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.searchInput.ringColor === 'transparent' ||
        metrics.searchInput.ringColor === 'rgba(0, 0, 0, 0)',
      `${scenarioName} 分页条数选择器内部 input 未清理 Tailwind ring: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.dropdown.width >= metrics.selector.width,
      `${scenarioName} 分页条数下拉层宽度不应小于触发器: ${JSON.stringify(metrics)}`
    )

    await page.keyboard.press('Escape')
    await popup.waitFor({ state: 'hidden', timeout: 10_000 })
  }

  async function assertRowSelectionClearsAfterCancel(
    page,
    { dataRowSelector, selectedRowSelector, counterLabel }
  ) {
    const rows = page.locator(dataRowSelector)
    const rowCountBefore = await readLineCounter(page, counterLabel)

    assert(rowCountBefore > 0, `未找到可用明细计数: ${counterLabel}`)
    assert(await rows.count(), `未找到可选明细行: ${dataRowSelector}`)

    await page.getByRole('button', { name: '选择明细行' }).click()
    await rows.first().click()

    assert.equal(
      await page.locator(selectedRowSelector).count(),
      1,
      `进入选择模式后应只有 1 行高亮: ${selectedRowSelector}`
    )

    await page.getByRole('button', { name: '下插一行' }).click()

    assert.equal(
      await readLineCounter(page, counterLabel),
      rowCountBefore + 1,
      '插入空白行后明细行数应增加 1'
    )
    assert.equal(
      await page.locator(selectedRowSelector).count(),
      1,
      `插入空白行后应仍只有 1 行高亮: ${selectedRowSelector}`
    )

    await page.getByRole('button', { name: '返回编辑' }).click()

    assert.equal(
      await page.locator(selectedRowSelector).count(),
      0,
      `取消选择后不应残留高亮行: ${selectedRowSelector}`
    )
    await assertButtonDisabled(page, '上插一行')
    await assertButtonDisabled(page, '下插一行')
    await assertButtonDisabled(page, '移除当前行')
  }

  async function readLineCounter(page, label) {
    const counter = page.locator('.erp-print-shell__counter').filter({ hasText: `${label}:` })
    assert.equal(await counter.count(), 1, `${label} 明细计数必须唯一`)
    const text = (await counter.textContent()) || ''
    const match = text.match(new RegExp(`${label}:\\s*(\\d+)\\/300`))

    assert(match, `未找到 ${label} 计数: ${text}`)
    return Number(match[1])
  }
  return {
    assertOrderLifecycleActionsConsolidated,
    _assertBusinessSelectionActionBarBoxModel,
    assertBusinessListEmptySearchState,
    assertShellRefreshButton,
    assertNoDuplicatedAdminPageTitle,
    verifyBusinessModuleColumnOrderDialog,
    verifyBusinessModuleColumnSettings,
    verifySourceImportPicker,
    assertBusinessToolbarDisabledButtons,
    assertBusinessPageRefreshEntrypoint,
    assertBusinessModuleToolbarControlStyle,
    assertBusinessDateRangePickerOrderGuard,
    assertPaginationSizeChangerFocusStyle,
    assertRowSelectionClearsAfterCancel,
  }
}

import assert from 'node:assert/strict'
import {
  assertNoUnconfiguredFocusStyle,
  getContrastRatio,
  isAcceptedFocusBorder,
  parseRgb,
} from './colorAssertions.mjs'

function assertAffixInputMetric(metric, scenarioName) {
  const hasNoVisibleOutline =
    metric.outlineStyle === 'none' ||
    Number.parseFloat(metric.outlineWidth) === 0
  assert(
    metric.radii.every((radius) => Number.parseFloat(radius) === 0) &&
      metric.borderWidth === '0px' &&
      metric.padding === '0px' &&
      metric.background === 'rgba(0, 0, 0, 0)' &&
      metric.boxShadow === 'none' &&
      hasNoVisibleOutline &&
      metric.contained,
    `${scenarioName} 组合输入框内层必须无圆角、边框、背景、内边距和焦点阴影，外观由外层负责: ${JSON.stringify(metric)}`
  )
}

async function assertVisibleAffixInputIsolation(
  page,
  scenarioName,
  { rootSelector = '' } = {}
) {
  const metrics = await page.evaluate((selector) => {
    const root = selector ? document.querySelector(selector) : document
    return Array.from(
      root?.querySelectorAll(
        '.ant-input-affix-wrapper > input.ant-input'
      ) || []
    )
      .filter((input) => {
        const rect = input.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
      .map((input) => {
        const style = getComputedStyle(input)
        const wrapper = input.parentElement
        const rect = input.getBoundingClientRect()
        const outer = wrapper.getBoundingClientRect()
        return {
          id: input.id,
          type: input.type,
          focused: input === document.activeElement,
          disabled: input.disabled,
          wrapper: wrapper.className,
          radii: [
            style.borderTopLeftRadius,
            style.borderTopRightRadius,
            style.borderBottomLeftRadius,
            style.borderBottomRightRadius,
          ],
          borderWidth: style.borderWidth,
          padding: style.padding,
          background: style.backgroundColor,
          boxShadow: style.boxShadow,
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          contained:
            rect.left >= outer.left &&
            rect.right <= outer.right &&
            rect.top >= outer.top &&
            rect.bottom <= outer.bottom,
        }
      })
  }, rootSelector)
  metrics.forEach((metric) => assertAffixInputMetric(metric, scenarioName))
  return metrics.length
}

async function assertVisibleInputControlRadius(page, scenarioName) {
  const issues = await page.evaluate(() => {
    const minRadius = 8
    const ignoredAncestorSelector = [
      '.ant-picker-dropdown',
      '.ant-select-dropdown',
      '.ant-dropdown',
      '.ant-tooltip',
      '.ant-popover',
      '.ant-table-filter-dropdown',
      '.ant-pagination-options-size-changer',
      '.erp-print-shell',
      '.erp-print-paper',
      '.erp-material-contract-paper',
      '.erp-processing-contract-paper',
      '[data-server-pdf-root]',
    ].join(',')
    const candidateSelector = [
      '.ant-input-affix-wrapper',
      '.ant-input-number-affix-wrapper',
      '.ant-input-number:not(.ant-input-number-affix-wrapper > .ant-input-number)',
      '.ant-picker',
      '.ant-select-selector',
      'input.ant-input:not([type="hidden"])',
      'textarea.ant-input',
      'input:not([type])',
      'input[type="text"]',
      'input[type="search"]',
      'input[type="password"]',
      'input[type="email"]',
      'input[type="tel"]',
      'input[type="number"]',
      'textarea',
      'select',
    ].join(',')

    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }

    const describe = (node) => {
      const classes =
        typeof node.className === 'string'
          ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 5)
          : []
      return {
        tagName: node.tagName,
        className: classes.join(' '),
        placeholder: node.getAttribute('placeholder') || '',
        text: String(node.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        ariaLabel: node.getAttribute('aria-label') || '',
        type: node.getAttribute('type') || '',
      }
    }

    const isNestedNativeInput = (node) =>
      node.matches('input, textarea, select') &&
      node.closest(
        '.ant-input-affix-wrapper, .ant-input-number, .ant-picker, .ant-select, .ant-input-textarea-affix-wrapper'
      )

    const isIgnoredNativeType = (node) =>
      node.matches(
        'input[type="hidden"], input[type="checkbox"], input[type="radio"], input[type="file"], input[type="button"], input[type="submit"], input[type="reset"]'
      )

    const hasMinimumRadius = (value) =>
      Number.isFinite(value) && value >= minRadius
    const hasSquareCorner = (value) =>
      Number.isFinite(value) && Math.abs(value) <= 0.5

    const failures = []
    const candidates = Array.from(document.querySelectorAll(candidateSelector))
    for (const node of candidates) {
      if (!(node instanceof HTMLElement)) continue
      if (!isVisible(node)) continue
      if (node.closest(ignoredAncestorSelector)) continue
      if (isIgnoredNativeType(node)) continue
      if (isNestedNativeInput(node)) continue
      if (
        node.matches(
          '.ant-select-selection-search-input, .ant-input-number-input'
        )
      ) {
        continue
      }
      if (node.matches('.erp-item-field-unit-suffix')) continue

      // A clipped compact group owns the visible outline; its children meet at square seams.
      const compactGroup =
        node.parentElement?.matches('.ant-space-compact')
          ? node.parentElement
          : null
      const groupStyle = compactGroup && window.getComputedStyle(compactGroup)
      const groupClips =
        groupStyle &&
        ['hidden', 'clip'].includes(groupStyle.overflowX) &&
        ['hidden', 'clip'].includes(groupStyle.overflowY)
      const style = groupClips ? groupStyle : window.getComputedStyle(node)
      const radii = [
        style.borderTopLeftRadius,
        style.borderTopRightRadius,
        style.borderBottomRightRadius,
        style.borderBottomLeftRadius,
      ].map((value) => Number.parseFloat(value || '0'))
      const searchControl = node.closest('.ant-input-search')
      if (
        searchControl instanceof HTMLElement &&
        node.matches('.ant-input-affix-wrapper')
      ) {
        const searchButton = searchControl.querySelector(
          '.ant-input-search-button'
        )
        const inputRect = node.getBoundingClientRect()
        const buttonRect = searchButton?.getBoundingClientRect()
        const buttonStyle =
          searchButton instanceof HTMLElement
            ? window.getComputedStyle(searchButton)
            : null
        const buttonRadii = [
          buttonStyle?.borderTopLeftRadius,
          buttonStyle?.borderTopRightRadius,
          buttonStyle?.borderBottomRightRadius,
          buttonStyle?.borderBottomLeftRadius,
        ].map((value) => Number.parseFloat(value || '0'))
        const hasConnectedSearchIssue =
          !(searchButton instanceof HTMLElement) ||
          !isVisible(searchButton) ||
          !hasMinimumRadius(radii[0]) ||
          !hasSquareCorner(radii[1]) ||
          !hasSquareCorner(radii[2]) ||
          !hasMinimumRadius(radii[3]) ||
          !hasSquareCorner(buttonRadii[0]) ||
          !hasMinimumRadius(buttonRadii[1]) ||
          !hasMinimumRadius(buttonRadii[2]) ||
          !hasSquareCorner(buttonRadii[3]) ||
          !buttonRect ||
          Math.abs(inputRect.right - buttonRect.left) > 1.5 ||
          Math.abs(inputRect.top - buttonRect.top) > 1 ||
          Math.abs(inputRect.bottom - buttonRect.bottom) > 1
        if (hasConnectedSearchIssue) {
          failures.push({
            ...describe(node),
            reason: 'connected-search-control',
            width: Number(inputRect.width.toFixed(1)),
            height: Number(inputRect.height.toFixed(1)),
            borderRadius: style.borderRadius,
            radii,
            buttonRadii,
            seamGap: buttonRect
              ? Number((buttonRect.left - inputRect.right).toFixed(1))
              : null,
            topDelta: buttonRect
              ? Number((buttonRect.top - inputRect.top).toFixed(1))
              : null,
            bottomDelta: buttonRect
              ? Number((buttonRect.bottom - inputRect.bottom).toFixed(1))
              : null,
          })
        }
        continue
      }

      const hasRadiusIssue = radii.some((value) => !hasMinimumRadius(value))
      if (hasRadiusIssue) {
        const rect = node.getBoundingClientRect()
        failures.push({
          ...describe(node),
          width: Number(rect.width.toFixed(1)),
          height: Number(rect.height.toFixed(1)),
          borderRadius: style.borderRadius,
          radii,
        })
      }
    }
    return failures.slice(0, 20)
  })

  assert.deepEqual(
    issues,
    [],
    `${scenarioName} 可见输入控件圆角或组合接缝未达到 ERP 基线: ${JSON.stringify(issues)}`
  )
}

async function assertVisibleControlPlaceholdersFit(page, scenarioName) {
  const issues = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    const measureTextWidth = (text, font) => {
      if (!context) return 0
      context.font = font
      return context.measureText(text).width
    }
    const selectors = 'input[placeholder]:not([type="hidden"]), .ant-select-selection-placeholder'
    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom >= 0 &&
        rect.right >= 0 &&
        rect.top <= window.innerHeight &&
        rect.left <= window.innerWidth &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }
    const describe = (node, extra = {}) => {
      const owner =
        node.closest('.ant-input-affix-wrapper') ||
        node.closest('.ant-select') ||
        node.closest('.erp-source-import-picker') ||
        node
      const ownerRect = owner.getBoundingClientRect()
      const rect = node.getBoundingClientRect()
      const classes =
        typeof owner.className === 'string'
          ? owner.className.trim().split(/\s+/).filter(Boolean).slice(0, 5)
          : []
      return {
        className: classes.join(' '),
        placeholder: node.getAttribute('placeholder') || node.textContent?.trim() || '',
        inputWidth: Number(rect.width.toFixed(1)),
        ownerWidth: Number(ownerRect.width.toFixed(1)),
        ...extra,
      }
    }

    return Array.from(document.querySelectorAll(selectors))
      .filter((node) => isVisible(node))
      .filter((node) => !(node instanceof HTMLInputElement) || !node.value)
      .map((node) => {
        const placeholder = node.getAttribute('placeholder') || node.textContent?.trim() || ''
        if (!placeholder) return null
        const style = window.getComputedStyle(node)
        const borderX =
          Number.parseFloat(style.borderLeftWidth || '0') +
          Number.parseFloat(style.borderRightWidth || '0')
        const paddingX =
          Number.parseFloat(style.paddingLeft || '0') +
          Number.parseFloat(style.paddingRight || '0')
        // Chromium 161 对 input 的 clientWidth 已扣除内边距，统一按边框盒减边框与内边距计算文本可用宽。
        const available = Math.max(
          0,
          node.getBoundingClientRect().width - borderX - paddingX
        )
        const required = Math.ceil(
          measureTextWidth(placeholder, style.font) + 6
        )
        if (available >= required) return null
        return describe(node, {
          available,
          required,
          font: style.font,
        })
      })
      .filter(Boolean)
      .slice(0, 12)
  })

  assert.deepEqual(
    issues,
    [],
    `${scenarioName} 输入或下拉提示显示不全: ${JSON.stringify(issues)}`
  )
}

async function assertVisibleRoundedInputWrapperClipping(page, scenarioName) {
  const issues = await page.evaluate(() => {
    const ignoredAncestorSelector = [
      '.ant-picker-dropdown',
      '.ant-select-dropdown',
      '.ant-dropdown',
      '.ant-tooltip',
      '.ant-popover',
      '.ant-table-filter-dropdown',
      '.erp-print-shell',
      '.erp-print-paper',
      '.erp-material-contract-paper',
      '.erp-processing-contract-paper',
      '[data-server-pdf-root]',
    ].join(',')
    const wrapperSelector = [
      '.ant-input-affix-wrapper:not(.ant-input-textarea-affix-wrapper)',
      '.ant-input-number-affix-wrapper',
      '.ant-input-number:not(.ant-input-number-affix-wrapper > .ant-input-number)',
      '.ant-picker',
    ].join(',')
    const nestedInputSelector = [
      'input.ant-input',
      '.ant-input-number-input',
      '.ant-picker-input > input',
    ].join(',')

    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }

    const isTransparentBackground = (value) => {
      const normalized = String(value || '')
        .replace(/\s/g, '')
        .toLowerCase()
      return (
        normalized === 'transparent' ||
        normalized === 'rgba(0,0,0,0)' ||
        normalized === 'rgb(0,0,0,0)'
      )
    }

    const describe = (node, extra = {}) => {
      const classes =
        typeof node.className === 'string'
          ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 5)
          : []
      const rect = node.getBoundingClientRect()
      return {
        tagName: node.tagName,
        className: classes.join(' '),
        placeholder: node.getAttribute('placeholder') || '',
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        ...extra,
      }
    }

    const failures = []
    // Select 的圆角面板在 selector 上；容器刷底色会填满圆角外侧。
    for (const select of document.querySelectorAll('.ant-select')) {
      if (!isVisible(select) || select.closest(ignoredAncestorSelector)) continue
      const style = window.getComputedStyle(select)
      if (
        !isTransparentBackground(style.backgroundColor) ||
        style.backgroundImage !== 'none' ||
        style.boxShadow !== 'none'
      ) {
        failures.push(
          describe(select, {
            reason: 'select-container-paint',
            backgroundColor: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            boxShadow: style.boxShadow,
            borderRadius: style.borderRadius,
          })
        )
      }
    }
    const wrappers = Array.from(document.querySelectorAll(wrapperSelector))
    for (const wrapper of wrappers) {
      if (!(wrapper instanceof HTMLElement)) continue
      if (!isVisible(wrapper)) continue
      if (wrapper.closest(ignoredAncestorSelector)) continue

      const wrapperStyle = window.getComputedStyle(wrapper)
      const wrapperOverflow = [
        wrapperStyle.overflow,
        wrapperStyle.overflowX,
        wrapperStyle.overflowY,
      ].map((value) => String(value || '').toLowerCase())
      const clipsChildren = wrapperOverflow.some((value) =>
        ['hidden', 'clip'].includes(value)
      )
      if (!clipsChildren) {
        failures.push(
          describe(wrapper, {
            reason: 'wrapper-overflow',
            overflow: wrapperStyle.overflow,
            overflowX: wrapperStyle.overflowX,
            overflowY: wrapperStyle.overflowY,
            borderRadius: wrapperStyle.borderRadius,
          })
        )
        continue
      }

      const input = Array.from(
        wrapper.querySelectorAll(nestedInputSelector)
      ).find((node) => node instanceof HTMLElement && isVisible(node))
      if (!input) continue

      const inputStyle = window.getComputedStyle(input)
      if (!isTransparentBackground(inputStyle.backgroundColor)) {
        failures.push(
          describe(input, {
            reason: 'nested-input-background',
            wrapperClassName:
              typeof wrapper.className === 'string'
                ? wrapper.className
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 5)
                    .join(' ')
                : '',
            backgroundColor: inputStyle.backgroundColor,
            borderRadius: inputStyle.borderRadius,
          })
        )
      }
    }
    return failures.slice(0, 20)
  })

  assert.deepEqual(
    issues,
    [],
    `${scenarioName} 圆角输入控件内层背景或裁剪会遮挡视觉圆角: ${JSON.stringify(issues)}`
  )
}

async function assertVisibleInputFocusRingNotClipped(page, scenarioName) {
  const { metrics, resting } = await page.evaluate(async () => {
    const ignoredAncestorSelector = [
      '.ant-picker-dropdown',
      '.ant-select-dropdown',
      '.ant-dropdown',
      '.ant-tooltip',
      '.ant-popover',
      '.ant-table-filter-dropdown',
      '.erp-print-shell',
      '.erp-print-paper',
      '.erp-material-contract-paper',
      '.erp-processing-contract-paper',
      '[data-server-pdf-root]',
    ].join(',')
    const focusTargetSelector = [
      'input.ant-input:not([type="hidden"])',
      'textarea.ant-input',
      '.ant-input-number-input',
      '.ant-picker-input > input',
      '.ant-select-selection-search-input',
    ].join(',')

    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }

    const focusOwnerOf = (node) => {
      const select = node.closest('.ant-select')
      const selector = select?.querySelector('.ant-select-selector')
      // AutoComplete renders its custom Input as the visible border owner.
      if (selector instanceof HTMLElement && !select.matches('.ant-select-auto-complete.ant-select-customize-input')) return selector
      const compactGroup = node.parentElement?.matches('.ant-space-compact')
        ? node.parentElement
        : null
      if (compactGroup) {
        const style = window.getComputedStyle(compactGroup)
        if (
          ['hidden', 'clip'].includes(style.overflowX) &&
          ['hidden', 'clip'].includes(style.overflowY)
        ) {
          return compactGroup
        }
      }
      return (
        node.closest('.ant-input-affix-wrapper') ||
        node.closest('.ant-input-number-affix-wrapper') ||
        node.closest('.ant-input-number') ||
        node.closest('.ant-picker') ||
        node
      )
    }

    const describeNode = (node, owner) => {
      const ownerRect = owner.getBoundingClientRect()
      const container =
        owner.closest(
          '.ant-form-item-control-input-content, .ant-form-item-control, .ant-form-item'
        ) || owner.parentElement
      const containerRect = container?.getBoundingClientRect()
      const ownerStyle = window.getComputedStyle(owner)
      const outlineLayer = owner.matches('.ant-space-compact')
        ? window.getComputedStyle(owner, '::after')
        : null
      const hasOverlayOutline =
        outlineLayer &&
        outlineLayer.content !== 'none' &&
        outlineLayer.position === 'absolute' &&
        ['top', 'right', 'bottom', 'left'].every(
          (edge) => outlineLayer[edge] === '0px'
        )
      const focusStyle = hasOverlayOutline ? outlineLayer : ownerStyle
      const nodeStyle = window.getComputedStyle(node)
      const classes =
        typeof owner.className === 'string'
          ? owner.className.trim().split(/\s+/).filter(Boolean).slice(0, 6)
          : []
      return {
        tagName: owner.tagName,
        className: classes.join(' '),
        selectClassName: String(owner.closest('.ant-select')?.className || ''),
        targetTagName: node.tagName,
        targetClassName: String(node.className || '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 6)
          .join(' '),
        placeholder: node.getAttribute('placeholder') || '',
        text: String(owner.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        formClassName: String(
          owner.closest('form, .erp-business-form, .erp-business-action-form')
            ?.className || ''
        ),
        modalClassName: String(owner.closest('.ant-modal')?.className || ''),
        width: Number(ownerRect.width.toFixed(1)),
        height: Number(ownerRect.height.toFixed(1)),
        left: Number(ownerRect.left.toFixed(1)),
        right: Number(ownerRect.right.toFixed(1)),
        containerClassName: String(container?.className || '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 6)
          .join(' '),
        containerWidth: containerRect
          ? Number(containerRect.width.toFixed(1))
          : null,
        containerLeft: containerRect
          ? Number(containerRect.left.toFixed(1))
          : null,
        containerRight: containerRect
          ? Number(containerRect.right.toFixed(1))
          : null,
        borderColor: focusStyle.borderColor,
        expectedFocusBorder: getComputedStyle(document.documentElement).getPropertyValue('--erp-primary').trim(),
        boxShadow: focusStyle.boxShadow,
        outlineStyle: focusStyle.outlineStyle,
        outlineWidth: focusStyle.outlineWidth,
        overflow: ownerStyle.overflow,
        overflowX: ownerStyle.overflowX,
        overflowY: ownerStyle.overflowY,
        targetContained: (() => {
          const rect = node.getBoundingClientRect()
          return (
            rect.left >= ownerRect.left &&
            rect.right <= ownerRect.right &&
            rect.top >= ownerRect.top &&
            rect.bottom <= ownerRect.bottom
          )
        })(),
        targetBorderColor: nodeStyle.borderColor,
        targetBoxShadow: nodeStyle.boxShadow,
        targetBorderRadius: nodeStyle.borderRadius,
        targetBorderWidth: nodeStyle.borderWidth,
        targetPadding: nodeStyle.padding,
        targetBackground: nodeStyle.backgroundColor,
        targetOutlineWidth: nodeStyle.outlineWidth,
        isAffixInput: node.matches('.ant-input-affix-wrapper > input'),
        activeTagName: document.activeElement?.tagName || '',
        activeClassName: String(document.activeElement?.className || ''),
        theme: document.documentElement.dataset.erpTheme || 'light',
      }
    }

    const visible = Array.from(document.querySelectorAll(focusTargetSelector))
      .filter((node) => node instanceof HTMLElement)
      .filter(isVisible)
      .filter((node) => !node.closest(ignoredAncestorSelector))
      .filter((node) => !node.disabled)

    // 聚焦后能看到焦点环，不代表静止时能看出哪里可填。先读取所有普通编辑框的真实外壳。
    const borders = new Map()
    for (const node of visible) {
      if (!node.closest('.erp-business-form-page, .erp-business-action-form, .erp-business-form, .erp-business-action-modal, .erp-task-action-drawer')) continue
      if (node.readOnly && !node.closest('.ant-select, .ant-picker')) continue
      if (node.closest('.ant-form-item-has-error, .ant-form-item-has-warning, .ant-select-disabled, .ant-picker-disabled, .ant-input-number-disabled')) continue
      const owner = focusOwnerOf(node)
      if (!isVisible(owner) || owner.matches(':hover, :focus-within')) continue
      const style = window.getComputedStyle(owner)
      const key = [style.borderWidth, style.borderStyle, style.borderColor, style.backgroundColor].join('/')
      if (!borders.has(key)) {
        borders.set(key, {
          field: node.getAttribute('aria-label') || node.id || owner.className,
          background: style.backgroundColor,
          sides: ['Top', 'Right', 'Bottom', 'Left'].map((side) => ({
            width: parseFloat(style[`border${side}Width`]),
            style: style[`border${side}Style`],
            color: style[`border${side}Color`],
          })),
        })
      }
    }
    const targets = visible.filter((node) => !node.readOnly)
    const checked = []
    const seenOwners = new Set()
    const previousActive = document.activeElement
    for (const node of targets) {
      const owner = focusOwnerOf(node)
      if (!(owner instanceof HTMLElement)) continue
      if (!isVisible(owner)) continue
      if (seenOwners.has(owner)) continue
      seenOwners.add(owner)
      node.focus({ preventScroll: true })
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await Promise.all(owner.getAnimations({ subtree: true })
        .filter((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})))
      if (
        document.activeElement !== node &&
        document.activeElement !== owner &&
        !owner.contains(document.activeElement) &&
        !owner.matches(':focus-within')
      ) {
        continue
      }
      checked.push(describeNode(node, owner))
      if (checked.length >= 24) break
    }
    if (previousActive instanceof HTMLElement) {
      previousActive.focus({ preventScroll: true })
    }
    return { metrics: checked, resting: [...borders.values()] }
  })

  for (const { field, background, sides } of resting) {
    const surface = parseRgb(background)
    for (const side of sides) {
      const ink = parseRgb(side.color)
      assert(side.width >= 1 && side.style === 'solid' && ink && surface && getContrastRatio(ink, surface) >= 3,
        `${scenarioName} ${field} 未聚焦时应有完整清晰的输入边框：${JSON.stringify({ background, side })}`)
    }
  }

  const focusIssues = metrics.filter((item) => {
    const boxShadow = String(item.boxShadow || '').toLowerCase()
    const outlineStyle = String(item.outlineStyle || '').toLowerCase()
    const outlineWidth = Number.parseFloat(item.outlineWidth || '0')
    const hasVisibleOutline =
      outlineStyle !== '' && outlineStyle !== 'none' && outlineWidth > 0
    return !boxShadow.includes('inset') && !hasVisibleOutline
  })

  if (metrics.length === 0) return
  assert.deepEqual(
    focusIssues,
    [],
    `${scenarioName} 输入控件焦点环应在控件内部完整绘制，避免被圆角或滚动容器裁切: ${JSON.stringify(
      focusIssues
    )}`
  )
  const containmentIssues = metrics.filter((item) => {
    if (
      item.containerLeft === null ||
      item.containerRight === null ||
      item.containerWidth === null
    ) {
      return false
    }
    return (
      item.left < item.containerLeft - 1 ||
      item.right > item.containerRight + 1 ||
      item.width > item.containerWidth + 1
    )
  })
  assert.deepEqual(
    containmentIssues,
    [],
    `${scenarioName} 输入控件 focus 后必须完整落在 Form.Item 内容盒内，不能出现右边框被父容器裁切或撑出可见区域: ${JSON.stringify(
      containmentIssues
    )}`
  )
  metrics.forEach((item) => {
    if (item.isAffixInput) {
      assertAffixInputMetric(
        {
          ...item,
          radii: item.targetBorderRadius.split(' '),
          borderWidth: item.targetBorderWidth,
          padding: item.targetPadding,
          background: item.targetBackground,
          boxShadow: item.targetBoxShadow,
          outlineWidth: item.targetOutlineWidth,
          contained: item.targetContained,
        },
        scenarioName
      )
    }
    assert(
      isAcceptedFocusBorder(item),
      `${scenarioName} 输入控件 focus 边框未统一到当前主题色: ${JSON.stringify(item)}`
    )
    assertNoUnconfiguredFocusStyle(item, scenarioName)
  })
}

async function assertVisibleInputTextVerticalRhythm(page, scenarioName) {
  const metrics = await page.evaluate(() => {
    const ignoredAncestorSelector = [
      '.ant-picker-dropdown',
      '.ant-select-dropdown',
      '.ant-dropdown',
      '.ant-tooltip',
      '.ant-popover',
      '.ant-table-filter-dropdown',
      '.erp-print-shell',
      '.erp-print-paper',
      '.erp-material-contract-paper',
      '.erp-processing-contract-paper',
      '[data-server-pdf-root]',
    ].join(',')
    const scopeSelector = [
      '.erp-search-input',
      '.erp-business-form',
      '.erp-business-action-form',
      '.erp-filter-popover-panel',
      '.erp-login-card',
    ].join(',')
    const controlSelector = [
      '.ant-input-affix-wrapper:not(.ant-input-textarea-affix-wrapper)',
      'input.ant-input:not([type="hidden"]):not(.erp-item-field-unit-suffix)',
      // Custom Input supplies AutoComplete's typography and border; inspect that Input below.
      '.ant-select-single:not(.ant-select-auto-complete.ant-select-customize-input) .ant-select-selector',
    ].join(',')

    const numberFromPx = (value) => {
      const parsed = Number.parseFloat(String(value || ''))
      return Number.isFinite(parsed) ? parsed : null
    }

    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }

    const describeNode = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return {
        tagName: node.tagName,
        className: String(node.className || '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 6)
          .join(' '),
        top: Number(rect.top.toFixed(2)),
        bottom: Number(rect.bottom.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        center: Number(((rect.top + rect.bottom) / 2).toFixed(2)),
        display: style.display,
        alignItems: style.alignItems,
        heightCss: style.height,
        lineHeight: style.lineHeight,
        whiteSpace: style.whiteSpace,
        paddingTop: style.paddingTop,
        paddingBottom: style.paddingBottom,
        borderTopWidth: style.borderTopWidth,
        borderBottomWidth: style.borderBottomWidth,
      }
    }

    return Array.from(document.querySelectorAll(controlSelector))
      .filter((node) => node instanceof HTMLElement)
      .filter(isVisible)
      .filter((node) => node.closest(scopeSelector))
      .filter((node) => !node.closest(ignoredAncestorSelector))
      .filter(
        (node) =>
          !(
            node.matches('input.ant-input') &&
            node.closest(
              '.ant-input-affix-wrapper:not(.ant-input-textarea-affix-wrapper)'
            )
          )
      )
      .map((owner) => {
        const ownerStyle = window.getComputedStyle(owner)
        const ownerHeight = numberFromPx(ownerStyle.height)
        const ownerInnerHeight =
          ownerHeight === null
            ? null
            : ownerHeight -
              (numberFromPx(ownerStyle.borderTopWidth) || 0) -
              (numberFromPx(ownerStyle.borderBottomWidth) || 0)
        const ownerMinHeight = numberFromPx(ownerStyle.minHeight)
        const ownerMinInnerHeight = ownerMinHeight === null
          ? null
          : ownerMinHeight -
            (numberFromPx(ownerStyle.borderTopWidth) || 0) -
            (numberFromPx(ownerStyle.borderBottomWidth) || 0)
        const isReferenceSelect = Boolean(
          owner.matches('.ant-select-selector') &&
          owner.closest('.ant-select')?.classList.contains('app-select--reference')
        )
        const affixInput = owner.matches('.ant-input-affix-wrapper')
          ? owner.querySelector('input.ant-input')
          : null
        const affixSuffixNodes = owner.matches('.ant-input-affix-wrapper')
          ? Array.from(owner.querySelectorAll('.ant-input-suffix')).filter(
              (node) => node instanceof HTMLElement && isVisible(node)
            )
          : []
        const directInput = owner.matches('input.ant-input') ? owner : null
        const selectedItem = owner.matches('.ant-select-selector')
          ? owner.querySelector('.ant-select-selection-item')
          : null
        const hasClosedSelection = Boolean(
          selectedItem?.textContent?.trim() &&
          !owner.closest('.ant-select')?.classList.contains('ant-select-open')
        )
        const selectTextNodes = owner.matches('.ant-select-selector')
          ? Array.from(
              owner.querySelectorAll(
                hasClosedSelection
                  ? '.ant-select-selection-item'
                  : '.ant-select-selection-item, .ant-select-selection-placeholder, .ant-select-selection-search, .ant-select-selection-search-input'
              )
            ).filter((node) => node instanceof HTMLElement && isVisible(node))
          : []
        return {
          owner: describeNode(owner),
          isReferenceSelect,
          ownerMinInnerHeight,
          referenceTextClipped: isReferenceSelect && Array.from(
            owner.querySelectorAll('.app-select__reference-name')
          ).some((node) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1),
          ownerInnerHeight:
            ownerInnerHeight === null
              ? null
              : Number(ownerInnerHeight.toFixed(2)),
          affixInput: affixInput ? describeNode(affixInput) : null,
          affixSuffixNodes: affixSuffixNodes.map(describeNode),
          directInput: directInput ? describeNode(directInput) : null,
          selectTextNodes: selectTextNodes.map(describeNode),
          formClassName: String(owner.closest(scopeSelector)?.className || ''),
          text: String(owner.closest('.ant-form-item')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80),
        }
      })
  })

  const issues = metrics.filter((item) => {
    const ownerDisplay = String(item.owner.display || '')
    if (
      (ownerDisplay === 'flex' || ownerDisplay === 'inline-flex') &&
      item.owner.alignItems !== 'center'
    ) {
      return true
    }

    if (item.affixInput) {
      const centerDelta = Math.abs(item.affixInput.center - item.owner.center)
      const inputHeight = Number.parseFloat(item.affixInput.heightCss || '0')
      const inputLineHeight = Number.parseFloat(
        item.affixInput.lineHeight || '0'
      )
      if (centerDelta > 1.5) return true
      if (inputHeight > 0 && inputLineHeight > inputHeight + 1) return true
      if (
        item.ownerInnerHeight !== null &&
        inputLineHeight > 0 &&
        Math.abs(inputLineHeight - item.ownerInnerHeight) > 1.5
      ) {
        return true
      }
    }

    if (item.affixSuffixNodes.length > 0) {
      return item.affixSuffixNodes.some((node) => {
        const centerDelta = Math.abs(node.center - item.owner.center)
        return centerDelta > 1.5
      })
    }

    if (item.directInput && item.ownerInnerHeight !== null) {
      const inputLineHeight = Number.parseFloat(
        item.directInput.lineHeight || '0'
      )
      return (
        inputLineHeight > 0 &&
        Math.abs(inputLineHeight - item.ownerInnerHeight) > 1.5
      )
    }

    if (item.selectTextNodes.length > 0 && item.ownerInnerHeight !== null) {
      if (item.referenceTextClipped) return true
      if (item.isReferenceSelect && !(item.ownerMinInnerHeight > 0)) return true
      return item.selectTextNodes.some((node) => {
        const centerDelta = Math.abs(node.center - item.owner.center)
        const lineHeight = Number.parseFloat(node.lineHeight || '0')
        if (centerDelta > 1.5) return true
        if (!item.isReferenceSelect && node.className.includes('ant-select-selection-item') && node.whiteSpace !== 'nowrap') return true
        if (node.top < item.owner.top - 1 || node.bottom > item.owner.bottom + 1) return true
        // 业务引用可自动增高；搜索光标仍按控件最小高度保持单行。
        const referenceLabel = item.isReferenceSelect &&
          (node.className.includes('ant-select-selection-item') ||
            node.className.includes('ant-select-selection-placeholder'))
        if (referenceLabel) return lineHeight > node.height + 1.5
        const expectedLineHeight = item.isReferenceSelect
          ? item.ownerMinInnerHeight
          : item.ownerInnerHeight
        return (
          lineHeight > 0 && expectedLineHeight !== null &&
          Math.abs(lineHeight - expectedLineHeight) > 1.5
        )
      })
    }

    return false
  })

  assert.deepEqual(
    issues,
    [],
    `${scenarioName} 控件文字与 caret 应垂直居中；普通单选保持单行，业务引用文字完整落在控件内: ${JSON.stringify(
      issues
    )}`
  )
}

async function assertVisibleBusinessFormControlHeight(page, scenarioName) {
  const issues = await page.evaluate(() => {
    const formSelector = '.erp-business-form, .erp-business-action-form, form:has(.erp-business-textarea)'
    const candidateSelector = [
      '.ant-input-affix-wrapper:not(.ant-input-textarea-affix-wrapper)',
      '.ant-input-number-affix-wrapper',
      '.ant-input-number:not(.ant-input-number-affix-wrapper > .ant-input-number)',
      '.ant-picker',
      '.ant-select-single',
      'input.ant-input:not([type="hidden"])',
      'textarea.erp-business-textarea',
      '.erp-business-textarea textarea',
    ].join(',')
    const ignoredAncestorSelector = [
      '.ant-picker-dropdown',
      '.ant-select-dropdown',
      '.ant-dropdown',
      '.ant-tooltip',
      '.ant-popover',
      '.ant-table-filter-dropdown',
      '.erp-print-shell',
      '.erp-print-paper',
      '.erp-material-contract-paper',
      '.erp-processing-contract-paper',
      '[data-server-pdf-root]',
    ].join(',')

    const isVisible = (node) => {
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }

    const getLayoutHeight = (node) => Number(node.offsetHeight || 0)

    const describe = (node, form, expectedHeight) => {
      const classes =
        typeof node.className === 'string'
          ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 5)
          : []
      return {
        tagName: node.tagName,
        className: classes.join(' '),
        ariaLabel:
          node.getAttribute('aria-label') ||
          node.querySelector('[aria-label]')?.getAttribute('aria-label') ||
          '',
        placeholder: node.getAttribute('placeholder') || '',
        type: node.getAttribute('type') || '',
        parentClassName:
          typeof node.parentElement?.className === 'string'
            ? node.parentElement.className
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 5)
                .join(' ')
            : '',
        formClassName:
          typeof form.className === 'string'
            ? form.className
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 5)
                .join(' ')
            : '',
        expectedHeight,
        height: Number(getLayoutHeight(node).toFixed(1)),
        computedHeight: window.getComputedStyle(node).height,
      }
    }

    const forms = Array.from(document.querySelectorAll(formSelector))
    const failures = []
    for (const form of forms) {
      if (!(form instanceof HTMLElement)) continue
      if (!isVisible(form)) continue
      // Custom properties preserve max()/calc(); let the browser resolve the token in the form's scope.
      const heightProbe = document.createElement('div')
      heightProbe.style.cssText =
        'position:absolute;visibility:hidden;pointer-events:none;box-sizing:content-box;padding:0;border:0;min-height:0;max-height:none;height:var(--erp-control-height, var(--erp-form-control-height, 36px))'
      form.append(heightProbe)
      const expectedHeight = Number.parseFloat(
        window.getComputedStyle(heightProbe).height
      )
      heightProbe.remove()
      if (!Number.isFinite(expectedHeight) || expectedHeight <= 0) {
        throw new Error('业务表单控件高度 token 未解析为正数')
      }
      const candidates = Array.from(form.querySelectorAll(candidateSelector))
      for (const node of candidates) {
        if (!(node instanceof HTMLElement)) continue
        if (!isVisible(node)) continue
        if (node.closest(ignoredAncestorSelector)) continue
        if (
          node.matches('input') &&
          node.closest(
            '.ant-input-affix-wrapper, .ant-input-number, .ant-picker, .ant-select'
          )
        ) {
          continue
        }
        if (
          node.matches('input[type="checkbox"], input[type="radio"]')
        ) {
          continue
        }
        let controlExpectedHeight = expectedHeight
        let heightOwner = node
        if (node.matches('textarea')) {
          const style = getComputedStyle(node)
          heightOwner = node.closest('.ant-input-textarea-affix-wrapper') || node
          const outerStyle = getComputedStyle(heightOwner)
          const lineHeight = parseFloat(style.lineHeight)
          const rows = Number(style.getPropertyValue('--erp-textarea-rows')) || 2
          const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) +
            (heightOwner === node ? 0 : parseFloat(outerStyle.borderTopWidth) + parseFloat(outerStyle.borderBottomWidth))
          const padding = Math.max(0, (expectedHeight - borders - lineHeight) / 2)
          const count = node.closest('.ant-input-textarea-show-count')?.querySelector('.ant-input-data-count')
          const bottomPadding = count && isVisible(count)
            ? Math.max(30, parseFloat(style.fontSize) * 1.8)
            : padding
          // 独立测量文字所需空间，避免把错误留白或截断后的框高当作期望值。
          const probe = node.cloneNode()
          probe.removeAttribute('id')
          probe.removeAttribute('name')
          probe.className = ''
          probe.setAttribute('aria-hidden', 'true')
          probe.tabIndex = -1
          Object.assign(probe.style, {
            position: 'absolute',
            visibility: 'hidden',
            pointerEvents: 'none',
            width: style.width,
            height: '0px',
            minHeight: '0px',
            maxHeight: 'none',
            boxSizing: style.boxSizing,
            borderWidth: style.borderWidth,
            borderStyle: 'solid',
            font: style.font,
            letterSpacing: style.letterSpacing,
            textIndent: style.textIndent,
            whiteSpace: style.whiteSpace,
            wordBreak: style.wordBreak,
            overflowWrap: style.overflowWrap,
            paddingLeft: style.paddingLeft,
            paddingRight: style.paddingRight,
            paddingTop: '0px',
            paddingBottom: '0px',
            overflow: 'hidden',
          })
          probe.value = node.value || node.placeholder || ''
          document.body.append(probe)
          const contentHeight = probe.scrollHeight
          probe.remove()
          controlExpectedHeight = Math.max(rows * lineHeight, contentHeight) + padding + bottomPadding + borders
          if (!Number.isFinite(controlExpectedHeight) ||
            Math.abs(parseFloat(style.paddingTop) - padding) > 1 ||
            Math.abs(parseFloat(style.paddingBottom) - bottomPadding) > 1 ||
            node.scrollHeight > node.clientHeight + 1) {
            failures.push({ ...describe(node, form, controlExpectedHeight), reason: '文本域留白应沿用标准框高并完整容纳内容和字数提示' })
            continue
          }
        }
        const referenceName = node.matches('.app-select--reference.ant-select-single')
          ? node.querySelector('.app-select__reference-name')
          : null
        if (referenceName) {
          const selector = node.querySelector('.ant-select-selector')
          const nameStyle = window.getComputedStyle(referenceName)
          const nameBox = referenceName.getBoundingClientRect()
          const selectorStyle = selector && window.getComputedStyle(selector)
          const selectorBox = selector?.getBoundingClientRect()
          const lineHeight = Number.parseFloat(nameStyle.lineHeight)
          const borderHeight = selectorStyle
            ? Number.parseFloat(selectorStyle.borderTopWidth) + Number.parseFloat(selectorStyle.borderBottomWidth)
            : NaN
          // 名称多出的行高叠加标准框高；来源锁定的无边框值仍使用自身边框厚度。
          controlExpectedHeight = Math.max(expectedHeight, expectedHeight + nameBox.height - lineHeight + borderHeight - 2)
          if (!selectorBox || !Number.isFinite(controlExpectedHeight) || nameStyle.whiteSpace !== 'normal' ||
            referenceName.scrollWidth > referenceName.clientWidth + 1 || referenceName.scrollHeight > referenceName.clientHeight + 1 ||
            nameBox.top < selectorBox.top - 1 || nameBox.bottom > selectorBox.bottom + 1) {
            failures.push({ ...describe(node, form, controlExpectedHeight), reason: '业务引用名称未完整显示在控件内' })
            continue
          }
        }
        const height = getLayoutHeight(heightOwner)
        if (Math.abs(height - controlExpectedHeight) > 1) {
          failures.push({ ...describe(node, form, controlExpectedHeight), height, ownerClassName: heightOwner.className })
        }
      }
    }
    return failures.slice(0, 20)
  })

  assert.deepEqual(
    issues,
    [],
    `${scenarioName} 业务表单单行输入控件高度未统一: ${JSON.stringify(issues)}`
  )
}

async function assertVisibleDateFilterGeometry(page, scenarioName) {
  const issues = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.erp-filter-date-trigger'
      ),
    ].flatMap((element) => {
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return []
      const style = getComputedStyle(element)
      const text = element.querySelector('.erp-filter-date-trigger__text').getBoundingClientRect()
      const value = element.querySelector('.erp-filter-date-trigger__value')
      const chrome = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((total, key) => total + parseFloat(style[key]), 0)
      const expected = Math.max(parseFloat(style.minHeight), text.height + chrome)
      return Math.abs(rect.height - expected) <= 1 && value.scrollWidth <= value.clientWidth + 1
        ? []
        : [
            {
              className: element.className,
              height: rect.height,
              expected,
              valueWidth: value.clientWidth,
              valueScrollWidth: value.scrollWidth,
              flexBasis: style.flexBasis,
              direction: getComputedStyle(element.parentElement).flexDirection,
            },
          ]
    })
  )
  assert.deepEqual(
    issues,
    [],
    `${scenarioName} 日期筛选控件不能随纵向 flex 被拉长: ${JSON.stringify(issues)}`
  )
}

async function assertMobileEditableInputSize(page, scenarioName) {
  const metrics = await page.evaluate(() =>
    [...document.querySelectorAll('input, textarea, select')]
      .filter((element) => {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility === 'visible' &&
          !element.disabled &&
          !element.readOnly &&
          !element.matches(
            'input[type="hidden"], input[type="radio"], input[type="checkbox"], input[type="file"], input[type="range"], input[type="button"], input[type="submit"]'
          )
        )
      })
      .map((element) => ({
        tag: element.tagName,
        id: element.id,
        placeholder: element.getAttribute('placeholder'),
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        focused: document.activeElement === element,
      }))
  )
  const undersized = metrics.filter((metric) => metric.fontSize < 16)
  assert.deepEqual(
    undersized,
    [],
    `${scenarioName} 手机可编辑输入框字号须至少 16px，避免 iPhone 聚焦时自动缩放: ${JSON.stringify(undersized)}`
  )
  return metrics
}

export {
  assertMobileEditableInputSize,
  assertVisibleDateFilterGeometry,
  assertVisibleAffixInputIsolation,
  assertVisibleInputControlRadius,
  assertVisibleControlPlaceholdersFit,
  assertVisibleRoundedInputWrapperClipping,
  assertVisibleInputFocusRingNotClipped,
  assertVisibleInputTextVerticalRhythm,
  assertVisibleBusinessFormControlHeight,
}

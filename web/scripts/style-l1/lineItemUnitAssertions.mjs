import { clickLineItemAction } from './lineEditorActions.mjs'

export function createLineItemUnitAssertions({ assert }) {
  const assertLineQuantityUnitSuffix = async (
    modal,
    { label, expectedText, scenarioName }
  ) => {
    let metrics = null
    for (let attempt = 0; attempt < 20; attempt += 1) {
      metrics = await modal.evaluate(
        (node, args) => {
          const isVisible = (element) => {
            if (!(element instanceof HTMLElement)) return false
            const rect = element.getBoundingClientRect()
            const style = window.getComputedStyle(element)
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              style.display !== 'none' &&
              style.visibility !== 'hidden'
            )
          }
          const field = Array.from(
            node.querySelectorAll('.ant-form-item')
          ).find((item) => {
            const labelText =
              item
                .querySelector('.ant-form-item-label label')
                ?.textContent?.replace(/\s+/g, ' ')
                .trim() || ''
            const itemText = item.textContent?.replace(/\s+/g, ' ').trim() || ''
            return (
              (labelText.includes(args.label) ||
                itemText.includes(args.label)) &&
              item.querySelector('.erp-item-field-with-unit')
            )
          })
          const wrapper = field?.querySelector('.erp-item-field-with-unit')
          const suffix = field?.querySelector('.erp-item-field-unit-suffix')
          const input = wrapper?.querySelector(
            '.ant-input:not(.erp-item-field-unit-suffix), .ant-input-number'
          )
          const fieldRect = field?.getBoundingClientRect()
          const wrapperRect = wrapper?.getBoundingClientRect()
          const inputRect = input?.getBoundingClientRect()
          const suffixRect = suffix?.getBoundingClientRect()
          return {
            label: args.label,
            expectedText: args.expectedText,
            hasField: Boolean(field),
            unitWrapperCount: node.querySelectorAll('.erp-item-field-with-unit')
              .length,
            unitSuffixCount: node.querySelectorAll(
              '.erp-item-field-unit-suffix'
            ).length,
            fieldVisible: isVisible(field),
            wrapperVisible: isVisible(wrapper),
            inputVisible: isVisible(input),
            suffixVisible: isVisible(suffix),
            suffixValue: suffix?.textContent?.trim() || '',
            suffixAria: suffix?.getAttribute('aria-label') || '',
            fieldClientWidth: field?.clientWidth || 0,
            fieldScrollWidth: field?.scrollWidth || 0,
            fieldWidth: fieldRect?.width || 0,
            wrapperWidth: wrapperRect?.width || 0,
            inputWidth: inputRect?.width || 0,
            suffixWidth: suffixRect?.width || 0,
            suffixClientWidth: suffix?.clientWidth || 0,
            suffixScrollWidth: suffix?.scrollWidth || 0,
            inputRight: inputRect?.right || 0,
            suffixLeft: suffixRect?.left || 0,
            suffixRight: suffixRect?.right || 0,
            wrapperRight: wrapperRect?.right || 0,
          }
        },
        { label, expectedText }
      )
      if (
        metrics.hasField &&
        metrics.fieldVisible &&
        metrics.wrapperVisible &&
        metrics.inputVisible &&
        metrics.suffixVisible
      ) {
        break
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 100)
      })
    }
    assert(
      metrics.hasField &&
        metrics.fieldVisible &&
        metrics.wrapperVisible &&
        metrics.inputVisible &&
        metrics.suffixVisible,
      `${scenarioName} ${label} 应显示单位后缀: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.suffixValue,
      expectedText,
      `${scenarioName} ${label} 单位后缀应显示可读单位而不是裸 ID: ${JSON.stringify(
        metrics
      )}`
    )
    assert.equal(
      metrics.suffixAria,
      `单位 ${expectedText}`,
      `${scenarioName} ${label} 单位后缀缺少可访问名称: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.inputWidth >= 96 &&
        metrics.suffixWidth > 0 &&
        metrics.suffixScrollWidth <= metrics.suffixClientWidth + 1 &&
        metrics.suffixLeft >= metrics.inputRight - 1 &&
        metrics.suffixRight <= metrics.wrapperRight + 1,
      `${scenarioName} ${label} 单位后缀挤压或错位: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.fieldScrollWidth <= metrics.fieldClientWidth + 1,
      `${scenarioName} ${label} 单位后缀造成字段横向溢出: ${JSON.stringify(
        metrics
      )}`
    )
  }

  const assertLineSourceSummaryReadableUnit = async (
    modal,
    { label, expectedText, scenarioName }
  ) => {
    const metrics = await modal.evaluate(
      (node, args) => {
        const fields = Array.from(node.querySelectorAll('.ant-form-item'))
          .filter((item) => {
            const labelText =
              item
                .querySelector('.ant-form-item-label label')
                ?.textContent?.replace(/\s+/g, ' ')
                .trim() || ''
            return labelText.includes(args.label)
          })
          .map((item) => ({
            value:
              item.querySelector('input')?.value ||
              item
                .querySelector('.ant-form-item-control-input-content')
                ?.textContent?.replace(/\s+/g, ' ')
                .trim() ||
              '',
          }))
        return {
          label: args.label,
          expectedText: args.expectedText,
          fieldCount: fields.length,
          values: fields.map((field) => field.value),
        }
      },
      { label, expectedText }
    )
    assert(
      metrics.fieldCount > 0 &&
        metrics.values.some((value) => value.includes(expectedText)),
      `${scenarioName} ${label} 应显示可读单位: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.values.every((value) => !/单位\s*#\d+/.test(value)),
      `${scenarioName} ${label} 不应显示裸单位 ID: ${JSON.stringify(metrics)}`
    )
  }

  const assertLineAmountCalculation = async (
    modal,
    {
      quantityLabel,
      unitPriceLabel,
      amountLabel,
      quantity,
      unitPrice,
      expected,
      scenarioName,
    }
  ) => {
    const inputForLabel = (label) =>
      modal
        .locator('.ant-form-item')
        .filter({ hasText: label })
        .locator('input:not(.erp-item-field-unit-suffix)')
        .first()

    await inputForLabel(quantityLabel).fill(quantity)
    await inputForLabel(unitPriceLabel).fill(unitPrice)

    let metrics = null
    for (let attempt = 0; attempt < 20; attempt += 1) {
      metrics = await modal.evaluate(
        (node, args) => {
          const field = Array.from(
            node.querySelectorAll('.ant-form-item')
          ).find((item) => {
            const labelText =
              item
                .querySelector('.ant-form-item-label label')
                ?.textContent?.replace(/\s+/g, ' ')
                .trim() || ''
            return labelText.includes(args.amountLabel)
          })
          const input = field?.querySelector(
            'input:not(.erp-item-field-unit-suffix)'
          )
          const fieldRect = field?.getBoundingClientRect()
          return {
            amountLabel: args.amountLabel,
            expected: args.expected,
            hasField: Boolean(field),
            fieldVisible: Boolean(
              fieldRect && fieldRect.width > 0 && fieldRect.height > 0
            ),
            inputValue: input?.value || '',
            inputDisabled: Boolean(input?.disabled),
            inputReadOnly: Boolean(input?.readOnly),
          }
        },
        { amountLabel, expected }
      )
      if (metrics.inputValue === expected) {
        break
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 100)
      })
    }

    assert(
      metrics.hasField && metrics.fieldVisible,
      `${scenarioName} ${amountLabel} 字段应可见: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.inputValue,
      expected,
      `${scenarioName} ${amountLabel} 应按数量和单价计算: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.inputDisabled || metrics.inputReadOnly,
      `${scenarioName} ${amountLabel} 应保持自动计算只读: ${JSON.stringify(metrics)}`
    )
  }

  const assertLineQuantityPrecisionBlocksAmount = async (
    modal,
    {
      quantityLabel,
      unitPriceLabel,
      amountLabel,
      quantity,
      unitPrice,
      expectedErrorText,
      scenarioName,
    }
  ) => {
    const inputForLabel = (label) =>
      modal
        .locator('.ant-form-item')
        .filter({ hasText: label })
        .locator('input:not(.erp-item-field-unit-suffix)')
        .first()

    await inputForLabel(quantityLabel).fill(quantity)
    await inputForLabel(unitPriceLabel).fill(unitPrice)
    await modal
      .locator('.ant-form-item-explain-error', { hasText: expectedErrorText })
      .first()
      .waitFor({ state: 'visible', timeout: 5_000 })

    const metrics = await modal.evaluate(
      (node, args) => {
        const fields = Array.from(node.querySelectorAll('.ant-form-item'))
        const amountField = fields.find((item) => {
          const labelText =
            item
              .querySelector('.ant-form-item-label label')
              ?.textContent?.replace(/\s+/g, ' ')
              .trim() || ''
          return labelText.includes(args.amountLabel)
        })
        const amountInput = amountField?.querySelector(
          'input:not(.erp-item-field-unit-suffix)'
        )
        return {
          amountLabel: args.amountLabel,
          amountValue: amountInput?.value || '',
          visibleErrors: fields
            .flatMap((item) =>
              Array.from(item.querySelectorAll('.ant-form-item-explain-error'))
            )
            .map((item) => item.textContent?.replace(/\s+/g, ' ').trim())
            .filter(Boolean),
        }
      },
      { amountLabel }
    )

    assert.equal(
      metrics.amountValue,
      '',
      `${scenarioName} 数量精度非法时不应继续显示金额: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.visibleErrors.includes(expectedErrorText),
      `${scenarioName} 应显示单位精度错误: ${JSON.stringify(metrics)}`
    )
  }

  const assertLineItemFieldLayout = async (
    modal,
    { scenarioName, visibleThroughLabel, absentLabels = [], maxRowWidth = 2200 }
  ) => {
    const metrics = await modal.evaluate(
      (node, args) => {
        const isVisible = (element) => {
          if (!(element instanceof HTMLElement)) return false
          const rect = element.getBoundingClientRect()
          const style = window.getComputedStyle(element)
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== 'none' &&
            style.visibility !== 'hidden'
          )
        }
        const list = node.querySelector('.erp-sales-order-lines-form__list')
        const row = node.querySelector('.erp-sales-order-lines-form__row')
        const grid = row?.querySelector('.erp-line-item-table__main-row')
        const listRect = list?.getBoundingClientRect()
        const rowRect = row?.getBoundingClientRect()
        const fields = Array.from(
          grid?.querySelectorAll('.erp-line-item-table__cell .ant-form-item') || []
        )
          .filter(isVisible)
          .map((item) => {
            const label =
              item
                .querySelector('.ant-form-item-label label')
                ?.textContent?.replace(/\s+/g, ' ')
                .trim() || ''
            const input = item.querySelector(
              'input:not([type="hidden"]), textarea'
            )
            const suffix = item.querySelector('.erp-item-field-unit-suffix')
            const rect = item.getBoundingClientRect()
            return {
              label,
              width: Math.round(rect.width),
              inputClientWidth: input?.clientWidth || 0,
              inputScrollWidth: input?.scrollWidth || 0,
              suffixValue: suffix?.textContent?.trim() || '',
              suffixWidth: Math.round(
                suffix?.getBoundingClientRect().width || 0
              ),
              fullyInViewport: rect.right <= (listRect?.right || 0) + 1,
            }
          })
        const visibleText = node.textContent?.replace(/\s+/g, ' ').trim() || ''
        return {
          visibleThroughLabel: args.visibleThroughLabel,
          absentLabels: args.absentLabels,
          rowWidth: Math.round(rowRect?.width || 0),
          listClientWidth: list?.clientWidth || 0,
          listScrollWidth: list?.scrollWidth || 0,
          fields,
          visibleText,
        }
      },
      { visibleThroughLabel, absentLabels }
    )
    assert(
      metrics.rowWidth > 0 && metrics.rowWidth <= maxRowWidth,
      `${scenarioName} 明细行宽度不合理: ${JSON.stringify(metrics)}`
    )
    const throughIndex = metrics.fields.findIndex(
      (field) => field.label === visibleThroughLabel
    )
    assert(
      throughIndex >= 0,
      `${scenarioName} 未找到首屏目标字段 ${visibleThroughLabel}: ${JSON.stringify(
        metrics
      )}`
    )
    const clippedFields = metrics.fields
      .slice(0, throughIndex + 1)
      .filter((field) => !field.fullyInViewport)
    assert.deepEqual(
      clippedFields,
      [],
      `${scenarioName} 首屏字段到 ${visibleThroughLabel} 应完整可见: ${JSON.stringify(
        metrics
      )}`
    )
    const visibleLineNoFields = metrics.fields.filter(
      (field) => field.label === '行号'
    )
    assert.deepEqual(
      visibleLineNoFields,
      [],
      `${scenarioName} 行号应由明细顺序自动生成，不应作为可见输入字段: ${JSON.stringify(
        metrics
      )}`
    )
    const narrowQuantityFields = metrics.fields.filter(
      (field) =>
        field.label.includes('数量') &&
        field.suffixValue &&
        field.inputClientWidth < 112
    )
    assert.deepEqual(
      narrowQuantityFields,
      [],
      `${scenarioName} 带单位数量输入本体过窄: ${JSON.stringify(metrics)}`
    )
    const leakedLabels = absentLabels.filter((label) =>
      metrics.visibleText.includes(label)
    )
    assert.deepEqual(
      leakedLabels,
      [],
      `${scenarioName} 不应继续展示重复快照字段: ${JSON.stringify(metrics)}`
    )
    assert(
      !metrics.visibleText.includes('核心演示单位'),
      `${scenarioName} 不应在明细行展示演示单位长文案: ${JSON.stringify(
        metrics
      )}`
    )
  }

  const assertLineItemDuplicateAction = async (modal, { scenarioName }) => {
    const rows = modal.locator('.erp-sales-order-lines-form__row')
    // 缩窄后恢复桌面布局，需要等明细回到分区操作栏再选行。
    await modal.locator('.erp-line-editor[data-line-editor-compact="false"] .erp-sales-order-lines-form__row[tabindex]').first().waitFor()
    const count = await rows.count()
    await clickLineItemAction(rows.first(), '复制第 1 行')
    await modal
      .locator('.erp-sales-order-lines-form__row')
      .nth(1)
      .locator('input:focus, textarea:focus, select:focus')
      .waitFor({ state: 'visible', timeout: 5_000 })

    const metrics = await modal.evaluate((node) => {
      const visibleText = node.textContent?.replace(/\s+/g, ' ').trim() || ''
      const rows = Array.from(
        node.querySelectorAll('.erp-sales-order-lines-form__row')
      )
      return {
        rowCount: rows.length,
        copyLabels: Array.from(
          node.querySelectorAll('button[aria-label^="复制第"]')
        ).map((button) => button.getAttribute('aria-label')),
        rowActionTexts: Array.from(node.querySelectorAll('.erp-line-editor__action-content')).map((entry) => entry.textContent?.replace(/\s+/g, ' ').trim() || ''),
        focusedSelection: Boolean(document.activeElement?.closest('.erp-line-editor__row-marker')),
        visibleText,
      }
    })

    assert(
      metrics.rowCount === count + 1,
      `${scenarioName} 复制本行后应插入新明细行: ${JSON.stringify(metrics)}`
    )
    assert.equal(metrics.focusedSelection, false, `${scenarioName} 复制后进入业务字段，而非选行控件`)
    assert(
      metrics.copyLabels.includes('复制第 1 行') &&
        metrics.copyLabels.includes('复制第 2 行'),
      `${scenarioName} 复制按钮应保留可访问名称并随行号更新: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      !metrics.visibleText.includes('行号'),
      `${scenarioName} 复制后仍不应展示行号输入: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.rowActionTexts.every(
        (text) => text.includes('复制行') && text.includes('移除行')
      ),
      `${scenarioName} 明细行操作应统一展示短文案: ${JSON.stringify(metrics)}`
    )
  }

  const assertLineItemFooterFollowsModalScroll = async (
    modal,
    {
      scenarioName,
      listSelector = '.erp-sales-order-lines-form__list, .erp-bom-parts-scroll',
    }
  ) => {
    const metrics = await modal.evaluate((node, args) => {
      const list = node.querySelector(args.listSelector)
      const footer = node.querySelector('.erp-line-items-form__footer')
      const addButton = footer?.querySelector(
        '.erp-line-items-form__add-button'
      )
      const modalBody =
        node.querySelector('.erp-business-form-page__body, .ant-modal-body') ||
        node.closest('.erp-business-form-page__body, .ant-modal-body')
      const section = footer?.closest(
        '.erp-sales-order-lines-form, .erp-bom-material-groups, .erp-master-contact-list'
      ) || footer?.parentElement
      const borderedSection = footer?.closest('.erp-business-form-section') || footer
      const sectionRect = borderedSection?.getBoundingClientRect()
      const statsRect = footer?.querySelector('.erp-line-items-form__stats')?.getBoundingClientRect()
      const footerStyle = footer ? window.getComputedStyle(footer) : null
      const buttonStyle = addButton ? window.getComputedStyle(addButton) : null
      const buttonChildren = addButton
        ? Array.from(addButton.children).filter(
            (child) => child.getBoundingClientRect().width > 0 &&
              !['absolute', 'fixed'].includes(window.getComputedStyle(child).position)
          )
        : []
      const naturalButtonWidth = buttonStyle
        ? Math.max(
            parseFloat(buttonStyle.minWidth) || 0,
            buttonChildren.reduce(
              (width, child) => width + child.getBoundingClientRect().width,
              0
            ) +
              Math.max(0, buttonChildren.length - 1) *
                (parseFloat(buttonStyle.columnGap) || 0) +
              ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
                .reduce(
                  (width, property) => width + (parseFloat(buttonStyle[property]) || 0),
                  0
                )
          )
        : 0

      if (list) {
        list.scrollLeft = 0
      }

      const bodyBeforeScrollLeft = modalBody?.scrollLeft || 0
      const listBeforeScrollLeft = list?.scrollLeft || 0
      const footerBeforeRect = footer?.getBoundingClientRect()
      const buttonBeforeRect = addButton?.getBoundingClientRect()

      if (list) {
        list.scrollLeft = Math.max(80, list.scrollWidth - list.clientWidth)
      }

      const footerAfterRect = footer?.getBoundingClientRect()
      const buttonAfterRect = addButton?.getBoundingClientRect()
      const listAfterScrollLeft = list?.scrollLeft || 0

      if (list) {
        list.scrollLeft = listBeforeScrollLeft
      }

      return {
        hasList: Boolean(list),
        hasFooter: Boolean(footer),
        hasAddButton: Boolean(addButton),
        headerAddButtonCount: node.querySelectorAll(
          '.erp-sales-order-lines-form__head .erp-line-items-form__add-button'
        ).length,
        footerAddButtonCount: footer?.querySelectorAll(
          '.erp-line-items-form__add-button'
        ).length || 0,
        buttonWidth: buttonAfterRect?.width || 0,
        naturalButtonWidth,
        buttonInsetLeft: (buttonAfterRect?.left || 0) - (sectionRect?.left || 0),
        buttonInsetBottom: (sectionRect?.bottom || 0) - (buttonAfterRect?.bottom || 0),
        statsInsetRight: statsRect ? (sectionRect?.right || 0) - statsRect.right : null,
        footerInModalBody: Boolean(modalBody?.contains(footer)),
        footerInsideHorizontalList: Boolean(list?.contains(footer)),
        addButtonInsideFooter: Boolean(footer?.contains(addButton)),
        footerPosition: footerStyle?.position || '',
        bodyScrollLeft: modalBody?.scrollLeft || 0,
        bodyBeforeScrollLeft,
        listClientWidth: list?.clientWidth || 0,
        listScrollWidth: list?.scrollWidth || 0,
        listBeforeScrollLeft,
        listAfterScrollLeft,
        sectionWidth: Math.round(section?.getBoundingClientRect().width || 0),
        footerWidth: Math.round(footerAfterRect?.width || 0),
        footerLeftDelta: Math.round(
          (footerAfterRect?.left || 0) - (footerBeforeRect?.left || 0)
        ),
        buttonLeftDelta: Math.round(
          (buttonAfterRect?.left || 0) - (buttonBeforeRect?.left || 0)
        ),
      }
    }, { listSelector })

    assert(
      metrics.hasFooter && metrics.hasAddButton,
      `${scenarioName} footer 和添加条目按钮应同时存在: ${JSON.stringify(
        metrics
      )}`
    )
    assert.equal(metrics.headerAddButtonCount, 0, `${scenarioName} 顶部不重复添加入口`)
    assert.equal(metrics.footerAddButtonCount, 1, `${scenarioName} 底部保留一个添加入口`)
    assert(
      Math.abs(metrics.buttonWidth - metrics.naturalButtonWidth) <= 2,
      `${scenarioName} 添加按钮宽度应由图标、文字与正常留白决定: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.buttonInsetLeft >= 12 && metrics.buttonInsetBottom >= 10,
      `${scenarioName} 添加按钮与分区边框应保留左右12px、底部10px留白: ${JSON.stringify(metrics)}`
    )
    if (metrics.statsInsetRight !== null) {
      assert(
        metrics.statsInsetRight >= 12,
        `${scenarioName} 底部统计与分区右边框应保留12px留白: ${JSON.stringify(metrics)}`
      )
    }
    assert.equal(
      metrics.footerInModalBody,
      true,
      `${scenarioName} 添加条目 footer 应随表单内容纵向滚动: ${JSON.stringify(
        metrics
      )}`
    )
    assert.equal(
      metrics.footerInsideHorizontalList,
      false,
      `${scenarioName} 添加条目 footer 不应放在明细横向滚动容器内: ${JSON.stringify(
        metrics
      )}`
    )
    assert.equal(
      metrics.addButtonInsideFooter,
      true,
      `${scenarioName} 添加条目按钮应归属 footer 操作区: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.footerPosition !== 'fixed' && metrics.footerPosition !== 'sticky',
      `${scenarioName} 添加条目 footer 不应固定或吸附，应随表单滚动: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.listScrollWidth <= metrics.listClientWidth ||
        metrics.listAfterScrollLeft > metrics.listBeforeScrollLeft,
      `${scenarioName} 宽表应由整块明细承接横向滚动: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.bodyScrollLeft,
      metrics.bodyBeforeScrollLeft,
      `${scenarioName} 弹窗正文不应承接明细横向滚动: ${JSON.stringify(metrics)}`
    )
    assert(
      Math.abs(metrics.footerLeftDelta) <= 1 &&
        Math.abs(metrics.buttonLeftDelta) <= 1,
      `${scenarioName} 添加条目按钮不应跟随明细横向滚动: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.footerWidth <= metrics.sectionWidth + 1,
      `${scenarioName} footer 不应被明细宽度撑开: ${JSON.stringify(metrics)}`
    )
  }

  const assertLineItemAddActionScrollsToNewRow = async (
    modal,
    {
      scenarioName,
      targetRowCount = 6,
      addButtonName = '添加条目',
      maxAverageAddMs = 900,
      maxSingleAddMs = 1800,
      maxAverageScrollFrameMs = 24,
      maxSingleScrollFrameMs = 80,
      listSelector = '.erp-sales-order-lines-form__list, .erp-task-line-cards',
      rowSelector = '.erp-sales-order-lines-form__row, .erp-task-line-card',
    }
  ) => {
    const addButton = modal.getByRole('button', {
      name: addButtonName,
      exact: true,
    })
    const headerAddButton = modal.getByRole('button', {
      name: `在顶部${addButtonName}`,
      exact: true,
    })
    await addButton.waitFor({ state: 'visible', timeout: 5_000 })
    assert.equal(await headerAddButton.count(), 0, `${scenarioName} 空明细与已有明细均只保留底部添加入口`)
    assert.equal(
      await addButton.evaluate((button) =>
        Boolean(button.closest('.erp-line-items-form__footer'))
      ),
      true,
      `${scenarioName} 连续新增入口应位于明细底部`
    )
    const addDurations = []
    let rowCount = await modal.locator(rowSelector).count()
    while (rowCount < targetRowCount) {
      await addButton.scrollIntoViewIfNeeded()
      const startedAt = await modal.evaluate(() => performance.now())
      await addButton.click()
      rowCount += 1
      await modal
        .locator(rowSelector)
        .nth(rowCount - 1)
        .locator('input:focus, textarea:focus, select:focus')
        .waitFor({
          state: 'visible',
          timeout: 5_000,
        })
      const endedAt = await modal.evaluate(() => performance.now())
      addDurations.push(Math.round(endedAt - startedAt))
    }
    assert.equal(await headerAddButton.count(), 0, `${scenarioName} 连续添加后不出现顶部重复入口`)
    await assertLineItemFooterFollowsModalScroll(modal, { scenarioName, listSelector })

    await new Promise((resolve) => {
      setTimeout(resolve, 450)
    })

    const metrics = await modal.evaluate(
      (node, args) => {
        const modalBody =
          node.querySelector('.erp-business-form-page__body, .ant-modal-body') ||
          node.closest('.erp-business-form-page__body, .ant-modal-body')
        const list = node.querySelector(args.listSelector)
        const rows = Array.from(node.querySelectorAll(args.rowSelector))
        const latestRow = rows[rows.length - 1]
        const footer = node.querySelector('.erp-line-items-form__footer')
        const listStyle = list ? window.getComputedStyle(list) : null
        const listRect = list?.getBoundingClientRect()
        const bodyRect = modalBody?.getBoundingClientRect()
        const latestRect = latestRow?.getBoundingClientRect()
        const footerRect = footer?.getBoundingClientRect()
        return {
          rowCount: rows.length,
          listOverflowY: listStyle?.overflowY || '',
          listScrollTop: Math.round(list?.scrollTop || 0),
          listClientHeight: Math.round(list?.clientHeight || 0),
          listScrollHeight: Math.round(list?.scrollHeight || 0),
          bodyScrollTop: Math.round(modalBody?.scrollTop || 0),
          bodyClientHeight: Math.round(modalBody?.clientHeight || 0),
          bodyScrollHeight: Math.round(modalBody?.scrollHeight || 0),
          latestRowTop: Math.round(latestRect?.top || 0),
          latestRowBottom: Math.round(latestRect?.bottom || 0),
          listTop: Math.round(listRect?.top || 0),
          listBottom: Math.round(listRect?.bottom || 0),
          bodyTop: Math.round(bodyRect?.top || 0),
          bodyBottom: Math.round(bodyRect?.bottom || 0),
          footerBottom: Math.round(footerRect?.bottom || 0),
          latestRowHighlighted: Boolean(
            latestRow?.classList.contains('erp-line-item--appended')
          ),
          latestRowVisibleInPage:
            Boolean(bodyRect && latestRect) &&
            latestRect.top >= bodyRect.top - 1 &&
            latestRect.bottom <= bodyRect.bottom + 1,
          addDurations: args.addDurations,
          maxAddDuration:
            args.addDurations.length > 0 ? Math.max(...args.addDurations) : 0,
          averageAddDuration:
            args.addDurations.length > 0
              ? Math.round(
                  args.addDurations.reduce((total, value) => total + value, 0) /
                    args.addDurations.length
                )
              : 0,
        }
      },
      { addDurations, listSelector, rowSelector }
    )

    assert(
      metrics.rowCount >= targetRowCount,
      `${scenarioName} 连续添加后应达到目标明细行数: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.listScrollHeight <= metrics.listClientHeight + 2 &&
        metrics.listScrollTop === 0,
      `${scenarioName} 明细区应自然展开，不能产生内部纵向滚动: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.bodyScrollHeight > metrics.bodyClientHeight,
      `${scenarioName} 多明细应由编辑页承接纵向滚动: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.bodyScrollTop > 0 || metrics.latestRowVisibleInPage,
      `${scenarioName} 添加多行后编辑页应定位到新明细附近: ${JSON.stringify(
        metrics
      )}`
    )
    assert.equal(
      metrics.latestRowVisibleInPage,
      true,
      `${scenarioName} 最新添加的明细行应进入编辑页可视区: ${JSON.stringify(
        metrics
      )}`
    )
    assert.equal(
      metrics.latestRowHighlighted,
      true,
      `${scenarioName} 最新添加的明细行应提供短暂视觉反馈: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.averageAddDuration <= maxAverageAddMs,
      `${scenarioName} 连续添加条目的平均响应耗时应保持流畅: ${JSON.stringify(
        metrics
      )}`
    )
    assert(
      metrics.maxAddDuration <= maxSingleAddMs,
      `${scenarioName} 单次添加条目不应出现明显卡顿: ${JSON.stringify(metrics)}`
    )

    const scrollFrameMetrics = await modal.evaluate(async (node, selector) => {
      const list = node.querySelector(selector)
      if (!list || list.scrollHeight <= list.clientHeight) {
        return {
          skipped: true,
          reason: 'no-scrollable-list',
          scrollHeight: Math.round(list?.scrollHeight || 0),
          clientHeight: Math.round(list?.clientHeight || 0),
        }
      }

      const frameDeltas = []
      const startScrollTop = list.scrollTop
      const maxScrollTop = list.scrollHeight - list.clientHeight
      let previousTime = performance.now()

      for (let index = 1; index <= 30; index += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const currentTime = performance.now()
        frameDeltas.push(Math.round(currentTime - previousTime))
        previousTime = currentTime
        list.scrollTop = Math.round((maxScrollTop * index) / 30)
      }

      const totalFrameMs = frameDeltas.reduce(
        (total, value) => total + value,
        0
      )
      return {
        skipped: false,
        frames: frameDeltas.length,
        averageFrameMs: Math.round(totalFrameMs / frameDeltas.length),
        maxFrameMs: Math.max(...frameDeltas),
        frameDeltas,
        startScrollTop: Math.round(startScrollTop),
        endScrollTop: Math.round(list.scrollTop),
        maxScrollTop: Math.round(maxScrollTop),
        scrollHeight: Math.round(list.scrollHeight),
        clientHeight: Math.round(list.clientHeight),
      }
    }, '.erp-business-form-page__body')

    assert.equal(
      scrollFrameMetrics.skipped,
      false,
      `${scenarioName} 明细列表应可滚动以验证滚动流畅度: ${JSON.stringify(
        scrollFrameMetrics
      )}`
    )
    assert(
      scrollFrameMetrics.averageFrameMs <= maxAverageScrollFrameMs,
      `${scenarioName} 明细滚动平均帧间隔应保持流畅: ${JSON.stringify(
        scrollFrameMetrics
      )}`
    )
    assert(
      scrollFrameMetrics.maxFrameMs <= maxSingleScrollFrameMs,
      `${scenarioName} 明细滚动不应出现明显长帧: ${JSON.stringify(
        scrollFrameMetrics
      )}`
    )
  }

  return {
    assertLineItemAddActionScrollsToNewRow,
    assertLineItemDuplicateAction,
    assertLineItemFooterFollowsModalScroll,
    assertLineItemFieldLayout,
    assertLineAmountCalculation,
    assertLineQuantityPrecisionBlocksAmount,
    assertLineQuantityUnitSuffix,
    assertLineSourceSummaryReadableUnit,
  }
}

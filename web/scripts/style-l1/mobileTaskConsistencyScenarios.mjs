import fs from 'node:fs/promises'
import { openTaskData, returnFromTaskData } from './taskInformationActions.mjs'
import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'
import { createTaskFusedFlowScenarios } from './taskFusedFlowScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createMobileTaskConsistencyScenarios(deps, taskHandlingScenarios) {
  const { assert, path, outputDir, assertNoHorizontalOverflow } = deps
  const checkWholeBodyScroll = async (page, width, kind) => {
    await page.setViewportSize({ width, height: 568 })
    const metrics = await page.evaluate(() => {
      const main = document.querySelector('.mobile-task-business > main')
      const card = main.querySelector('.erp-business-row-item-card')
      const inner = [...main.querySelectorAll('*')].filter((node) => node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 2 && /^(auto|scroll)$/u.test(getComputedStyle(node).overflowY))
      main.scrollTop = 0
      return { height: main.clientHeight, range: main.scrollHeight - main.clientHeight, top: card.getBoundingClientRect().top, inner: inner.map((node) => node.className) }
    })
    if (page.context().browser().browserType().name() === 'webkit') {
      // Mobile WebKit does not expose wheel input; verify its native scroll container geometry.
      await page.locator('.mobile-task-business > main').evaluate((node) => node.scrollTo({ top: 180, behavior: 'instant' }))
    } else {
      await page.mouse.move(width / 2, 240)
      await page.mouse.wheel(0, 180)
    }
    await page.waitForFunction(() => document.querySelector('.mobile-task-business > main').scrollTop >= 179)
    const moved = metrics.top - await page.locator('.mobile-task-business > main .erp-business-row-item-card').first().evaluate((node) => node.getBoundingClientRect().top)
    assert.ok(metrics.height >= 300 && metrics.range > 180 && moved >= 179, `出货明细随办理正文滚动：${JSON.stringify({ ...metrics, moved })}`)
    assert.deepEqual(metrics.inner, [], '正文和编辑字段不再嵌套纵向滚动')
    await assertNoHorizontalOverflow(page, `${kind}-short-body-${width}`)
    await save(page, `${kind}-short-body-${width}`)
    await page.setViewportSize({ width, height: 844 })
  }
  const save = async (page, name) => {
    await waitForFiniteAnimations(page)
    await page.waitForFunction(() => ![...document.querySelectorAll('.ant-message-notice')].some((node) => node.getBoundingClientRect().height > 0))
    await page.screenshot({ path: path.join(outputDir, `${name}.png`) })
  }
  const check = async (page, name) => {
    await assertNoHorizontalOverflow(page, name)
    const metrics = await page.evaluate(() => {
      const screen = document.querySelector('[data-task-panel]:not([hidden]) :is([data-testid="mobile-task-detail-screen"], [data-testid="mobile-task-action-screen"], [data-testid="mobile-task-receipt-screen"])')
      const panels = screen.closest('.mobile-task-step-panels')
      const actions = screen.querySelector('.workflow-task-processing__actions')
      const processing = actions.closest('[data-testid="workflow-task-processing-section"]')
      const box = actions.getBoundingClientRect()
      const buttons = [...panels.querySelectorAll('.workflow-task-processing__actions button, .mobile-task-flow-step, .mobile-task-flow-header button')].filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[hidden], [aria-hidden="true"], .erp-business-selection-action-bar__measure'))
      return { footerButtons: [...screen.querySelectorAll('.workflow-task-processing__actions button')].filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[hidden], [aria-hidden="true"], .erp-business-selection-action-bar__measure')).map((node) => ({ top: node.getBoundingClientRect().top, height: node.getBoundingClientRect().height })), width: innerWidth, overflow: screen.scrollWidth - screen.clientWidth, inSection: Boolean(processing && box.bottom <= processing.getBoundingClientRect().bottom + 1 && actions.scrollWidth <= actions.clientWidth + 1), buttons: buttons.map((node) => ({ label: node.getAttribute('aria-label') || node.textContent, height: node.getBoundingClientRect().height, width: node.getBoundingClientRect().width })) }
    })
    assert.ok(metrics.footerButtons.length && metrics.buttons.length >= 3, JSON.stringify(metrics))
    assert.ok(metrics.overflow <= 1 && metrics.inSection, JSON.stringify(metrics))
    assert.ok(metrics.buttons.every((button) => button.height >= 44 && button.width >= 43), JSON.stringify(metrics))
    assert.ok(Math.max(...metrics.footerButtons.map((item) => item.top)) - Math.min(...metrics.footerButtons.map((item) => item.top)) <= 1 && Math.max(...metrics.footerButtons.map((item) => item.height)) - Math.min(...metrics.footerButtons.map((item) => item.height)) <= 1, `办理按钮同高同基线：${JSON.stringify(metrics.footerButtons)}`)
    assert.equal(await page.getByTestId('mobile-task-flow-steps').locator('[data-step-key]').count(), 3)
    assert.match(new URL(page.url()).pathname, /^\/m\/[a-z_]+\/tasks$/u)
    await fs.writeFile(path.join(outputDir, `${name}-metrics.json`), JSON.stringify(metrics, null, 2))
  }
  const scenarios = [390, 320].flatMap((width) => {
    const base = createTaskFusedFlowScenarios(deps).find((item) => item.name === 'task-fused-flow-mobile-light')
    const task = base.workflowTaskFixtures[0]
    if (width === 320) task.task_name = '核对物料 ABCDEFGHIJKLMNOPQRSTUVWXYZ01234567890123456789'
    return [
      {
        ...base,
        name: `mobile-task-consistency-${width}`,
        viewport: { width, height: 844 },
        deviceScaleFactor: 2,
        beforeNavigate: async (page) => {
          await base.beforeNavigate(page)
          await page.route('**/rpc/workflow', async (route) => {
            const { id, method } = route.request().postDataJSON()
            if (method !== 'list_task_events') return route.fallback()
            const items = [
              { id: 3, event_type: 'status_changed', actor_display_name: '演示业务', actor_role_key: 'engineering', created_at: 1790085800, task_version: 3, from_status_key: 'ready', to_status_key: 'blocked', reason: '客户仍在确认颜色与包装，已联系业务岗位跟进。' },
              { id: 2, event_type: 'status_changed', actor_display_name: '工程核对员', actor_role_key: 'engineering', created_at: 1790085700, task_version: 2, from_status_key: 'blocked', to_status_key: 'ready', reason: '补齐规格资料。' },
              { id: 1, event_type: 'created', actor_display_name: '演示业务', actor_role_key: 'sales', created_at: task.created_at, task_version: 1, to_status_key: 'ready' },
            ]
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { items, truncated: false } } } })
          })
        },
        verify: async (page) => {
          await page.getByTestId('mobile-role-nav-tasks').click()
          await openMobileTaskView(page, '风险')
          await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).waitFor()
          const filter = page.getByTestId('mobile-task-list-filter-trigger')
          assert.equal(await filter.getAttribute('aria-label'), '筛选风险', '快捷项不会被合并到漏斗条件中')
          assert.equal(await filter.getAttribute('data-active'), 'false')
          await save(page, `filters-${width}`)
          await filter.click()
          const panel = page.getByRole('dialog', { name: '筛选风险', exact: true })
          await panel.waitFor()
          await panel.getByRole('group', { name: '任务状态筛选', exact: true }).getByRole('button', { name: /^阻塞/u }).click()
          assert.equal(await filter.getAttribute('aria-label'), '筛选风险，已应用 1 项')
          await save(page, `filter-options-${width}`)
          await panel.getByRole('button', { name: '关闭筛选', exact: true }).click()
          await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
          const detail = page.getByTestId('mobile-task-detail-screen')
          await detail.locator('.workflow-task-info-card[aria-label="任务信息"]').waitFor()
          if (width === 320) {
            for (const [size, fontSize] of [[355, ''], [360, ''], [360, '20.8px'], [320, '']]) {
              await page.evaluate((value) => { document.documentElement.style.fontSize = value }, fontSize)
              await page.setViewportSize({ width: size, height: 690 })
              const steps = await page.locator('.mobile-task-flow-step__title').evaluateAll((titles) =>
                titles.map((title) => ({
                  fits: title.scrollWidth <= title.clientWidth && title.clientHeight <= parseFloat(getComputedStyle(title).lineHeight) + 1,
                  text: title.textContent,
                }))
              )
              if (fontSize) {
                const labelFits = await detail.locator('[data-image-state="unlinked"]').evaluate((node) => {
                  const frame = node.getBoundingClientRect()
                  const label = node.querySelector('.erp-business-image-thumbnail__placeholder-label')
                  const text = label.getBoundingClientRect()
                  const style = getComputedStyle(label)
                  const line = parseFloat(style.lineHeight)
                  return text.top >= frame.top && text.bottom <= frame.bottom && text.width <= frame.width &&
                    line >= parseFloat(style.fontSize) && text.height <= 2 * line + 1
                })
                assert.ok(labelFits, '系统大字下保留完整图片占位说明')
              }
              assert.equal(steps.length, 3)
              assert.ok(steps.every(({ fits }) => fits), JSON.stringify(steps))
              assert.deepEqual(steps.map(({ text }) => text), ['任务详情', '同单关联', '处理记录'])
            }
            await page.setViewportSize({ width, height: 844 })
          }
          const frame = await detail.evaluate((screen) => {
            const header = screen.closest('.mobile-task-step-panels').querySelector('.mobile-task-flow-header')
            const thumbnail = screen.querySelector('[data-image-state="unlinked"]')
            const label = thumbnail.querySelector('.erp-business-image-thumbnail__placeholder-label').getBoundingClientRect()
            const box = thumbnail.getBoundingClientRect()
            return {
              top: header.getBoundingClientRect().top,
              outerScroll: document.scrollingElement.scrollHeight - innerHeight,
              labelInset: Math.min(label.top - box.top, box.bottom - label.bottom),
            }
          })
          assert.ok(frame.top === 0 && frame.outerScroll <= 1 && frame.labelInset >= 1, JSON.stringify(frame))
          await check(page, `detail-${width}`)
          await save(page, `detail-${width}`)
          await assertTaskCopy(page, detail.getByRole('button', { name: '复制单据编号', exact: true }), 'SO-FUSED-001')
          await assertTaskCopy(page, detail.getByRole('button', { name: '复制产品编号', exact: true }), '27007#')
          const copyMenu = detail.getByRole('region', { name: '任务信息' }).getByRole('button', { name: '复制选项', exact: true })
          await copyMenu.click()
          await page.getByRole('menuitem', { name: '复制任务信息', exact: true }).waitFor()
          await page.getByRole('menuitem', { name: '复制任务信息', exact: true }).press('Escape')
          assert.equal(await copyMenu.getAttribute('aria-expanded'), 'false')
          await page.getByTestId('mobile-task-flow-steps').getByRole('tab', { name: '处理记录' }).click()
          const records = detail.getByTestId('workflow-task-event-trail')
          await records.locator('.workflow-task-event-trail__body').first().waitFor()
          await records.getByText('客户仍在确认颜色与包装，已联系业务岗位跟进。', { exact: false }).waitFor()
          await records.getByText('演示业务', { exact: true }).first().waitFor()
          await records.scrollIntoViewIfNeeded()
          await save(page, `records-${width}`)
          const audit = records.getByRole('button', { name: /查看.*记录详情/u }).first()
          await audit.click()
          await page.getByText('任务版本', { exact: true }).waitFor()
          await save(page, `record-audit-${width}`)
          await audit.press('Escape')
          assert.equal(await records.locator('ol').isVisible(), true)
          await records.locator('.workflow-task-event-trail__body').first().waitFor()
          await page.getByTestId('mobile-task-flow-steps').getByRole('tab', { name: '任务详情' }).click()
          const action = detail
          await check(page, `action-${width}`)
          const context = action.getByRole('region', { name: '任务信息', exact: true })
          assert.equal(await context.getByRole('heading', { name: task.task_name }).isVisible(), true)
          assert.ok(await context.evaluate((node) => {
            const main = node.closest('main')
            const status = node.querySelector('.mobile-task-flow-status').getBoundingClientRect()
            return main.scrollWidth <= main.clientWidth && status.width > 0 && status.right <= main.getBoundingClientRect().right
          }), '长任务名换行，状态和正文不需横向滚动')
          await save(page, `action-${width}`)
          await action.getByTestId('mobile-task-attachment-action').click()
          const attachments = page.getByRole('dialog', { name: '任务附件', exact: true })
          await attachments.waitFor()
          await attachments.getByRole('button', { name: /关闭/u }).first().press('Escape')
          await attachments.waitFor({ state: 'hidden' })
          assert.equal(await action.isVisible(), true, '关闭附件仍在办理步骤')
          await action.getByRole('button', { name: '解除任务阻塞', exact: true }).click()
          const dialog = page.getByRole('dialog', { name: '解除任务阻塞', exact: true })
          const reason = dialog.getByRole('textbox', { name: '处理说明（选填）', exact: true })
          const draft = '规格已经核对，恢复办理。'
          await reason.fill(draft)
          const submitted = page.waitForResponse((response) => response.request().postDataJSON()?.method === 'resume_task_action')
          await dialog.getByRole('button', { name: '解除阻塞', exact: true }).click()
          assert.notEqual((await (await submitted).json()).result.code, 0)
          await page.getByText('处理结果暂未确认，请保持原内容重试', { exact: true }).waitFor({ timeout: 6000 })
          assert.equal(await reason.inputValue(), draft, '未确认时保留弹窗、原始意见和显式重试入口')
          assert.equal(await dialog.getByRole('button', { name: '解除阻塞', exact: true }).isEnabled(), true)
          assert.equal(await page.getByTestId('workflow-task-action-receipt').count(), 0, '未确认的协作动作不得显示成功回执')
          await save(page, `retry-${width}`)
          await assertNoHorizontalOverflow(page, `mobile-task-consistency-${width}`)
        },
      },
    ]
  })
  return [...scenarios, ...[390, 320].map((width) => {
    const base = createTaskFusedFlowScenarios(deps).find((item) => item.name === 'task-fused-flow-mobile-light')
    const sourceNo = 'SO-20261019-CUSTOMER-ORDER-0000000000000001'
    const productNo = 'PRODUCT-20261019-COLOUR-LONG-00000000000001'
    const task = { ...base.workflowTaskFixtures[0], assignee_id: 1, due_at: 1790085600, discovery: { assignee_name: '工程资料核对负责人', path: '协同跟进 / 样品资料确认 / 长分类路径按需查看' }, source_no: sourceNo, display_context: { available: true, source_no: sourceNo, items: [{ kind: 'product', name: '星星挂兔 · 长名称颜色包装规格逐项核对', code: productNo }] } }
    return {
      ...base,
      name: `mobile-task-consistency-boundaries-${width}`,
      viewport: { width, height: 844 },
      deviceScaleFactor: 2,
      workflowTaskFixtures: [task],
      beforeNavigate: async (page) => {
        await base.beforeNavigate(page)
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method } = route.request().postDataJSON()
          if (method !== 'list_task_events') return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { items: [], truncated: false } } } })
        })
      },
      verify: async (page) => {
        await page.getByTestId('mobile-role-nav-tasks').click()
        await openMobileTaskView(page, '风险')
        await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
        const detail = page.getByTestId('mobile-task-detail-screen')
        await detail.getByText('工程资料核对负责人', { exact: false }).waitFor()
        await returnFromTaskData(page)
        await detail.locator('.workflow-task-event-trail__body').first().waitFor()
        await detail.getByText('暂无本任务处理记录', { exact: true }).waitFor()
        await openTaskData(page)
        await assertTaskCopy(page, detail.getByRole('button', { name: '复制单据编号', exact: true }), sourceNo)
        await assertTaskCopy(page, detail.getByRole('button', { name: '复制产品编号', exact: true }), productNo)
        await check(page, `long-detail-${width}`)
        await save(page, `long-detail-${width}`)
        const info = detail.locator('.workflow-task-info-card__details')
        await openTaskData(page)
        await info.getByRole('button', { name: '查看分类详情', exact: true }).click()
        await page.locator('.workflow-task-classification__path').getByText(task.discovery.path, { exact: true }).waitFor()
        await save(page, `classification-${width}`)
        await info.getByRole('button', { name: '查看分类详情', exact: true }).press('Escape')
        await returnFromTaskData(page)
        await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回任务列表', exact: true }).click()
        assert.equal(await page.getByRole('tablist', { name: '任务状态' }).getByRole('tab', { name: /^风险/u }).getAttribute('aria-selected'), 'true')
        await assertNoHorizontalOverflow(page, `long-list-${width}`)
      },
    }
  }), ...[390, 320].flatMap((width) => [false, true].map((approved) => {
    // 手机只核对出货资料和确认已放行的出货，草稿编辑和送审由电脑端承接。
    const base = taskHandlingScenarios.find(({ name }) =>
      name === `task-step-source-shipment-mobile-handler${approved ? '-approved' : ''}`
    )
    const name = `mobile-task-${approved ? 'editor' : 'source'}-consistency-${width}`
    return {
      ...base,
      name,
      viewport: { width, height: 844 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        await page.getByTestId('mobile-role-nav-tasks').click()
        const task = base.workflowTaskFixtures[0]
        await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click()
        const detail = page.getByTestId('mobile-task-detail-screen')
        await page.getByTestId('mobile-task-flow-steps').getByRole('tab', { name: '任务详情', selected: true }).waitFor()
        const action = page.getByTestId('mobile-task-action-screen')
        const footer = detail.locator('.workflow-task-processing__actions')
        await action.getByTestId('mobile-task-fact-form').waitFor()
        await action.getByText(/草稿编制和提交审批在电脑办理/u).waitFor()
        assert.equal(await action.getByRole('button', { name: /编辑草稿|提交出货审批/u }).count(), 0)
        await detail.getByRole('region', { name: '任务信息' }).getByTestId('mobile-task-attachment-action').click()
        const attachments = page.getByRole('dialog', { name: '任务附件', exact: true })
        await attachments.waitFor()
        await attachments.getByRole('button', { name: /关闭/u }).first().press('Escape')
        await attachments.waitFor({ state: 'hidden' })
        assert.equal(await action.isVisible(), true, '关闭附件只恢复办理页')
        const ship = footer.getByRole('button', { name: '确认出货', exact: true })
        assert.deepEqual(page.taskUnifiedMutations, [])
        assert.equal(await ship.isEnabled(), approved, '仅已放行可确认出货')
        if (approved) {
          const rows = action.locator('.erp-business-row-item-card')
          assert.equal(await rows.count(), 25)
          await checkWholeBodyScroll(page, width, 'shipment')
          await rows.last().scrollIntoViewIfNeeded()
        }
        await ship.scrollIntoViewIfNeeded()
        const visible = await ship.boundingBox()
        const bar = await footer.boundingBox()
        const attachment = await detail.getByRole('region', { name: '任务信息' }).getByTestId('mobile-task-attachment-action').boundingBox()
        assert.ok(attachment.height >= 44 && attachment.y + attachment.height <= visible.y)
        assert.ok(visible.height === 44 && visible.x >= bar.x && visible.x + visible.width <= bar.x + bar.width + 1 && visible.y >= 0 && visible.y + visible.height <= page.viewportSize().height + 1,
          `附件留在任务信息，滚动后主操作可完整触达：${JSON.stringify({ visible, bar })}`)
        await assertNoHorizontalOverflow(page, name)
        if (!approved) {
          assert.equal(await action.locator('.erp-business-row-item-card').count(), 0)
          assert.equal(await page.getByTestId('workflow-task-action-receipt').count(), 0)
          return
        }
        await ship.click()
        const popup = page.locator('.ant-popconfirm:visible')
        await popup.getByRole('button', { name: '取消', exact: true }).click()
        await popup.waitFor({ state: 'hidden' })
        assert.deepEqual(page.taskUnifiedMutations, [], '取消出货不提交')
        await ship.click()
        await popup.getByRole('button', { name: '确认', exact: true }).click()
        await page.locator('[data-result-state="ready"]').first().waitFor()
        await page.getByTestId('workflow-task-action-receipt').filter({ visible: true }).getByText('确认出货已完成', { exact: true }).waitFor()
        assert.deepEqual(page.taskUnifiedMutations.map(({ method }) => method), ['ship_shipment'])
        await assertNoHorizontalOverflow(page, name)
        await save(page, `shipment-receipt-${width}`)
      },
    }
  }))]
}

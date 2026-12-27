import { assertMobileBackToTop } from './mobileBackToTopAssertions.mjs'
import { assertFormInputsExposed } from './businessFormPageAssertions.mjs'
import { openTaskData, returnFromTaskData } from './taskInformationActions.mjs'
import { writeFile } from 'node:fs/promises'
import { createTaskBusinessReturnScenarios } from './taskBusinessReturnScenarios.mjs'
import { createProductionTaskHandlingScenarios } from './productionTaskHandlingScenarios.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { createTaskDetailVariantScenarios } from './taskDetailVariantScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { workflowOrderScopeFixture } from '../test/workflowOrderScopeFixture.mjs'
import { stylePaginatedRpcData } from './rpcMockResult.mjs'

export function createMobileTaskBusinessScenarios(deps) {
  const { assert, assertNoHorizontalOverflow, outputDir, path } = deps
  const base = createTaskBusinessReturnScenarios(deps).find((item) => item.name === 'task-business-return-mobile')
  const task = base.workflowTaskFixtures[0]
  const checkPackagingSource = async (page) => {
    await openTaskData(page)
    const data = page.getByTestId('workflow-task-business-information')
    await data.locator('[data-testid="mobile-task-business-source"][data-record-id="71"]').waitFor()
    await returnFromTaskData(page)
  }
  const open = async (page, taskName = task.task_name, beforeEnter = () => {}) => {
    const card = page.locator('.erp-business-card:visible').filter({ hasText: taskName })
    await clickTaskCardContent(card, card.getByText(taskName, { exact: true }))
    await beforeEnter()
    const detail = page.getByTestId('mobile-task-detail-screen')
    await detail.locator('.mobile-role-action-bar').getByRole('button', { name: /^(任务办理|查看办理资料)$/u }).click()
    await page.getByTestId('mobile-task-fact-form').filter({ visible: true }).waitFor()
    assert.match(new URL(page.url()).pathname, /^\/m\/[a-z_]+\/tasks$/u)
    assert.equal(await page.locator('.erp-admin-layout').count(), 0)
    assert.equal(await page.getByTestId('mobile-task-flow-steps').locator('[data-step-key]').count(), 3)
  }
  return [
    ...[320, 390].map((width) => {
      const scenario = createTaskDetailVariantScenarios(deps).find((item) => item.name === 'task-detail-rework-mobile-light')
      const current = { ...scenario.workflowTaskFixtures[0], task_status_key: 'done', completed_at: 1790085800 }
      const related = scenario.workflowTaskFixtures.slice(1)
      return {
        ...scenario,
        name: `mobile-task-related-source-${width}`,
        workflowTaskFixtures: [current],
        viewport: { width, height: 568 },
        deviceScaleFactor: 2,
        themeMode: width === 320 ? 'dark' : 'light',
        beforeNavigate: async (page) => {
          await scenario.beforeNavigate(page)
          const fact = { id: current.source_id, fact_no: current.source_no, fact_type: 'REWORK', status: 'CANCELLED', version: 2, subject_type: 'PRODUCT', subject_id: 1, product_sku_id: 1, warehouse_id: 1, unit_id: 1, quantity: '1', occurred_at: current.created_at }
          await page.route('**/rpc/operational_fact', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (!['get_production_fact', 'list_production_facts'].includes(method)) return route.fallback()
            const data = method === 'get_production_fact' ? { production_fact: fact } : stylePaginatedRpcData([fact], 'production_facts', params)
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          })
          page.relatedReads = []
          page.chainState = 'error'
          await page.route('**/rpc/workflow', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (method === 'get_task' && params.task_id === current.id) {
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { task: current } } } })
            }
            if (method === 'list_task_events' && params.task_id === current.id) {
              const event = {
                id: 701, task_id: current.id, task_version: current.version, event_type: 'status_changed',
                actor_display_name: '生产核对员', actor_role_key: 'production', created_at: current.completed_at,
                from_status_key: 'ready', to_status_key: 'done', reason: '返工处理结论已记录',
                ...(params.scope === 'flow' ? { task: current } : {}),
              }
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { items: [event], truncated: false } } } })
            }
            if (method !== 'get_task_handling_chain') return route.fallback()
            assert.equal(params.task_id, current.id)
            page.relatedReads.push(params.view)
            const items = page.chainState === 'ready' ? [current, ...related] : [current]
            const result = page.chainState === 'error' && params.view === 'task'
              ? { code: 500, message: '读取失败' }
              : { code: 0, data: { items, truncated: false, ...(params.view === 'order' ? workflowOrderScopeFixture() : {}) } }
            return route.fulfill({ json: { jsonrpc: '2.0', id, result } })
          })
        },
        verify: async (page) => {
          await page.getByTestId('mobile-role-nav-tasks').click()
          await page.getByRole('tab', { name: /^已办(?:\s|$)/u }).click()
          const card = page.locator(`[data-mobile-task-id="${current.id}"]`)
          const openHistory = async () => clickTaskCardContent(card, card.getByText(current.task_name, { exact: true }))
          await openHistory()
          // 来源关系和记录在任务信息中就地核对，手机办理页不重复打开来源面板。
          const detail = page.getByTestId('mobile-task-detail-screen')
          const trail = detail.getByTestId('workflow-task-event-trail')
          await trail.getByText('任务已完成', { exact: true }).waitFor()
          await trail.getByText(/返工处理结论已记录/u).first().waitFor()
          const chain = detail.getByRole('region', { name: '相关工作', exact: true })
          const retry = chain.getByRole('button', { name: '重试关联任务', exact: true })
          await retry.waitFor()
          const empty = chain.getByText('暂无其他可见任务', { exact: true })
          assert.equal(await empty.count(), 0, '读取失败不冒充空数据')
          page.chainState = 'empty'
          await retry.click()
          await empty.waitFor()
          await page.screenshot({ path: path.join(outputDir, `mobile-related-empty-${width}.png`) })
          await page.getByRole('button', { name: '返回任务列表', exact: true }).click()
          page.chainState = 'ready'
          await openHistory()
          const tabs = chain.getByRole('tablist', { name: '相关工作分类' })
          await tabs.waitFor()
          assert.equal(await chain.locator(`[data-task-row="${current.id}"]`).count(), 0)
          assert.equal(await chain.locator('[data-task-row]').count(), 2)
          assert.equal(await chain.locator('[data-task-row="8802"]').count(), 1)
          await tabs.getByRole('tab', { name: /^已处理/u }).click()
          await chain.locator('[data-task-row="8799"]').waitFor()
          await chain.scrollIntoViewIfNeeded()
          await waitForFiniteAnimations(page)
          const geometry = await chain.evaluate((node) => {
            const main = node.closest('main')
            const footer = node.closest('.mobile-task-screen').querySelector('.mobile-role-action-bar').getBoundingClientRect()
            return [main.clientWidth, main.scrollWidth, node.scrollWidth - node.clientWidth, footer.bottom, innerWidth, innerHeight]
          })
          const [bodyWidth, contentWidth, overflow, bottom, viewportWidth, height] = geometry
          assert.ok(bodyWidth === viewportWidth && contentWidth <= bodyWidth + 1 && overflow <= 1 && Math.abs(bottom - height) <= 1, JSON.stringify(geometry))
          await page.screenshot({ path: path.join(outputDir, `mobile-related-tasks-${width}.png`) })
          await page.getByRole('tab', { name: '任务办理', exact: true }).click()
          const action = page.getByTestId('mobile-task-action-screen')
          await action.getByText('本次任务已结束。', { exact: true }).waitFor()
          assert.equal(await action.locator('[data-business-action-key="related-tasks"], a[href^="/erp/"]').count(), 0)
          await page.getByRole('tab', { name: '任务信息', exact: true }).click()
          await tabs.getByRole('tab', { name: /^已处理/u, selected: true }).waitFor()
          assert.deepEqual([...new Set(page.relatedReads)].sort(), ['order', 'task'])
          assert.equal(await page.getByRole('dialog').count(), 0)
          assert.equal(new URL(page.url()).pathname, scenario.path)
          await assertNoHorizontalOverflow(page, `mobile-task-related-source-${width}`)
        },
      }
    }),
    {
      ...base,
      name: 'mobile-task-business-production-packaging',
      beforeNavigate: async (page) => {
        await base.beforeNavigate(page)
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'explain_action_access' || params.task_id !== task.id) return route.fallback()
          const data = {
            task_id: task.id,
            source_access: { applicable: true, resolved: true, allowed: true },
            actions: [{ action_key: 'complete', allowed: false, owner_role_matched: true, owner_role_key: 'sales', reason_code: 'source_business_required' }],
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
        })
      },
      verify: async (page) => {
        const search = mobileSearchPage(page)
        await submitMobileListSearch(page, search.getByRole('searchbox'), task.source_no)
        await search.locator('mark').filter({ hasText: task.source_no }).first().waitFor()
        await open(page)
        const form = page.getByTestId('mobile-task-fact-form').filter({ visible: true })
        await form.getByLabel('包装版本', { exact: true }).fill('彩盒与唛头已核对')
        await Promise.all([
          page.waitForRequest((request) => {
            const body = request.postDataJSON()
            return body?.method === 'list_role_tasks' && body.params?.keyword === task.source_no
          }),
          page.getByRole('button', { name: '确认办理', exact: true }).click(),
        ])
        await page.getByTestId('mobile-task-flow-steps').getByRole('tab', { name: '结果回执', exact: true }).click()
        const receipt = page.getByTestId('mobile-task-receipt-screen')
        await receipt.getByText('包材要求已确认', { exact: true }).waitFor()
        await receipt.getByText('已完成', { exact: true }).first().waitFor()
        assert.equal(new URL(page.url()).pathname, '/m/sales/tasks')
        await assertNoHorizontalOverflow(page, 'mobile-task-production-business-return')
        await page.screenshot({ path: path.join(outputDir, 'mobile-task-production-business-return.png') })
        await page.locator('.mobile-task-flow-header:visible').getByRole('button', { name: '返回搜索结果', exact: true }).click()
        await search.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
        await search.getByRole('button', { name: '取消', exact: true }).click()
        await search.waitFor({ state: 'hidden' })
        assert.equal(await page.locator('.erp-business-card:visible').filter({ hasText: task.task_name }).count(), 0)
      },
    },
    {
      ...base,
      name: 'mobile-task-business-source-mismatch',
      beforeNavigate: async (page) => {
        await base.beforeNavigate(page)
        page.substituteTaskSource = false
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method } = route.request().postDataJSON()
          if (method !== 'get_task' || !page.substituteTaskSource) return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { task: { ...task, source_id: task.source_id + 1 } } } } })
        })
      },
      verify: async (page) => {
        await open(page, task.task_name, () => { page.substituteTaskSource = true })
        await page.getByText('暂时无法确认任务办理资料或权限，请重新读取。', { exact: true }).waitFor()
        assert.equal(await page.locator('.erp-production-orders-page').count(), 0)
        assert.equal(await page.getByRole('dialog').count(), 0)
        assert.equal(new URL(page.url()).pathname, '/m/sales/tasks')
        await assertNoHorizontalOverflow(page, 'mobile-task-source-mismatch')
        page.substituteTaskSource = false
        await page.getByTestId('mobile-task-fact-form').getByRole('button', { name: '重新读取', exact: true }).click()
        const form = page.getByTestId('mobile-task-fact-form').filter({ visible: true })
        await form.getByText(task.source_no, { exact: true }).waitFor()
        assert.equal(await form.getAttribute('data-source-id'), String(task.source_id))
        assert.equal(await form.getAttribute('data-readonly'), 'true')
        assert.equal(await page.getByTestId('mobile-task-action-screen').getByRole('button', { name: '确认办理', exact: true }).count(), 0)
        await page.getByRole('tab', { name: '任务信息', exact: true }).click()
        await checkPackagingSource(page)
      },
    },
    {
      ...base,
      name: 'mobile-task-business-completed-source',
      workflowTaskFixtures: [{ ...task, task_status_key: 'done' }],
      beforeNavigate: async (page) => {
        await base.beforeNavigate(page)
        page.recordedHistoryFailure = false
        page.recordedHistoryEmpty = false
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method } = route.request().postDataJSON()
          if (method === 'list_task_events') {
            if (page.recordedHistoryFailure) return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 500, message: '读取失败' } } })
            const items = page.recordedHistoryEmpty ? [] : [{ id: 52, task_id: task.id, event_type: 'status_changed', actor_display_name: '包装核对员', actor_role_key: 'sales', created_at: 1790085800, task_version: 2, from_status_key: 'ready', to_status_key: 'done', reason: '包装版本已核对，移交生产。' }]
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { items, truncated: items.length > 0 } } } })
          }
          if (method !== 'get_task') return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { task: { ...task, task_status_key: 'done' } } } } })
        })
      },
      verify: async (page) => {
        await page.getByTestId('mobile-role-nav-tasks').click()
        await page.getByLabel('任务状态', { exact: true }).getByText('已办', { exact: true }).click()
        const card = page.locator('.erp-business-card').filter({ hasText: task.task_name })
        await clickTaskCardContent(card, card.getByText(task.task_name, { exact: true }))
        const detail = page.getByTestId('mobile-task-detail-screen')
        await detail.getByText('已完成', { exact: true }).first().waitFor()
        assert.equal(await detail.getByRole('button', { name: '选择处理方式', exact: true }).count(), 0)
        await checkPackagingSource(page)
        const steps = page.getByTestId('mobile-task-flow-steps')
        const chooseStep = (label) => steps.getByRole('tab', { name: label, exact: true }).click()
        const verifyCompleted = async () => {
          await chooseStep('任务办理')
          const form = page.getByTestId('mobile-task-fact-form').filter({ visible: true })
          await form.getByRole('heading', { name: '查看本次生产资料', exact: true }).waitFor()
          await form.getByText(task.source_no, { exact: true }).waitFor()
          assert.equal(await form.getAttribute('data-source-id'), String(task.source_id))
          assert.equal(await form.getAttribute('data-readonly'), 'true')
          const action = page.getByTestId('mobile-task-action-screen')
          assert.equal(await action.locator('input:enabled,textarea:enabled,[data-business-action-role="primary"]:enabled').filter({ visible: true }).count(), 0)
          assert.equal(await action.getByRole('button', { name: '确认办理', exact: true }).count(), 0)
          assert.equal(await page.getByRole('dialog').count(), 0)
        }
        await verifyCompleted()
        page.recordedHistoryFailure = true
        await chooseStep('结果回执')
        const receipt = page.getByTestId('mobile-task-receipt-screen')
        assert.equal(await receipt.getAttribute('data-outcome'), 'recorded')
        await receipt.getByTestId('workflow-task-action-receipt').getByText('办理结果暂时无法读取', { exact: true }).waitFor()
        await receipt.getByText('办理记录暂时无法读取，请重新读取。', { exact: true }).waitFor()
        assert.equal(await receipt.locator('[data-outcome="confirmed"]').count(), 0)
        page.recordedHistoryFailure = false
        await receipt.getByRole('button', { name: '重新读取办理记录', exact: true }).click()
        await receipt.getByTestId('workflow-task-action-receipt').getByText('包装核对员（业务）', { exact: true }).waitFor()
        await receipt.getByTestId('workflow-task-event-trail').getByText(/包装版本已核对，移交生产。/u).first().waitFor()
        await receipt.getByTestId('workflow-task-event-trail-truncated').waitFor()
        await page.screenshot({ path: path.join(outputDir, 'mobile-task-recorded-result.png') })
        await page.reload()
        await receipt.getByTestId('workflow-task-action-receipt').getByText('包装核对员（业务）', { exact: true }).waitFor()
        const receiptHistoryLength = await page.evaluate(() => window.history.length)
        for (let revisit = 0; revisit < 2; revisit += 1) {
          await verifyCompleted()
          await chooseStep('结果回执')
          await receipt.getByTestId('workflow-task-action-receipt').getByText('包装核对员（业务）', { exact: true }).waitFor()
          assert.equal(await receipt.getAttribute('data-outcome'), 'recorded', '往返后保留历史回执身份')
          assert.equal(await page.evaluate(() => window.history.length), receiptHistoryLength, '步骤往返不堆积回执历史')
        }
        await chooseStep('任务信息')
        await detail.waitFor()
        page.recordedHistoryEmpty = true
        await chooseStep('结果回执')
        // 步骤切换仍复用同版回执，刷新才重新读取记录。
        await receipt.getByTestId('workflow-task-event-trail-truncated').waitFor()
        await page.reload()
        await receipt.getByText('暂无本任务处理记录', { exact: true }).waitFor()
        assert.equal(await receipt.getByText('包装核对员（业务）', { exact: true }).count(), 0)
        await assertNoHorizontalOverflow(page, 'mobile-completed-source-access')
      },
    },
    ...createMobileQualityScenario(deps, open),
  ]
}

function createMobileQualityScenario(deps, open) {
  const base = createProductionTaskHandlingScenarios(deps).find((item) => item.name === 'production-task-quality-direct-focus')
  const task = base.workflowTaskFixtures[0]
  const permission = 'mobile.quality.access'
  const quality = {
    ...base,
    path: '/m/quality/tasks',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    adminProfile: { ...base.adminProfile, permissions: [...base.adminProfile.permissions, permission] },
    effectiveSession: { ...base.effectiveSession, actions: [...base.effectiveSession.actions, permission] },
  }
  const openDecision = async (page) => {
    await open(page, task.task_name)
    const action = page.getByTestId('mobile-task-action-screen')
    await action.getByRole('region', { name: '办理本次质检', exact: true }).waitFor()
    await action.getByRole('button', { name: '提交质检', exact: true }).click()
    await action.getByRole('button', { name: '判定不合格', exact: true }).click()
    const decision = action.getByRole('region', { name: '判定不合格', exact: true })
    await decision.waitFor()
    return { action, decision }
  }
  return [{
    ...quality,
    name: 'mobile-task-business-quality-submit-reject',
    verify: async (page) => {
      const qualityReads = []
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/rpc/quality') {
          const method = request.postDataJSON()?.method
          if (method?.startsWith('get_') || method?.startsWith('list_')) qualityReads.push(method)
        }
      })
      const { action, decision } = await openDecision(page)
      const date = decision.getByLabel('检验日期', { exact: true })
      for (const [width, height] of [[320, 568], [390, 844]]) {
        await page.setViewportSize({ width, height })
        await date.click()
        const calendar = page.locator('.ant-picker-dropdown:visible')
        await calendar.waitFor()
        await waitForFiniteAnimations(page)
        const calendarGeometry = await calendar.evaluate((root) => {
          const metrics = (node) => {
            const box = node.getBoundingClientRect()
            const style = getComputedStyle(node)
            return { className: node.className, left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, minWidth: style.minWidth, padding: style.padding, fontSize: style.fontSize }
          }
          return { viewportWidth: innerWidth, viewportHeight: innerHeight, panel: metrics(root), columns: [...root.querySelectorAll('th')].map(metrics), ancestors: [...root.querySelectorAll('.ant-picker-panel-container, .ant-picker-date-panel, .ant-picker-body, .ant-picker-content')].map(metrics) }
        })
        deps.assert.equal(calendarGeometry.columns.length, 7)
        deps.assert.ok(calendarGeometry.panel.left >= 0 && calendarGeometry.panel.right <= calendarGeometry.viewportWidth && calendarGeometry.panel.top >= 0 && calendarGeometry.panel.bottom <= calendarGeometry.viewportHeight, `手机日历及翻月控件完整可见: ${JSON.stringify(calendarGeometry)}`)
        deps.assert.ok(calendarGeometry.columns.every((column) => column.left >= 0 && column.right <= calendarGeometry.viewportWidth), `手机日历七列均在视口内: ${JSON.stringify(calendarGeometry)}`)
        await writeFile(deps.path.join(deps.outputDir, `mobile-quality-calendar-${width}.json`), JSON.stringify(calendarGeometry, null, 2))
        await page.screenshot({ path: deps.path.join(deps.outputDir, `mobile-quality-calendar-${width}.png`) })
        const selectedDate = calendar.locator('.ant-picker-cell-in-view:not(.ant-picker-cell-disabled)').first()
        const selectedValue = await selectedDate.getAttribute('title')
        await selectedDate.click()
        await calendar.waitFor({ state: 'hidden' })
        deps.assert.equal(await date.inputValue(), selectedValue.replaceAll('-', '/'))
      }
      await action.getByRole('button', { name: '确认不合格', exact: true }).click()
      deps.assert.equal(await decision.locator('.ant-form-item-has-error').count() > 0, true)
      deps.assert.deepEqual([...new Set(qualityReads)], ['get_quality_inspection'], '工序质检任务只读取指定质检单，不依赖来料列表权限')
      await deps.assertNoHorizontalOverflow(page, 'mobile-task-quality-invalid-decision')
      await page.screenshot({ path: deps.path.join(deps.outputDir, 'mobile-task-quality-decision-validation.png') })
    },
  }, {
    // 生产单编制在电脑上进行，手机长表单使用品质岗位实际可填的判定单。
    ...quality,
    name: 'mobile-business-form-back-top',
    viewport: { width: 432, height: 768 },
    deviceScaleFactor: 5,
    verify: async (page) => {
      const { action, decision } = await openDecision(page)
      const editor = action.locator('.erp-business-form-page:visible')
      await assertFormInputsExposed(editor)
      const body = action.locator('main')
      const geometry = await editor.evaluate((node) => {
        const main = node.closest('main')
        const footer = main.parentElement.querySelector('.mobile-role-action-bar').getBoundingClientRect()
        const area = main.getBoundingClientRect()
        const form = node.querySelector('.erp-business-form-page__body')
        return {
          overlay: Boolean(node.closest('[role="dialog"]') || document.querySelector('.ant-modal-mask')),
          fits: area.left >= 0 && area.right <= innerWidth + 1 && area.bottom <= footer.top + 1 && footer.bottom <= innerHeight + 1,
          overflow: Math.max(form.scrollWidth - form.clientWidth, main.scrollWidth - main.clientWidth),
          nested: form.scrollHeight > form.clientHeight + 1,
        }
      })
      deps.assert.deepEqual(geometry, { overlay: false, fits: true, overflow: 0, nested: false })
      const notes = decision.getByLabel('判定备注', { exact: true })
      const draft = '回顶后保留的模拟备注'
      await notes.fill(draft)
      await body.evaluate((node) => { node.scrollTop = 300 })
      await action.getByTestId('mobile-back-to-top').waitFor({ state: 'visible' })
      deps.assert(await notes.evaluate((node) => node === document.activeElement), '输入框保留焦点时仍可发现回顶入口')
      deps.assert(await assertMobileBackToTop(page, body, { screenshotPath: `${deps.outputDir}/mobile-back-top-form-4k.png`, keyboard: true }), '手机长表单支持回顶')
      deps.assert.equal(await notes.inputValue(), draft)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      deps.assert(await assertMobileBackToTop(page, body), '减少动态效果下仍可回顶')
      await page.evaluate(() => {
        const dialogs = new Set()
        const observer = new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof Element)) continue
              if (node.matches('.ant-modal-confirm')) dialogs.add(node)
              for (const dialog of node.querySelectorAll('.ant-modal-confirm')) dialogs.add(dialog)
            }
          }
        })
        observer.observe(document.body, { childList: true, subtree: true })
        window.__styleL1DiscardDialogs = { dialogs, observer }
      })
      const step = (name) => page.getByRole('tab', { name, exact: true })
      await step('任务信息').click()
      const back = page.getByRole('button', { name: '返回任务列表', exact: true })
      await back.click()
      await page.getByRole('button', { name: '继续编辑', exact: true }).click()
      await step('任务办理').click()
      deps.assert.equal(await notes.inputValue(), draft)
      await step('任务信息').click()
      await back.click()
      await page.getByRole('button', { name: '放弃修改', exact: true }).click()
      await page.waitForFunction(() => !Array.from(document.querySelectorAll('.ant-modal-confirm')).some((node) => node.getClientRects().length > 0))
      deps.assert.equal(await page.locator('.ant-modal-confirm:visible').count(), 0, '任务返回只确认一次，不重新打开丢弃对话框')
      await page.getByTestId('mobile-role-bottom-nav').waitFor()
      deps.assert.equal(await page.evaluate(() => {
        const { dialogs, observer } = window.__styleL1DiscardDialogs
        observer.disconnect()
        delete window.__styleL1DiscardDialogs
        return dialogs.size
      }), 2, '继续编辑与放弃修改各触发一次确认，不增加额外确认')
      deps.assert.equal(new URL(page.url()).pathname, '/m/quality/tasks')
    },
  }]
}

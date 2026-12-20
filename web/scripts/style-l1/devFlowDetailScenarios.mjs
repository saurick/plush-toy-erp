import { expect } from 'playwright/test'
import { writeFile } from 'node:fs/promises'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function verifyFocusedFlowRules(page, { assert, assertNoHorizontalOverflow, outputDir, path, keys }) {
  const choose = async (label, value) => {
    const input = page.getByRole('combobox', { name: label, exact: true })
    await page.locator('.ant-select').filter({ has: input }).locator('.ant-select-selector').click()
    await page.locator('.ant-select-dropdown:visible').getByText(value, { exact: true }).click()
  }
  const { origin } = new URL(page.url())
  const flows = keys ? catalog.flows.filter((flow) => keys.includes(flow.key)) : catalog.flows
  let actions = 0
  for (const flow of flows) {
    await page.goto(`${origin}/__dev/business-rules?view=states&flow=${encodeURIComponent(flow.key)}`)
    const reader = page.locator('[data-selected-flow]')
    await expect(reader).toHaveAttribute('data-selected-flow', flow.key)
    await expect(reader.locator('[data-source-reference]:visible, [data-all-transitions]')).toHaveCount(0)
    for (const rule of [...flow.actionRules, ...flow.lifecycleRules]) {
      const lifecycle = flow.lifecycleRules.includes(rule)
      await choose(lifecycle ? '主数据对象' : '办理动作', rule.label)
      const content = reader.locator(lifecycle ? '[data-master-lifecycle-rules]' : '[data-action-rules]')
      const detail = content.locator('.erp-dev-flow-rule-detail')
      const full = content.getByRole('checkbox', { name: '完整规则' })
      await expect(full).not.toBeChecked()
      for (const field of ['condition', 'blocked', 'effect', 'recovery']) await expect(detail).toContainText(rule.pathLabels[field])
      await expect(detail).not.toContainText(rule.condition)
      await full.check()
      for (const field of ['condition', 'blocked', 'effect', 'recovery']) await expect(detail).toContainText(rule[field])
      await full.uncheck()
      await expect(detail).toContainText(rule.pathLabels.recovery)
      actions += 1
    }
    if (flow.transitions.length) {
      await expect(reader.getByRole('group', { name: '状态转换筛选', exact: true })).toHaveCount(0)
      const graph = reader.locator('[data-business-flow]')
      await expect(graph).toHaveAttribute('data-graph-status', 'rendered')
      await expect(graph.locator('[data-graph-node]')).toHaveCount(flow.states.length)
      await expect(graph.locator('[data-graph-wire]')).toHaveCount(flow.transitions.length)
      await graph.locator('[data-graph-node]').first().click()
      await expect(reader.locator('.erp-dev-flow-selected-state')).toBeVisible()
      await expect(graph.locator('[data-graph-node]')).toHaveCount(flow.states.length)
      await expect(graph.locator('[data-graph-wire]')).toHaveCount(flow.transitions.length)
    }
    await assertNoHorizontalOverflow(page, flow.label)
  }
  assert(actions > 0, '实际遍历办理规则和启停规则')
  await writeFile(path.join(outputDir, keys ? 'focused-rule-reading.json' : 'all-rule-reading.json'), JSON.stringify({ flows: flows.map((flow) => ({ key: flow.key, actions: flow.actionRules.length, lifecycleRules: flow.lifecycleRules.length })), verifiedRules: actions }, null, 2))
  await page.goto(`${origin}/__dev/business-rules?view=states&flow=fact.shipment`)
  await expect(page.getByRole('combobox', { name: '办理动作', exact: true })).toBeVisible()
  for (const width of [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    await assertNoHorizontalOverflow(page, `聚焦规则 ${width}`)
  }
  await page.screenshot({ path: path.join(outputDir, 'focused-business-rules-4k.png') })
}

export function createDevFlowDetailScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  const assertDefinitionSelectorWidth = async (page) => {
    const selector = page.locator('.erp-dev-flow-definition-selector > .erp-workbench-toolbar__controls > .ant-select')
    await expect(selector).toBeVisible()
    const viewport = page.viewportSize()
    const input = selector.getByRole('combobox')
    const selectedLabel = await selector.locator('.ant-select-selection-item').innerText()
    const popup = page.locator('.erp-dev-flow-definition-select-popup:visible')
    await selector.locator('.ant-select-selector').click()
    await expect(popup.locator('.ant-select-item-option-selected')).toHaveCount(1)
    const selectedTitle = await popup.locator('.ant-select-item-option-selected').getAttribute('title')
    await input.press('Escape')
    await expect(popup).toBeHidden()
    for (const hasValue of [true, false]) {
      if (!hasValue) {
        const returnsToFacts = await input.getAttribute('id') === 'dev-flow-fact-select'
        await selector.locator('.ant-select-clear').click()
        if (returnsToFacts) await expect(page.getByRole('region', { name: '业务事实目录' })).toBeVisible()
      }
      for (const width of [1024, 1920, 3840]) {
        await page.setViewportSize({ width, height: 1080 })
        const bounds = await selector.boundingBox()
        const toolbar = await page.locator('.erp-dev-flow-definition-selector > .erp-workbench-toolbar__controls').boundingBox()
        assert(Math.abs(bounds.width - 420) <= 1, '定义选择器在空值及选中后均保留 420px 可读宽度，不随桌面拉伸或按内容收缩')
        assert(Math.abs(bounds.x - toolbar.x) <= 1, '对象选择从阅读区左侧开始，不叠加标签或留空白列')
        const filter = page.getByRole('button', { name: '关联筛选', exact: true })
        if (await filter.count()) {
          const box = await filter.boundingBox()
          assert(Math.abs(box.y - bounds.y) <= 1 && box.x - bounds.x - bounds.width <= 16, '筛选紧接对象选择，同一行就近操作')
        }
        await selector.locator('.ant-select-selector').click()
        await expect(popup.locator('.erp-dev-flow-definition-option').first()).toBeVisible()
        await waitForFiniteAnimations(page, { selector: '.erp-dev-flow-definition-select-popup' })
        const menu = await popup.boundingBox()
        assert(Math.abs(menu.width - 560) <= 1, '复杂定义菜单保留独立的 560px 阅读宽度')
        assert(menu.x >= 16 && menu.x + menu.width <= width - 16, '定义菜单保留视口边距')
        const options = await popup.locator('.erp-dev-flow-definition-option').evaluateAll((nodes) => nodes.map((node) => {
          const label = node.querySelector('.erp-dev-flow-definition-option__label')
          return {
            labelWidth: label.getBoundingClientRect().width,
            contentWidth: node.closest('.ant-select-item-option-content').getBoundingClientRect().width,
            labelOverflow: label.scrollWidth - label.clientWidth,
          }
        }))
        assert(options.length > 0, '实际定义选项已加载')
        for (const option of options) {
          assert(Math.abs(option.labelWidth - option.contentWidth) <= 1, '业务名称占满分类缩进和勾选标记之间的可用行宽')
          assert(option.labelOverflow <= 1, '名称不裁切或横向溢出')
        }
        if (!hasValue && width === 1920 && await input.getAttribute('id') === 'dev-flow-state-select') {
          await page.screenshot({ path: path.join(outputDir, 'flow-definition-dropdown-4k.png') })
          await page.screenshot({ path: path.join(outputDir, 'flow-definition-dropdown-detail.png'), clip: { x: bounds.x - 12, y: bounds.y - 12, width: menu.width + 32, height: menu.y + menu.height - bounds.y + 28 } })
        }
        await input.press('Escape')
        await expect(popup).toBeHidden()
        await assertNoHorizontalOverflow(page)
      }
    }
    await page.setViewportSize(viewport)
    await expect(input).not.toBeEditable()
    await selector.locator('.ant-select-selector').click()
    await popup.locator(`.ant-select-item-option[title=${JSON.stringify(selectedTitle)}]`).click()
    await expect(popup).toBeHidden()
    await expect(selector.locator('.ant-select-selection-item')).toHaveText(selectedLabel)
  }
  const sessions = new WeakMap()
  const definition = catalog.processDefinitions.find((item) => item.processKey === 'sales_order_acceptance')
  const active = definition.nodes.find((item) => item.type === 'approval')
  const task = (id) => ({
    id,
    version: 1,
    task_code: `QA-TASK-${id}`,
    task_name: '模拟订单审批',
    task_group: 'sales_order_approval',
    task_status_key: 'blocked',
    owner_role_key: active.ownerPool,
    source_type: 'sales_order',
    source_id: 1001,
    source_no: 'SO-QA-DETAIL-001',
    blocked_reason: '补齐审批资料',
    discovery: { assignee_name: '模拟办理人' },
    assignee_id: 31,
    ...(id === 21 ? { process_instance_id: 10, process_node_instance_id: 20 } : {}),
  })
  const node = { id: 20, process_instance_id: 10, node_key: active.key, node_type: 'approval', attempt: 2, version: 1, status: 'blocked', started_at: 1800000005 }
  const context = {
    source: { type: 'sales_order', id: 1001, no: 'SO-QA-DETAIL-001' },
    process_instance: { id: 10, process_key: definition.processKey, process_version: definition.processVersion, status: 'blocked', started_at: 1800000000 },
    linked_node: node,
    approval_form: null,
    nodes: [node, { id: 25, process_instance_id: 10, node_key: 'end', node_type: 'end', attempt: 1, version: 1, status: 'waiting' }],
    current_nodes: [node],
    completed_nodes: [],
    current_responsibilities: [{ node_instance_id: node.id, owner_role_key: active.ownerPool }],
  }
  return [{
    name: 'dev-flow-state-details-desktop-light',
    path: '/__dev/status-flows?view=chain&chain=all',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    auth: 'admin',
    mockAdminRpc: true,
    beforeNavigate: async (page) => {
      await page.addInitScript(() => { window.print = () => {} })
      const state = { denyTask: false, denyEvents: true, denyRuntime: false, denyOlder: true, reads: [], eventQueries: [] }
      sessions.set(page, state)
      await page.route('**/rpc/workflow', async (route) => {
        const rpc = route.request().postDataJSON()
        state.reads.push(rpc.method)
        let result
        if (rpc.method === 'get_task') result = state.denyTask ? { code: 1, message: '当前任务不可读取' } : { code: 0, data: { task: task(Number(rpc.params.task_id)) } }
        else if (rpc.method === 'list_task_events') {
          state.eventQueries.push(rpc.params)
          const cursor = Number(rpc.params.before_event_id || 0)
          const events = Array.from({ length: 101 }, (_, index) => ({ id: 101 - index, event_type: index === 100 ? 'source_state_changed' : 'status_changed', from_status_key: 'ready', to_status_key: 'blocked', created_at: 1800000010 - index, reason: index === 0 ? '补齐审批资料' : '', payload: index === 100 ? { from_business_status_key: 'project_pending', to_business_status_key: 'project_approved' } : {} }))
          const remaining = events.filter((event) => !cursor || event.id < cursor)
          result = state.denyEvents || (cursor && state.denyOlder)
            ? { code: 1, message: '当前任务不可读取' }
            : { code: 0, data: { items: remaining.slice(0, rpc.params.limit), truncated: remaining.length > rpc.params.limit } }
        }
        else if (rpc.method === 'get_task_process_context') result = state.denyRuntime ? { code: 1, message: '流程暂不可读取' } : { code: 0, data: { process_context: context } }
        else return route.fallback()
        await route.fulfill({ json: { jsonrpc: '2.0', id: rpc.id, result } })
      })
    },
    verify: async (page) => {
      const visit = async (query) => {
        await page.goto(new URL(`/__dev/status-flows?${query}`, page.url()).href)
        await page.locator('[data-catalog-status="ready"]').waitFor()
      }
      const tabs = page.getByRole('tablist', { name: '规则与事实视图' })
      const choose = async (label) => tabs.getByRole('tab', { name: label, exact: true }).click()
      await expect(page.getByRole('button', { name: '技术详情', exact: true })).toHaveCount(0)
      await expect(page.getByRole('tablist', { name: '流程探索视图' })).toHaveCount(0)
      await page.getByRole('link', { name: '规则与事实', exact: true }).click()
      await expect(tabs).toBeVisible()
      await expect(page.getByRole('button', { name: /^返回 / })).toHaveCount(0)
      await expect(page.locator('[data-all-transitions]')).toHaveCount(0)
      await expect(page.locator('.erp-dev-flow-state-list')).toHaveCount(0)
      const graph = page.locator('.erp-dev-flow-state-rule [data-business-flow]')
      await expect(graph).toHaveAttribute('data-graph-status', 'rendered')
      await assertDefinitionSelectorWidth(page)
      await graph.locator('[data-graph-node]').first().click()
      await expect(page.locator('.erp-dev-flow-selected-state')).toBeVisible()
      const command = page.locator('.erp-state-command')
      await expect(command.getByRole('combobox', { name: '选择状态对象' })).toBeVisible()
      await expect(command.getByRole('button', { name: '精确转换条件' })).toBeVisible()
      await expect(command.locator('.erp-state-command__context')).toContainText('已选')
      await expect(page.locator('.erp-dev-flow-state-rule .erp-workbench-object__bar')).toHaveCount(0)
      await expect(page.getByRole('region', { name: '精确转换条件' })).toBeVisible()
      await expect(page.locator('[data-transition-key]').first()).toBeVisible()
      await expect(page.getByRole('group', { name: '状态转换筛选', exact: true })).toHaveCount(0)
      await page.screenshot({ path: path.join(outputDir, 'flow-details-state.png') })
      await choose('业务事实')
      const factList = page.getByRole('region', { name: '业务事实目录' })
      await factList.getByRole('radio').first().check()
      await factList.getByRole('button', { name: '查看事实规则', exact: true }).click()
      await expect(page.getByText('何时生效', { exact: true })).toBeVisible()
      await assertDefinitionSelectorWidth(page)
      await expect(page.getByText('权威真源', { exact: true })).toBeHidden()
      await page.screenshot({ path: path.join(outputDir, 'flow-details-fact.png') })
      await expect(page.locator('[data-selected-fact] [data-evidence-disclosure]')).toHaveCount(0)
      await expect(page.getByText('防止重复', { exact: true })).toBeVisible()
      await choose('审批流程')
      await expect(page.locator('.erp-dev-flow-process-definition')).toBeVisible()
      await expect(page.locator('.erp-dev-flow-runtime-instance')).toHaveCount(0)
      await expect(page.getByText('当前查看流程定义；实际进度按任务查询。', { exact: true })).toHaveCount(0)
      await expect(page.getByText('流程定义与 variant', { exact: true })).toHaveCount(0)
      await expect(page.locator('.erp-dev-flow-process-definition .erp-workbench-section__heading')).toHaveCount(0)
      await assertDefinitionSelectorWidth(page)
      const processGraph = page.locator('.erp-dev-flow-process-definition [data-business-flow]')
      await expect(processGraph).toHaveAttribute('data-graph-status', 'rendered')
      const selectorBox = await page.locator('.erp-dev-flow-definition-selector').boundingBox()
      const graphBox = await processGraph.boundingBox()
      const heading = page.locator('.erp-dev-flow-process-definition .erp-dev-rule-heading')
      await expect(heading).toHaveCount(1)
      const titleBox = await heading.boundingBox()
      assert(titleBox.y - selectorBox.y - selectorBox.height <= 24 && graphBox.y - titleBox.y - titleBox.height <= 24, '定义版本和标题紧接选择器，流程图紧接唯一标题')
      await expect(page.locator('.erp-dev-flow-process-definition')).toHaveCSS('border-width', '0px')
      await page.screenshot({ path: path.join(outputDir, 'flow-details-process.png') })
      for (const node of await processGraph.locator('[data-graph-node]').all()) {
        await node.click()
        await expect(node).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('.erp-dev-flow-process-definition .erp-dev-fulfillment-guide__focus strong')).toHaveText(await node.getAttribute('aria-label'))
      }
      await processGraph.locator('[data-graph-node][aria-pressed="true"]').click()
      await expect(page.locator('.erp-dev-flow-process-definition .erp-dev-fulfillment-guide__focus')).toHaveCount(0)
      const strip = await tabs.elementHandle()
      const stripBox = await tabs.boundingBox()
      const motion = await verifyMobileNavigationMotion(page, assert, '[aria-label="规则与事实视图"]', 2)
      const reduced = await verifyMobileNavigationMotion(page, assert, '[aria-label="规则与事实视图"]', 0, true)
      await writeFile(path.join(outputDir, 'flow-details-navigation-motion.json'), JSON.stringify({ motion, reduced }, null, 2))
      assert(await strip.evaluate((el) => el.isConnected), '规则分类切换保持挂载')
      const afterBox = await tabs.boundingBox()
      assert(Math.abs(stripBox.x - afterBox.x) <= 1 && Math.abs(stripBox.width - afterBox.width) <= 1, '关联页签条保持位置与宽度')
      await choose('财务口径')
      const financeControl = page.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '财务口径类型', exact: true }) })
      await expect(financeControl).toBeVisible()
      await expect(page.getByRole('tablist', { name: '财务口径类型', exact: true })).toHaveCount(0)
      await expect(page.locator('[data-finance-rule-card]')).toHaveCount(6)
      await page.getByRole('combobox', { name: '财务口径类型', exact: true }).fill('月结')
      await page.getByRole('option', { name: '月结到期日', exact: true }).click()
      await expect(page.getByRole('group', { name: '账期日期轨道' })).toBeVisible()
      await expect(page.getByText('这里只演示日期。真实账款保留发生时刻，到期时间以服务端冻结记录为准。', { exact: true })).toBeVisible()
      await choose('业务事实')
      await choose('财务口径')
      await expect(financeControl.locator('.ant-select-selection-item')).toHaveText('月结到期日')
      const financialOrigin = page.url()
      await page.getByRole('link', { name: '查询财务记录', exact: true }).click()
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/business-rules' && url.searchParams.get('view') === 'finance_records')
      await expect(tabs.getByRole('tab', { selected: true })).toHaveText('财务口径')
      await expect(page.getByPlaceholder('搜账款或来源单')).toBeVisible()
      await expect(page.locator('#dev-flow-task-search')).toHaveCount(0)
      await page.goBack()
      await expect(page).toHaveURL(financialOrigin)
      await expect(financeControl.locator('.ant-select-selection-item')).toHaveText('月结到期日')
      await visit('view=finance_records&task_id=21')
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/business-rules' && !url.searchParams.has('task_id'))
      await expect(page.getByPlaceholder('搜账款或来源单')).toBeVisible()
      await page.getByRole('link', { name: '建模工作台', exact: true }).click()
      await page.getByRole('link', { name: '按单核对', exact: true }).click()
      await expect(page.locator('#dev-flow-task-search')).toBeVisible()
      const results = page.getByRole('tablist', { name: '关联信息类型' })
      await expect(results).toHaveCount(0)
      await page.locator('#dev-flow-task-search').fill('21')
      await page.locator('#dev-flow-task-search').press('Enter')
      await expect(page.locator('.erp-dev-flow-runtime-instance')).toBeVisible()
      await expect(results.getByRole('tab', { selected: true })).toHaveText('流程轨迹')
      const selectedQuery = new URL(page.url()).searchParams
      assert.equal(selectedQuery.get('chain'), 'sales_to_production', '按销售任务读回所属销售链路')
      assert.equal(selectedQuery.has('process'), false, '销售任务的轨迹不能由地图默认流程补写')
      await expect(page.locator('.erp-dev-flow-runtime-instance')).toContainText('SO-QA-DETAIL-001')
      await page.getByRole('button', { name: '清除当前任务', exact: true }).click()
      await expect(results).toHaveCount(0)
      await expect(page.locator('#dev-flow-task-search')).toHaveValue('')
      assert(!new URL(page.url()).searchParams.has('task_id'))
      await visit('view=workflow&task_id=21')
      await expect(page.getByText('任务协同记录读取失败', { exact: true })).toBeVisible()
      sessions.get(page).denyEvents = false
      await page.getByRole('button', { name: '重试', exact: true }).click()
      await expect(page.getByText('模拟办理人', { exact: true })).toBeVisible()
      await expect(page.locator('.erp-dev-flow-events .workflow-task-event-trail__reason').first()).toContainText('补齐审批资料')
      await expect(page.locator('.erp-dev-flow-events li')).toHaveCount(100)
      await page.getByRole('button', { name: '加载更早记录', exact: true }).click()
      await expect(page.getByText('更早记录读取失败', { exact: true })).toBeVisible()
      await expect(page.locator('.erp-dev-flow-events li')).toHaveCount(100)
      const retryOlder = page.getByRole('button', { name: '重试加载更早记录', exact: true })
      await expect(retryOlder).toHaveText('重试加载更早记录')
      await expect(retryOlder).toHaveAccessibleName('重试加载更早记录')
      await expect(retryOlder).toBeEnabled()
      sessions.get(page).denyOlder = false
      await retryOlder.click()
      await expect(page.locator('.erp-dev-flow-events li')).toHaveCount(101)
      await expect(page.getByText('来源业务进度已更新', { exact: true })).toBeVisible()
      await expect(page.getByText('已显示该任务全部可见记录', { exact: true })).toBeVisible()
      assert.equal(sessions.get(page).eventQueries.at(-1).before_event_id, 2)

      const evidence = page.locator('[data-workflow-task] [data-flow-evidence]')
      await expect(evidence.getByText('数据来源', { exact: true })).toBeVisible()
      await expect(evidence).toContainText('workflow.list_task_events')
      await page.screenshot({ path: path.join(outputDir, 'flow-details-workflow.png') })
      await expect(page.getByRole('button', { name: /^返回 / })).toHaveCount(0)
      await expect(results.getByRole('tab')).toHaveText(['流程轨迹', '关联任务', '协同记录'])
      await page.evaluate(() => window.scrollTo({ top: 420, behavior: 'instant' }))
      const readingY = await page.evaluate(() => window.scrollY)
      assert(readingY > 0, '事件列表足够长，可验证返回后的阅读位置')
      await page.getByRole('button', { name: '搜索定义', exact: true }).evaluate((el) => el.click())
      const search = page.getByRole('dialog', { name: '搜索定义' })
      await search.getByRole('textbox').fill('销售订单')
      await search.getByRole('textbox').press('Enter')
      await search.getByRole('button', { name: /source\.sales_order$/u }).click()
      await expect(page.locator('#dev-flow-task-search')).toHaveCount(0)
      await page.goBack()
      await expect(page.locator('.erp-dev-flow-events li')).toHaveCount(100)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(readingY)
      await expect(results.getByRole('tab', { name: '协同记录', exact: true })).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('button', { name: /^返回 / })).toHaveCount(0)
      sessions.get(page).denyTask = true
      await page.reload()
      await expect(page.getByText('任务读取失败', { exact: true })).toBeVisible()
      await expect(page.locator('[data-workflow-task]')).toHaveCount(0)
      sessions.get(page).denyTask = false
      await page.getByRole('button', { name: '重试', exact: true }).click()
      await expect(page.getByText('模拟办理人', { exact: true })).toBeVisible()

      const primaryStrip = await results.elementHandle()
      const primaryMotion = await verifyMobileNavigationMotion(page, assert, '[aria-label="关联信息类型"]', 0)
      const primaryReduced = await verifyMobileNavigationMotion(page, assert, '[aria-label="关联信息类型"]', 2, true)
      await writeFile(path.join(outputDir, 'flow-primary-navigation-motion.json'), JSON.stringify({ primaryMotion, primaryReduced }, null, 2))
      await results.getByRole('tab', { name: '流程轨迹', exact: true }).click()
      assert(await primaryStrip.evaluate((el) => el.isConnected), '关联页签切换保持同一导航节点')
      const instance = page.locator('.erp-dev-flow-runtime-instance')
      await expect(instance).toBeVisible()
      await expect(page.locator('#dev-flow-process-select')).toHaveCount(0)
      await expect(page.locator('.erp-dev-flow-process-definition')).toHaveCount(0)
      await expect(instance.locator('[data-flow-evidence]')).toContainText('workflow.get_task_process_context')
      await expect(instance.getByText('第 2 次', { exact: true })).toBeVisible()
      await expect(instance.locator('[aria-label="实际流程节点"] li')).toHaveCount(1)
      await expect(instance.getByText(/^开始：/)).toBeVisible()
      await expect(instance.getByText('尚有待确定的后续路径；未激活分支不列为已发生步骤。', { exact: true })).toBeVisible()

      await page.screenshot({ path: path.join(outputDir, 'flow-details-runtime.png') })
      await expect(instance.getByRole('heading', { name: '运行依据与责任核对', exact: true })).toBeVisible()
      await expect(instance.getByText('实例标识', { exact: true })).toBeVisible()
      await expect(instance.getByLabel('流程责任来源核对')).toBeVisible()
      sessions.get(page).denyRuntime = true
      await page.reload()
      await expect(page.getByText('运行实例读取失败', { exact: true })).toBeVisible()
      await expect(instance).toHaveCount(0)
      sessions.get(page).denyRuntime = false
      await page.getByRole('button', { name: '重试', exact: true }).click()
      await expect(instance).toBeVisible()
      await page.getByRole('button', { name: '浏览流程定义', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.get('view'), 'processes')
      await expect(page.locator('.erp-dev-flow-process-definition')).toBeVisible()
      await page.goBack()
      await expect(instance).toBeVisible()
      const runtimeReads = sessions.get(page).reads.filter((name) => name === 'get_task_process_context').length
      await visit('view=runtime&task_id=22')
      await expect(page.locator('[data-task-runtime-boundary="unlinked"]')).toBeVisible()
      await expect(instance).toHaveCount(0)
      assert(sessions.get(page).reads.filter((name) => name === 'get_task_process_context').length === runtimeReads, '未关联任务不补造运行节点')
      for (const view of ['states', 'facts', 'processes', 'finance_rules']) {
        await visit(`view=${view}${view === 'finance_rules' ? '&finance_rule=sources' : view === 'facts' ? `&fact=${catalog.factDefinitions[0].factKey}` : ''}`)
        const selector = page.locator('.erp-dev-flow-definition-selector')
        await expect(selector).toBeVisible()
        const label = await selector.locator('.ant-select-selection-item').first().innerText()
        const printTitle = page.locator(view === 'finance_rules' ? '.erp-dev-flow-print-title' : '.erp-dev-rule-heading h2')
        const checkScreenTitle = async () => {
          if (view === 'states') {
            await expect(selector.locator('.ant-select-selection-item')).toHaveText(label)
            await expect(printTitle).toHaveCount(0)
          } else if (view === 'finance_rules') await expect(printTitle).toBeHidden()
          else await expect(printTitle).toBeVisible()
        }
        await checkScreenTitle()
        const diagram = page.locator('.erp-dev-flow-main [data-business-flow]')
        if (await diagram.count()) await expect(diagram).toHaveAttribute('data-graph-status', 'rendered')
        await page.getByRole('button', { name: '导出', exact: true }).click()
        await page.getByRole('menuitem', { name: '当前视图 · 打印 / 保存 PDF', exact: true }).click()
        await expect(page.locator('[data-flow-print-current]')).toBeVisible()
        await expect(printTitle).toBeVisible()
        await expect(printTitle).toHaveText(label)
        await expect(selector).toBeHidden()
        if (await diagram.count()) await expect(diagram.locator('[data-graph-node]').first()).toBeVisible()
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
        await expect(selector).toBeVisible()
        await checkScreenTitle()
      }
      await page.setViewportSize({ width: 1024, height: 768 })
      for (const query of ['view=states', `view=facts&fact=${catalog.factDefinitions[0].factKey}`, 'view=processes', 'view=workflow&task_id=21']) {
        await visit(query)
        await expect(page.locator('[data-catalog-status="ready"]')).toBeVisible()
        if (query !== 'view=workflow&task_id=21') await assertDefinitionSelectorWidth(page)
        await assertNoHorizontalOverflow(page, `关联信息窄窗口 ${query}`)
      }
      assert(sessions.get(page).reads.every((method) => ['get_task', 'get_task_handling_chain', 'list_task_events', 'get_task_process_context'].includes(method)), '按单核对只读取正式任务和流程接口')
    },
  }, {
    name: 'dev-finance-date-example',
    path: '/__dev/business-rules?view=finance_rules&finance_rule=terms',
    viewport: { width: 1440, height: 900 },
    auth: 'admin',
    mockAdminRpc: true,
    verify: async (page) => {
      const financeDate = page.getByRole('textbox', { name: '中国业务日期', exact: true })
      await expect(financeDate).toHaveValue('2026/10/01')
      await financeDate.click()
      const datePopup = page.locator('.erp-business-date-picker-dropdown:not(.ant-picker-dropdown-hidden)')
      await datePopup.locator('.ant-picker-header-next-btn').click()
      await datePopup.locator('.ant-picker-cell-in-view[title="2026-11-02"]').click()
      await expect(financeDate).toHaveValue('2026/11/02')
      await expect(page.getByText('2026-11-30 月末 + 30 天 = 2026-12-30', { exact: true })).toBeVisible()
      const financePicker = page.locator('.erp-business-date-input').filter({ has: financeDate })
      await financePicker.hover()
      await financePicker.locator('.ant-picker-clear').click()
      await expect(page.getByText('请输入有效日期和非负整数天数。', { exact: true })).toBeVisible()
      await expect(datePopup).toBeHidden()
      await assertNoHorizontalOverflow(page, '财务口径日期示例')
    },
  }, {
    name: 'dev-flow-rules-complete',
    path: '/__dev/status-flows?view=states&flow=process.instance',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    auth: 'admin',
    mockAdminRpc: true,
    verify: async (page) => verifyFocusedFlowRules(page, { assert, assertNoHorizontalOverflow, outputDir, path }),
  }, {
    name: 'dev-flow-action-rules-desktop-light',
    path: '/__dev/status-flows?view=states&flow=workflow.task',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    auth: 'admin',
    mockAdminRpc: true,
    verify: async (page) => verifyFocusedFlowRules(page, { assert, assertNoHorizontalOverflow, outputDir, path, keys: ['workflow.task', 'fact.shipment', catalog.flows.find((flow) => flow.lifecycleRules.length).key] }),
  }]
}

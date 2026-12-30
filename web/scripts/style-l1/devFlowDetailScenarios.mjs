import { expect } from 'playwright/test'
import { writeFile } from 'node:fs/promises'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function verifyFocusedFlowRules(page, { assert, assertNoHorizontalOverflow, outputDir, path, keys }) {
  const choose = async (label, value) => {
    await page.getByRole('button', { name: new RegExp(`^${label}：`, 'u') }).click()
    const panel = page.getByRole('dialog', { name: `选择${label}` })
    await panel.getByRole('button', { name: value, exact: true }).click()
    await expect(panel).toBeHidden()
  }
  const { origin } = new URL(page.url())
  const flows = keys ? catalog.flows.filter((flow) => keys.includes(flow.key)) : catalog.flows
  let actions = 0
  for (const flow of flows) {
    await page.goto(`${origin}/__dev/business-rules?view=states&flow=${encodeURIComponent(flow.key)}`)
    const reader = page.locator('[data-selected-flow]')
    await expect(reader).toHaveAttribute('data-selected-flow', flow.key)
    await expect(reader.locator('[data-source-reference]:visible, [data-all-transitions]')).toHaveCount(0)
    if (flow.actionRules.length) await reader.getByRole('tab', { name: '办理规则', exact: true }).click()
    for (const rule of [...flow.actionRules, ...flow.lifecycleRules]) {
      const lifecycle = flow.lifecycleRules.includes(rule)
      await choose(lifecycle ? '主数据对象' : '办理动作', rule.label)
      const content = reader.locator(lifecycle ? '[data-master-lifecycle-rules]' : '[data-action-rules]')
      const detail = content.locator('.erp-dev-flow-rule-detail')
      const full = content.getByRole('checkbox', { name: '完整规则' })
      await expect(full).toHaveCount(0)
      for (const field of ['condition', 'blocked', 'effect', 'recovery']) await expect(detail).toContainText(rule[field])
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
  await page.getByRole('tab', { name: '办理规则', exact: true }).click()
  await expect(page.getByRole('button', { name: /^办理动作：/u })).toBeVisible()
  for (const width of [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    await assertNoHorizontalOverflow(page, `聚焦规则 ${width}`)
  }
  await page.screenshot({ path: path.join(outputDir, 'focused-business-rules-4k.png') })
}

export function createDevFlowDetailScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  const assertDefinitionSelectorWidth = async (page) => {
    const selector = page.locator('.erp-dev-flow-definition-selector .erp-choice-popover')
    const input = selector.getByRole('button')
    await expect(input).toBeVisible()
    const viewport = page.viewportSize()
    const selectedLabel = await input.innerText()
    const popup = page.getByRole('dialog', { name: /^选择(状态对象|流程定义|事实定义)$/u })
    const items = popup.locator('.erp-choice-popover__options')
    await input.click()
    await expect(items.getByRole('button', { pressed: true })).toHaveText(selectedLabel)
    await page.keyboard.press('Escape')
    await expect(popup).toBeHidden()
    for (const hasValue of [true, false]) {
      if (!hasValue) {
        const returnsToFacts = await input.getAttribute('id') === 'dev-flow-fact-select'
        await input.click()
        await popup.getByRole('button', { name: '清空选择' }).click()
        await expect(popup).toBeHidden()
        if (returnsToFacts) await expect(page.getByRole('region', { name: '业务事实目录' })).toBeVisible()
      }
      for (const width of [1024, 1920, 3840]) {
        await page.setViewportSize({ width, height: 1080 })
        await waitForFiniteAnimations(page)
        const bounds = await selector.boundingBox()
        const toolbar = await page.locator('.erp-dev-flow-definition-selector > .erp-workbench-toolbar__controls').boundingBox()
        assert(Math.abs(bounds.width - 420) <= 1, '定义选择器在空值及选中后均保留 420px 可读宽度，不随桌面拉伸或按内容收缩')
        assert(Math.abs(bounds.x - toolbar.x) <= 1, '对象选择从阅读区左侧开始，不叠加标签或留空白列')
        await expect(page.getByRole('button', { name: '关联筛选', exact: true })).toHaveCount(0)
        await input.click()
        await expect(items.getByRole('button').first()).toBeVisible()
        await waitForFiniteAnimations(page, { selector: '.erp-anchored-control-popover' })
        const surface = popup.locator('xpath=ancestor::*[contains(@class,"ant-popover-inner") and not(contains(@class,"inner-content"))]')
        await expect.poll(async () => (await surface.boundingBox()).width, { message: '展开后面板保留 560px 阅读宽度' }).toBeCloseTo(560, 0)
        const menu = await surface.boundingBox()
        assert(menu.x >= 16 && menu.x + menu.width <= width - 16, '定义面板保留视口边距')
        const options = await items.getByRole('button').evaluateAll((nodes) => nodes.map((node) => ({
          label: node.textContent,
          overflow: node.scrollWidth - node.clientWidth,
        })))
        assert(options.length > 0 && options.every((item) => item.label && item.overflow <= 1), '分组候选完整显示名称且不横向溢出')
        if (!hasValue && width === 1920 && await input.getAttribute('id') === 'dev-flow-state-select') {
          await page.screenshot({ path: path.join(outputDir, 'flow-definition-dropdown-4k.png') })
          await page.screenshot({ path: path.join(outputDir, 'flow-definition-dropdown-detail.png'), clip: { x: bounds.x - 12, y: bounds.y - 12, width: menu.width + 32, height: menu.y + menu.height - bounds.y + 28 } })
        }
        await page.keyboard.press('Escape')
        await expect(popup).toBeHidden()
        await assertNoHorizontalOverflow(page)
      }
    }
    await page.setViewportSize(viewport)
    await expect(selector.getByRole('combobox')).toHaveCount(0)
    await input.click()
    await items.getByRole('button', { name: selectedLabel, exact: true }).click()
    await expect(popup).toBeHidden()
    await expect(input).toHaveText(selectedLabel)
  }
  return [{
    name: 'dev-flow-state-details-desktop-light',
    path: '/__dev/flow-explorer?workspace=atlas',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    auth: 'admin',
    mockAdminRpc: true,
    verify: async (page) => {
      const visit = async (query) => {
        await page.goto(new URL(`/__dev/business-rules?${query}`, page.url()).href)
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
      await expect(command.locator('#dev-flow-state-select')).toBeVisible()
      for (const name of ['精确转换条件', '导出', '关联筛选']) {
        await expect(command.getByRole('button', { name, exact: true })).toHaveCount(0)
      }
      await expect(command.locator('.erp-state-command__context')).toContainText('已选')
      await expect(page.locator('.erp-dev-flow-state-rule .erp-workbench-object__bar')).toHaveCount(0)
      await expect(page.getByRole('table', { name: '状态对照', exact: true })).toBeVisible()
      await page.getByRole('tab', { name: '转换条件', exact: true }).click()
      await expect(page.getByRole('region', { name: '精确转换条件' })).toBeVisible()
      await expect(page.locator('[data-transition-key]').first()).toBeVisible()
      await expect(page.getByRole('group', { name: '状态转换筛选', exact: true })).toHaveCount(0)
      await page.screenshot({ path: path.join(outputDir, 'flow-details-state.png') })
      await choose('业务事实')
      const factList = page.getByRole('region', { name: '业务事实目录' })
      await expect(factList.getByRole('radio')).toHaveCount(0)
      await page.getByRole('button', { name: '入账边界', exact: true }).click()
      await expect(factList.locator('[data-chart="fact-boundary"]')).toBeVisible()
      await expect(factList.locator('table')).toHaveCount(0)
      await page.getByRole('button', { name: '事实目录', exact: true }).click()
      const factRows = factList.locator('tr[data-row-action]')
      const reader = page.locator('.app-side-target [data-selected-fact]')
      const assertSelectedFact = async (index) => {
        const selected = catalog.factDefinitions[index]
        await expect(factList).toBeVisible()
        await expect(factRows).toHaveCount(catalog.factDefinitions.length)
        await expect(factList.locator('tr[aria-selected="true"]')).toHaveAttribute('data-row-key', selected.factKey)
        await expect(reader).toHaveAttribute('data-selected-fact', selected.factKey)
        await expect(reader).toContainText(selected.correction)
        await expect(page.locator('#dev-flow-fact-select')).toHaveText(selected.label)
        await expect(page.locator('.app-side-layout')).toHaveAttribute('data-split-layout', 'right')
      }
      await factRows.first().click()
      await assertSelectedFact(0)
      await factRows.nth(2).press('Enter')
      await assertSelectedFact(2)
      await page.getByRole('button', { name: '关闭事实规则' }).click()
      await expect(reader).toHaveCount(0)
      await expect(factRows.nth(2)).toBeFocused()
      await factRows.nth(2).press('Space')
      await assertSelectedFact(2)
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.locator('.app-side-layout')).toHaveAttribute('data-split-layout', 'stack')
      await expect(reader).toBeVisible()
      await assertNoHorizontalOverflow(page, '业务事实单栏')
      await page.getByRole('button', { name: '关闭事实规则' }).click()
      await expect(factRows.nth(2)).toBeFocused()
      await page.setViewportSize({ width: 1920, height: 1080 })
      await factRows.first().click()
      await assertSelectedFact(0)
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
      await assertDefinitionSelectorWidth(page)
      const processGraph = page.locator('.erp-dev-flow-process-definition [data-business-flow]')
      await expect(processGraph).toHaveAttribute('data-graph-status', 'rendered')
      const selectorBox = await page.locator('.erp-dev-flow-definition-selector').boundingBox()
      const graphBox = await processGraph.boundingBox()
      const process = page.locator('.erp-dev-flow-process-definition')
      const heading = processGraph.locator('.erp-diagram-view-controls__heading')
      const mark = heading.getByRole('button', { name: '查看图形规范' })
      await expect(heading).toHaveCount(1)
      await expect(process.locator('.erp-dev-rule-heading')).toHaveCount(0)
      // 选择器与画布之间不重复标题。节点合同表保留自己的标题和记录数。
      await expect(process.locator('.erp-workbench-section__heading')).toHaveCount(0)
      await expect(mark).toHaveText('BPMN 2.0')
      await expect(process).not.toContainText('正式登记定义')
      assert(graphBox.y - selectorBox.y - selectorBox.height <= 24, '选择器下直接展示图形，不能再占一行标题')
      const coords = await heading.evaluate((el) => [...el.children].map((child) => {
        const rect = child.getBoundingClientRect()
        return { left: rect.left, right: rect.right, center: rect.top + rect.height / 2 }
      }))
      assert.equal(coords.length, 3)
      assert(coords.every((box, i) => !i || (box.left > coords[i - 1].right && Math.abs(box.center - coords[0].center) < 2)), '标题、规范和计数同排')
      await mark.click()
      await expect(page.locator('.erp-diagram-notation:visible')).toContainText('登记版本')
      await mark.press('Escape')
      await page.getByRole('button', { name: '办理节点', exact: true }).click()
      await expect(process.locator('.erp-workbench-section__heading')).toHaveCount(1)
      const contracts = process.locator('.erp-dev-process-node-contracts')
      const contractRows = contracts.locator('tbody tr[data-row-key]')
      await expect(contracts.getByRole('heading')).toHaveText(`办理节点 · ${await contractRows.count()} 项`)
      await expect(processGraph).toHaveCount(0)
      await expect(contracts.getByRole('heading')).toBeInViewport()
      const table = process.getByRole('table', { name: '审批流程节点合同' })
      await expect(table.locator('code')).toHaveCount(0)
      const codes = process.getByRole('checkbox', { name: '显示技术标识' })
      await codes.check()
      await expect(table.locator('code').first()).toBeVisible()
      await codes.uncheck()
      await expect(table.locator('code')).toHaveCount(0)
      await expect(page.locator('.erp-dev-flow-process-definition')).toHaveCSS('border-width', '0px')
      await page.screenshot({ path: path.join(outputDir, 'flow-details-process.png') })
      await page.getByRole('button', { name: '审批流程图', exact: true }).click()
      await expect(table).toHaveCount(0)
      const graphTop = await processGraph.evaluate((el) => el.offsetTop)
      for (const node of await processGraph.locator('[data-graph-node][role="button"]').all()) {
        await node.click()
        await expect(node).toHaveAttribute('aria-pressed', 'true')
        await expect(process.locator('.erp-workbench-object__name')).toHaveText(await node.getAttribute('aria-label'))
        assert.equal(await processGraph.evaluate((el) => el.offsetTop), graphTop, '选中节点不移动画布')
      }
      await processGraph.locator('[data-graph-node][aria-pressed="true"]').click()
      await expect(process.locator('.erp-workbench-object')).toHaveCount(0)
      const strip = await tabs.elementHandle()
      const stripBox = await tabs.boundingBox()
      const motion = await verifyMobileNavigationMotion(page, assert, '[aria-label="规则与事实视图"]', 2)
      const reduced = await verifyMobileNavigationMotion(page, assert, '[aria-label="规则与事实视图"]', 0, true)
      await writeFile(path.join(outputDir, 'flow-details-navigation-motion.json'), JSON.stringify({ motion, reduced }, null, 2))
      assert(await strip.evaluate((el) => el.isConnected), '规则分类切换保持挂载')
      const afterBox = await tabs.boundingBox()
      assert(Math.abs(stripBox.x - afterBox.x) <= 1 && Math.abs(stripBox.width - afterBox.width) <= 1, '关联页签条保持位置与宽度')
      await choose('财务口径')
      const financeControl = page.getByRole('button', { name: /^财务口径类型：/u })
      await expect(financeControl).toBeVisible()
      await expect(page.getByRole('tablist', { name: '财务口径类型', exact: true })).toHaveCount(0)
      await expect(page.locator('[data-finance-rule-card]')).toHaveCount(6)
      await financeControl.click()
      await page.getByRole('dialog', { name: '选择财务口径类型' }).getByRole('button', { name: '月结到期日', exact: true }).click()
      await expect(page.getByRole('group', { name: '账期日期轨道' })).toBeVisible()
      await expect(page.getByText('这里只演示日期。真实账款保留发生时刻，到期时间以服务端冻结记录为准。', { exact: true })).toBeVisible()
      await choose('业务事实')
      await choose('财务口径')
      await expect(financeControl).toHaveText('月结到期日')
      const financialOrigin = page.url()
      await page.getByRole('link', { name: '查询财务记录', exact: true }).click()
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/business-rules' && url.searchParams.get('view') === 'finance_records')
      await expect(tabs.getByRole('tab', { selected: true })).toHaveText('财务口径')
      await expect(page.getByPlaceholder('搜账款或来源单')).toBeVisible()
      await expect(page.locator('#dev-flow-task-search')).toHaveCount(0)
      await page.goBack()
      await expect(page).toHaveURL(financialOrigin)
      await expect(financeControl).toHaveText('月结到期日')
      for (const view of ['states', 'facts', 'processes', 'finance_rules']) {
        await visit(`view=${view}${view === 'finance_rules' ? '&finance_rule=sources' : view === 'facts' ? `&fact=${catalog.factDefinitions[0].factKey}` : ''}`)
        const selector = page.locator('.erp-dev-flow-definition-selector')
        await expect(selector).toBeVisible()
        const label = await selector.locator('.erp-choice-popover__trigger').first().innerText()
        for (const name of ['搜索定义', '关联筛选', '导出']) {
          await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
        }
        if (view === 'facts') {
          await expect(page.getByRole('dialog', { name: label, exact: true })).toBeVisible()
          await expect(reader.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
          await assertSelectedFact(0)
        }
        if (view === 'processes') await expect(page.locator('.erp-diagram-view-controls__heading > h2')).toHaveText(label)
        if (view === 'states') await expect(page.locator('.erp-dev-rule-heading h2')).toHaveCount(0)
        const diagram = page.locator('.erp-dev-flow-main [data-business-flow]')
        if (await diagram.count()) await expect(diagram).toHaveAttribute('data-graph-status', 'rendered')
      }
      await page.setViewportSize({ width: 1024, height: 768 })
      for (const query of ['view=states', `view=facts&fact=${catalog.factDefinitions[0].factKey}`, 'view=processes']) {
        await visit(query)
        await expect(page.locator('[data-catalog-status="ready"]')).toBeVisible()
        await assertDefinitionSelectorWidth(page)
        await assertNoHorizontalOverflow(page, `关联信息窄窗口 ${query}`)
      }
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
    path: '/__dev/business-rules?view=states&flow=process.instance',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    auth: 'admin',
    mockAdminRpc: true,
    verify: async (page) => verifyFocusedFlowRules(page, { assert, assertNoHorizontalOverflow, outputDir, path }),
  }, {
    name: 'dev-flow-action-rules-desktop-light',
    path: '/__dev/business-rules?view=states&flow=workflow.task',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    auth: 'admin',
    mockAdminRpc: true,
    verify: async (page) => verifyFocusedFlowRules(page, { assert, assertNoHorizontalOverflow, outputDir, path, keys: ['workflow.task', 'fact.shipment', catalog.flows.find((flow) => flow.lifecycleRules.length).key] }),
  }]
}

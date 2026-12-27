import { writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { DEV_PERMISSION_RELATIONSHIPS_API } from '../../src/dev-workbench/config/devPermissionRelationshipApi.mjs'
import { assertGroupedSelectHierarchy } from './groupedSelectAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { permissionRelationshipFixture } from './permissionRelationshipScenarios.mjs'

export function createGroupedSelectScenarios({ assert, assertNoHorizontalOverflow, outputDir }) {
  return [
    ...['light', 'dark'].flatMap((themeMode) => ['desktop', 'mobile'].map((device) => ({
      name: `shared-grouped-select-${themeMode}-${device}`,
      path: '/__dev/ui-design?page=controls&control=select&example=grouped',
      viewport: device === 'desktop' ? { width: 1920, height: 1080 } : { width: 390, height: 844 },
      deviceScaleFactor: 2,
      themeMode,
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        const single = page.getByRole('combobox', { name: '单选记录类型', exact: true })
        const control = stage.locator('.ant-select').filter({ has: single })
        await single.waitFor()
        await page.getByLabel('组件样例主题', { exact: true })
          .getByText(themeMode === 'dark' ? '深色' : '浅色', { exact: true }).click()
        await control.locator('.ant-select-selector').click()
        const popup = page.locator('.ant-select-dropdown:visible')
        const evidence = await assertGroupedSelectHierarchy(popup, `${themeMode}/${device}/单选`)
        if (device === 'mobile') assert(evidence.every((item) => item.optionHeight >= 44), '手机选项保留至少 44px 触区')
        const selected = popup.locator('.ant-select-item-option-selected')
        assert.equal(await selected.locator('.anticon-check').count(), 1, '分组单选保留选中勾选')
        const ordinary = popup.locator('.ant-select-item-option:not(.ant-select-item-option-selected):not(.ant-select-item-option-disabled)').first()
        assert.equal(await ordinary.evaluate((node) => getComputedStyle(node).fontWeight), '400', '普通选项保持常规字重')
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: `${outputDir}/grouped-select-${themeMode}-${device}.png` })
        await popup.locator('.ant-select-item-group').first().click()
        await popup.getByText('供应商与加工厂', { exact: true }).click({ force: true })
        assert.equal(await stage.getByLabel('分组单选结果').innerText(), '采购订单', '分类和禁用项不改变选择')
        assert(await popup.isVisible(), '点击分类标题保留选项层')

        await expect(single).not.toBeEditable()
        assert.equal(await popup.locator('.ant-select-item-group').count(), 2)
        await single.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        assert(await single.evaluate((node) => node === document.activeElement), '关闭后焦点保留在选择入口')
        await control.locator('.ant-select-clear').click()
        assert.equal(await stage.getByLabel('分组单选结果').innerText(), '未选择记录类型')
        await single.press('ArrowDown')
        await popup.waitFor()
        await waitForFiniteAnimations(page)
        await popup.getByText('材料档案', { exact: true }).hover()
        await single.press('ArrowDown')
        assert.equal(await popup.locator('.ant-select-item-option-active').innerText(), '销售订单', '方向键跳过分类和禁用项')
        await single.press('Enter')
        await popup.waitFor({ state: 'hidden' })
        assert.equal(await stage.getByLabel('分组单选结果').innerText(), '销售订单')

        const multiple = page.getByRole('combobox', { name: '多选记录类型', exact: true })
        const multipleControl = stage.locator('.ant-select').filter({ has: multiple })
        await multipleControl.locator('.ant-select-selector').click()
        await expect(multiple).not.toBeEditable()
        evidence.push(...await assertGroupedSelectHierarchy(popup, `${themeMode}/${device}/多选`))
        assert.equal(await popup.locator('.ant-select-item-option-selected .anticon-check').count(), 2)
        await popup.getByText('销售订单', { exact: true }).click()
        assert.equal(await stage.getByLabel('分组多选结果').innerText(), '材料档案')
        await multiple.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        await multipleControl.locator('.ant-select-clear').click()
        assert.equal(await stage.getByLabel('分组多选结果').innerText(), '未选择记录类型')
        await stage.getByRole('button', { name: '重置分组示例', exact: true }).click()
        assert.equal(await stage.getByLabel('分组单选结果').innerText(), '采购订单')
        assert.equal(await stage.getByLabel('分组多选结果').innerText(), '材料档案、销售订单')
        await assertNoHorizontalOverflow(page, `分组下拉/${themeMode}/${device}`)
        await writeFile(`${outputDir}/grouped-select-${themeMode}-${device}.json`, JSON.stringify(evidence, null, 2))

        await page.goto(new URL('/__dev/ui-design?page=controls&control=select', page.url()).href)
        const flat = page.getByRole('combobox', { name: '产品类别', exact: true })
        await stage.locator('.ant-select').filter({ has: flat }).locator('.ant-select-selector').click()
        await popup.locator('.ant-select-item-option').first().waitFor()
        assert.equal(await popup.locator('.ant-select-item-group').count(), 0, '短枚举继续平铺')
        assert.equal(await popup.locator('.ant-select-item-option').first().evaluate((node) => getComputedStyle(node).paddingInlineStart), '10px', '分组缩进不影响普通选项')
        await flat.press('Escape')
      },
    }))),
    {
      name: 'grouped-select-business-rules',
      path: '/__dev/business-rules?view=states&flow=source.sales_order',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      auth: 'admin',
      mockAdminRpc: true,
      verify: async (page) => {
        const evidence = {}
        for (const [tab, label] of [['状态流转', '选择状态对象'], ['审批流程', '选择流程定义'], ['业务事实', '选择事实定义']]) {
          await page.getByRole('tab', { name: tab, exact: true }).click()
          const toolbar = page.locator('.erp-dev-flow-definition-selector')
          await expect(toolbar.getByRole('combobox')).toHaveCount(0)
          const trigger = toolbar.locator('.erp-choice-popover__trigger')
          await trigger.click()
          const panel = page.getByRole('dialog', { name: label, exact: true })
          const groups = panel.locator('.erp-choice-popover__options [role="group"]')
          await expect(groups.first()).toBeVisible()
          await waitForFiniteAnimations(page)
          const choices = groups.getByRole('button')
          const expected = { 状态流转: DEV_FLOW_STATE_CATALOG.flows, 审批流程: DEV_FLOW_STATE_CATALOG.processDefinitions, 业务事实: DEV_FLOW_STATE_CATALOG.factDefinitions }[tab]
          assert.deepEqual((await choices.allTextContents()).sort(), expected.map((item) => item.label).sort())
          evidence[label] = await groups.evaluateAll((items) => items.map((group) => ({
            name: group.getAttribute('aria-label'),
            count: group.querySelectorAll('button').length,
            overflow: group.scrollWidth - group.clientWidth,
          })))
          assert(evidence[label].every((item) => item.name.endsWith(` · ${item.count}`) && item.overflow <= 1))
          if (tab === '审批流程') {
            await expect(choices).toHaveCount(7)
            await expect(choices.last()).toBeInViewport({ ratio: 1 })
            await expect(panel.getByRole('combobox')).toHaveCount(0)
          }
          await page.screenshot({ path: `${outputDir}/grouped-select-rules-${tab}-4k.png` })
          await page.keyboard.press('Escape')
          await expect(panel).toBeHidden()
          await expect(trigger).toBeFocused()
          if (tab === '审批流程') {
            const variants = DEV_FLOW_STATE_CATALOG.processDefinitions.filter(({ businessRefType }) => businessRefType === 'sales_order')
            assert.equal(variants.length, 2)
            for (const variant of variants.toReversed()) {
              await trigger.click()
              await choices.getByText(variant.label, { exact: true }).click()
              await expect(panel).toBeHidden()
              await expect(trigger).toHaveText(variant.label)
              await expect(page).toHaveURL((url) => url.searchParams.get('process') === variant.key)
              await expect(page.getByRole('tab', { name: '审批流程', exact: true })).toHaveAttribute('aria-selected', 'true')
            }
            await page.setViewportSize({ width: 390, height: 844 })
            await trigger.click()
            await expect(choices.last()).toBeVisible()
            await choices.last().scrollIntoViewIfNeeded()
            await expect(choices.last()).toBeInViewport({ ratio: 1 })
            await assertNoHorizontalOverflow(page, '审批流程选择窄屏')
            await page.keyboard.press('Escape')
            await expect(trigger).toBeFocused()
            await page.setViewportSize({ width: 1920, height: 1080 })
          }
        }
        await assertNoHorizontalOverflow(page, '业务规则分组浮层')

        await page.goto(new URL('/__dev/status-flows?view=chain&chain=sales_to_production', page.url()).href)
        const chainControl = page.getByRole('button', { name: /^业务流程：/u })
        const popup = page.getByRole('dialog', { name: '切换业务流程' })
        const overview = DEV_FLOW_STATE_CATALOG.businessChainOverview
        await chainControl.click()
        await expect(popup.getByRole('button', { name: overview.label, exact: true })).toBeVisible()
        await expect(popup.locator('legend')).toHaveText(overview.lanes.map(({ label, chainKeys }) => `${label} · ${chainKeys.length}`))
        evidence['切换业务流程'] = await popup.locator('legend').allTextContents()
        await popup.getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('chain') === 'purchase_to_inventory')
        await chainControl.click()
        await popup.getByRole('button', { name: overview.label, exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('chain') === overview.key)

        await page.goto(new URL('/__dev/flow-explorer?chain=purchase_to_inventory', page.url()).href)
        const editor = page.getByRole('region', { name: '流程探索', exact: true })
        await expect(editor.getByRole('button', { name: '节点目录' })).toHaveCount(0)
        await page.goto(new URL('/__dev/flow-explorer?chain=all', page.url()).href)
        await editor.getByRole('textbox', { name: '搜索链路或业务节点' }).press('Enter')
        const nodeFilter = editor.getByRole('button', { name: /^筛选业务节点/u })
        const filterDialog = page.getByRole('dialog', { name: '筛选业务节点', exact: true })
        const sourceField = filterDialog.getByRole('region', { name: '来源链路', exact: true })
        const selectedSource = sourceField.getByRole('button', { pressed: true })
        const clearSource = sourceField.getByRole('button', { name: '清空来源链路', exact: true })
        const closeFilters = filterDialog.getByRole('button', { name: '收起', exact: true })
        const results = editor.getByRole('status', { name: '节点筛选结果', exact: true })
        const allResults = await results.innerText()
        await nodeFilter.click()
        await waitForFiniteAnimations(page)
        await expect(filterDialog.getByRole('textbox')).toHaveCount(0)
        const sourceGroups = sourceField.getByRole('group')
        await expect(sourceGroups).toHaveCount(overview.lanes.length)
        for (const { label } of overview.lanes) {
          await expect(sourceField.getByRole('group', { name: label, exact: true })).toBeInViewport({ ratio: 1 })
        }
        await expect(closeFilters).toBeInViewport()
        await expect(clearSource).toHaveText('清空来源链路')
        await expect(clearSource).toBeDisabled()
        await sourceField.getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
        await expect(selectedSource).toHaveText('采购下单到入库应付')
        await sourceField.getByRole('button', { name: '销售受理到生产准备', exact: true }).click()
        await expect(sourceGroups).toHaveCount(overview.lanes.length)
        await expect(selectedSource).toHaveText('销售受理到生产准备')
        await expect(filterDialog.getByText('来源链路：销售受理到生产准备', { exact: true })).toHaveCount(0)
        await expect(nodeFilter).toHaveAccessibleName(/来源链路：销售受理到生产准备/u)
        await expect(results).not.toHaveText(allResults)
        await closeFilters.click()
        await nodeFilter.click()
        await expect(sourceGroups).toHaveCount(overview.lanes.length)
        await expect(selectedSource).toHaveText('销售受理到生产准备')
        await clearSource.click()
        await expect(selectedSource).toHaveCount(0)
        await expect(nodeFilter).not.toHaveAccessibleName(/来源链路/u)
        await expect(results).toHaveText(allResults)
        await closeFilters.click()
        await writeFile(`${outputDir}/grouped-select-business-rules.json`, JSON.stringify(evidence, null, 2))
      },
    },
    {
      name: 'grouped-select-business-chains',
      path: '/__dev/flow-explorer?scene=production_to_inventory',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const { businessChains, businessChainOverview } = DEV_FLOW_STATE_CATALOG
        const labels = new Map(businessChains.map(({ key, label }) => [key, label]))
        const trigger = page.getByRole('button', { name: /^业务链路：/u })
        const panel = page.getByRole('dialog', { name: '选择业务链路', exact: true })
        const choice = (key) => panel.getByRole('button', { name: labels.get(key), exact: true })
        const open = async (selectedKey, keyboard = false) => {
          if (keyboard) await trigger.press('ArrowDown')
          else await trigger.click()
          await expect(panel).toBeVisible()
          await expect(panel.getByRole('group')).toHaveCount(businessChainOverview.lanes.length)
          for (const { label, chainKeys } of businessChainOverview.lanes) {
            await expect(panel.getByRole('group', { name: label, exact: true }).getByRole('button'))
              .toHaveText(chainKeys.map((key) => labels.get(key)))
          }
          await expect(panel.getByRole('button', { name: '业务全流程地图', exact: true })).toHaveCount(0)
          await expect(choice(selectedKey)).toHaveAttribute('aria-pressed', 'true')
          await expect(choice(selectedKey)).toBeFocused()
        }
        const expectClosed = async (key) => {
          await expect(panel).toBeHidden()
          await expect(trigger).toHaveAccessibleName(`业务链路：${labels.get(key)}`)
          await expect(trigger).toBeFocused()
        }

        await open('production_to_inventory', true)
        const firstGroup = panel.getByRole('group').first()
        const rows = await firstGroup.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.offsetTop))
        assert.equal(new Set(rows).size, 1, '桌面上同组链路横排')
        await expect(choice('purchase_posting_corrections')).toBeInViewport()
        await page.screenshot({ path: `${outputDir}/flow-explorer-chain-panel-4k.png` })
        await page.keyboard.press('Escape')
        await expectClosed('production_to_inventory')
        await page.getByRole('button', { name: '岗位分工', exact: true }).click()
        await expect(page.getByRole('dialog', { name: '岗位分工' })).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('button', { name: '岗位分工', exact: true })).toBeFocused()
        await open('production_to_inventory')
        await page.keyboard.press('ArrowRight')
        await page.keyboard.press('ArrowRight')
        await expect(choice('purchase_to_inventory')).toBeFocused()
        await page.keyboard.press('Enter')
        await expectClosed('purchase_to_inventory')
        await page.waitForURL((url) => url.searchParams.get('scene') === 'purchase_to_inventory' && url.searchParams.get('display') === 'route')
        await page.reload()
        await open('purchase_to_inventory')
        await panel.getByRole('button', { name: '关闭链路面板', exact: true }).click()
        await expectClosed('purchase_to_inventory')

        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(new URL('/__dev/testing?view=source-cases&sourceChain=purchase_to_inventory&sourceScenario=idempotency', page.url()).href)
        await open('purchase_to_inventory')
        await choice('purchase_to_inventory').click()
        await expectClosed('purchase_to_inventory')
        await expect(page).toHaveURL(/sourceScenario=idempotency/u)
        await open('purchase_to_inventory')
        const bounds = await panel.boundingBox()
        assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390, '窄屏面板不超出视口')
        await page.screenshot({ path: `${outputDir}/testing-chain-panel-narrow.png` })
        await choice('purchase_posting_corrections').click()
        await expectClosed('purchase_posting_corrections')
        await page.waitForURL((url) => url.searchParams.get('sourceChain') === 'purchase_posting_corrections' && !url.searchParams.has('sourceScenario'))
        await expect(page.getByRole('heading', { name: labels.get('purchase_posting_corrections'), exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page, '窄屏链路用例所选长链路')
      },
    },
    {
      name: 'grouped-select-workbench-catalogs',
      path: '/__dev/integration',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      auth: 'admin',
      mockAdminRpc: true,
      beforeNavigate: async (page) => {
        const snapshot = permissionRelationshipFixture()
        snapshot.permissions[0].module = 'sales_order'
        snapshot.permissions.push(...[
          ['warehouse.inventory.read', '查看库存', 'warehouse', '仓储'],
          ['masterdata.material.read', '查看材料', 'masterdata', '基础资料'],
          ['workflow.task.read', '查看任务', 'workflow', '任务协同'],
          ['system.role.read', '查看岗位', 'system', '系统管理'],
        ].map(([permission_key, name, module, module_name]) => ({ permission_key, name, module, module_name })))
        await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, (route) => route.fulfill({ json: snapshot }))
      },
      verify: async (page) => {
        const popup = page.locator('.ant-select-dropdown:visible')
        const control = (input) => page.locator('.ant-select').filter({ has: input })
        const open = (input) => control(input).locator('.ant-select-selector').click()
        const domain = page.getByRole('button', { name: '筛选业务域', exact: true })
        const panel = page.getByRole('dialog', { name: '领域筛选' })
        const choose = (name) => panel.getByRole('button', { name, exact: true })
        const remove = page.getByRole('button', { name: '移除领域筛选' })
        const catalog = page.getByRole('region', { name: '接口清单', exact: true })
        const domainResults = catalog.locator('[aria-live="polite"]').filter({ hasText: /^接口清单 · /u })
        await expect(domainResults).toHaveText(/^接口清单 · [1-9]\d* 项$/u)
        const total = await domainResults.innerText()
        await domain.click()
        for (const [name, count] of [['订单与履约', 9], ['资料与协作', 5], ['账号与系统', 6]]) {
          await expect(panel.getByRole('group', { name }).getByRole('button')).toHaveCount(count)
        }
        await expect(panel.getByRole('combobox')).toHaveCount(0)
        await expect(panel).toBeFocused()
        await waitForFiniteAnimations(page)
        await expect(choose('开发测试')).toBeInViewport({ ratio: 1 })
        await expect(choose('销售订单')).toBeInViewport({ ratio: 1 })
        await expect(choose('清空筛选')).toBeDisabled()
        await page.screenshot({ path: `${outputDir}/interface-domains-4k.png` })
        await choose('销售订单').click()
        await expect(panel).toBeHidden()
        await expect(domain).toBeFocused()
        await page.waitForURL((url) => url.searchParams.get('domain') === 'sales_order')
        await expect(domainResults).not.toHaveText(total)
        await expect(domainResults).toHaveText(/^接口清单 · [1-9]\d* 项$/u)
        await expect(remove).toHaveText('销售订单')
        await domain.click()
        await expect(choose('销售订单')).toHaveAttribute('aria-pressed', 'true')
        await choose('协作任务').click()
        await page.waitForURL((url) => url.searchParams.get('domain') === 'workflow')
        await expect(remove).toHaveText('协作任务')
        await remove.click()
        await expect(domain).toBeFocused()
        await page.waitForURL((url) => !url.searchParams.has('domain'))
        await expect(domainResults).toHaveText(total)
        await expect(remove).toHaveCount(0)
        await page.setViewportSize({ width: 390, height: 844 })
        await domain.press('Enter')
        await expect(panel).toBeFocused()
        const box = await panel.boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= 390, '领域筛选不超出窄屏')
        await choose('采购订单').click()
        await expect(remove).toHaveText('采购订单')
        await domain.click()
        await choose('清空筛选').click()
        await expect(remove).toHaveCount(0)
        await page.keyboard.press('Escape')
        await expect(panel).toBeHidden()
        await expect(domain).toBeFocused()
        await assertNoHorizontalOverflow(page, '接口清单业务域')
        await page.setViewportSize({ width: 1920, height: 1080 })

        await page.goto(new URL('/__dev/permission-relationships?target=sales&tab=graph', page.url()).href)
        const module = page.getByRole('combobox', { name: '选择关系图功能范围', exact: true })
        const graph = page.getByRole('region', { name: '权限生效关系图', exact: true })
        await expect(graph.locator('svg').first()).toBeVisible()
        await open(module)
        await expect(popup.locator('.ant-select-item-group')).toHaveText(['业务办理 · 2', '基础资料与通用工具 · 2', '系统与开发 · 1'])
        await expect(popup.getByRole('option').first()).toHaveText('权限总览')
        await expect(popup.getByRole('option', { selected: true })).toHaveText('权限总览')
        await assertGroupedSelectHierarchy(popup, '权限关系功能范围')
        await expect(popup.getByText('系统与开发 · 1', { exact: true })).toBeInViewport()
        await page.screenshot({ path: `${outputDir}/permission-modules-4k.png` })
        await expect(module).not.toBeEditable()
        await popup.getByRole('option', { name: '仓储', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('module') === 'warehouse')
        await expect(graph.getByText(/未授予“仓储”模块权限/u)).toBeVisible()
        await open(module)
        await expect(popup.getByRole('option', { selected: true })).toHaveText('仓储')
        await popup.getByRole('option', { name: '权限总览', exact: true }).click()
        await page.waitForURL((url) => (url.searchParams.get('module') || 'all') === 'all')
        await expect(graph.locator('svg').first()).toBeVisible()
        await assertNoHorizontalOverflow(page, '权限关系功能范围')
      },
    },
  ]
}

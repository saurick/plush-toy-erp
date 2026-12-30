import { expect } from 'playwright/test'
import { assertBusinessMermaidGraph } from './mermaidGraphAssertions.mjs'
import { assertMermaidDefaultView } from './mermaidViewerAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { FINANCE_RULES } from '../../src/dev-workbench/config/devFinanceWorkbench.mjs'

export function createDevFinanceWorkbenchScenarios({
  assert,
  assertNoHorizontalOverflow,
  startNoWriteAudit,
  outputDir,
  path,
}) {
  const writes = new WeakMap()
  return [
    {
      name: 'dev-finance-prototype-alignment',
      path: '/__dev/business-rules?view=finance_rules&finance_topic=overview',
      viewport: { width: 1280, height: 720 },
      beforeNavigate: async (page) => {
        await startNoWriteAudit(page, writes)
      },
      verify: async (page) => {
        await expect(page.locator('[data-dev-flow-state-observatory]')).toHaveAttribute('data-catalog-status', 'ready')
        const perspective = page.getByRole('button', { name: /^财务视角：/u })
        await perspective.click()
        await page.getByRole('dialog', { name: '选择财务视角' }).getByRole('button', { name: '口径图解' }).click()
        await expect(page.locator('[data-finance-rule-overview]')).toBeVisible()
        await expect(page.locator('[data-finance-relationships]')).toHaveCount(0)
        await perspective.click()
        await page.getByRole('dialog', { name: '选择财务视角' }).getByRole('button', { name: '财务关联概览' }).click()
        await expect(page.locator('[data-finance-rule-overview]')).toHaveCount(0)
        const finance = page.locator('[data-finance-relationships]')
        const relationFilters = page.locator('#task-fulfillment-guide [data-relation-filters]')
        const overview = finance.locator('[data-finance-overview]')
        const overviewGraph = overview.locator('[data-business-flow]')
        const topics = finance.locator('[data-finance-topic]')
        const details = finance.locator('[data-finance-detail]')
        const sectionTabs = finance.getByRole('tablist', { name: '财务关联视图' })
        const sectionTab = (name) => sectionTabs.getByRole('tab', { name, exact: true })
        await expect(sectionTabs.getByRole('tab')).toHaveText(['总览', '采购差额', '月结对账', '审批凭据'])
        await expect(sectionTab('总览')).toHaveAttribute('aria-selected', 'true')
        const graphs = finance.locator('[data-business-flow]')
        const purchase = finance.locator('[data-finance-topic="purchase"]')
        const terms = finance.locator('[data-finance-topic="terms"]')
        const permissions = finance.locator('[data-finance-topic="permissions"]')
        const topicDetail = (topic) => finance.locator(`[data-finance-detail="${topic}"]`)
        await expect(overview).toBeVisible()
        await expect(relationFilters).toHaveCount(0)
        await expect(details).toHaveCount(0)
        await assertBusinessMermaidGraph(overviewGraph)
        const laneTitles = await overview.locator('g.cluster .cluster-label').evaluateAll((titles) =>
          titles.map((title) => ({ label: title.textContent, bottom: title.getBoundingClientRect().bottom }))
        )
        assert.deepEqual(laneTitles.map(({ label }) => label), ['销售与出货', '采购与仓库', '委外与生产'])
        await expect(topics).toHaveCount(0)
        await expect(sectionTab('总览')).toHaveAttribute('aria-selected', 'true')
        const lanes = ['sales', 'purchase', 'outsourcing']
        for (const [laneIndex, key] of lanes.entries()) {
          const row = overview.locator(`[data-finance-lane="${key}"]`)
          await expect(row).toHaveCount(4)
          for (const node of await row.all()) await expect(node).toBeInViewport({ ratio: 1 })
          const steps = await row.evaluateAll((nodes) => nodes.map((node) => {
            const { left, top, height } = node.getBoundingClientRect()
            return { left, top, centerY: top + height / 2 }
          }))
          assert(steps.every((step) => Math.abs(step.centerY - steps[0].centerY) <= 1), `${key} 的四个步骤位于同一行`)
          assert(steps.slice(1).every((step, index) => step.left > steps[index].left), `${key} 的四个步骤从左至右`)
          const titleGap = Math.min(...steps.map((step) => step.top)) - laneTitles[laneIndex].bottom
          assert(titleGap >= 1, `${key} 的标题与最上侧节点间距为 ${titleGap.toFixed(1)} px`)
        }
        await expect(overview.locator('g.cluster').last()).toBeInViewport({ ratio: 1 })
        await expect(overviewGraph.locator('[data-mermaid-zoom]')).toHaveAttribute('data-mermaid-zoom', '100')
        const diagramTools = overviewGraph.getByRole('group', { name: '跨模块财务关系图视图操作' })
        await expect(diagramTools).toBeInViewport({ ratio: 1 })
        await assertMermaidDefaultView(page, overviewGraph.locator('.erp-markdown-mermaid'), assert)
        for (const tab of await sectionTabs.getByRole('tab').all()) {
          await expect(tab).toBeInViewport({ ratio: 1 })
        }
        assert.equal(await page.evaluate(() => scrollY), 0, '三条主线和专题页签在未滚动的首屏')
        await page.screenshot({ path: path.join(outputDir, 'finance-tabs-overview-1280x720.png'), fullPage: false })

        const initialURL = page.url()
        const historyLength = await page.evaluate(() => history.length)
        const selector = '[aria-label="财务关联视图"]'
        await verifyMobileNavigationMotion(page, assert, selector, 1)
        await expect(purchase).toBeVisible()
        await verifyMobileNavigationMotion(page, assert, selector, 0, true)
        const tabsGeometry = await sectionTabs.boundingBox()
        for (const [name, topic] of [
          ['采购差额', purchase],
          ['月结对账', terms],
          ['审批凭据', permissions],
        ]) {
          await sectionTab(name).click()
          await expect(sectionTab(name)).toHaveAttribute('aria-selected', 'true')
          await expect(finance.getByRole('tabpanel', { name, exact: true })).toBeVisible()
          await expect(topic.locator('.erp-workbench-section__title').getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 })
          await expect(relationFilters).toHaveCount(0)
          await expect(overview).toHaveCount(0)
          await expect(topics).toHaveCount(1)
          await expect(graphs).toHaveCount(1)
          await expect(details).toHaveCount(1)
          await expect(topic.locator('[data-finance-detail]')).toBeVisible()
          await expect(graphs.getByRole('complementary', { name: '画布图例' })).toBeVisible()
          assert.deepEqual(await sectionTabs.boundingBox(), tabsGeometry, '专题切换保持页签位置')
          await assertBusinessMermaidGraph(graphs)
          if (name === '采购差额') {
            await waitForFiniteAnimations(page, { selector })
            await page.screenshot({ path: path.join(outputDir, 'finance-tabs-purchase-1280x720.png'), fullPage: false })
          }
        }
        await sectionTab('审批凭据').press('ArrowRight')
        await expect(sectionTab('总览')).toBeFocused()
        await expect(sectionTab('总览')).toHaveAttribute('aria-selected', 'true')
        await expect(overview).toBeVisible()
        assert.equal(page.url(), initialURL, '回到总览后恢复原查询条件')

        const fullscreen = diagramTools.getByRole('button', { name: '全屏查看跨模块财务关系图', exact: true })
        const inspection = overviewGraph.getByRole('status', { name: '图形说明' })
        const sales = overview.locator('[data-finance-node="sales-order"]')
        await expect(inspection).toHaveCount(0)
        await fullscreen.press('Enter')
        await expect(overviewGraph.locator('[data-mermaid-fullscreen="true"]')).toBeVisible()
        await expect(diagramTools.getByRole('button', { name: '退出跨模块财务关系图全屏', exact: true })).toBeFocused()
        await waitForFiniteAnimations(page, { selector: '.erp-markdown-mermaid--fullscreen' })
        await sales.focus()
        await expect(inspection).toContainText('销售订单')
        await expect(page.locator('#finance-note-sales-order')).toHaveCount(0)
        await page.keyboard.press('Escape')
        await expect(sales).toBeFocused()
        await expect(inspection).toHaveText('')
        await page.keyboard.press('Escape')
        await expect(fullscreen).toBeFocused()
        await expect(inspection).toHaveCount(0)
        await expect(diagramTools).toBeVisible()

        for (const width of [1920, 1024]) {
          await page.setViewportSize({ width, height: 1080 })
          await assertNoHorizontalOverflow(page)
          await assertBusinessMermaidGraph(overviewGraph)
        }
        await page.setViewportSize({ width: 1280, height: 720 })
        await expect(overviewGraph.locator('.erp-connections')).toHaveAttribute('data-split-layout', 'right')
        await waitForFiniteAnimations(page)
        const overviewHeight = await overview.evaluate((node) => node.offsetHeight)
        const viewer = overviewGraph.locator('.erp-markdown-mermaid')
        const viewport = viewer.locator('.erp-markdown-mermaid__viewport')
        const canvasLayout = () => viewport.evaluate((element) =>
          [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight]
        )
        const initialLayout = await canvasLayout()
        for (const key of await overview
          .locator('[data-finance-node]')
          .evaluateAll((nodes) => nodes.map((node) => node.dataset.financeNode))) {
          const node = overview.locator(`[data-finance-node="${key}"]`)
          await node.click()
          const note = overview.locator(`#finance-note-${key}`)
          await expect(note).toBeVisible()
          await expect(page.locator(`.ant-popover #finance-note-${key}`)).toHaveCount(0)
          const [noteBox, viewBox] = await Promise.all([note.boundingBox(), viewport.boundingBox()])
          assert(noteBox.y >= viewBox.y + viewBox.height - 1, '财务说明在画布下方')
          assert.deepEqual(await canvasLayout(), initialLayout)
          assert.equal(page.url(), initialURL, '短说明不改变 URL')
          assert.equal(await overview.evaluate((node) => node.offsetHeight), overviewHeight, '短说明不挤动总览')
          await node.press('Escape')
          await expect(node).toHaveAttribute('aria-expanded', 'false')
          await expect(node).toBeFocused()
        }
        await sales.click()
        await page.locator('#finance-note-sales-order')
          .getByRole('button', { name: '查看说明与规则', exact: true }).click()
        const salesDetail = finance.locator('[data-finance-topic="sales"]')
        await expect(salesDetail.locator('[data-finance-detail="sales"]')).toBeVisible()
        await expect(topicDetail('sales')).toBeFocused()
        await sectionTab('总览').click()
        await expect(salesDetail).toHaveCount(0)
        await expect(sectionTab('总览')).toBeFocused()

        const purchaseOrder = overview.locator('[data-finance-node="purchase-order"]')
        await purchaseOrder.click()
        await page.locator('#finance-note-purchase-order')
          .getByRole('button', { name: '查看说明与规则', exact: true }).click()
        await expect(sectionTab('采购差额')).toHaveAttribute('aria-selected', 'true')
        await expect(purchase.locator('[data-finance-detail="purchase"]')).toBeVisible()
        await expect(topicDetail('purchase')).toBeFocused()
        const sourceChoices = purchase.locator('[aria-label="来源变化"]')
        const outcome = purchase.locator('[data-purchase-scenario-result]')
        const purchaseGraph = purchase.locator('[data-business-flow]')
        const permissionsGraph = permissions.locator('[data-business-flow]')
        const conditionLabels = purchaseGraph.getByRole('button', { name: /^查看条件：/u })
        await expect(sourceChoices.getByRole('radio')).toHaveCount(3)
        for (const source of ['采购退货', '数量调增', '移库或批次修正']) {
          await expect(sourceChoices.getByText(source, { exact: true })).toBeInViewport({ ratio: 1 })
        }
        await expect(purchase.getByRole('combobox', { name: '来源变化', exact: true })).toHaveCount(0)
        await purchase.getByText('草稿', { exact: true }).click()
        await expect(outcome).toContainText('草稿 ＋ 采购退货')
        await verifyMobileNavigationMotion(page, assert, '[aria-label="来源变化"]', 1)
        await expect(outcome).toContainText('草稿 ＋ 数量调增')
        await expect(purchase.getByRole('button', { name: '数量调增过账', exact: true })).toBeVisible()
        await verifyMobileNavigationMotion(page, assert, '[aria-label="来源变化"]', 2, true)
        await expect(outcome).toContainText('草稿 ＋ 移库或批次修正')
        await expect(outcome).toContainText('先取消应付草稿，再办理库存修正')
        await expect(purchase.getByRole('button', { name: '取消应付草稿', exact: true })).toBeVisible()
        await expect(conditionLabels).toHaveCount(0)
        await waitForFiniteAnimations(page, { selector: '[aria-label="来源变化"]' })
        await page.screenshot({ path: path.join(outputDir, 'finance-purchase-scenario-1280x720.png'), fullPage: false })
        await expect(topicDetail('purchase')).toBeVisible()
        const wireURL = page.url()
        await purchaseGraph.locator('[data-line-kind="main"]').press('ArrowRight')
        await expect(purchaseGraph.locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(1)
        await expect(purchaseGraph.locator('[data-finance-node="purchase-0"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(page).toHaveURL(wireURL)
        await purchaseGraph.locator('[data-line-kind="main"]').press('Escape')
        const purchaseStep = purchase.locator('[data-finance-node="purchase-2"]')
        await purchaseStep.click()
        await expect(purchase.locator('[data-finance-detail]')).toContainText('仓库通过采购入库调整修正库存位置或批次')
        await expect(purchaseStep).toHaveAttribute('aria-pressed', 'true')
        assert.equal(await page.evaluate(() => history.length), historyLength, '查阅操作不堆积返回历史')

        await page.reload()
        await expect(purchaseStep).toHaveAttribute('aria-pressed', 'true')
        await expect(topicDetail('purchase')).toBeFocused()
        const nav = topicDetail('purchase').locator(':scope > button')
        const navGeometry = () => nav.evaluate((node) => {
          const { left, top, width, height } = node.getBoundingClientRect()
          return [left, top + scrollY, width, height]
        })
        const before = await navGeometry()
        await nav.click()
        await expect(purchase.getByRole('radiogroup', { name: '应付阶段' })).toHaveCount(1)
        await expect(purchase.getByRole('radiogroup', { name: '来源变化' })).toHaveCount(1)
        await expect(purchase.getByRole('button', { name: /^财务口径类型/u })).toHaveCount(0)
        await expect(purchase.getByText('100 件 × ¥2.50 = ¥250.00')).toBeVisible()
        await expect(purchase.locator('[aria-label="采购差额当前路径"]')).toHaveCount(0)
        await expect(purchase.locator('[data-finance-rules]')).toBeVisible()
        const rule = purchase.getByRole('button', { name: '口径公式', exact: true })
        await expect(rule).toHaveAttribute('data-formula-codes', 'F04')
        await expect(rule).toHaveAttribute('aria-expanded', 'false')
        assert.equal(new URL(page.url()).searchParams.get('view'), 'finance_rules')
        assert.deepEqual(await navGeometry(), before, '财务说明页签位置稳定')
        await expect(graphs).toHaveCount(1)
        await expect(purchase.locator('[data-finance-detail] a[href]')).toHaveCount(0)
        for (const [source, amount] of [
          ['数量调增', '104 件 × ¥2.50 = ¥260.00'],
          ['采购退货', '92 件 × ¥2.50 = ¥230.00'],
          ['移库或批次修正', '100 件 × ¥2.50 = ¥250.00'],
        ]) {
          await sourceChoices.getByText(source, { exact: true }).click()
          await expect(outcome).toContainText(`模拟 · 草稿 ＋ ${source}`)
          await expect(nav).toHaveText('办理说明')
          await expect(topicDetail('purchase').getByText(amount, { exact: true })).toBeVisible()
        }
        await purchaseStep.click()
        await expect(nav).toHaveText('财务口径')
        await nav.click()
        await nav.click()
        await expect(topicDetail('purchase')).toContainText('过账库存修正')
        await expect(nav).toBeFocused()
        await expect(purchaseStep).toHaveAttribute('aria-pressed', 'true')
        await sectionTab('月结对账').click()
        await expect(topicDetail('purchase')).toHaveCount(0)
        await sectionTab('采购差额').click()
        await expect(purchase.getByRole('radio', { name: '草稿', exact: true })).toBeChecked()
        await expect(sourceChoices.getByRole('radio', { name: '移库或批次修正', exact: true })).toBeChecked()
        await purchase.getByText('已过账或结清', { exact: true }).click()
        await expect(outcome).toContainText('已过账或结清 ＋ 移库或批次修正')
        await expect(purchase.getByRole('button', { name: '账款差额为零', exact: true })).toBeVisible()
        await expect(purchase.getByRole('button', { name: '取消应付草稿', exact: true })).toHaveCount(0)
        await expect(conditionLabels).toHaveCount(0)
        for (const [source, condition] of [
          ['数量调增', '本次差额尚未确认'],
          ['采购退货', '未核销余额足够'],
        ]) {
          await sourceChoices.getByText(source, { exact: true }).click()
          await expect(purchaseGraph.getByRole('button', { name: `查看条件：${condition}`, exact: true })).toBeVisible()
          await expect(conditionLabels).toHaveCount(1)
          await expect(purchaseGraph).not.toContainText('办理顺序')
          await assertBusinessMermaidGraph(purchaseGraph)
        }
        await waitForFiniteAnimations(page)
        await purchase.getByText('不足', { exact: true }).click()
        await expect(purchaseGraph.getByRole('button', { name: '先撤销足额核销', exact: true })).toBeVisible()
        await expect(topicDetail('purchase')).toContainText('余额不足时暂缓财务确认调减')
        await page.reload()
        await expect(purchase.getByRole('radio', { name: '不足', exact: true })).toBeChecked()
        await expect(purchaseGraph.getByRole('button', { name: '查看条件：未核销余额不足', exact: true })).toBeVisible()
        await expect(sectionTab('采购差额')).toHaveAttribute('aria-selected', 'true')
        await purchase.getByText('足够', { exact: true }).click()
        await expect(purchaseGraph.getByRole('button', { name: '财务确认调减', exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page, '履约采购差额与余额选择')
        await page.screenshot({ path: path.join(outputDir, 'finance-purchase-conditions-1280x720.png'), fullPage: false })

        await sectionTab('月结对账').click()
        await expect(terms.locator('[data-graph-wire]')).toHaveCount(2)
        const dueDate = terms.locator('[data-finance-node="terms-1"]')
        const dueDateNote = page.locator('#finance-note-terms-1')
        await dueDate.hover()
        await expect(dueDateNote).toBeVisible()
        await dueDate.press('Enter')
        await expect(dueDateNote).toBeHidden()
        await terms.getByRole('button', { name: '财务口径', exact: true }).click()
        await expect(terms.locator('[data-finance-rules]')).toContainText('到期时间以服务端冻结记录为准')
        await terms.getByRole('button', { name: '办理说明' }).click()
        await terms.locator('[data-finance-node="terms-3"]').click()
        await terms.getByRole('button', { name: '财务口径', exact: true }).click()
        await expect(terms.locator('[data-finance-rules]')).toContainText('往来净余额')
        await terms.getByRole('button', { name: '办理说明' }).click()
        await expect(dueDateNote).toBeHidden()
        await expect(terms.getByRole('button', { name: '财务口径', exact: true })).toBeFocused()

        await sectionTab('审批凭据').click()
        await assertBusinessMermaidGraph(permissionsGraph)
        await expect(permissionsGraph.getByRole('button', { name: /^查看条件：/u })).toHaveCount(1)
        await expect(permissionsGraph).not.toContainText('办理顺序')
        await permissionsGraph.getByRole('button', { name: '查看条件：审批通过', exact: true }).click()
        await expect(permissions.locator('[data-finance-detail]')).toContainText('审批责任以生效客户配置和流程冻结结果为准')
        await expect(permissions.locator('[data-finance-detail]')).toContainText('审批通过后，由财务显式过账')
        await expect(graphs).toHaveCount(1)
        await expect(page.locator('.app-panel-open')).toHaveCount(0)
        await assertNoHorizontalOverflow(page)

        await expect(permissions.locator('[data-finance-detail]')).toBeVisible()
        await expect(sectionTab('审批凭据')).toHaveAttribute('aria-selected', 'true')
        await expect(graphs).toHaveCount(1)
        assert.deepEqual(writes.get(page), [], '财务阅读与关系页没有业务写入')
      },
    },
    {
      name: 'dev-finance-rules-reading-desktop',
      path: '/__dev/business-rules?view=finance_rules&finance_rule=sources',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await startNoWriteAudit(page, writes)
      },
      verify: async (page) => {
        const rules = page.locator('[data-finance-rules]')
        const featured = rules.locator('[data-finance-rule-detail]')
        const explanation = rules.locator('[data-finance-rule-explanation]')
        const overview = rules.locator('[data-finance-rule-overview]')
        const picker = page.getByRole('button', { name: /^财务口径类型：/u })
        const returnToOverview = async () => {
          await picker.click()
          await page.getByRole('dialog', { name: '选择财务口径类型' }).getByRole('button', { name: '全部财务口径', exact: true }).click()
        }
        const card = (key) => overview.locator(`[data-finance-rule-card="${key}"]`)
        const choose = (group, option) => rules.locator(`[aria-label="${group}"]`).getByText(option, { exact: true }).click()
        const currentKey = () => new URL(page.url()).searchParams.get('finance_rule')
        const open = async (key) => {
          await card(key).click()
          await expect(featured).toHaveAttribute('data-finance-rule-detail', key)
          assert.equal(currentKey(), key)
        }
        const formula = featured.getByRole('button', { name: '口径公式', exact: true })
        const verifyFormula = async (codes, equation) => {
          if (equation) {
            await expect(featured.locator('[data-finance-statement-chart], table').first()).toBeVisible()
          } else {
            await expect(featured.locator('.erp-diagram-view-controls').first()).toBeVisible()
          }
          await expect(formula).toHaveCount(1)
          await expect(formula).toHaveAttribute('data-formula-codes', codes.join(' '))
          await formula.click()
          const panel = page.locator('.erp-formula-ref__card:visible')
          await expect(panel.locator('[data-ref-code]')).toHaveCount(codes.length)
          assert.deepEqual(await panel.locator('[data-ref-code]').evaluateAll((nodes) => nodes.map((n) => n.dataset.refCode)), codes)
          await expect(panel.locator('a[href]')).toHaveCount(0)
          await expect(panel.locator('svg.erp-formula-mini-svg')).toHaveCount(codes.length)
          for (const code of codes) {
            const item = panel.locator(`[data-ref-code="${code}"]`)
            await expect(item.getByRole('img')).toContainText('算例示意')
          }
          if (equation) {
            await expect(panel).toContainText(equation)
          }
          await page.keyboard.press('Escape')
          await expect(formula).toHaveAttribute('aria-expanded', 'false')
        }
        await expect(featured).toHaveAttribute('data-finance-rule-detail', 'sources')
        await verifyFormula(['F19', 'F20'])
        await expect(rules.getByRole('button', { name: '全部口径', exact: true })).toHaveCount(0)
        await page.goto(new URL('/__dev/business-rules?view=finance_rules', page.url()).href)
        await page.setViewportSize({ width: 1280, height: 720 })
        await expect(overview.locator('[data-finance-rule-card]')).toHaveCount(6)
        const positions = await overview.locator('[data-finance-rule-card]').evaluateAll((cards) => cards.map((element) => {
          const { x, y } = element.getBoundingClientRect()
          return { x, y }
        }))
        assert.equal(new Set(positions.map(({ x }) => x)).size, 3)
        assert.equal(new Set(positions.map(({ y }) => y)).size, 2)

        await card('sources').press('Enter')
        await expect(featured.getByRole('heading', { level: 2 })).toBeFocused()
        await expect(explanation).toContainText('不能代替真实出货')
        await rules.getByRole('button', { name: '财务放行', exact: true }).press('Enter')
        await expect(explanation).toContainText('不能替代实际发货')
        await choose('业务来源', '采购入库')
        await verifyFormula(['F04'])
        await expect(explanation).toContainText('逐行办结')
        await expect(explanation).toContainText('至少一行实际入库')
        await expect(featured.getByText('100 件 × ¥2.50 = ¥250.00')).toBeVisible()
        await choose('业务来源', '委外加工')
        await verifyFormula(['F06'])
        await expect(explanation).toContainText('质量合格或让步接收')
        await expect(featured.locator('.erp-dev-finance-rules__evidence dl')).toBeVisible()
        for (const text of ['来源缺失或冲突时拒绝', '重复请求复用原草稿', '六位小数', '清空单价同步清空金额', '不把未知金额补成零']) {
          await expect(featured.getByText(text)).toBeVisible()
        }
        await picker.press('ArrowDown')
        const choices = page.getByRole('dialog', { name: '选择财务口径类型' }).getByRole('group')
        await expect(choices.getByRole('button')).toHaveCount(7)
        await expect(choices.getByRole('button', { pressed: true })).toBeFocused()
        await page.keyboard.press('Home')
        await expect(choices.getByRole('button', { name: '全部财务口径' })).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(card('sources')).toBeFocused()
        assert.equal(currentKey(), '')
        await page.goBack()
        await expect(featured).toHaveAttribute('data-finance-rule-detail', 'sources')
        await expect(explanation).toContainText('质量合格或让步接收')
        await page.reload()
        await expect(featured).toHaveAttribute('data-finance-rule-detail', 'sources')
        await returnToOverview()

        await open('adjustments')
        await expect(rules.getByRole('button', { name: '先撤销足额核销', exact: true })).toBeVisible()
        await expect(featured.getByText('−8 件 × ¥2.50 = −¥20.00')).toBeVisible()
        await choose('未核销余额', '足够')
        await expect(rules.getByRole('button', { name: '财务确认调减', exact: true })).toBeVisible()
        await choose('应付阶段', '草稿')
        await expect(rules.getByRole('button', { name: '取消应付草稿', exact: true })).toBeVisible()
        await expect(rules.getByRole('button', { name: '重新生成草稿', exact: true })).toBeVisible()
        await expect(featured.getByText('92 件 × ¥2.50 = ¥230.00')).toBeVisible()
        await choose('来源变化', '数量调增')
        await expect(featured.getByText('104 件 × ¥2.50 = ¥260.00')).toBeVisible()
        await choose('应付阶段', '已过账或结清')
        await expect(rules.getByRole('button', { name: '财务确认调增', exact: true })).toBeVisible()
        await expect(featured.getByText('+4 件 × ¥2.50 = +¥10.00')).toBeVisible()
        await choose('来源变化', '移库或批次修正')
        await expect(featured.getByText('有效计价数量无变化 → ¥0.00')).toBeVisible()
        await choose('应付阶段', '尚未生成')
        await expect(rules.getByRole('button', { name: '生成应付草稿', exact: true })).toBeVisible()
        await returnToOverview()
        await open('adjustments')
        await expect(featured.getByText('100 件 × ¥2.50 = ¥250.00')).toBeVisible()
        await returnToOverview()

        await open('terms')
        const rail = rules.getByRole('group', { name: '账期日期轨道' })
        await expect(rail.locator('strong')).toHaveText(['2026-10-01', '2026-10-31', '2026-11-30'])
        await formula.click()
        await expect(page.locator('.erp-formula-ref__card:visible svg')).toContainText('2026-11-30')
        await page.keyboard.press('Escape')
        await choose('账期示例', '现结 0 天')
        await expect(rail.locator('strong')).toHaveText(['2026-10-01', '0 天', '2026-10-01'])
        const days = rules.getByRole('spinbutton', { name: '约定天数' })
        await days.fill('1.5')
        await expect(rules.getByText('请输入有效日期和非负整数天数。')).toBeVisible()
        await expect(rail.locator('strong')).toHaveText(['2026-10-01', '—', '—'])
        await choose('账期示例', '月结 30 天')
        await expect(rail.locator('strong')).toHaveText(['2026-10-01', '2026-10-31', '2026-11-30'])
        await returnToOverview()

        await open('statement')
        await verifyFormula(['F24', 'F25'], '−30 + 100 − 80 = −10')
        await featured.getByRole('button', { name: /本期减少/u }).click()
        await verifyFormula(['F24', 'F25'], '70 + 10 = 80')
        await expect(featured.locator('[data-finance-statement-event][data-metric-match]')).toHaveCount(2)
        const chart = rules.locator('[data-finance-statement-chart]')
        const equation = rules.locator('.erp-dev-finance-rules__term-value strong')
        const event = (key) => rules.locator(`[data-finance-statement-event="${key}"]`)
        const detail = rules.locator('[data-finance-statement-detail]')
        const table = rules.getByRole('table', { name: '模拟期间逐笔明细（人民币元）' })
        await expect(chart).toBeVisible()
        await expect(equation).toHaveText(['−30', '100', '80', '−10'])
        await expect(chart.locator('[data-zero]')).toHaveCount(1)
        await expect(chart.locator('[data-finance-statement-event]')).toHaveCount(3)
        await event('receipt').hover()
        await expect(detail).toContainText('核销不再计入增减')
        await event('receipt').press('Enter')
        await choose('演示视图', '逐笔明细')
        await expect(table).toBeVisible()
        await expect(table.locator('tr[data-metric-match]')).toHaveCount(2)
        await expect(event('receipt')).toHaveAttribute('aria-current', 'true')
        await expect(detail).toContainText('净余额 70 → 0 元')
        await expect(featured.getByText('100 − 70 − 10 = 20 元')).toBeVisible()
        await expect(featured.getByText('20 − 30 = −10 元')).toBeVisible()
        await choose('演示期间', '10 月 1 日')
        await expect(equation).toHaveText(['−10', '80', '0', '70'])
        await verifyFormula(['F24', 'F25'], '无发生额 = 0')
        await expect(table.locator('tr[data-metric-match]')).toHaveCount(0)
        await expect(table.locator('[data-finance-statement-event]')).toHaveCount(2)
        await event('receipt-reverse').click()
        await expect(detail).toContainText('净余额 −10 → 60 元')
        await expect(featured.getByText('100 − 30 = 70 元')).toBeVisible()
        await choose('演示视图', '余额变化')
        await expect(event('receipt-reverse')).toHaveAttribute('aria-pressed', 'true')
        await choose('演示期间', '9 月')
        await expect(event('receipt')).toHaveAttribute('aria-pressed', 'true')
        await returnToOverview()
        await open('statement')
        await expect(event('receipt')).toHaveAttribute('aria-pressed', 'true')
        await returnToOverview()

        await open('corrections')
        for (const [choice, action, effect] of [
          ['抵扣分配错', '撤销该笔核销', '恢复款项和账款可核销余额'],
          ['已入账款项记错', '追加反向冲销记录', '冲销动作本身不转账'],
          ['真实资金退回', '确认退款过账', '有实际退款'],
          ['未入账款单需终止', '按条件取消', '保留取消记录'],
        ]) {
          await rules.getByRole('group', { name: '资金纠错情形' }).getByRole('button', { name: new RegExp(choice, 'u') }).click()
          await rules.getByRole('group', { name: '资金纠错当前路径' }).getByRole('button', { name: action, exact: true }).click()
          await expect(explanation).toContainText(action)
          await expect(featured.getByText(effect, { exact: true })).toBeVisible()
        }
        await returnToOverview()

        await open('permissions')
        const execution = rules.getByRole('button', { name: '确认实际收付', exact: true })
        await expect(execution).toBeEnabled()
        await choose('审批结果', '拒绝')
        await expect(execution).toBeDisabled()
        await expect(execution).toContainText('执行过账被阻断')
        await choose('审批结果', '批准')
        await expect(execution).toBeEnabled()
        await expect(execution).toContainText('待显式过账')
        await expect(explanation).toContainText('由财务显式过账')

        await returnToOverview()
        await expect(overview).toBeVisible()
        assert.equal(currentKey(), '')
        await page.setViewportSize({ width: 390, height: 844 })
        for (const rule of FINANCE_RULES) {
          await open(rule.key)
          await expect(rules.getByRole('region', { name: rule.label, exact: true })).toBeVisible()
          await expect(rules.locator('[data-source-reference]')).toHaveCount(0)
          await expect(rules).not.toContainText(/Test[A-Z]|规则依据与验证|查看规则依据/u)
          const overflow = await rules.evaluate((surface) => surface.scrollWidth - surface.clientWidth)
          assert(overflow <= 1, `390px 下 ${rule.label} 内容溢出 ${overflow}px`)
          await returnToOverview()
        }
        await assertNoHorizontalOverflow(page, '财务口径 390px')
        await page.setViewportSize({ width: 320, height: 640 })
        await open('adjustments')
        await choose('应付阶段', '已过账或结清')
        await choose('来源变化', '采购退货')
        const sourceGroup = rules.locator('[aria-label="来源变化"]')
        const fits = await sourceGroup.evaluate((element) => {
          const bounds = element.closest('[data-finance-rules]').getBoundingClientRect()
          return [...element.querySelectorAll('label')].every((option) => option.getBoundingClientRect().right <= bounds.right)
        })
        assert.equal(fits, true, '320px 中采购差额的三个来源选项处于正文宽度内')
        await choose('来源变化', '移库或批次修正')
        await expect(featured.getByText('有效计价数量无变化 → ¥0.00')).toBeVisible()

        await page.setViewportSize({ width: 1280, height: 720 })
        await expect(page.getByRole('button', { name: '导出', exact: true })).toHaveCount(0)
        await expect(rules.getByRole('button', { name: '搜索定义', exact: true })).toHaveCount(0)
        await expect(featured.getByText('有效计价数量无变化 → ¥0.00')).toBeVisible()
        assert.deepEqual(writes.get(page), [], '财务规则阅读没有业务写入')
      },
    },
  ]
}

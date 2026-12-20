import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { verifyLegendDivider, verifyReadingDivider } from './splitDividerAssertions.mjs'
import { assertFitCenter } from './diagramGeometryScenario.mjs'
import { assertStraightWires } from './diagramRoutingAssertions.mjs'
import { expectCanvasFits } from './devBusinessChainDesignViewportScenarios.mjs'
import { layoutTrigger, grainControl, chooseChainScope, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'
import { createFlowExplorerExportScenario } from './devFlowExplorerExportScenario.mjs'
import { expectDiagramControlTooltip, verifyDiagramControlTooltips } from './diagramViewControlsAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { projectBusinessChainMap, showBusinessChainWhole } from '../../src/dev-workbench/config/devBusinessChainMap.mjs'
import { businessChainEdgeLabel } from '../../src/dev-workbench/config/devBusinessChainDesignView.mjs'
import { CHAIN_READING_LAYERS, businessChainHandoffView, projectBusinessChainReading } from '../../src/dev-workbench/config/devBusinessChainReading.mjs'
import { buildBusinessScenes, PRODUCTION_SCENE } from '../../src/dev-workbench/config/devBusinessScenes.mjs'
import { DEV_FLOW_MODEL_DEFAULT_CHAIN } from '../../src/dev-workbench/config/devRoutes.mjs'

async function verifyReceiptSplit(page) {
  const batch = 'purchase-e2e-split-fixture'
  const generatedAt = '2026-10-22T03:00:00Z'
  const chainKeys = ['purchase_to_inventory', 'purchase_quality_disposition', 'purchase_posting_corrections']
  const steps = ['实点', '逐行核对'].map((label, index) => ({
    key: `step_${index}`, label, number: index + 1, responsibleRole: '仓库', level: '页面夹具',
    status: 'not_run', statusLabel: '未执行', observed: `模拟读回${index + 1}`, fromLabel: '准备', toLabel: '读回',
    preconditions: ['已登记'], actions: [], results: [], facts: [],
  }))
  const report = {
    title: '采购分栏模拟批次', generatedAt, verdict: '仅验证布局',
    scope: { sourceCommit: 'a'.repeat(40), customer: 'demo', data: '页面夹具', mode: 'fixture', terminal: '读回', notIncluded: ['真实业务'], chainCount: 3, stepCount: 6, registeredScenarioCount: 0 },
    chains: chainKeys.map((key, index) => ({
      key, label: ['到货', '拒收', '纠正'][index], summary: '模拟核对', status: 'not_run', statusLabel: '未执行',
      stepCount: steps.length, steps, scenarios: [], evidence: [],
    })),
    metrics: { stepStates: { not_run: 6 } }, lineage: [], findings: [], evidence: [], coverageLimits: ['仅验证布局'],
    createEdit: [], mobileActions: [], pages: [], printing: { templates: [] }, pdfValidation: { templates: [] },
  }
  const url = '**/__dev/api/qa/business-chain-audit**'
  const read = (route) => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/report')
    ? { batch, report, files: [], freshness: 'historical' }
    : { batches: [{ id: batch, generatedAt, chainKeys, status: 'ready' }] } })
  await page.route(url, read)
  try {
    await page.getByRole('button', { name: '采购分支实测', exact: true }).click()
    const panel = page.getByRole('region', { name: '采购分支实测' })
    const divider = panel.getByRole('slider', { name: '调整采购核对步骤宽度' })
    await panel.getByRole('button', { name: /逐行核对/u }).click()
    await expect(panel.locator('article')).toContainText('模拟读回2')
    const index = panel.locator('.erp-receipt-check__index')
    const width = (await index.boundingBox()).width
    await divider.press('ArrowRight')
    await expect.poll(async () => (await index.boundingBox()).width).toBeCloseTo(width + 20, 0)
    await divider.press('Enter')
    await expect(panel.locator('article')).toContainText('模拟读回2')
    await divider.press('Escape')
    await expect(panel).toBeHidden()
  } finally {
    await page.unroute(url, read)
  }
}

async function verifySceneSplit(page, detail, assertNoHorizontalOverflow) {
  const divider = detail.getByRole('slider', { name: '调整环节步骤列表宽度' })
  const selected = detail.getByRole('group', { name: '本环节动作' }).getByRole('button', { pressed: true })
  await divider.scrollIntoViewIfNeeded()
  const initial = Number(await divider.getAttribute('aria-valuenow'))
  const before = (await detail.locator('article').first().boundingBox()).width
  const box = await divider.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + 20
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 8 })
  await expect.poll(async () => (await detail.locator('article').first().boundingBox()).width).toBeCloseTo(before - 60, 0)
  if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/scene-split-drag.png` })
  await page.mouse.up()
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial + 60))
  await expect(selected).toContainText('创建生产订单草稿')
  await page.reload()
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial + 60))
  await divider.press('Home')
  await expect(divider).toHaveAttribute('aria-valuenow', '260')
  await divider.press('End')
  await assertNoHorizontalOverflow(page, '环节步骤列表最大宽度')
  await page.setViewportSize({ width: 720, height: 864 })
  await expect(divider).toHaveCount(0)
  await expect(selected).toContainText('创建生产订单草稿')
  await page.setViewportSize({ width: 1536, height: 864 })
  await divider.press('Enter')
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial))
  await page.evaluate(() => window.scrollTo(0, 0))
}

const workingKey = 'plush-workbench:business-chain-design:working'
const readingKey = 'plush-workbench:business-chain-design:reading'
const recentDraft = {
  nodes: [{ id: 'node:purchase_order', x: 96, y: 80, manual: true }],
  edges: [],
  ideas: [{ text: '保留原来的阅读备注' }],
  presentation: { mode: 'all', highlightedRoles: [] },
}

const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
const businessScenes = buildBusinessScenes(DEV_FLOW_STATE_CATALOG, library)
const productionScene = businessScenes.find(({ key }) => key === PRODUCTION_SCENE)
const allRelationLayers = CHAIN_READING_LAYERS.map(({ value }) => value)
const wholeChain = (chainKey, layers, mode = 'all', layout = 'lanes') => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey)
  const arranged = { ...draft, presentation: { ...draft.presentation, layout } }
  const projected = projectBusinessChainMap(arranged, library, mode, { automaticLayout: true })
  return projectBusinessChainReading(projected, library, { scope: 'whole', mode, layout, layers })
}

export function createDevFlowExplorerScenarios({
  assert,
  assertNoHorizontalOverflow,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  const packagingRPCs = new WeakMap()
  return [
    ...[1920, 390].map((width) => ({
      name: `dev-modeling-views-${width}`,
      path: '/__dev/flow-explorer?scene=purchase_to_inventory',
      viewport: { width, height: width === 390 ? 844 : 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const views = page.getByRole('radiogroup', { name: '业务地图视图' })
        const heading = page.getByRole('heading', { name: '建模工作台', level: 1 })
        const toolbars = page.locator('.erp-flow-explorer__toolbar')
        const checkLayout = async (label) => {
          await expect(heading).toBeVisible()
          await expect(views.getByRole('radio', { name: label, exact: true })).toBeChecked()
          await expect(toolbars).toHaveCount(1)
          await assertNoHorizontalOverflow(page, `${width}px ${label}`)
        }
        const capture = async (name, target) => {
          if (!process.env.STYLE_L1_OUTPUT_DIR) return
          await page.evaluate(() => window.scrollTo(0, 0))
          if (target && width === 390) await target.scrollIntoViewIfNeeded()
          await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/modeling-${width}-${name}.png`, animations: 'disabled' })
        }
        const objects = page.getByRole('group', { name: '核对场景' })
        const action = objects.getByRole('button', { name: /生成采购应付草稿/u })
        const sceneDetail = page.getByRole('region', { name: '当前环节' })
        await checkLayout('按场景看')
        await action.press('Enter')
        await expect(action).toBeFocused()
        await expect(action).toHaveAttribute('aria-pressed', 'true')
        await expect(sceneDetail).toContainText('生成采购应付草稿')
        await capture('scene')
        if (width === 390) {
          await capture('scene-selected', action)
          await capture('scene-detail', sceneDetail)
        }

        await views.getByRole('radio', { name: '按场景看', exact: true }).press('ArrowRight')
        await checkLayout('组合与核验')
        const edge = page.getByRole('button', { name: /核对第 3 段连线/u })
        await edge.press('Space')
        await expect(edge).toBeFocused()
        await expect(edge).toHaveAttribute('aria-pressed', 'true')
        const edgeDetail = page.getByRole('region', { name: '连线契约' })
        await expect(edgeDetail).toContainText('仓库确认本次合格行入库')
        await capture('model')
        if (width === 390) await capture('model-detail', edgeDetail)

        await views.getByText('链路图', { exact: true }).click()
        await checkLayout('链路图')
        const scope = page.getByRole('button', { name: /^流程范围：/u })
        await scope.press('Enter')
        const panel = page.getByRole('dialog', { name: '选择流程范围' })
        await panel.getByRole('button', { name: '采购下单到入库应付', exact: true }).press('Enter')
        await expect(scope).toBeFocused()
        await chooseGranularity(page, '节点明细')
        const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
        const node = canvas.getByRole('button', { name: '查看节点：采购订单', exact: true })
        await node.press('Enter')
        const nodeDetail = page.getByRole('dialog', { name: '采购订单', exact: true })
        await expect(nodeDetail).toBeFocused()
        await expect(node).toHaveAttribute('aria-pressed', 'true')
        await capture('graph-detail', nodeDetail)
        await nodeDetail.press('Escape')
        await expect(nodeDetail).toHaveCount(0)
        await expect(node).toBeFocused()
        if (width === 390) await capture('graph-tools')
        await capture('graph', canvas)

        await views.getByText('按场景看', { exact: true }).click()
        await checkLayout('按场景看')
        await expect(action).toHaveAttribute('aria-pressed', 'true')
        assert.deepEqual(writes.get(page), [])
      },
    })),
    {
      name: 'dev-flow-explorer-step-location',
      path: '/__dev/flow-explorer?scene=purchase_to_inventory',
      viewport: { width: 1366, height: 768 },
      deviceScaleFactor: 1,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const area = page.getByRole('region', { name: '流程探索', exact: true })
        const display = area.getByLabel('场景展示方式', { exact: true })
        const picker = area.getByRole('combobox', { name: '定位步骤', exact: true })
        await verifyReceiptSplit(page)
        const lookup = '生成采购应付草稿'
        const identified = 'step:purchase_lot:creates_fact_draft:purchase_payable_draft'
        const objects = area.getByRole('group', { name: '核对场景', exact: true })
        const steps = area.getByRole('region', { name: '场景步骤明细', exact: true })
        const roles = area.getByRole('region', { name: '岗位与环节对照', exact: true })
        const assertNaturalHeight = async (region) => {
          await expect.poll(() => region.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1)
        }
        const assertSelection = async (mode) => {
          await expect.poll(() => {
            const url = new URL(page.url())
            return [url.searchParams.get('scene'), url.searchParams.get('stage'), url.searchParams.get('at'), url.searchParams.get('display')]
          }).toEqual(['purchase_to_inventory', 'source-purchase_lot', identified, mode])
        }
        const assertRevealed = async (target) => {
          await expect(target).toBeInViewport()
          await expect(picker).toBeInViewport()
        }

        await expect(display.getByRole('radio', { name: '按业务对象' })).toBeChecked()
        await assertNaturalHeight(objects)
        await area.locator('.erp-scene__step-picker').click()
        await expect(picker).toBeEditable()
        await picker.fill('合格')
        await expect(page.getByRole('option', { name: /^独立人工单提交审批/u })).toHaveCount(0)
        await page.getByRole('option', { name: `${lookup} · 已入库的合格批次`, exact: true }).click()
        await assertSelection('route')
        await assertRevealed(objects.getByRole('button', { name: /生成采购应付草稿/u, pressed: true }))

        await display.getByText('步骤明细', { exact: true }).click()
        await assertSelection('model')
        await assertNaturalHeight(steps)
        const currentStep = steps.getByRole('button', { name: /生成采购应付草稿/u, pressed: true })
        await assertRevealed(currentStep)
        await expect(steps.locator('tr[data-active="true"]')).toContainText('结算快照完整')
        await display.getByText('岗位泳道', { exact: true }).click()
        await assertSelection('roles')
        await assertNaturalHeight(roles)
        await assertRevealed(roles.getByRole('button', { name: lookup, pressed: true }))

        await display.getByText('步骤明细', { exact: true }).click()
        const before = page.url()
        await area.locator('.erp-scene__tools').getByRole('link', { name: '节点与连线', exact: true }).click()
        await expect(page.getByRole('dialog', { name: lookup, exact: true })).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL(before)
        await expect(currentStep).toHaveAttribute('aria-pressed', 'true')
        await page.reload()
        await assertSelection('model')
        await expect(currentStep).toHaveAttribute('aria-pressed', 'true')
        await page.setViewportSize({ width: 390, height: 844 })
        await assertNaturalHeight(steps)
        await assertNoHorizontalOverflow(page, '采购步骤明细窄栏')
        await display.getByText('岗位泳道', { exact: true }).click()
        await assertSelection('roles')
        await assertRevealed(roles.getByRole('button', { name: lookup, pressed: true }))
        await assertFitCenter(page, '采购岗位泳道窄栏', true)
        await assertNoHorizontalOverflow(page, '采购岗位泳道窄栏')

        await page.setViewportSize({ width: 1280, height: 720 })
        for (const scene of businessScenes) {
          const openLanes = async (section) => {
            const action = section.rows[0]
            const query = new URLSearchParams({ scene: scene.key, stage: section.key, at: action.id, display: 'roles' })
            await page.goto(new URL(`/__dev/flow-explorer?${query}`, page.url()).href)
            await expect(roles.getByRole('button', { name: action.label, exact: true, pressed: true })).toBeInViewport()
            await expect(roles.locator('.erp-lanes__board')).toContainText(action.roles[0])
            await expect(roles.getByRole('table')).toHaveCount(0)
            await assertNoHorizontalOverflow(page, scene.label)
          }
          await openLanes(scene.sections[0])
          if (scene.key === PRODUCTION_SCENE) {
            const board = roles.getByRole('group', { name: '下达生产岗位泳道' })
            const nodes = board.locator('.erp-lanes__action')
            await expect(board.locator('.erp-scene__wires text')).toHaveText(['草稿', '自动触发'])
            const [create, release, root] = await nodes.evaluateAll((items) =>
              items.map((node) => node.getBoundingClientRect().toJSON()))
            assert(create.right < release.left && release.right < root.left && release.bottom < root.top)
            await nodes.nth(1).click()
            await expect(board.locator('[data-scene-wire][data-active]')).toHaveCount(2)
            await expect(page.locator('.erp-scene__list [aria-pressed="true"]')).toContainText('发布生产订单')
            await assertFitCenter(page, '下达生产岗位交接', true)
            await roles.getByRole('button', { name: '收仓与检验', exact: true }).click()
            await expect(roles.locator('.erp-scene__wires text')).toHaveText(['草稿', '同时入账'])
          }
          if (scene.key === 'purchase_to_inventory') {
            await roles.getByRole('button', { name: '查看业务对象：分批到货与实点记录' }).click()
            await expect(roles.getByRole('button', { name: '自动建立逐行待检 IQC', pressed: true })).toBeVisible()
            await expect(roles.locator('.erp-lanes__board')).toContainText('系统')
          }
          await roles.getByRole('button', { name: '全链岗位分工' }).click()
          const matrix = page.getByRole('dialog', { name: '全链岗位分工', exact: true })
          await expect(matrix.getByRole('row')).toHaveCount(scene.roles.length + 1)
          const count = scene.sections.flatMap((section) => section.rows).reduce((sum, action) => sum + action.roles.length, 0)
          await expect(matrix.getByRole('table').getByRole('button')).toHaveCount(count)
          await page.keyboard.press('Escape')
          await expect(matrix).toBeHidden()
          await expect(roles.getByRole('button', { name: '全链岗位分工' })).toBeFocused()
          const routeButtons = roles.locator('.erp-lanes__routes button')
          await expect(routeButtons).toHaveText(scene.routes.map((item) => item.title))
          for (const [index, item] of scene.routes.entries()) {
            await routeButtons.nth(index).click()
            const board = roles.getByRole('group', { name: `${item.title}岗位泳道`, exact: true })
            await expect(board.getByRole('button', { name: item.rows[0].label, exact: true, pressed: true })).toBeVisible()
            await expect(board).toContainText(item.rows[0].roles[0])
            for (const branch of scene.branches.filter((candidate) => candidate.branch.at === item.key)) {
              await roles.getByRole('button', { name: branch.title, exact: true }).click()
              await expect(roles.getByRole('group', { name: `${branch.title}岗位泳道`, exact: true })).toBeVisible()
            }
          }
          if (scene.checks.length) {
            await openLanes(scene.checks[0])
            await expect(roles.getByRole('button', { name: '校验情形岗位分工' })).toBeVisible()
            for (const [index, check] of scene.checks.entries()) {
              await routeButtons.nth(index).click()
              const board = roles.getByRole('group', { name: `${check.title}岗位泳道`, exact: true })
              await expect(board).toContainText(check.rows[0].result)
              await expect(board.getByRole('button', { name: /^查看业务对象/u })).toHaveCount(0)
            }
          }
        }
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      name: 'dev-production-packaging-contract',
      path: '/__dev/flow-explorer?scene=production_to_inventory&stage=pack',
      viewport: { width: 1536, height: 864 },
      deviceScaleFactor: 2.5,
      beforeNavigate: (page) => {
        startNoWriteAudit(page, writes)
        const requests = []
        packagingRPCs.set(page, requests)
        page.on('request', (request) => {
          const path = new URL(request.url()).pathname
          if (path.startsWith('/rpc/')) requests.push(path)
        })
      },
      verify: async (page) => {
        const section = page.getByRole('region', { name: '当前环节' })
        const actions = section.getByRole('group', { name: '本环节动作' })
        const detail = section.getByRole('article')
        const select = (name) => actions.getByRole('button', { name, exact: true }).click()
        await select('按收仓单移交包装')
        await expect(detail).toContainText('同一手工批的一张已过账成品收仓单')
        await expect(detail).toContainText('补制收仓另算')
        await select('确认包材要求')
        await expect(detail).toContainText('该确认在包装开工时校验')
        await select('开始查货包装工序')
        await expect(detail).toContainText('同一生产行')
        await select('完成查货包装工序')
        await expect(detail).toContainText('直接进入已接收')
        await expect(detail).toContainText('按绑定的收仓单释放可发货数量')
        await expect(detail).not.toContainText('待质量判定')
        await expect(actions.getByRole('button', { name: '判定包装工序质量', exact: true })).toHaveCount(0)

        const current = page.url()
        await page.locator('.erp-scene__tools').getByRole('link', { name: '节点与连线' }).click()
        const definition = page.getByRole('dialog', { name: '完成查货包装工序' })
        await expect(definition).toBeVisible()
        await definition.getByText('接入规则', { exact: true }).click()
        await definition.getByRole('button', { name: /条规则.*项用例/u }).click()
        await expect(definition.getByRole('link', { name: 'production_wip.execute_production_wip_action', exact: true })).toHaveAttribute(
          'href', /rpc=production_wip.execute_production_wip_action/u
        )
        await page.goBack()
        await expect(page).toHaveURL(current)
        await expect(actions.getByRole('button', { name: '完成查货包装工序', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await assertNoHorizontalOverflow(page, '生产包装合同')

        const obsolete = new URL(current)
        obsolete.searchParams.set('at', 'action:packaging_confirmation:posts_fact:packaging_execution:quality')
        await page.goto(obsolete.href)
        await expect(page.getByText('这个场景或步骤已变化，请重新选择。')).toBeVisible()
        assert.deepEqual(writes.get(page), [])
        assert.deepEqual(packagingRPCs.get(page), [])
      },
    },
    {
      name: 'dev-business-modeling',
      path: '/__dev/flow-explorer?scene=production_to_inventory&stage=receive',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const chain = library.chainDefinitions.get(DEV_FLOW_MODEL_DEFAULT_CHAIN)
        const handoff = page.getByRole('group', { name: '收仓与检验的分流和汇合' })
        await expect(handoff.getByRole('img', { name: /^并行连接示例/u })).toBeVisible()
        await expect(handoff.getByRole('img', { name: /^汇合连接示例/u })).toBeVisible()
        await expect(handoff).toContainText('同批齐备')
        await expect(handoff.locator('.erp-production-handoff__links')).toBeVisible()
        await page.getByRole('button', { name: '读图说明', exact: true }).click()
        const guide = page.getByRole('dialog', { name: '如何读懂业务地图' })
        await expect(guide.getByRole('region', { name: '连线规则', exact: true }).getByRole('img')).toHaveCount(9)
        const join = guide.locator('dd').filter({ has: page.getByRole('img', { name: /^汇合连接示例/u }) })
        const trigger = join.locator('summary')
        await trigger.press('Enter')
        await expect(join.getByText(/逐项列出接入下一步/u)).toBeVisible()
        await trigger.press('Enter')
        await expect(trigger).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(guide).toBeHidden()
        await page.getByRole('link', { name: '带入组合', exact: true }).click()
        const workbench = page.getByRole('region', { name: '流程组合与核验' })
        const path = workbench.getByRole('list', { name: '动作引用和连线' })
        const productionReturn = page.getByRole('button', { name: /返回 生产执行/u })
        await expect(workbench.getByRole('heading', { name: '登记参考 · 成品收仓' })).toBeVisible()
        await expect(path.getByRole('listitem')).toHaveCount(2)
        await expect(workbench.getByRole('region', { name: '连线契约' })).toContainText('来源、数量、批次和关联门禁由领域事务校验')
        await expect(workbench.getByRole('link', { name: '返工与复检' })).toBeVisible()
        await expect(productionReturn).toHaveCount(0)
        await workbench.getByRole('button', { name: /^业务链路.*生产执行/u }).click()
        await page.getByRole('button', { name: chain.label, exact: true }).click()
        await expect(page).toHaveURL(/model=purchase_to_inventory$/u)
        const draftURL = page.url()
        const purchaseReturn = page.getByRole('button', { name: `返回 ${chain.label} · 组合` })
        const expectedEdge = path.getByRole('button', { name: /核对第 3 段连线/u })
        await expect(productionReturn).toHaveCount(0)
        await expect(workbench.getByRole('link', { name: '查看场景', exact: true })).toHaveCount(0)
        await expect(workbench.getByRole('button', { name: 'AI 辅助评审' })).toHaveCount(0)
        await expect(path.getByRole('listitem')).toHaveCount(6)
        await expect(path.getByRole('button', { name: /^移除/u })).toHaveCount(0)
        const matchingStatus = workbench.getByRole('status').filter({ hasText: '相邻交接静态匹配' })
        await expect(matchingStatus).toContainText('相邻交接静态匹配 5 / 5 段。')
        await expect(matchingStatus).toContainText('完整场景、权限、事务与运行结果各自查证')
        await expect(matchingStatus).toContainText('段登记规则待补齐')
        const firstEdge = path.getByRole('button', { name: /核对第 1 段连线/u })
        await expect(firstEdge).toHaveAttribute('data-matched', 'true')
        await expect(firstEdge).toContainText('规则缺项 · 接续条件')
        await firstEdge.click()
        const connectionRule = workbench.getByRole('region', { name: '连线规则与依据' })
        await expect(connectionRule).toContainText('规则缺项 · 接续条件')
        await expect(connectionRule.getByRole('link', { name: '顺序连接', exact: true })).toHaveAttribute('href', /#node-connection-sequence$/u)
        await expect(connectionRule.getByRole('img', { name: /^顺序连接示例/u })).toBeVisible()
        const cases = workbench.getByRole('region', { name: '异常与证据' })
        await expect(cases).toContainText(/本次合格且尚未过账.*未办行保留/u)
        await expect(cases).toContainText(/同一收货单的已入库净额.*待检、待入库或未完成的拒收处置/u)
        await expectedEdge.click()
        await expect(workbench.getByRole('region', { name: '连线契约' })).toContainText('尚未入库')
        await expect(connectionRule.getByRole('status')).toHaveCount(0)
        await expect(connectionRule).toContainText('登记依据')
        await workbench.getByRole('link', { name: '查看下游定义' }).click()
        const node = page.getByRole('dialog', { name: '仓库确认本次合格行入库' })
        await expect(node).toBeVisible()
        await node.getByText('接入规则', { exact: true }).click()
        await node.getByRole('button', { name: /条规则.*项用例/u }).click()
        await expect(node.getByRole('link', { name: 'purchase.post_purchase_receipt' })).toHaveAttribute('href', /rpc=purchase.post_purchase_receipt/u)
        await expect(node.getByText('InventoryUsecase.PostPurchaseReceipt', { exact: true })).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL(draftURL)
        await expect(expectedEdge).toHaveAttribute('aria-pressed', 'true')
        await expect(cases.getByRole('link', { name: '部分入库与整单确认' })).toHaveAttribute('href', /#node-input-execution-output$/u)
        await cases.getByRole('link', { name: '采购拒收与补换' }).click()
        await expect(page).toHaveURL(/scene=purchase_quality_disposition/u)
        await expect(purchaseReturn).toHaveCount(0)
        await page.goBack()
        await expect(page).toHaveURL(draftURL)
        await expect(expectedEdge).toHaveAttribute('aria-pressed', 'true')

        await workbench.getByRole('button', { name: '编辑草稿' }).click()
        await path.getByRole('button', { name: /移除第 4 步 仓库确认本次合格行入库/u }).click()
        await expect(expectedEdge).toHaveAttribute('data-matched', 'false')
        await workbench.getByRole('button', { name: '完成编辑' }).click()
        await expect(path.getByRole('listitem')).toHaveCount(5)
        await page.reload()
        await expect(workbench.getByRole('heading', { name: '本页组合草稿' })).toBeVisible()
        await expect(path.getByRole('listitem')).toHaveCount(5)

        const subplot = workbench.getByRole('link', { name: '物料供应（采购提交与审批）' })
        await subplot.click()
        await expect(page.getByRole('region', { name: '物料供应（采购提交与审批）', exact: true })).toBeVisible()
        await expect(purchaseReturn).toHaveCount(0)
        await page.goBack()
        await expect(page).toHaveURL(draftURL)
        await expect(expectedEdge).toHaveAttribute('aria-pressed', 'true')
        await workbench.getByRole('link', { name: '链路用例' }).click()
        await expect.poll(() => new URL(page.url()).searchParams.get('sourceChain')).toBe(chain.key)
        await page.goBack()
        await workbench.getByRole('link', { name: '配置与差异' }).click()
        await expect(page.getByRole('heading', { name: '客户配置', level: 1 })).toBeVisible()
        await expect.poll(() => new URL(page.url()).searchParams.get('section')).toBe('flow')
        await page.goBack()
        await expect(path.getByRole('listitem')).toHaveCount(5)
        const views = page.getByLabel('业务地图视图', { exact: true })
        await views.getByText('按场景看', { exact: true }).click()
        await expect(page).toHaveURL(/scene=purchase_to_inventory/u)
        await views.getByText('组合与核验', { exact: true }).click()
        await expect(page).toHaveURL(draftURL)
        await expect(path.getByRole('listitem')).toHaveCount(5)

        const legacyDraft = { path: [], selected: null }
        await page.evaluate((value) => sessionStorage.setItem('plush-workbench:model-draft:production_to_inventory', JSON.stringify(value)), legacyDraft)
        await page.goto(new URL('/__dev/flow-explorer?scene=production_to_inventory&stage=receive', page.url()).href)
        await page.getByRole('link', { name: '带入组合', exact: true }).click()
        await expect(workbench.getByRole('heading', { name: '登记参考 · 成品收仓' })).toBeVisible()
        await expect(path.getByRole('listitem')).toHaveCount(2)
        await page.reload()
        await expect(path.getByRole('listitem')).toHaveCount(2)
        const stored = await page.evaluate(() => JSON.parse(sessionStorage.getItem('plush-workbench:model-draft:production_to_inventory')))
        assert.deepEqual(stored, legacyDraft)
        await workbench.getByRole('button', { name: '编辑草稿' }).click()
        await expect(workbench.getByRole('heading', { name: '本页组合草稿' })).toBeVisible()
        await expect(path.getByRole('listitem')).toHaveCount(0)
        await page.setViewportSize({ width: 390, height: 844 })
        await assertNoHorizontalOverflow(page, '建模工作台窄栏')
        assert.deepEqual(writes.get(page), [], '组合、核验和采纳仅作浏览器内的设计评审')
      },
    },
    {
      name: 'dev-flow-explorer-scenes',
      path: '/__dev/flow-explorer',
      viewport: { width: 1536, height: 864 },
      deviceScaleFactor: 2.5,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const area = page.getByRole('region', { name: '流程探索', exact: true })
        const detail = area.getByRole('region', { name: '当前环节' })
        const display = area.getByLabel('场景展示方式', { exact: true })
        const click = (name) => area.getByRole('button', { name, exact: true }).click()
        await expect(area.locator('.erp-scene__stage')).toHaveCount(productionScene.sections.length)
        await verifySceneSplit(page, detail, assertNoHorizontalOverflow)
        await expect(area.locator('input[type="file"]')).toHaveCount(0)
        await expect(area.getByRole('button', { name: /AI 梳理流程|交给 Codex 识别/u })).toHaveCount(0)
        await expect(page.getByRole('tablist', { name: '流程探索视图' })).toHaveCount(0)
        await expect(area.locator('.erp-dev-page-header').getByText('按单核对')).toHaveCount(0)
        const commands = area.locator('[data-workbench-area="operations"]').first()
        await expect(commands.getByRole('link', { name: '查看完整链路图' })).toBeVisible()
        await expect(commands.getByRole('button', { name: '逐步试走', exact: true })).toBeVisible()
        await expect(commands.getByRole('button', { name: '上一步', exact: true })).toBeDisabled()
        const check = commands.getByRole('link', { name: '按单核对', exact: true })
        await expect(check).toHaveAttribute('href', '/__dev/status-flows?view=tracking&chain=sales_to_production')
        const origin = page.url()
        await check.click()
        await expect(page.getByPlaceholder('搜单号或任务')).toHaveValue('')
        await expect(page.locator('.erp-dev-flow-context-path')).toContainText('下达生产 / 创建生产订单草稿')
        await expect(page.getByRole('tablist', { name: '关联信息类型' })).toHaveCount(0)
        await page.goBack()
        await expect(page).toHaveURL(origin)
        await expect(check).toBeFocused()
        await expect(area.getByRole('button', { name: /建草稿|新建空白视图|撤销|重做/u })).toHaveCount(0)
        const route = area.getByRole('group', { name: '生产主线和条件分支' })
        const checkRoute = async () => {
          await assertStraightWires(route.locator('[data-scene-wire="main"]'), 'LR', productionScene.routes.length - 1)
          await expect(route.locator('[data-scene-wire="branch"]')).toHaveCount(productionScene.branches.length)
          const exits = await route.locator('[data-scene-wire="resume"]').evaluateAll((lines) =>
            lines.map(({ dataset }) => [dataset.from, dataset.to]).sort()
          )
          assert.deepEqual(exits, [
            ['change', 'prepare'], ['exception', 'hand'], ['replan', 'prepare'], ['rework', 'pack'], ['short', 'prepare'],
          ], '改量、在制变更、缺料、整批异常和按量返工各自回接，余料单独退仓')
          const captions = route.locator('[data-scene-label]')
          await expect(captions).toHaveText(productionScene.branches.map(({ branch }) => branch.next ? branch.outcome : '单独办理'))
          await expect(route.locator('.erp-scene__label-leader')).toHaveCount(productionScene.branches.length)
          await expect.poll(() => route.evaluate((root) => {
            const canvas = root.querySelector('.erp-scene__wires').getBoundingClientRect()
            const cards = [...root.querySelectorAll('[data-stage]')].map((card) => [card.dataset.stage, card.getBoundingClientRect()])
            const labels = [...root.querySelectorAll('[data-scene-label]')].map((label) => [label, label.getBoundingClientRect()])
            const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
            return labels.flatMap(([label, box], index) => {
              const name = label.dataset.sceneLabel
              if (getComputedStyle(label).visibility !== 'visible' || !box.width ||
                box.left < canvas.left || box.right > canvas.right || box.top < canvas.top || box.bottom > canvas.bottom) return [name]
              return [
                ...cards.filter(([, other]) => overlaps(box, other)).map(([stage]) => `${name}/${stage}`),
                ...labels.slice(index + 1).filter(([, other]) => overlaps(box, other))
                  .map(([other]) => `${name}/${other.dataset.sceneLabel}`),
              ]
            })
          }), { message: '全部分支标签完整可见，并避开其他标签和环节卡片' }).toEqual([])
          await expect.poll(() => route.evaluate((root) => {
            const cards = [...root.querySelectorAll('[data-stage]')]
            const boxes = new Map(cards.map((node) => [node.dataset.stage, node.getBoundingClientRect()]))
            const main = cards.filter((node) => node.dataset.side === 'main').map((node) => boxes.get(node.dataset.stage))
            if (main.length !== 6 || main.some((box, i) => box.y !== main[0].y || (i && box.left <= main[i - 1].right))) return false
            const inside = (point, box) => point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom
            const touches = (point, box) => point.x >= box.left - 1 && point.x <= box.right + 1 &&
              point.y >= box.top - 1 && point.y <= box.bottom + 1 &&
              [box.left - point.x, box.right - point.x, box.top - point.y, box.bottom - point.y].some((d) => Math.abs(d) < 1)
            return [...root.querySelectorAll('[data-scene-wire]')].every((path) => {
              const { from, to } = path.dataset
              const length = path.getTotalLength()
              const point = (offset) => path.getPointAtLength(offset).matrixTransform(path.getScreenCTM())
              if (!path.hasAttribute('marker-end') || !touches(point(0), boxes.get(from)) || !touches(point(length), boxes.get(to))) return false
              for (let i = 2; i < length - 1; i += 5) {
                const p = point(i)
                if ([...boxes.values()].some((box) => inside(p, box))) return false
              }
              return true
            })
          }), { message: '主线同排，分支和回接箭头落在相应节点边缘且不穿过其他节点' }).toBe(true)
        }
        const captureRoute = async (width) => {
          if (!process.env.STYLE_L1_OUTPUT_DIR) return
          await route.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/scene-route-${width}.png`, animations: 'disabled' })
        }
        await checkRoute()
        const legend = area.getByRole('complementary', { name: '画布图例' })
        const line = (kind) => legend.locator(`[data-line-kind="${kind}"]`)
        for (const [kind, label] of Object.entries({
          main: '主流程连接 5', condition: '条件分支 5', exception: '异常分支 1', return: '恢复与回接 4', handoff: '业务移交 1',
        })) await expect(line(kind)).toContainText(label)
        await line('condition').click()
        await line('return').click()
        const lit = route.locator('[data-scene-wire][data-connection-focus="lit"]')
        await expect(lit).toHaveCount(9)
        const drawing = area.locator('.erp-scene__drawing')
        await verifyLegendDivider(page, drawing)
        await expect(lit).toHaveCount(9)
        await expect(line('return')).toHaveAttribute('aria-pressed', 'true')
        const snapshot = async (name) => {
          if (process.env.STYLE_L1_OUTPUT_DIR) {
            await drawing.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/${name}.png`, animations: 'disabled' })
          }
        }
        await page.mouse.move(0, 0)
        await snapshot('production-legend')
        const before = await route.locator('[data-stage="prepare"]').boundingBox()
        await legend.getByRole('button', { name: '全部图例' }).click()
        await legend.getByRole('button', { name: '无向关联', exact: true }).click()
        await expect(legend).toContainText('无向关联 · 示例')
        await snapshot('production-legend-expanded')
        await expect(lit).toHaveCount(9)
        assert.deepEqual(await route.locator('[data-stage="prepare"]').boundingBox(), before)
        await legend.getByRole('button', { name: '收起其他图例' }).click()
        await route.locator('[data-scene-wire][data-from="rework"]').press('Enter')
        await expect(lit).toHaveCount(1)
        await expect(line('handoff')).toHaveAttribute('data-related', 'true')
        await expect(line('handoff')).toHaveAttribute('aria-pressed', 'false')
        await snapshot('production-single')
        const [legendExport] = await Promise.all([
          page.waitForEvent('download'),
          drawing.getByRole('button', { name: '导出 SVG', exact: true }).click(),
        ])
        const exportText = await fs.readFile(await legendExport.path(), 'utf8')
        assert(!exportText.includes('data-connection-focus'))
        assert.equal(exportText.match(/data-scene-wire=/gu)?.length, 16)
        await expect(lit).toHaveCount(1)
        await legend.getByRole('button', { name: '恢复图例选择' }).click()
        await expect(lit).toHaveCount(9)
        await legend.getByRole('button', { name: '清除', exact: true }).click()
        await expect(lit).toHaveCount(0)
        await captureRoute(1536)
        await expect(area.getByRole('group', { name: '收仓与检验的分支' }).getByRole('button')).toHaveCount(2)
        await click('读图说明')
        const help = page.getByRole('dialog', { name: '如何读懂业务地图' })
        await expect(help).toContainText('复用或新增')
        await page.keyboard.press('Escape')
        await expect(help).toBeHidden()
        await expect(area.locator('[data-design-node]')).toHaveCount(0)
        await page.route('**/__dev/api/qa/testing/flow-proposals/production-cycle', (request) =>
          request.fulfill({ json: { runs: [] } }))
        await route.locator('[data-stage="prepare"]').click()
        const prepareURL = page.url()
        const caseTitle = '100 只熊 · 整单案例'
        await click(caseTitle)
        const example = page.getByRole('dialog', { name: caseTitle })
        await expect(example).toContainText('本机近期没有可核对的整单试跑记录')
        const material = example.getByRole('row').filter({ hasText: '交仓库核对' })
        await expect(material).toContainText('缺 30 条')
        const verification = material.getByRole('button', { name: '规则与验证' })
        await verification.click()
        const rules = page.getByRole('dialog', { name: '规则与验证', exact: true })
        await expect(rules).toContainText('按需核对可领量和缺口')
        await page.keyboard.press('Escape')
        await expect(rules).toBeHidden()
        await expect(verification).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(example).toBeHidden()
        await expect(page).toHaveURL(prepareURL)
        await expect(detail).toContainText('按需核对物料齐套')
        await area.getByRole('button', { name: /返工与复检.*验收后按量返工/u }).click()
        await expect(detail).toContainText('原手工批已验收')
        await display.getByText('岗位泳道').click()
        const lanes = area.getByRole('region', { name: '岗位与环节对照' })
        await expect(lanes.getByRole('button', { name: '发起按量返工', pressed: true })).toBeVisible()
        await click('下一组动作')
        await expect(lanes.getByRole('button', { name: '补制完工', pressed: true })).toBeVisible()
        await click('全链岗位分工')
        const matrix = page.getByRole('dialog', { name: '全链岗位分工' })
        await expect(matrix.getByRole('table')).toContainText('生产经理')
        await expect(matrix.getByRole('table').locator('[aria-pressed="true"]')).toContainText('补制完工')
        await matrix.getByRole('button', { name: '发起按量返工' }).click()
        await expect(matrix).toBeHidden()
        await expect(lanes.getByRole('button', { name: '发起按量返工', pressed: true })).toBeVisible()
        await click('逐步试走')
        await click('下一步')
        await expect(detail).toContainText('库存不变')
        await click('下一步')
        await expect(detail).toContainText('扣回原批')
        await expect(detail.getByRole('group', { name: '关联条件与去向' })).toContainText('异常 · 前置依赖')
        await display.getByText('步骤明细').click()
        await expect(area.locator('tr[data-active="true"]')).toContainText('确认返工并建立补制批')
        await page.reload()
        await area.waitFor({ state: 'visible' })
        await expect(area.locator('tr[data-active="true"]')).toContainText('确认返工并建立补制批')
        await area.locator('tr[data-active="true"]').getByRole('button', { name: '规则与验证', exact: true }).click()
        const drawer = page.getByRole('dialog', { name: '规则与验证', exact: true })
        await expect(drawer).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(drawer).toBeHidden()
        await expect(detail).toContainText('扣回原批')
        await display.getByText('场景路线').click()
        const sample = area.getByRole('group', { name: '返工库存示例' })
        await sample.getByRole('button', { name: '补制入库 100 只' }).click()
        await expect(detail).toContainText('过账成品入库')
        await sample.getByRole('button', { name: '登记返工 100 只' }).click()
        await expect(detail).toContainText('草稿不扣库存')
        await sample.getByRole('button', { name: '确认扣回 97 只' }).click()
        await expect(detail).toContainText('扣回原批')
        await page.goBack()
        await expect(detail).toContainText('草稿不扣库存')
        await route.locator('[data-stage="receive"]').click()
        await expect(sample).toHaveCount(0)
        await expect(detail.getByRole('heading', { name: '收仓与检验' })).toBeVisible()
        const tools = area.getByRole('group', { name: '生产流程视图操作' })
        await page.setViewportSize({ width: 720, height: 768 })
        await checkRoute()
        await expect(tools.locator('[data-diagram-zoom-action="fit-all"]')).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(() => route.evaluate((canvas) => canvas.scrollWidth <= canvas.clientWidth + 1)).toBe(true)
        await tools.locator('[data-diagram-zoom-action="reset"]').click()
        assert(await route.evaluate((canvas) => canvas.scrollWidth > canvas.clientWidth), '窄栏按原尺寸阅读时在图内横向滚动')
        await tools.locator('[data-diagram-layout-action]').click()
        await expect(route.locator('.erp-scene__route')).toHaveAttribute('data-vertical', 'true')
        await assertStraightWires(route.locator('[data-scene-wire="main"]'), 'TB', productionScene.routes.length - 1)
        await expect(route.locator('.erp-scene__wires text:visible')).toHaveCount(productionScene.branches.length)
        await tools.locator('[data-diagram-layout-action]').click()
        await checkRoute()
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 1024, height: 768 })
        await checkRoute()
        await captureRoute(1024)
        await route.locator('[data-stage="short"]').click()
        await expect(check).toHaveAttribute('href', '/__dev/status-flows?view=tracking&chain=purchase_to_inventory')
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('data-destination', 'true')
        await click('查看核对齐套')
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('aria-pressed', 'true')
        await route.locator('[data-stage="return"]').click()
        await expect(route.locator('[data-destination]')).toHaveCount(0)
        await expect(detail).toContainText('与成品收仓分别办理')
        await assertNoHorizontalOverflow(page)
        await route.locator('[data-stage="replan"]').click()
        await display.getByText('岗位泳道').click()
        const review = lanes.getByRole('group', { name: '在制变更岗位泳道' })
        await expect(review.locator('.erp-lanes__lane > strong')).toHaveText(['PMC', '生产经理', '仓库'])
        await expect(review.locator('svg text')).toHaveText(['提交审批', '申请人撤回', '驳回', '批准'])
        await review.getByRole('button', { name: '未批准时保留原计划' }).click()
        const declined = detail.getByRole('button', { name: '未批准时保留原计划', pressed: true })
        for (const width of [1024, 1280, 1920]) {
          await page.setViewportSize({ width, height: width === 1920 ? 876 : 720 })
          await page.reload()
          await expect(declined).toBeInViewport({ ratio: 1 })
          await expect(detail.getByText('变更结束 · 原计划有效', { exact: true })).toBeInViewport()
          await expect(detail.getByRole('button', { name: '查看核对齐套' })).toHaveCount(0)
          await assertFitCenter(page, `在制变更岗位泳道/${width}`, true)
          await assertNoHorizontalOverflow(page, '在制变更岗位泳道')
        }
        await click('上一步')
        await expect(review.getByRole('button', { name: '生产经理审批变更', pressed: true })).toBeVisible()
        await click('逐步试走')
        await click('驳回')
        await expect(declined).toBeVisible()
        await review.getByRole('button', { name: '提交在制变更' }).click()
        await click('申请人撤回')
        await expect(declined).toBeVisible()
        await click('上一步')
        await area.locator('.erp-scene__footer').getByRole('button', { name: '批准后复查齐套' }).click()
        await click('退出试走')
        await expect(detail.getByRole('button', { name: '查看核对齐套' })).toBeVisible()
        await expect(detail).toContainText('物料齐套结果')
        await page.goto(new URL('/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt', page.url()).href)
        const fromNode = page.getByRole('link', { name: '从此节点按单核对', exact: true })
        await expect(fromNode).toHaveAttribute('href', '/__dev/status-flows?view=tracking&chain=purchase_to_inventory&node=purchase_receipt')
        await fromNode.click()
        await expect(page.locator('.erp-dev-flow-context-path')).toContainText('采购')
        await expect(page.getByPlaceholder('搜单号或任务')).toHaveValue('')
        assert(!new URL(page.url()).searchParams.has('task_id'))
        await page.goBack()
        await expect(fromNode).toBeFocused()
        await assertNoHorizontalOverflow(page, '从核对结果返回采购节点')
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      name: 'dev-flow-explorer-composition',
      path: '/__dev/flow-explorer?library=all',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const path = page.getByRole('region', { name: '组合核对' })
        const choose = async (name, text) => {
          const field = path.getByRole('combobox', { name, exact: true })
          await field.press('ArrowDown')
          await field.fill(text)
          await page.locator('.ant-select-item-option:visible').filter({ hasText: text }).first().click()
        }
        await expect(page.locator('[data-node-directory-card]')).toHaveCount(12)
        await choose('当前动作', '仓库确认本次合格行入库')
        await expect(path.locator('[data-kind="compatible"]')).toHaveCount(2)
        await path.getByRole('button', { name: /核对连线 状态相符 合格行待入库/u }).click()
        await expect(path).toContainText('仅过账已检验通过')
        await choose('下游动作', '发布生产订单')
        await expect(path.locator('[data-kind="unknown"]')).toHaveCount(1)
        await expect(path).toContainText('不能从链路顺序推断')
        await choose('下游动作', '仓库确认本次合格行入库')
        await expect(path.locator('[data-kind="blocked"]')).toHaveCount(1)
        await path.getByText('还原示例').click()
        await page.locator('[data-node-directory-card="step:purchase_accepted:posts_fact:purchase_lot"] > button').click()
        const dialog = page.getByRole('dialog', { name: '仓库确认本次合格行入库' })
        await expect(dialog).toContainText('场景与履约引用 · 3 处')
        const check = dialog.getByRole('link', { name: '从此节点按单核对', exact: true })
        await expect(check).toHaveAttribute('href', '/__dev/status-flows?view=tracking&chain=purchase_to_inventory')
        await check.click()
        await page.getByPlaceholder('搜单号或任务').waitFor({ state: 'visible' })
        await expect(page.getByPlaceholder('搜单号或任务')).toHaveValue('')
        await expect(page.locator('.erp-dev-flow-context-path')).toContainText('采购下单到入库应付 / 仓库确认本次合格行入库')
        await page.goBack()
        await expect(check).toBeFocused()
        await dialog.getByRole('button', { name: /生成采购应付草稿/u }).first().click()
        await expect(dialog.locator('[role="status"]').first()).toContainText('状态相符')
        await dialog.getByRole('link', { name: /^来料检验与材料入库/u }).click()
        await expect(page.locator('[data-selected-substep]')).toHaveAttribute('data-selected-substep', 'inbound')
        await expect(page.getByRole('link', { name: '查看标准节点与连线' })).toBeVisible()
        await page.goBack()
        await expect(dialog).toBeVisible()
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        const pager = page.locator('.erp-dev-flow-node-catalog .app-pagination')
        const changeSize = async (size) => {
          await expect(pager.getByRole('combobox', { name: '每页节点数' })).toBeVisible()
          await pager.locator('.ant-select-selector').click()
          await page.locator('.ant-select-dropdown:visible').getByText(`${size} 条/页`, { exact: true }).click()
        }
        await expect(pager).toHaveCount(1)
        await pager.locator('.ant-pagination-item-3').click()
        await expect(pager).toContainText('第 25-36 条 / 共')
        const firstId = await page.locator('[data-node-directory-card]').first().getAttribute('data-node-directory-card')
        await changeSize(24)
        await expect(pager).toContainText('第 1-24 条 / 共')
        await expect(page.locator('[data-node-directory-card]')).toHaveCount(24)
        await pager.getByRole('button', { name: '下一页' }).click()
        await page.getByText('对照清单', { exact: true }).click()
        await expect(page).toHaveURL(({ searchParams }) => searchParams.get('pageSize') === '24' && searchParams.get('page') === '2')
        await page.reload()
        await expect(pager).toContainText('第 25-48 条 / 共')
        await expect(page.locator('tr[data-node-directory-row]')).toHaveCount(24)
        await expect(page.locator('tr[data-node-directory-row]').first()).toHaveAttribute('data-node-directory-row', firstId)
        await changeSize(12)
        await expect(page).toHaveURL(({ searchParams }) => !searchParams.has('pageSize') && !searchParams.has('page'))
        await expect(page.locator('tr[data-node-directory-row]')).toHaveCount(12)
        await page.getByText('节点卡片', { exact: true }).click()
        await expect(pager).toContainText('第 1-12 条 / 共')
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, '组合核对')
        const search = page.getByRole('textbox', { name: '搜索标准节点', exact: true })
        await search.fill('生成厂商采购单')
        await search.press('Enter')
        const openOrder = page.getByRole('button', { name: /^查看 生成厂商采购单/u })
        await openOrder.click()
        const order = page.getByRole('dialog', { name: '生成厂商采购单', exact: true })
        const route = order.getByRole('tab', { name: '办理路径' })
        await expect(route).toHaveAttribute('aria-selected', 'true')
        const graph = order.getByRole('group', { name: '输入、办理与结果' })
        await expect(graph.getByRole('button', { name: /^查看上游/u })).toHaveCount(2)
        await expect(graph.getByRole('button', { name: /^核对下游/u })).toHaveCount(1)
        await expect(order.getByText('系统处理', { exact: true })).toHaveCount(1)
        await expect(order.getByText(/用料财务审核通过/u)).toHaveCount(1)
        await expect(order.getByText('按厂商生成的已批准采购单', { exact: true })).toHaveCount(1)
        await waitForFiniteAnimations(page, { selector: '.ant-drawer' })
        await expect(order.getByRole('region', { name: '场景与履约引用' })).toBeInViewport({ ratio: 1 })
        assert(await graph.evaluate((root) => {
          const core = root.querySelector('[aria-current]').getBoundingClientRect()
          const paths = [...root.querySelectorAll('.erp-node-map__branch > svg > path')]
          return paths.length === 3 && paths.every((path) => {
            const peer = path.closest('.erp-node-map__branch').querySelector('button').getBoundingClientRect()
            const [start, end] = peer.x < core.x ? [peer, core] : [core, peer]
            const point = (length) => path.getPointAtLength(length).matrixTransform(path.getScreenCTM())
            const a = point(0)
            const b = point(path.getTotalLength())
            return a.x < b.x && Math.abs(a.x - start.right) < 1 && Math.abs(b.x - end.left) < 1 &&
              Math.abs(a.y - start.y - start.height / 2) < 1 && Math.abs(b.y - end.y - end.height / 2) < 1
          })
        }), '上下游连线应贴合节点边缘并垂直居中')
        await graph.getByRole('button', { name: /^核对下游/u }).press('Enter')
        await expect(order.getByRole('status')).toContainText('缺少可直接接续')
        await route.press('ArrowRight')
        await expect(order.getByRole('tab', { name: '接入规则', selected: true })).toBeVisible()
        await expect(order.getByRole('button', { name: '复制编排依据' })).toHaveCount(0)
        // The rule drawer must be navigable even in a checkout with no local QA receipts.
        await page.route('**/__dev/api/qa/coverage', (route) =>
          route.fulfill({ json: { status: 'missing', report: null } }))
        await page.route('**/__dev/api/qa/quality-gates/integration-evidence', (route) =>
          route.fulfill({ json: { kind: 'plush.integration-evidence', current: false, scenarios: [], run: null, ruleTests: [] } }))
        const rules = order.getByRole('link', { name: '规则与验证', exact: true })
        await rules.click()
        const verification = page.getByRole('dialog', { name: '规则与验证', exact: true })
        await expect(verification).toBeVisible()
        await page.goBack()
        await expect(rules).toBeFocused()
        await expect(order.getByRole('tab', { name: '接入规则', selected: true })).toBeVisible()
        await route.click()
        await graph.getByRole('button', { name: /查看上游 财务批准采购/u }).click()
        const previous = page.getByRole('dialog', { name: '财务批准采购', exact: true })
        await expect(previous.getByRole('status')).toHaveCount(0)
        await previous.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(openOrder).toBeFocused()
        await assertNoHorizontalOverflow(page, '标准节点详情与返回')
        for (const [id, title] of [
          ['step:purchase_order:creates_fact_draft:purchase_receipt', '登记用料采购到货实点'],
          ['step:purchase_receipt:creates_fact_draft:purchase_quality', '自动建立逐行待检 IQC'],
        ]) {
          const url = new URL('/__dev/flow-explorer', page.url())
          url.search = new URLSearchParams({ library: 'all', node: id, page: 1 })
          await page.goto(url.href)
          const drawer = page.getByRole('dialog', { name: title, exact: true })
          await drawer.getByRole('tab', { name: '接入规则', exact: true }).click()
          const ruleFlow = drawer.getByRole('region', { name: '接入规则图' })
          await expect(ruleFlow.getByRole('region', { name: '办理结果' })).toBeVisible()
          await expect(ruleFlow.getByRole('region', { name: '拦截与恢复' })).toBeVisible()
          await expect(drawer.locator('code')).toHaveCount(0)
          await expect(drawer.getByText('节点编号、规则与实现')).toHaveCount(0)
          await drawer.getByRole('tab', { name: '状态', exact: true }).click()
          const receiptDraft = id.startsWith('step:purchase_order:')
          const from = receiptDraft ? 'DRAFT' : 'SUBMITTED'
          const to = receiptDraft ? 'POSTED' : 'PASSED'
          const path = drawer.locator(`[data-graph-edge][data-from="${from}"][data-to="${to}"][role="button"]`)
          await path.press('Enter')
          await expect(drawer.locator('.erp-chain-design__state-transition')).toBeVisible()
          await drawer.locator(`[data-graph-node="${to}"]`).press('Enter')
          await expect(drawer.locator('.erp-chain-design__state-transition')).toHaveCount(0)
          await expect(drawer.locator(`[data-graph-node="${from}"]`)).toHaveCount(0)
          await drawer.getByRole('tab', { name: '任务与单据', exact: true }).click()
          const related = drawer.getByRole('region', { name: '任务与单据关系图' })
          await expect(related.locator('[aria-current="true"]')).toContainText(title)
          await drawer.getByRole('tab', { name: '审批', exact: true }).click()
          const paths = drawer.getByRole('tablist', { name: '审批结果路径' })
          const diagram = drawer.locator('[data-business-flow]')
          for (const [branch, approved, rejected] of [['全部分支', 1, 1], ['驳回', 0, 1], ['通过', 1, 0]]) {
            const target = paths.getByRole('tab', { name: branch, exact: true })
            if (branch !== '全部分支') await target.click()
            await expect(target).toHaveAttribute('aria-selected', 'true')
            await expect(diagram.locator('[data-graph-node="approve_purchase_order"]')).toHaveCount(approved)
            await expect(diagram.locator('[data-graph-node="reject_purchase_order"]')).toHaveCount(rejected)
            await expect(diagram).toHaveAttribute('data-graph-status', 'rendered')
          }
          if (receiptDraft) {
            const locate = drawer.getByRole('link', { name: /在图中定位.*节点详情/u })
            await locate.click()
            const side = page.locator('.erp-chain-design__card')
            await side.getByRole('tab', { name: '接入规则' }).click()
            await expect(side.getByRole('region', { name: '接入规则图' })).toBeVisible()
            await side.getByRole('tab', { name: '审批', exact: true }).click()
            await expect(side.getByRole('tab', { name: '全部分支', selected: true })).toBeVisible()
            await side.getByRole('tab', { name: '驳回', exact: true }).click()
            await expect(side.locator('[data-graph-node="purchase_order_rejected_end"]')).toBeVisible()
            await expect(side.locator('[data-graph-node="approve_purchase_order"]')).toHaveCount(0)
            await page.goBack()
            await expect(drawer.getByRole('tab', { name: '审批', exact: true, selected: true })).toBeVisible()
            await expect(locate).toBeFocused()
          }
          await drawer.getByRole('tab', { name: '办理路径' }).click()
          await drawer.getByRole('button', { name: '关闭', exact: true }).click()
          await expect(drawer).toBeHidden()
        }
        await page.goto(new URL('/__dev/flow-explorer?library=all&node=node%3Apurchase_receipt', page.url()).href)
        const receipt = page.getByRole('dialog', { name: '采购到货实点记录', exact: true })
        await receipt.getByRole('tab', { name: '接入规则' }).click()
        await receipt.getByRole('button', { name: /3 条规则/u }).click()
        const basis = receipt.getByRole('region', { name: '办理依据' })
        await expect(basis).toContainText('分批收货与到货回滚')
        await receipt.getByRole('combobox', { name: '选择关联动作' }).press('ArrowDown')
        await page.locator('.ant-select-item-option:visible').filter({ hasText: '自动建立逐行待检 IQC' }).click()
        await expect(receipt.getByRole('button', { name: /1 条规则 · 4 项用例/u })).toBeVisible()
        await expect(basis).toContainText('逐行检验与待入库交接')
        await expect(basis).not.toContainText('分批收货与到货回滚')
        await receipt.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(receipt).toBeHidden()
        const approvalURL = new URL('/__dev/flow-explorer', page.url())
        approvalURL.search = new URLSearchParams({
          library: 'all',
          node: 'process:purchase_to_inventory:material_supply/purchase_order_approval:purchase_order_approval',
        })
        await page.goto(approvalURL.href)
        const approval = page.getByRole('dialog', { name: '采购订单审批', exact: true })
        await approval.getByRole('tab', { name: '任务与单据' }).click()
        const taskMap = approval.getByRole('region', { name: '任务与单据关系图' })
        await expect(taskMap.locator('[aria-current="true"]')).toContainText('当前任务 · 老板')
        await expect(taskMap.getByRole('button')).toHaveCount(7)
        await expect(taskMap.getByRole('button', { name: /独立人工单提交审批/u })).toBeVisible()
        await expect(taskMap.locator('[data-tone="branch"] button')).toContainText('批准采购订单')
        await expect(taskMap.locator('[data-tone="exception"] button')).toContainText('驳回采购订单')
        const rejectBranch = taskMap.locator('.erp-node-relations__branch').filter({ hasText: '驳回采购订单' })
        await expect(rejectBranch).toContainText('采购订单审批驳回结束')
        await expect(rejectBranch).not.toContainText('到货')
        await expect(approval).not.toContainText('没有登记独立协同任务')
        await waitForFiniteAnimations(page, { selector: '.ant-drawer' })
        await expect(taskMap).toBeInViewport({ ratio: 1 })
        assert(await taskMap.evaluate((map) => {
          const box = (name) => map.querySelector(`[data-related-node$=":${name}"]`).getBoundingClientRect()
          const source = box('purchase_order')
          const submit = box('submit_purchase_order')
          const current = box('purchase_order_approval')
          const pass = box('approve_purchase_order')
          const reject = box('reject_purchase_order')
          const count = box('purchase_receipt')
          const record = map.querySelector('[data-related-node="node:purchase_receipt"]').getBoundingClientRect()
          return source.bottom < submit.top && submit.bottom < current.top &&
            current.bottom < pass.top && pass.right < reject.left && Math.abs(pass.top - reject.top) < 1 &&
            pass.bottom < count.top && count.bottom < record.top && record.right < reject.left &&
            map.querySelectorAll('.erp-node-relations__wire path').length === 7 && map.scrollWidth <= map.clientWidth
        }), '来源单据和提交动作在审批上方，批准和驳回并列')
        await taskMap.getByRole('button', { name: '驳回采购订单' }).press('Enter')
        const rejected = page.getByRole('dialog', { name: '驳回采购订单', exact: true })
        await expect(rejected.getByRole('tab', { name: '办理路径', selected: true })).toBeVisible()
        await page.goBack()
        await expect(approval.getByRole('tab', { name: '任务与单据', selected: true })).toBeVisible()
        await expect(taskMap.getByRole('button', { name: '驳回采购订单' })).toBeFocused()
        await approval.getByRole('button', { name: '关闭', exact: true }).click()
        await page.getByLabel('业务地图视图', { exact: true }).getByText('链路图').click()
        const filters = page.getByLabel('业务地图关系', { exact: true })
        for (const [label, count] of [['供给', 2], ['异常与回接', 5], ['过账后纠正', 2], ['横切影响', 3], ['主线与结算', 6], ['全部跨链关系', 18]]) {
          await filters.getByText(label, { exact: false }).click()
          await expect(page.locator('[data-design-edge]')).toHaveCount(count)
          await expect(page.locator('[data-overview-card]')).toHaveCount(11)
        }
        const edge = page.locator('[data-design-edge]').first()
        await edge.focus()
        await expect(page.locator('[data-overview-card]:not([data-dimmed])')).toHaveCount(2)
        await expect(page.locator('[data-design-edge]:not([data-muted])')).toHaveCount(1)
        await filters.getByText('主业务流', { exact: true }).click()
        await expect(page.locator('[data-overview-card][data-dimmed]')).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '关系分类')
        assert.deepEqual(writes.get(page), [])
      },
    },
    createFlowExplorerExportScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerReadingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerOverviewLanesScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerProductionRoutingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerDenseFitScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createSingleChainLayerFocusScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    {
      name: 'dev-flow-explorer-required-handoffs',
      path: '/__dev/flow-explorer?chain=all',
      viewport: { width: 1280, height: 900 },
      beforeNavigate: async (page) => {
        startNoWriteAudit(page, writes)
        await page.route('**/__dev/api/qa/coverage', (route) =>
          route.fulfill({ json: { status: 'missing', report: null } }))
        await page.route('**/__dev/api/qa/quality-gates/integration-evidence', (route) =>
          route.fulfill({ json: { kind: 'plush.integration-evidence', current: false, scenarios: [], run: null, ruleTests: [] } }))
        await page.route('**/__dev/api/qa/business-chain-audit', (route) =>
          route.fulfill({ json: { batches: [] } }))
      },
      verify: async (page) => {
        const steps = DEV_FLOW_STATE_CATALOG.businessChains.flatMap((chain) =>
          chain.steps.filter(({ ports }) => ports.outcomeKind === 'requires').map((step) => ({ chain, step }))
        )
        assert(steps.length > 0)
        const dialog = page.getByRole('dialog', { name: '规则与验证', exact: true })
        for (const { chain, step } of steps) {
          const url = new URL('/__dev/flow-explorer', page.url())
          url.search = new URLSearchParams({ chain: chain.key, step: step.key, panel: 'rules' })
          await page.goto(url.href)
          const rules = dialog.getByRole('tab', { name: '办理规则', exact: true })
          await expect(rules).toHaveAttribute('aria-selected', 'true')
          const map = dialog.getByRole('group', { name: '办理规则图' })
          const handoff = map.getByRole('region', { name: '交接对象' })
          const { label } = chain.nodes.find(({ key }) => key === step.toNodeKey)
          await expect(handoff.getByText(label, { exact: true })).toBeVisible()
          await expect(handoff).toHaveAttribute('data-reference', 'true')
          await expect(map.getByText('必需输入', { exact: true })).toBeVisible()
          await expect(map.getByText('业务产出', { exact: true })).toHaveCount(0)
          await expect(map.getByText(label, { exact: true })).toHaveCount(1)
          await expect(map.getByText(/还需核对/u)).toHaveCount(0)
          if (step.key === 'sales_acceptance:requires:effective_bom') {
            await dialog.getByRole('tab', { name: '上下游与来源', exact: true }).click()
            const downstream = dialog.getByRole('heading', { name: '下游动作', exact: true }).locator('..')
            await expect(downstream).toContainText('无直接衔接')
            await downstream.getByText('同对象相关动作（2）', { exact: true }).click()
            await expect(downstream.getByRole('link', { name: '自动汇总用料并完成两级审核', exact: true })).toBeVisible()
            await expect(downstream.getByRole('link', { name: 'PMC 建单并显式发布，冻结 BOM 与路线', exact: true })).toBeVisible()
          }
        }
        const step = 'effective_bom:creates_source:production_order'
        await page.goto(new URL(`/__dev/flow-explorer?chain=sales_to_production&step=${encodeURIComponent(step)}`, page.url()).href)
        const map = dialog.getByRole('group', { name: '办理规则图' })
        await expect(map.getByRole('region', { name: '必需输入' })).toContainText('生效')
        await expect(map.getByRole('region', { name: '办理岗位' }).getByText('PMC', { exact: true })).toBeVisible()
        const access = dialog.locator('details').filter({ has: page.getByText('来源读取与权限', { exact: true }) })
        const publishPermission = access.getByText('更新生产计划。来源只读：查看生产计划', { exact: true })
        await expect(publishPermission).toBeHidden()
        await access.getByText('来源读取与权限', { exact: true }).click()
        await expect(access.getByText('发布生产订单', { exact: true })).toBeVisible()
        await expect(publishPermission).toBeVisible()
        const production = map.getByRole('region', { name: '业务产出' })
        await expect(production).toContainText(/生产订单.*草稿.*已发布/u)
        await expect(production.getByLabel('变为')).toHaveCount(1)
        await expect(dialog.getByText('生产发布、来源与冻结路线', { exact: true })).toHaveCount(1)
        const review = dialog.getByText(/来源归属错误或准备失败须回滚/u)
        await expect(review).toBeHidden()
        await dialog.getByText('生产发布、来源与冻结路线', { exact: true }).click()
        await expect(review).toBeVisible()
        await dialog.getByRole('tab', { name: '上下游与来源', exact: true }).click()
        const relations = dialog.getByRole('group', { name: '上下游交接图' })
        await expect(relations.getByRole('link', { name: /已发布生产订单/u })).toBeVisible()
        await expect(dialog.locator('code')).toHaveCount(0)
        await expect(dialog.getByText(/server\/internal|docs\/architecture/u)).toHaveCount(0)
        await dialog.getByRole('tab', { name: '验证证据', exact: true }).click()
        await expect(dialog.locator('[data-chain-step-verification]')).toHaveAttribute('aria-busy', 'false')
        await expect(dialog.getByRole('columnheader')).toHaveCount(3)
        await expect(dialog.getByRole('cell').filter({ hasText: '未验证' })).toHaveCount(3)
        await expect(dialog.getByRole('group', { name: '按验证层结果筛选' })).toHaveCount(0)
        await expect(dialog.locator('code:visible')).toHaveCount(0)
        await dialog.getByText('生产发布、来源与冻结路线', { exact: true }).click()
        await expect(dialog.getByText('尚未登记验证说明', { exact: true })).toHaveCount(5)
        await expect(dialog.locator('code:visible')).toHaveCount(0)
        await dialog.getByText('用例标识', { exact: true }).first().click()
        await expect(dialog.locator('code:visible')).toHaveText('TestProductionOrderRepoAggregateLifecycleCASAndExactReplay')
        await assertNoHorizontalOverflow(page, '规则图与分层证据')
        assert.deepEqual(writes.get(page), [], '查阅交接对象只读取已登记数据')
      },
    },
    {
      name: 'dev-flow-explorer-navigation-desktop',
      path: '/__dev/flow-explorer?chain=all',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        startNoWriteAudit(page, writes)
        await page.addInitScript(
          ({ key, draft }) => {
            if (!localStorage.getItem(key)) {
              localStorage.setItem(key, JSON.stringify({ draft }))
            }
          },
          { key: workingKey, draft: recentDraft }
        )
      },
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        const readWorking = () =>
          page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), workingKey)
        const tabs = editor.getByRole('tablist', { name: '流程探索视图', exact: true })
        await expect(tabs).toHaveCount(0)
        await expect(editor.locator('a[href*="view=tracking"]')).toHaveCount(0)
        await expect(editor.locator('.erp-dev-page-header').getByLabel('业务地图视图', { exact: true })).toBeVisible()
        await expect(editor.getByRole('radio', { name: '链路图', exact: true })).toBeChecked()
        await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
        await expect(
          editor.locator('header.erp-dev-page-header').getByRole('heading', { name: '建模工作台', level: 1 })
        ).toBeVisible()
        await expect(
          page.getByRole('link', { name: '建模工作台', exact: true })
        ).toHaveAttribute('aria-current', 'page')
        const labels = await page
          .getByRole('group', { name: '业务梳理工作入口', exact: true })
          .getByRole('link')
          .allTextContents()
        assert.deepEqual(labels, ['需求变更', '建模工作台', '规则与事实', '岗位与任务'])
        await expect(editor.getByRole('combobox', { name: '选择收藏视图' })).toHaveCount(0)
        await assertCompactExplorerLayout(page, editor, assert, assertNoHorizontalOverflow)
        const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
        await search.fill('销售')
        await search.press('Enter')
        await expect(editor.getByRole('group', { name: '匹配链路' })).toContainText('销售受理到生产准备')
        await expect(editor.getByRole('button', { name: /^加入：/u })).toHaveCount(0)
        const readingSurface = editor.locator('.erp-chain-design__surface')
        await editor.getByRole('button', { name: '缩小画布', exact: true }).click()
        const readingCamera = await readingSurface.evaluate((element) => element.style.transform)
        const reading = await page.evaluate((key) => sessionStorage.getItem(key), readingKey)
        await search.fill('销售订单')
        const workingBefore = await readWorking()
        await expect(search).toHaveValue('销售订单')
        await expect(editor.getByRole('group', { name: '匹配链路' })).toContainText('销售受理到生产准备')
        assert.equal(await readingSurface.evaluate((element) => element.style.transform), readingCamera)
        await expect(editor.getByRole('button', { name: '撤销', exact: true })).toHaveCount(0)
        await expect(editor.getByRole('button', { name: /^从.+拖出连线$/u })).toHaveCount(0)
        await editor.getByRole('button', { name: '平移画布，使用方向键移动视图' }).press('Control+z')
        assert.deepEqual(await readWorking(), workingBefore)
        assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), readingKey), reading)
        const orderResult = editor.getByRole('complementary', { name: '业务节点查找结果' }).getByRole('button', { name: '查看：销售订单', exact: true })
        await orderResult.click()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await expect(orderResult).toBeFocused()
        await page.getByLabel('业务地图视图', { exact: true }).getByText('订单履约', { exact: true }).click()
        await expect(page.getByRole('tab', { name: '订单全流程', exact: true })).toHaveAttribute('aria-selected', 'true')
        await page.getByLabel('业务地图视图', { exact: true }).getByText('链路图', { exact: true }).click()
        await expect(
          editor.getByRole('status', { name: '视图保存状态' })
        ).toHaveCount(0)
        assert.deepEqual(await readWorking(), workingBefore)
        await page.reload()
        await expect(editor).toBeVisible()
        assert.deepEqual(await readWorking(), workingBefore)

        await page.goto(new URL(
          '/__dev/status-flows?view=chain&chain=all&flow_stage=incoming_quality&flow_role=purchase',
          page.url()
        ).href)
        const opener = page.getByRole('link', { name: '在流程探索中查看链路', exact: true })
        await expect(opener).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
        await opener.scrollIntoViewIfNeeded()
        const source = new URL(page.url())
        await opener.click()
        await editor.waitFor({ state: 'visible' })
        const purchaseScope = editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })
        await expect(purchaseScope).toBeVisible()
        await chooseLayout(editor, '业务泳道')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(editor.locator('.erp-chain-design__lane[data-domain="purchase"]')).toBeVisible()
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        const heading = editor.getByRole('heading', { name: '建模工作台', level: 1 })
        await expect(heading).toBeVisible()
        await expect(heading.getByRole('button')).toHaveCount(0)
        await page.goBack()
        await expect(page).toHaveURL(source.href)
        await expect(opener).toBeFocused()
        await opener.click()
        await expect(editor).toBeVisible()
        await expect.poll(() => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).map.scope, readingKey)).toBe('whole')
        assert.equal(await readWorking(), null)
        assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), workingKey), { draft: recentDraft })

        await page.goto(new URL('/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt', page.url()).href)
        const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
        const lanes = canvas.locator('.erp-chain-design__lane')
        const focusPositions = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).map.focusPositions, readingKey)
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        await expect(canvas).toHaveAttribute('data-map-scope', 'local')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(lanes).toHaveCount(3)

        await chooseLayout(editor, '阶段排布')
        await expect(lanes).toHaveCount(0)
        const stagePositions = await focusPositions()
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('阶段排布')
        assert.deepEqual(await focusPositions(), stagePositions)

        await page.evaluate((key) => {
          const draft = JSON.parse(sessionStorage.getItem(key))
          delete draft.presentation.layout
          sessionStorage.setItem(key, JSON.stringify(draft))
        }, readingKey)
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(lanes).toHaveCount(3)
        await expect.poll(focusPositions).not.toEqual(stagePositions)
        await assertNoHorizontalOverflow(page)
        assert.deepEqual(writes.get(page), [], '探索与保存只使用浏览器视图存储')
      },
    },
  ]
}

function createSingleChainLayerFocusScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-single-chain-layer-focus',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 960 },
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
      const nodes = canvas.locator('[data-design-node]')
      const edges = canvas.locator('[data-design-edge]')
      const direct = canvas.locator('[data-direct-relation]')
      const surface = canvas.locator('.erp-chain-design__surface')
      const transform = () => surface.evaluate((element) => element.style.transform)
      const scale = () => surface.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
      const showAll = page.getByRole('button', { name: '显示全部关系', exact: true })
      await expect(page.getByRole('button', { name: '返回原位置', exact: true })).toHaveCount(0)
      const legendTrigger = page.getByRole('button', { name: '图例与操作说明', exact: true })
      const legend = page.getByRole('dialog', { name: '画布图例', exact: true })
      const current = legend.locator('[data-current-legend]')
      const openLegend = () => legendTrigger.click()
      const closeLegend = async () => {
        await legend.press('Escape')
        await expect(legendTrigger).toBeFocused()
      }
      const legendKeys = () => current.evaluate((element) => Object.fromEntries(
        ['domain', 'outline', 'marker', 'edge', 'caption'].map((key) => [key,
          [...new Set([...element.querySelectorAll(`[data-legend-${key}]`)].map((item) => item.getAttribute(`data-legend-${key}`) || 'true'))].sort(),
        ]),
      ))
      const exportLegend = async (expected) => {
        await page.getByRole('button', { name: '导出当前范围', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: '导出 SVG', exact: true }).click(),
        ])
        const svg = await fs.readFile(await download.path(), 'utf8')
        for (const [key, values] of Object.entries(expected)) {
          const exported = [...svg.matchAll(new RegExp(`data-export-legend-${key}="([^"]+)"`, 'gu'))].map((match) => match[1]).sort()
          assert.deepEqual(exported, values, `当前图例和导出图例的 ${key} 一致`)
        }
        await dialog.press('Escape')
        return svg
      }

      for (const width of [1920, 1280]) {
        await page.setViewportSize({ width, height: 960 })
        await page.evaluate((key) => sessionStorage.removeItem(key), readingKey)
        if (width === 1920) {
          await canvas.getByRole('button', { name: '查看步骤：首款、结算与退款', exact: true }).click()
        } else {
          await page.goto(new URL('/__dev/flow-explorer?chain=finance_payment_and_reversal', page.url()).href)
        }
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline')
        await expect(layoutTrigger(page)).toContainText('阶段排布')
        await expect(nodes).toHaveCount(16)
        await expect(edges).toHaveCount(18)
        await expectCanvasFits(page)
        await expect(canvas).toHaveAttribute('data-direction', width === 1920 ? 'TB' : 'LR')
        if (width === 1920) await expect.poll(scale).toBeGreaterThan(0.8)
        const fitWidth = page.getByRole('button', { name: '适配画布宽度', exact: true })
        await fitWidth.click()
        await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(scale).toBeGreaterThan(0.75)
        await page.getByRole('button', { name: '适应画布全图', exact: true }).click()
        await expectCanvasFits(page)
        await openLegend()
        await expect(current.locator('[data-legend-edge]')).toHaveCount(1)
        await expect(current.locator('[data-legend-edge="known"]')).toBeVisible()
        await expect(current.locator('[data-legend-domain="finance"]')).toBeVisible()
        await expect(current.locator('[data-legend-domain]')).toHaveCount(1)
        const mainLegend = await legendKeys()
        const rules = legend.getByRole('region', { name: '连线规则', exact: true })
        await expect(rules.getByRole('img')).toHaveCount(9)
        await legend.getByText('查看完整图例', { exact: true }).click()
        const complete = legend.locator('[data-complete-legend]')
        await expect(complete.locator('[data-legend-domain]')).toHaveCount(8)
        await expect(complete.locator('[data-legend-edge="unknown"]')).toBeVisible()
        await expect(rules.locator('[data-connection-rule]')).toHaveCount(9)
        await expect(rules.getByRole('link', { name: '汇合连接', exact: true })).toHaveAttribute('href', /#node-connection-join$/u)
        assert.deepEqual(await legendKeys(), mainLegend, '展开完整图例不改变当前图例')
        await closeLegend()

        const payment = canvas.getByRole('button', { name: '查看节点：收付款单', exact: true })
        const paymentId = 'node:finance_payment'
        const readingScale = await scale()
        if (width === 1920) await payment.click()
        else await payment.press('Enter')
        await expect(payment).toHaveAttribute('aria-pressed', 'true')
        const nodeDetails = page.getByRole('dialog', { name: '收付款单', exact: true })
        await expect(nodeDetails).toBeVisible()
        await expect(nodeDetails).toContainText('画布直接连线 · 上游 2 条 · 下游 4 条')
        await expect(direct).toHaveCount(6)
        assert.deepEqual((await direct.evaluateAll((relations, id) => relations.map((edge) => ({
          direction: edge.dataset.edgeTo === id ? 'upstream' : 'downstream',
          label: edge.getAttribute('aria-label'),
        })), paymentId)).sort((a, b) => a.label.localeCompare(b.label)), [
          { direction: 'upstream', label: '查看连线：过账并核销收付款 → 收付款单' },
          { direction: 'upstream', label: '查看连线：撤销首款抵扣 → 收付款单' },
          { direction: 'downstream', label: '查看连线：收付款单 → 登记余额退款' },
          { direction: 'downstream', label: '查看连线：收付款单 → 结算款核销结果' },
          { direction: 'downstream', label: '查看连线：收付款单 → 抵扣订单首款' },
          { direction: 'downstream', label: '查看连线：收付款单 → 冲正收付款' },
        ].sort((a, b) => a.label.localeCompare(b.label)))
        await expect(canvas.locator('[data-reading-neighbor]')).toHaveCount(6)
        assert(await canvas.locator('[data-design-edge][data-muted]').count() > 0)
        assert.equal(await scale(), readingScale, '展开节点详情保留读图比例')

        const correctionControl = canvas.getByRole('button', { name: '查看连线：收付款单 → 冲正收付款', exact: true })
        await correctionControl.press('Enter')
        const edgeDetails = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(edgeDetails).toContainText('冲正收付款')
        await expect(direct).toHaveCount(6)
        await edgeDetails.press('Escape')
        await expect(nodeDetails).toBeVisible()

        await page.getByRole('button', { name: '放大画布', exact: true }).click()
        const pan = canvas.getByRole('button', { name: '平移画布，使用方向键移动视图', exact: true })
        await pan.press('ArrowRight')
        await pan.press('ArrowDown')
        const originalTransform = await transform()
        await showAll.press('Enter')
        await expect(nodes).toHaveCount(23)
        await expect(edges).toHaveCount(30)
        await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline exception correction')
        await expect(nodeDetails).toHaveCount(0)
        await expect.poll(transform).not.toBe(originalTransform)
        await openLegend()
        await expect(current.locator('[data-legend-edge="exception"]')).toBeVisible()
        await expect(current.locator('[data-legend-edge="correction"]')).toBeVisible()
        await expect(current.locator('[data-legend-edge="unknown"]')).toHaveCount(0)
        await expect(current.locator('[data-legend-marker="exception"]')).toBeVisible()
        const allLegend = await legendKeys()
        await closeLegend()
        if (width === 1920) await exportLegend(allLegend)
        const creditNote = canvas.getByRole('button', { name: '查看节点：红冲单', exact: true })
        await creditNote.press('Enter')
        const creditNoteDetails = page.getByRole('dialog', { name: '红冲单', exact: true })
        await expect(creditNoteDetails).toContainText('画布直接连线 · 上游 1 条 · 下游 3 条')
        for (const target of ['余额结清结果', '撤销账款红冲', '未结应收 / 应付']) {
          const relation = canvas.getByRole('button', { name: `查看连线：红冲单 → ${target}`, exact: true })
          await expect(relation).toHaveAttribute('data-direct-relation', 'true')
        }
        const branches = await direct.evaluateAll((relations) => relations.filter((edge) => edge.dataset.edgeFrom === 'node:finance_credit_note').map((edge) => {
          const p = edge.querySelector('.erp-chain-design__edge-hit').getPointAtLength(0)
          return `${p.x},${p.y}`
        }))
        assert.equal(new Set(branches).size, 3, '红冲单三个出口各自从独立接点出发')
        await creditNoteDetails.press('Escape')
        await page.goBack()
        await expect(payment).toHaveAttribute('aria-pressed', 'true')
        await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline')
        await expect(direct).toHaveCount(6)
        await expect.poll(transform).toBe(originalTransform)
        await nodeDetails.press('Escape')
        await expect(payment).toBeFocused()
        await expect(direct).toHaveCount(0)
        await expect(edges).toHaveCount(18)
        await openLegend()
        assert.deepEqual(await legendKeys(), mainLegend, '返回后的筛选和镜头对应原图例')
        await closeLegend()

        await showAll.click()
        await chooseChainScope(page, '采购拒收处置')
        await expect(nodes).toHaveCount(9)
        await expect(edges).toHaveCount(8)
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', 'exception')
        await expect(showAll).toBeDisabled()
        await expectCanvasFits(page)
        await expect.poll(scale).toBeGreaterThan(0.78)
        await assertNoHorizontalOverflow(page)
      }
      await chooseChainScope(page, '采购下单到入库应付')
      await chooseGranularity(page, '节点明细')
      const purchaseLink = (source, target) => canvas.getByRole('button', { name: `查看连线：${source} → ${target}`, exact: true })
      const reference = purchaseLink('来料检验记录', 'IQC 确认本行检验通过')
      const update = purchaseLink('IQC 确认本行检验通过', '合格行待入库')
      const handoff = purchaseLink('合格行待入库', '仓库确认本次合格行入库')
      const post = purchaseLink('仓库确认本次合格行入库', '已入库的合格批次')
      await expect(reference).toHaveAttribute('data-relation-cue', 'reference')
      await expect(update).toHaveAttribute('data-relation-cue', 'continuation')
      await expect(handoff).toHaveAttribute('data-relation-cue', 'handoff')
      await expect(post).toHaveAttribute('data-relation-cue', 'continuation')
      for (const [line, cue, detail] of [
        [reference, '引用', '前置条件'],
        [update, '接续 · 更新仓库待办', '库存由仓库另行确认'],
        [handoff, '接手 · 仓库确认入库', '必须由仓库确认才写库存'],
        [post, '接续 · 写入库存流水', '写入逐行 IN 流水'],
      ]) {
        await expect(line.locator('text[data-route]')).toHaveText(cue)
        await line.press('Enter')
        const dialog = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(dialog.getByRole('region', { name: '连线含义' })).toContainText(detail)
        await dialog.press('Escape')
      }
      await openLegend()
      for (const cue of ['reference', 'handoff', 'continuation']) {
        await expect(current.locator(`[data-legend-edge="${cue}"]`)).toBeVisible()
      }
      const purchaseLegend = await legendKeys()
      await closeLegend()
      const svg = await exportLegend(purchaseLegend)
      for (const cue of ['reference', 'handoff', 'continuation']) assert(svg.includes(`data-export-edge="${cue}"`), cue)
      await chooseGranularity(page, '业务步骤')
      await openLegend()
      const renderedKinds = await edges.evaluateAll((items) => [...new Set(items.map((item) => item.dataset.edgeTone))].sort())
      assert.deepEqual((await legendKeys()).edge, renderedKinds, '切换粒度后图例取自实际连线')
      await closeLegend()
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(page, '业务步骤')
      await chooseLayout(page, '业务泳道')
      const exceptions = page.getByRole('checkbox', { name: '异常与回接', exact: true })
      if (!(await exceptions.isVisible())) await page.locator('[data-picker="layers"]').click()
      await exceptions.check()
      await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline exception')
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline exception')
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      assert.deepEqual(writes.get(page), [], '关系层、详情和返回只读取流程目录')
    },
  }
}

function createFlowExplorerProductionRoutingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-production-routing',
    path: '/__dev/flow-explorer?chain=production_to_inventory',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      await chooseGranularity(editor, '业务步骤')
      await chooseLayout(editor, '业务泳道')
      const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const exception = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      const forward = canvas.getByRole('button', { name: '查看连线：调整数量或换料 → 复查物料齐套', exact: true })
      const approved = canvas.getByRole('button', { name: '查看连线：生产经理审批变更 → 复查物料齐套', exact: true })
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 调整数量或换料', exact: true })).toHaveCount(0)
      const close = editor.getByRole('button', { name: '关闭画布说明', exact: true })
      const detail = editor.getByRole('dialog', { name: '接入条件', exact: true })
      const readEdge = (edge) => edge.evaluate((group) => {
        const path = group.querySelector('.erp-chain-design__edge')
        const hit = group.querySelector('.erp-chain-design__edge-hit')
        const leader = group.querySelector('.erp-chain-design__outlet-leader')
        const label = group.querySelector('.erp-chain-design__edge-label')
        const text = label.querySelector('text')
        const rect = label.getBoundingClientRect()
        const viewport = group.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const transform = hit.getScreenCTM()
        const center = new DOMPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).matrixTransform(transform.inverse())
        const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        const surface = group.closest('.erp-chain-design__surface')
        const cards = [...surface.querySelectorAll('[data-design-node]')].map((node) => node.getBoundingClientRect())
        const otherLabels = [...surface.querySelectorAll('[data-readable-label]')].filter((other) => other !== label).map((other) => other.getBoundingClientRect())
        const leaderAnchor = new DOMPoint(leader.x1.baseVal.value, leader.y1.baseVal.value)
        const leaderTip = new DOMPoint(leader.x2.baseVal.value, leader.y2.baseVal.value)
        const samples = Array.from({ length: 12 }, (_, index) => {
          const t = index / 11
          return new DOMPoint(leaderAnchor.x + (leaderTip.x - leaderAnchor.x) * t, leaderAnchor.y + (leaderTip.y - leaderAnchor.y) * t).matrixTransform(transform)
        })
        return {
          d: path.getAttribute('d'),
          caption: text.textContent,
          mode: label.dataset.labelPlacement,
          onLine: hit.isPointInStroke(center),
          leaderOnLine: Math.hypot(leaderAnchor.x - leaderTip.x, leaderAnchor.y - leaderTip.y) > 0 && hit.isPointInStroke(leaderAnchor),
          leaderClear: cards.every((card) => samples.every(({ x, y }) => x <= card.left || x >= card.right || y <= card.top || y >= card.bottom)),
          pixels: transform.a * parseFloat(getComputedStyle(text).fontSize),
          scale: transform.a,
          height: rect.height,
          radius: label.querySelector('rect').rx.baseVal.value * transform.a,
          border: getComputedStyle(label.querySelector('rect')).stroke,
          visible: rect.width > 0 && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1 &&
            rect.top >= viewport.top - 1 && rect.bottom <= viewport.bottom + 1,
          clear: [...cards, ...otherLabels].every((other) => !intersects(rect, other)),
          color: getComputedStyle(text).fill,
          background: getComputedStyle(label.querySelector('rect')).fill,
        }
      })
      const verifyLabels = async ({ inline = true } = {}) => {
        const pair = await Promise.all([readEdge(forward), readEdge(approved)])
        assert.deepEqual(pair.map(({ caption }) => caption), ['按新计划重查', '按新计划重查'])
        for (const edge of pair) {
          assert(edge.visible && edge.clear && Math.abs(edge.pixels - 12 * edge.scale) < 0.1, JSON.stringify(edge))
          assert(Math.abs(edge.height - 28 * edge.scale) < 0.2 && Math.abs(edge.radius - 14 * edge.scale) < 0.2 && edge.border !== 'none', JSON.stringify(edge))
          if (inline || edge.mode === 'inline') assert(edge.mode === 'inline' && edge.onLine, JSON.stringify(edge))
          else assert(edge.mode === 'callout' && edge.leaderOnLine && edge.leaderClear, JSON.stringify(edge))
          assertReadableOnBackground(edge.color, edge.background, edge.caption)
        }
        return pair
      }
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await exception.check()
      await fit.click()
      await verifyLabels({ inline: false })
      for (const recheck of [forward, approved]) await expect(recheck).toHaveAttribute('data-edge-tone', 'resume')
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 调整数量或换料', exact: true })).toHaveCount(0)
      await chooseGranularity(editor, '节点明细')
      await editor.getByRole('button', { name: '显示全部关系', exact: true }).click()
      await fit.click()
      const complete = wholeChain(PRODUCTION_SCENE, allRelationLayers)
      await expect(canvas.locator('[data-design-node]')).toHaveCount(complete.nodes.length)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(complete.edges.length)
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 物料齐套结果', exact: true })).toHaveAttribute('data-design-edge', 'exception')
      const directScale = await canvas.locator('.erp-chain-design__surface').evaluate((element) =>
        new DOMMatrix(getComputedStyle(element).transform).a)
      assert(directScale > 0.30, `生产单链直达节点明细的适应比例 ${directScale}`)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-direct-nodes.png` })
      await chooseGranularity(editor, '业务步骤')
      await editor.getByRole('checkbox', { name: '过账后纠正', exact: true }).uncheck()
      await chooseLayout(editor, '阶段排布')
      const direction = editor.locator('[data-diagram-layout-action="toggle"]')
      if (await canvas.getAttribute('data-direction') === 'TB') await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      await fit.click()
      const stageGraph = wholeChain(PRODUCTION_SCENE, allRelationLayers.filter((layer) => layer !== 'correction'), 'mainline', 'flow')
      await expect(canvas.locator('[data-design-node]')).toHaveCount(stageGraph.nodes.length)
      const stage = await verifyLabels()
      await expect(canvas.locator('[data-chain-stage-caption]')).toHaveText(['物料齐套与计划调整', '生产执行与入库'])
      const auxiliary = await canvas.locator('[data-readable-label]').allTextContents()
      const captions = stageGraph.edges.map(businessChainEdgeLabel).filter(Boolean)
      assert.deepEqual(auxiliary.sort(), captions.sort())
      assert(await canvas.locator('[data-readable-label][data-label-placement="inline"]').count() >= 4)
      await expect(canvas.locator('[data-readable-label][data-label-placement="callout"]')).toHaveCount(
        captions.length - await canvas.locator('[data-readable-label][data-label-placement="inline"]').count()
      )
      assert.match(stage[0].d, /^M .+ H [^ ]+$/u)
      await assertStraightWires(forward.locator('.erp-chain-design__edge-hit'), 'LR', 1)
      assert.match(stage[1].d, /^M [\d.]+ [\d.]+ H [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ V [\d.]+$/u, '侧边审批从下方一次转弯接入复查')
      for (const pair of [
        '登记普通领料 → 确认领料出库', '登记余料退仓 → 确认余料入库',
        '发起按量返工 → 核对返工实物', '核对返工实物 → 确认返工并建立补制批',
      ]) {
        const line = canvas.getByRole('button', { name: `查看连线：${pair}`, exact: true }).locator('.erp-chain-design__edge')
        await expect(line).toHaveAttribute('d', /^M .+ [HV] [^ ]+$/u)
      }
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-desktop.png` })

      await forward.locator('text').click()
      await expect(detail).toContainText('调整成功后按需读取生产单当前版本的有效用料与可见库存')
      await close.click()
      await approved.focus()
      await approved.press('Enter')
      const productionChain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === PRODUCTION_SCENE)
      const adjustment = productionChain.edges.find(({ readingLabel }) => readingLabel === '按新计划重查')
      await expect(detail).toContainText(adjustment.condition)
      await close.click()

      await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      const vertical = await verifyLabels()
      assert.match(vertical[0].d, /^M .+ V [^ ]+$/u)
      await assertStraightWires(forward.locator('.erp-chain-design__edge-hit'), 'TB', 1)
      await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      assert.deepEqual((await verifyLabels()).map(({ d }) => d), stage.map(({ d }) => d))

      const exportImage = async (format) => {
        await editor.getByRole('button', { name: '导出当前范围', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: `导出 ${format}`, exact: true }).click(),
        ])
        await expect(dialog).toBeHidden()
        return fs.readFile(await download.path())
      }
      const svg = (await exportImage('SVG')).toString()
      for (const { caption, d } of stage) {
        assert(svg.includes(`d="${d}"`), '导出保留当前画布的同一路径')
        assert(svg.includes(`>${caption}</text>`), '导出保留对应方向的标签')
      }
      assert(svg.includes('>物料齐套与计划调整</text>') && svg.includes('>生产执行与入库</text>'))
      assert(svg.includes('>有余料</text>') && svg.includes('>检验合格</text>'))
      const png = await exportImage('PNG')
      const dimensions = svg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/u)
      assert(dimensions)
      assert.equal(png.readUInt32BE(16), Number(dimensions[1]) * 2)
      assert.equal(png.readUInt32BE(20), Number(dimensions[2]) * 2)
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/production-routing.svg`, svg)
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/production-routing.png`, png)
      }

      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('html')).toHaveAttribute('data-erp-theme', 'dark')
      await page.setViewportSize({ width: 480, height: 900 })
      await fit.click()
      await verifyLabels({ inline: false })
      await assertNoHorizontalOverflow(page)
      if (process.env.STYLE_L1_OUTPUT_DIR) await canvas.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-narrow-dark.png` })
      assert.deepEqual(writes.get(page), [], '浏览和适应全图只改变本地视图')
    },
  }
}

function createFlowExplorerDenseFitScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-dense-fit',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 874 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await startNoWriteAudit(page, writes)
      await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ json: { status: 'missing', report: null } })
          : route.continue())
    },
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const width = editor.getByRole('button', { name: '适配画布宽度', exact: true })
      const surface = canvas.locator('.erp-chain-design__surface')
      const sectionLinks = canvas.getByRole('button', { name: /^查看单链：/u })
      const measure = () => surface.evaluate((element) => {
        const scale = new DOMMatrix(getComputedStyle(element).transform).a
        const area = element.parentElement.getBoundingClientRect()
        const frames = [...element.querySelectorAll('[data-chain-section]')].map((frame) => frame.getBoundingClientRect())
        const cards = [...element.querySelectorAll('[data-design-node]')].map((card) => card.getBoundingClientRect())
        const routes = [...element.querySelectorAll('[data-design-edge]')].map((edge) => edge.getBoundingClientRect())
        const names = [...element.querySelectorAll('[data-chain-section-trigger] strong')].map((name) => {
          const title = name.parentElement.getBoundingClientRect()
          return {
            pixels: parseFloat(getComputedStyle(name).fontSize) * scale,
            full: name.scrollWidth <= name.clientWidth + 1,
            clear: cards.every((card) => title.right <= card.left || title.left >= card.right || title.bottom <= card.top || title.top >= card.bottom),
          }
        })
        const visible = (selector) => [...element.querySelectorAll(selector)]
          .filter((node) => getComputedStyle(node).visibility === 'visible' && getComputedStyle(node).display !== 'none').length
        return {
          scale,
          transform: element.style.transform,
          detail: element.dataset.edgeLabelDetail,
          nodes: element.querySelectorAll('[data-design-node]').length,
          routes: routes.length,
          labels: visible('[data-readable-label]'),
          leaders: visible('.erp-chain-design__outlet-leader'),
          frames: frames.length,
          names,
          inView: [...frames, ...cards, ...routes].every((box) => box.left >= area.left - 1 && box.right <= area.right + 1 && box.top >= area.top - 1 && box.bottom <= area.bottom + 1),
          widthUse: (Math.max(...frames.map((frame) => frame.right)) - Math.min(...frames.map((frame) => frame.left))) / area.width,
        }
      })
      await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      const financePaymentPrefix = 'process:finance_payment_and_reversal:finance_payment_approval/approval_post:'
      const paymentRoute = (from, to) => canvas.locator(`[data-edge-from="${financePaymentPrefix}${from}"][data-edge-to="${financePaymentPrefix}${to}"]`)
      const assertPaymentRoutes = async () => {
        const approved = paymentRoute('approve_finance_payment', 'finance_payment_execution')
        const executed = paymentRoute('finance_payment_execution', 'post_finance_payment')
        await expect(approved).toHaveCount(1)
        await expect(executed).toHaveCount(1)
        await expect(approved).toHaveAccessibleName('查看连线：批准收付款 → 收付款执行')
        await expect(executed).toHaveAccessibleName('查看连线：收付款执行 → 过账并核销收付款')
        await expect(paymentRoute('approve_finance_payment', 'post_finance_payment')).toHaveCount(0)
      }
      const defaultView = await measure()
      const mainline = wholeChain('all', ['mainline'])
      assert.equal(defaultView.nodes, mainline.nodes.length)
      assert.equal(defaultView.routes, mainline.edges.length)
      await assertPaymentRoutes()
      const handoffs = editor.getByRole('button', { name: '链路交接', exact: true })
      const direct = () => editor.getByRole('dialog', { name: '链路交接', exact: true }).getByRole('region', { name: '直接交接', exact: true })
      const closeDetails = editor.getByRole('button', { name: '关闭画布说明', exact: true })
      await handoffs.click()
      await expect(direct().getByRole('button')).toHaveCount(6)
      await expect(direct()).not.toContainText('合格材料供应生产')
      await expect.poll(async () => (await measure()).transform).toBe(defaultView.transform)
      await direct().getByRole('button').first().click()
      await expect(editor.getByRole('dialog', { name: '链路衔接', exact: true })).toBeVisible()
      await expect.poll(async () => (await measure()).transform).toBe(defaultView.transform)
      await closeDetails.click()
      await closeDetails.click()
      await expect.poll(async () => (await measure()).transform).toBe(defaultView.transform)
      const showAll = editor.getByRole('button', { name: '显示全部关系', exact: true })
      await showAll.click()
      await expect(showAll).toBeDisabled()
      const supply = editor.getByRole('checkbox', { name: '供给', exact: true })
      if (!await supply.isVisible()) await editor.locator('[data-picker="layers"]').click()
      await expect(supply).toBeChecked()
      const closeLayers = page.getByRole('button', { name: '关闭显示内容', exact: true })
      if (await closeLayers.isVisible()) await closeLayers.click()
      await handoffs.click()
      await expect(direct().getByRole('button')).toHaveCount(18)
      await expect(direct()).toContainText('合格材料供应生产')
      await closeDetails.click()
      await expect(sectionLinks).toHaveCount(11)
      const initial = await measure()
      const complete = wholeChain('all', allRelationLayers)
      assert.equal(initial.nodes, complete.nodes.length)
      assert.equal(initial.routes, complete.edges.length)
      await assertPaymentRoutes()
      assert.equal(initial.detail, 'structure')
      assert(initial.inView && initial.widthUse > 0.62 && initial.scale > 0.13, JSON.stringify(initial))
      assert(initial.names.every(({ pixels, full, clear }) => Math.abs(pixels - 13) < 0.1 && full && clear), JSON.stringify(initial.names))
      for (let i = 0; i < 4; i++) {
        await fit.click()
        const view = await measure()
        assert.equal(view.transform, initial.transform, '反复适应全图不会缩小已取景的节点与路径')
        assert.equal(view.labels + view.leaders, 0)
      }
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await page.mouse.move(0, 0)
        await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/dense-details-fit.png` })
      }

      await width.click()
      assert((await measure()).scale >= initial.scale)
      await fit.click()
      assert.equal((await measure()).transform, initial.transform)
      const zoom = editor.getByRole('button', { name: '放大画布', exact: true })
      for (let i = 0; i < 9 && (await measure()).detail === 'structure'; i++) await zoom.click()
      const zoomed = await measure()
      assert.equal(zoomed.detail, 'inline')
      assert(zoomed.labels > 0 && zoomed.leaders === 0, JSON.stringify(zoomed))
      await editor.getByRole('button', { name: '重置画布为 100%', exact: true }).click()
      assert.equal((await measure()).detail, 'full')
      await fit.click()
      assert.equal((await measure()).transform, initial.transform)

      const production = sectionLinks.filter({ hasText: '生产执行、成品入库与包装' })
      await production.press('Enter')
      await expect(editor.getByRole('button', { name: '流程范围：生产执行、成品入库与包装', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(surface).toHaveAttribute('data-edge-label-detail', 'full')
      await page.goBack()
      await expect(production).toBeFocused()
      assert.equal((await measure()).transform, initial.transform)

      await editor.getByRole('button', { name: '导出当前范围', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: '导出 SVG', exact: true }).click(),
      ])
      const svg = await fs.readFile(await download.path(), 'utf8')
      const content = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        const capsules = [...doc.querySelectorAll('[data-export-label] rect')]
        return {
          nodes: doc.querySelectorAll('[data-export-node]').length,
          edges: doc.querySelectorAll('[data-export-edge]').length,
          sections: doc.querySelectorAll('[data-export-chain-section]').length,
          labels: capsules.length,
          registeredHandoffs: doc.querySelectorAll('[data-export-relation]').length,
          returnLabels: [...doc.querySelectorAll('[data-export-label] text')].filter(({ textContent }) => textContent === '按新计划重查').length,
          paymentRoutes: [...doc.querySelectorAll('[data-export-edge] > title')].map(({ textContent }) => textContent)
            .filter((title) => /^(批准收付款|收付款执行) → /u.test(title)).sort(),
          logicalSize: capsules.every((rect) => +rect.getAttribute('height') <= 32 && +rect.getAttribute('stroke-width') <= 1.01),
        }
      }, svg)
      assert.deepEqual(content, {
        nodes: complete.nodes.length,
        edges: complete.edges.length,
        sections: DEV_FLOW_STATE_CATALOG.businessChains.length,
        labels: complete.edges.map(businessChainEdgeLabel).filter(Boolean).length,
        registeredHandoffs: businessChainHandoffView(DEV_FLOW_STATE_CATALOG, library, { chainKey: 'all', scope: 'whole' }, 'all', allRelationLayers).listedHandoffs.length,
        returnLabels: complete.edges.filter((edge) => businessChainEdgeLabel(edge) === '按新计划重查').length,
        logicalSize: true,
        paymentRoutes: ['批准收付款 → 收付款执行', '收付款执行 → 过账并核销收付款'],
      })
      assert.equal((await measure()).transform, initial.transform, '导出不调整当前镜头')
      if (process.env.STYLE_L1_OUTPUT_DIR) await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/dense-details.svg`, svg)

      await editor.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await fit.click()
      const vertical = await measure()
      assert(vertical.inView && vertical.nodes === complete.nodes.length && vertical.frames === complete.sections.length)
      assert(vertical.names.every(({ clear }) => clear), JSON.stringify(vertical.names))
      await fit.click()
      assert.equal((await measure()).transform, vertical.transform)
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      assert((await measure()).nodes < complete.nodes.length)
      await page.setViewportSize({ width: 520, height: 900 })
      await fit.click()
      await expect(sectionLinks).toHaveCount(11)
      const narrow = await measure()
      assert(narrow.inView && narrow.detail === 'structure' && narrow.scale > 0.04, JSON.stringify(narrow))
      assert(narrow.names.every(({ pixels }) => Math.abs(pixels - 13) < 0.1))
      await assertNoHorizontalOverflow(page)

      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      if (await showAll.isEnabled()) await showAll.click()
      await fit.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(23)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(30)
      const approvalNode = canvas.getByRole('button', { name: '查看节点：收付款审批', exact: true })
      const originalWidth = (await canvas.boundingBox()).width
      const originalCamera = (await measure()).transform
      await approvalNode.click()
      const approval = editor.getByRole('dialog', { name: '收付款审批', exact: true })
      await expect.poll(() => approvalNode.evaluate((node) => {
        const bounds = node.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const box = node.getBoundingClientRect()
        return box.left >= bounds.left - 1 && box.right <= bounds.right + 1 && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1
      })).toBe(true)
      await expect(approval.locator('[aria-label="节点办理总览"]')).toContainText('启动时登记的来源单据（收付款单）')
      await expect(approval.locator('[aria-label="节点办理总览"]')).toContainText('老板')
      const branches = approval.getByRole('region', { name: '审批分支', exact: true })
      const paymentState = DEV_FLOW_STATE_CATALOG.flows.find(({ key }) => key === 'fact.finance_payment')
      for (const [decision, target, state, action, successor] of [
        ['通过', '批准收付款', '待审批 → 已批准待入账', 'approve_finance_payment', '收付款执行'],
        ['驳回', '驳回收付款', '待审批 → 已退回', 'reject_finance_payment', '驳回结束'],
      ]) {
        const { guard } = paymentState.transitions.find((transition) => transition.action === action)
        const branch = branches.getByRole('button', { name: decision, exact: true })
        await expect(branch).toBeInViewport({ ratio: 1 })
        await branch.click()
        const relation = editor.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(relation).toContainText(target)
        await expect(relation.getByText(state, { exact: true })).toBeVisible()
        await expect(relation.getByRole('region', { name: '登记条件', exact: true })).toContainText(guard)
        await expect(relation.getByRole('region', { name: '后续登记结果', exact: true })).toContainText(successor)
        await expect(paymentRoute('finance_payment_approval', decision === '通过' ? 'approve_finance_payment' : 'reject_finance_payment')).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
        await page.goBack()
      }
      const rules = approval.getByRole('button', { name: '规则与验证', exact: true })
      await expect(rules).toBeInViewport({ ratio: 1 })
      await rules.click()
      await page.getByRole('menuitem', { name: '创建收付款并审批', exact: true }).click()
      const verification = page.getByRole('dialog', { name: '规则与验证', exact: true })
      await expect(verification.getByRole('tab', { name: '办理规则', exact: true })).toBeVisible()
      await verification.press('Escape')
      await expect(verification).toBeHidden()
      await expect(rules).toBeFocused()
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      assert((await canvas.boundingBox()).width < originalWidth, '侧栏打开后缩小可见区域')
      assert.equal((await measure()).transform, originalCamera, '侧栏打开时保留原图取景')

      const focusHere = approval.getByRole('button', { name: '聚焦此处', exact: true })
      await focusHere.click()
      await expect(canvas).toHaveAttribute('data-map-scope', 'local')
      const focusView = await measure()
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(focusView.scale, 5)
      const closedFocus = await measure()
      const approvedNode = canvas.getByRole('button', { name: '查看节点：批准收付款', exact: true })
      await approvedNode.press('Enter')
      const approved = editor.getByRole('dialog', { name: '批准收付款', exact: true })
      await expect(approved).toBeVisible()
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(focusView.scale, 5)
      await approved.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvedNode).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(closedFocus.transform)
      await page.goBack()
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      await expect(focusHere).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await expect.poll(async () => (await canvas.boundingBox()).width).toBe(originalWidth)
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(30)

      const postingNode = canvas.getByRole('button', { name: '查看节点：过账并核销收付款', exact: true })
      const nodeDialog = (name) => editor.getByRole('dialog', { name, exact: true })
      const localPath = (dialog) => dialog.getByRole('region', { name: '节点上下游图', exact: true })
      const posting = nodeDialog('过账并核销收付款')
      await postingNode.click()
      const postingFacts = posting.locator('[aria-label="节点办理总览"]')
      await expect(postingFacts).toContainText('财务办理任务后由系统处理')
      await expect(postingFacts).toContainText('已批准待入账')
      const postingGuard = paymentState.transitions.find(({ action }) => action === 'post_finance_payment').guard
      await expect(postingFacts).toContainText(postingGuard)
      const postingPath = localPath(posting)
      const input = postingPath.getByRole('region', { name: '上游与输入', exact: true })
      const outputs = postingPath.getByRole('region', { name: '下游与产出', exact: true })
      const executionLink = input.getByRole('button', { name: /^收付款执行/u })
      const documentLink = outputs.getByRole('button', { name: /^收付款单/u })
      const endLink = outputs.getByRole('button', { name: /^收付款审批完成/u })
      await expect(postingPath.locator('[aria-current="true"]')).toHaveText('过账并核销收付款')
      await expect(input.getByRole('button')).toHaveCount(1)
      await expect(outputs.getByRole('button')).toHaveCount(2)
      await expect(documentLink).toContainText('业务单据')
      await expect(endLink).toContainText('业务结果')
      await expect.poll(() => outputs.evaluate((group) => {
        const cards = [...group.querySelectorAll('button')]
        const views = cards.map((button) => button.getBoundingClientRect())
        const panel = group.closest('.erp-chain-design__card-body').getBoundingClientRect()
        return {
          sameRow: views.length === 2 && Math.abs(views[0].top - views[1].top) < 1,
          labelsFit: cards.every((button) => {
            const title = button.querySelector('strong').getBoundingClientRect()
            const type = button.querySelector('small').getBoundingClientRect()
            return Math.max(title.top, type.top) < Math.min(title.bottom, type.bottom)
          }),
          belowPanel: Math.max(0, ...views.map((box) => Math.round(box.bottom - panel.bottom))),
        }
      })).toEqual({ sameRow: true, labelsFit: true, belowPanel: 0 })

      await executionLink.click()
      const execution = nodeDialog('收付款执行')
      await expect(localPath(execution).getByRole('region', { name: '上游与输入' })).toContainText('批准收付款')
      await expect(localPath(execution).getByRole('region', { name: '下游与产出' })).toContainText('过账并核销收付款')
      await page.goBack()
      await expect(executionLink).toBeFocused()

      await endLink.click()
      const completed = nodeDialog('收付款审批完成')
      await expect(localPath(completed)).toContainText('本次办理在此结束')
      await expect(localPath(completed).getByRole('region', { name: '下游与产出' })).toHaveCount(0)
      await page.goBack()
      await expect(endLink).toBeFocused()

      await documentLink.click()
      const payment = nodeDialog('收付款单')
      await localPath(payment).getByRole('button', { name: /^查看下游与产出/u }).click()
      const registeredOutputs = payment.getByRole('region', { name: '已登记下游' })
      await expect(registeredOutputs).toBeFocused()
      await expect(registeredOutputs).toContainText('冲正收付款')
      await expect(registeredOutputs.getByRole('button', { name: '显示直接关系：冲正收付款', exact: true })).toBeVisible()
      const reverse = registeredOutputs.getByRole('button', { name: '冲正收付款', exact: true })
      await reverse.click()
      await expect(canvas.locator('[data-design-node][data-selected]').getByRole('button', { name: '查看节点：冲正收付款' })).toBeInViewport({ ratio: 0.99 })
      await nodeDialog('冲正收付款').getByRole('button', { name: '返回上一项' }).click()
      await expect(reverse).toBeFocused()
      await page.goBack()
      await expect(documentLink).toBeFocused()

      await posting.getByRole('tab', { name: '接入规则', exact: true }).click()
      await expect(posting.getByRole('region', { name: '接入规则图' })).toBeVisible()
      await posting.getByRole('button', { name: /条规则 · .*项用例|办理依据/u }).click()
      await expect(posting.getByRole('region', { name: '办理依据' })).toContainText('依据：首款、结算与退款 · 过账并核销收付款')
      await posting.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(postingNode).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)

      await page.setViewportSize({ width: 520, height: 900 })
      await postingNode.press('Enter')
      await expect(localPath(posting).getByRole('region', { name: '下游与产出', exact: true }).getByRole('button')).toHaveCount(2)
      await assertNoHorizontalOverflow(page)
      await posting.press('Escape')
      await expect(posting).toBeHidden()
      await expect(postingNode).toBeFocused()
      await approvalNode.press('Enter')
      await expect(approval).toBeVisible()
      await expect(branches.getByRole('button', { name: '驳回', exact: true })).toBeVisible()
      await approval.press('Escape')
      await expect(approval).toBeHidden()
      await expect(approvalNode).toBeFocused()
      await assertNoHorizontalOverflow(page)

      await chooseChainScope(page, '销售受理到生产准备')
      await chooseGranularity(editor, '节点明细')
      await canvas.getByRole('button', { name: '查看节点：有效 BOM 版本', exact: true }).press('Enter')
      const requiredBOM = localPath(nodeDialog('有效 BOM 版本'))
      await expect(requiredBOM.getByRole('region', { name: '上游与输入' })).toHaveCount(0)
      await expect(requiredBOM.getByRole('region', { name: '引用此节点的动作' })).toContainText('完成订单工程资料')
      assert.deepEqual(writes.get(page), [], '取景、缩放与展开图仅改变本地阅读视图')
    },
  }
}

function createFlowExplorerOverviewLanesScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-overview-lanes-desktop',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const nodePositions = () => canvas.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.designNode, x: node.style.left, y: node.style.top })))
      const click = (name) => editor.getByRole('button', { name, exact: true }).click()
      const switchLayout = editor.locator('[data-diagram-layout-action="toggle"]')
      const fitAll = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const controls = editor.getByRole('group', { name: '画布视图操作', exact: true })
      const edgePaths = () => canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')))
      await page.setViewportSize({ width: 1280, height: 720 })
      await click('查看步骤：采购拒收处置')
      await click('查看节点：创建采购拒收处置')
      const nodeDetails = editor.getByRole('dialog', { name: '创建采购拒收处置', exact: true })
      const fixedActions = nodeDetails.locator('.erp-chain-design__card-actions')
      await expect(fixedActions.getByRole('button', { name: /查看.+的规则与验证/u })).toBeInViewport({ ratio: 1 })
      await click('显示直接下游')
      await page.goBack()
      await editor.getByLabel('业务地图关系', { exact: true }).getByText(/^全部跨链关系/u).click()
      const visibleOverview = () => canvas.evaluate((area) => {
        const bounds = area.getBoundingClientRect()
        const contains = ({ left, right, top, bottom }) =>
          left >= bounds.left && top >= bounds.top && right <= bounds.right && bottom <= bounds.bottom
        const visible = (selector) => [...area.querySelectorAll(selector)].filter((element) =>
          getComputedStyle(element).visibility === 'visible' && contains(element.getBoundingClientRect())).length
        const marker = area.querySelector('[data-design-arrow]')
        const arrowBox = marker.querySelector('path').getBBox()
        const { width, height } = marker.viewBox.baseVal
        const markerScale = Math.min(marker.markerWidth.baseVal.value / width, marker.markerHeight.baseVal.value / height)
        const xOffsets = [arrowBox.x, arrowBox.x + arrowBox.width].map((x) => (x - marker.refX.baseVal.value) * markerScale)
        const yOffsets = [arrowBox.y, arrowBox.y + arrowBox.height].map((y) => (y - marker.refY.baseVal.value) * markerScale)
        const arrows = [...area.querySelectorAll('[data-design-edge] > path[marker-end]')].filter((path) => {
          const length = path.getTotalLength()
          const end = path.getPointAtLength(length)
          const before = path.getPointAtLength(Math.max(0, length - 1))
          const angle = Math.atan2(end.y - before.y, end.x - before.x)
          const stroke = Number.parseFloat(getComputedStyle(path).strokeWidth)
          const matrix = path.getScreenCTM()
          return xOffsets.every((x) => yOffsets.every((y) => {
            const point = new DOMPoint(end.x + stroke * (x * Math.cos(angle) - y * Math.sin(angle)),
              end.y + stroke * (x * Math.sin(angle) + y * Math.cos(angle))).matrixTransform(matrix)
            return contains({ left: point.x, right: point.x, top: point.y, bottom: point.y })
          }))
        }).length
        return { cards: visible('[data-design-node^="map:"]'), labels: visible('[data-readable-label]'), arrows }
      })
      for (const width of [1280, 640]) {
        if (width !== 1280) await page.setViewportSize({ width, height: 720 })
        await expect.poll(visibleOverview, { message: `${width}px 自动取景适配全部关系内容` }).toEqual({ cards: 11, labels: 18, arrows: 18 })
        await assertNoHorizontalOverflow(page)
        console.info(`[workbench-camera] ${width}x720 ${JSON.stringify(await visibleOverview())}`)
        if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/all-relations-fit-${width}.png` })
      }
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(18)
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      await editor.getByLabel('业务地图关系', { exact: true }).getByText('主业务流', { exact: true }).click()
      await page.setViewportSize({ width: 1920, height: 1080 })
      await assertOverviewNeighbors(page, editor, assert, assertNoHorizontalOverflow)
      const mapPositions = await nodePositions()
      const mapEdges = await edgePaths()
      await verifyDiagramControlTooltips(page, controls, '切换为纵向布局', { exportOptions: true })
      await switchLayout.press('Enter')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(switchLayout).toBeFocused()
      await expectDiagramControlTooltip(controls, '切换为横向布局')
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      const verticalMap = await nodePositions()
      const position = (items, id) => items.find((node) => node.id === `map:${id}`)
      assert(parseFloat(position(mapPositions, 'sales_to_production').y) < parseFloat(position(mapPositions, 'purchase_to_inventory').y))
      assert(parseFloat(position(verticalMap, 'sales_to_production').x) < parseFloat(position(verticalMap, 'purchase_to_inventory').x))
      assert.deepEqual(verticalMap.map((node) => node.id), mapPositions.map((node) => node.id), '方向切换保留全部链路卡片')
      const verticalEdges = await edgePaths()
      assert.equal(verticalEdges.length, mapEdges.length)
      assert.notDeepEqual(verticalEdges, mapEdges, '连线跟随节点重新定位')
      await switchLayout.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      assert.deepEqual(await nodePositions(), mapPositions, '切回横向恢复原坐标')
      await click('查看步骤：销售受理到生产准备')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备' })).toBeVisible()
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '业务步骤')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await click('用途与交接')
      await expect(editor.locator('.erp-chain-design__card')).toContainText('用途与交接')
      await click('关闭画布说明')
      await expect(switchLayout).toBeEnabled()
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const mainlinePositions = await nodePositions()
      const savedMap = () => page.evaluate((key) => {
        const { nodes, edges, map } = JSON.parse(sessionStorage.getItem(key))
        return { nodes, edges, map }
      }, readingKey)
      const beforeDisplay = await savedMap()
      const grain = grainControl(editor)
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('业务步骤')
      await chooseGranularity(editor, '节点明细')
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('节点明细')
      assert((await nodePositions()).length > mainlinePositions.length, '细档显示已载入的单据和记录')
      const mainline = editor.getByRole('checkbox', { name: '主线', exact: true })
      const exceptions = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      const rejectedEnds = canvas.locator('[data-design-node$=":sales_order_rejected_end"]')
      await expect(mainline).toBeChecked()
      await expect(rejectedEnds).toHaveCount(0)
      const laneGaps = () => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
        const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
        return boxes.slice(1).map((box, index) => box.top - boxes[index].bottom)
      })
      const compactPositions = await nodePositions()
      const gaps = await laneGaps()
      assert.equal(gaps.length, 5)
      assert(gaps.every((gap) => gap > 0 && Math.abs(gap - gaps[0]) < 1), `隐藏异常后六条泳道间距应一致，实际为 ${gaps.join(', ')}`)
      const branches = editor.getByRole('button', { name: '突出分支与回接', exact: true })
      await expect(branches).toBeDisabled()
      await exceptions.check()
      await expect(rejectedEnds).toHaveCount(1)
      const expandedPositions = await nodePositions()
      const geometry = async () => ({
        nodes: await nodePositions(),
        paths: await edgePaths(),
        transform: await canvas.locator('.erp-chain-design__surface').evaluate((node) => node.style.transform),
        layers: await canvas.getAttribute('data-reading-layers'),
      })
      const expanded = await geometry()
      await branches.press('Enter')
      await expect(branches).toHaveAttribute('aria-pressed', 'true')
      await expect(canvas.locator('[data-design-edge="exception"][data-branch-emphasis]')).toHaveCount(2)
      await expect(canvas.locator('[data-branch-endpoint]')).toHaveCount(3)
      await expect(canvas.locator('[data-design-edge="known"][data-muted]').first()).toHaveCSS('opacity', '0.25')
      assert.deepEqual(await geometry(), expanded, '突出分支不重排或重置取景')
      await branches.press('Space')
      await expect(branches).toHaveAttribute('aria-pressed', 'false')
      await expect(canvas.locator('[data-branch-emphasis], [data-branch-endpoint], [data-muted], [data-dimmed]')).toHaveCount(0)
      assert.deepEqual(await geometry(), expanded, '再次点击恢复原图')
      await branches.click()
      await exceptions.uncheck()
      await expect(branches).toHaveAttribute('aria-pressed', 'false')
      await expect(branches).toBeDisabled()
      assert.deepEqual(await nodePositions(), compactPositions, '收起分支恢复紧凑坐标')
      await exceptions.check()
      assert.deepEqual(await nodePositions(), expandedPositions, '重新显示分支恢复展开坐标')
      const approval = canvas.getByRole('button', { name: '查看节点：订单审批', exact: true })
      await expect(approval).toHaveCount(1)
      const rejection = canvas.locator('[data-design-edge="exception"][data-edge-to$=":sales_order_rejected_end"]')
      await expect(rejection).toHaveCount(1)
      await approval.click()
      const details = editor.getByRole('dialog', { name: '订单审批', exact: true })
      const direct = canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":order_review"]')
      const engineering = canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":engineering_data"]')
      await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
      for (const [label, active, other] of [
        ['销售订单受理（审批 + PMC）', direct, engineering],
        ['销售订单受理（审批 + 工程 + PMC）', engineering, direct],
      ]) {
        await details.getByRole('button', { name: label, exact: true }).click()
        await expect(approval).toHaveAttribute('aria-pressed', 'true')
        await details.getByRole('tab', { name: '审批', exact: true }).click()
        await expect(active).toHaveAttribute('data-highlighted', 'true')
        await expect(other).toHaveAttribute('data-muted', 'true')
        await click('关闭画布说明')
        await expect(approval).toBeFocused()
        assert.deepEqual(await nodePositions(), expandedPositions, '查看流程详情保留共同步骤和两条路径')
        if (active === direct) await approval.click()
      }
      await page.reload()
      await expect(approval).toHaveCount(1)
      await expect(direct).toHaveCount(1)
      await expect(engineering).toHaveCount(1)
      await mainline.uncheck()
      await expect(canvas.locator('[data-design-node$=":activate_sales_order"]')).toHaveCount(0)
      await chooseGranularity(editor, '业务步骤')
      await chooseGranularity(editor, '节点明细')
      await expect(exceptions).toBeChecked()
      await expect(mainline).not.toBeChecked()
      await exceptions.uncheck()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(0)
      await mainline.check()
      assert.deepEqual(await savedMap(), beforeDisplay, '切换颗粒度保留范围、节点、坐标和关系')
      await chooseLayout(editor, '阶段排布')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '链路概览')
      const trigger = layoutTrigger(editor)
      await expect(trigger).toHaveCount(0)
      await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      const salesNeighbors = canvas.getByRole('button', { name: '查看上下游（2）：销售受理到生产准备', exact: true })
      await salesNeighbors.click()
      const scopedNeighbors = canvas.getByRole('region', { name: '销售受理到生产准备的上下游', exact: true })
      const downstream = scopedNeighbors.getByRole('region', { name: '下游', exact: true })
      await expect(downstream.getByRole('button')).toHaveCount(2)
      await assertFitCenter(page, '销售受理到生产准备的上下游')
      await expect(downstream.getByRole('button', { name: /销售受理到生产准备 → 生产执行、成品入库与包装/u })).toBeVisible()
      const purchaseHandoff = downstream.getByRole('button', { name: /销售受理到生产准备 → 采购下单到入库应付/u })
      await purchaseHandoff.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(0)
      const scopedPeerSteps = scopedNeighbors.getByRole('button', { name: '查看对方步骤', exact: true })
      await scopedPeerSteps.click()
      await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await page.goBack()
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await expect(purchaseHandoff).toHaveAttribute('aria-pressed', 'true')
      await expect(scopedPeerSteps).toBeFocused()
      await scopedPeerSteps.press('Escape')
      await expect(scopedNeighbors).toBeHidden()
      await expect(salesNeighbors).toBeFocused()
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await trigger.press('Enter')
      const panel = page.getByRole('dialog', { name: '布局', exact: true })
      await expect(panel.getByRole('radio', { name: '业务泳道' })).toBeChecked()
      await panel.getByRole('radio', { name: '业务泳道' }).press('Escape')
      await expect(trigger).toBeFocused()
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const stepPositions = await nodePositions()
      for (const previous of mainlinePositions) assert.deepEqual(stepPositions.find((node) => node.id === previous.id), previous, '从卡片进入业务步骤时沿用原位置')
      const assertSingleChainFit = async () => {
        await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(0)
        await expect.poll(() => canvas.evaluate((area) => {
          const viewport = area.getBoundingClientRect()
          const boxes = [...area.querySelectorAll('.erp-chain-design__lane,[data-design-node],[data-design-edge]')].map((el) => el.getBoundingClientRect())
          const top = Math.min(...boxes.map((box) => box.top))
          return top >= viewport.top - 1 &&
            boxes.every((box) => box.left >= viewport.left - 1 && box.right <= viewport.right + 1 && box.bottom <= viewport.bottom + 1)
        }), { message: '适应全图包含当前步骤、泳道和连线' }).toBe(true)
      }
      await click('适应画布全图')
      await assertSingleChainFit()
      await click('适配画布宽度')
      await expect.poll(() => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
        const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
        return boxes.every((box, index) => box.width > 0 && box.height > 0 && (!index || boxes[index - 1].bottom <= box.top))
      }), { message: '单链的领域泳道具有独立且不重叠的可见分区' }).toBe(true)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-from-overview.png` })
      await chooseLayout(editor, '阶段排布')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      await click('查看节点：完成订单工程资料')
      const readDraft = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
      const beforeDirection = await readDraft()
      const stagePositions = await nodePositions()
      await switchLayout.click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.locator('.erp-chain-design__card')).toContainText('完成订单工程资料')
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      assert.notDeepEqual(await nodePositions(), stagePositions, '阶段排布按新方向展示节点')
      const afterDirection = await readDraft()
      assert.deepEqual(afterDirection.map, beforeDirection.map, '切换方向保留范围和展开状态')
      assert.deepEqual(afterDirection.nodes, beforeDirection.nodes, '切换方向保留保存的节点坐标')
      assert.deepEqual(afterDirection.edges, beforeDirection.edges, '切换方向保留原有连线')
      await click('关闭画布说明')
      await page.reload()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.getByRole('checkbox', { name: '异常与回接', exact: true })).toBeChecked()
      await switchLayout.click()
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      await chooseLayout(editor, '业务泳道')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const rearrangedSteps = await nodePositions()
      await chooseGranularity(editor, '链路概览')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node]:not([data-design-node^="map:"])')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(1)
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      assert.deepEqual(await nodePositions(), rearrangedSteps, '概览与步骤往返保留泳道内的步骤坐标')
      await page.addInitScript((key) => {
        const saved = JSON.parse(sessionStorage.getItem(key))
        if (!saved) return
        saved.map.summaries.find((item) => item.id === saved.map.chainKey).y = -800
        saved.presentation.viewport = { mode: 'manual', scale: 1, x: 80, y: 350 }
        sessionStorage.setItem(key, JSON.stringify(saved))
      }, readingKey)
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertSingleChainFit()
      assert.deepEqual(await nodePositions(), rearrangedSteps, '刷新恢复泳道布局与步骤坐标')
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertNoHorizontalOverflow(page)
      await chooseChainScope(page, '业务全流程地图')
      await chooseGranularity(editor, '业务步骤')
      await editor.getByRole('checkbox', { name: '过账后纠正' }).check()
      await click('重置画布为 100%')
      const balances = canvas.locator('[data-design-edge]').filter({
        has: page.locator('desc', { hasText: /^撤销抵扣恢复可用余额$/u }),
      })
      const trackCenters = await balances.evaluateAll((relations) => relations.flatMap((relation) => {
        const tag = relation.querySelector('.erp-chain-design__edge-label')
        const label = tag.getBoundingClientRect()
        if (!label.width) return []
        const path = relation.querySelector('.erp-chain-design__edge-hit')
        const leader = relation.querySelector('.erp-chain-design__outlet-leader')
        const point = tag.dataset.labelPlacement === 'inline'
          ? new DOMPoint(label.x + label.width / 2, label.y + label.height / 2).matrixTransform(path.getScreenCTM().inverse())
          : new DOMPoint(leader.x1.baseVal.value, leader.y1.baseVal.value)
        return [{ onOwnLine: path.isPointInStroke(point), y: point.y }]
      }))
      assert(trackCenters.length >= 2 && trackCenters.every(({ onOwnLine }) => onOwnLine), '每条余额说明均落在自己的可点击连线上')
      assert.equal(new Set(trackCenters.map(({ y }) => Math.round(y))).size, trackCenters.length, '密集财务回线分别占用可辨识的横线')
      await chooseGranularity(editor, '节点明细')
      await editor.getByRole('checkbox', { name: '横切影响' }).check()
      for (const zoom of ['适配画布宽度', '重置画布为 100%']) {
        for (const documentName of ['采购退货', '采购入库调整']) {
          await click(zoom)
          const reversal = `冲正${documentName}`
          const short = canvas.getByRole('button', { name: `查看连线：${documentName} → ${reversal}`, exact: true })
          const back = canvas.getByRole('button', { name: `查看连线：${reversal} → 已过账采购入库`, exact: true })
          await expect(short.locator('text[data-route]')).toHaveText('正式冲正恢复原影响')
          await expect(short.locator('[data-readable-label]')).toHaveAttribute('data-label-placement', /^(?:inline|callout)$/u)
          await expect(short.locator('.erp-chain-design__edge')).toHaveAttribute('marker-end', /url/u)
          if (zoom === '重置画布为 100%') {
            await expect(short.locator('text[data-route]')).toBeVisible()
            await expect(back.locator('text[data-route]')).toBeVisible()
          } else {
            await expect(back.locator('text[data-route]')).toBeAttached()
          }
          assert(await back.locator('text[data-route]').evaluate((label) => {
            const box = label.getBoundingClientRect()
            const surface = label.closest('.erp-chain-design__surface')
            return [...surface.querySelectorAll('[data-design-node], .erp-chain-design__port')].every((element) => {
              const node = element.getBoundingClientRect()
              return box.right <= node.left || box.left >= node.right || box.bottom <= node.top || box.top >= node.bottom
            })
          }), `${documentName}的回线说明避开所有节点和连接圆点`)
          await short.focus()
          await expect(editor.locator('.erp-chain-design__canvas-status')).toContainText('正式冲正恢复原影响')
          await short.press('Enter')
          await expect(editor.getByRole('dialog', { name: '接入条件' })).toContainText('正式冲正恢复原影响')
          await click('关闭画布说明')
        }
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseChainScope(page, '生产异常决策与执行')
      await chooseGranularity(editor, '业务步骤')
      await click('查看节点：生产异常决策审批')
      const approvalDetails = editor.getByRole('dialog', { name: '生产异常决策审批', exact: true })
      const approvalRules = approvalDetails.locator('.erp-chain-design__card-actions').getByRole('button', { name: '规则与验证', exact: true })
      await expect(approvalRules).toBeInViewport({ ratio: 1 })
      await approvalRules.press('Enter')
      const ruleMenu = page.getByRole('menu')
      await expect(ruleMenu.getByRole('menuitem')).toHaveText(['提交后启动审批', '创建异常审批任务'])
      await ruleMenu.getByRole('menuitem', { name: '创建异常审批任务', exact: true }).click()
      await expect(page).toHaveURL(/step=production_exception_process%3Acreates_task%3Aproduction_exception_task/u)
      const ruleDrawer = page.getByRole('dialog', { name: '规则与验证', exact: true })
      await ruleDrawer.press('Escape')
      await expect(ruleDrawer).toBeHidden()
      await expect(approvalRules).toBeFocused()
      await expect(fitAll).toHaveAttribute('aria-pressed', 'false')
      await fitAll.click()
      await expect(approvalDetails).toBeVisible()
      await expectCanvasFits(editor)
      await assertFitCenter(page, '打开审批侧栏后适应全图')
      await click('关闭画布说明')
      await expectCanvasFits(editor)
      await assertFitCenter(page, '收起审批侧栏后适应全图')
      assert.deepEqual(writes.get(page), [], '布局切换和规则查阅不调用业务写入口')
    },
  }
}

function createFlowExplorerReadingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-reading-desktop',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const card = editor.locator('.erp-chain-design__card')
      const surface = editor.locator('.erp-chain-design__surface')
      const camera = () => surface.evaluate((element) => element.style.transform)
      const nodePositions = () => editor.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.designNode, x: node.style.left, y: node.style.top })))
      const choose = async (label, value) => {
        await editor.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: label, exact: true }) }).locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText(value, { exact: true }).click()
      }
      const click = (name) => editor.getByRole('button', { name, exact: true }).click()
      const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
      const crossChain = editor.getByRole('button', { name: '跨链关系', exact: true })
      const crossChainEdges = canvas.locator('[data-design-edge][data-relation-kind]')
      const normalRelations = editor.getByRole('checkbox', { name: '主线', exact: true })
      const assertFullMapCanvas = async () => {
        await expect(editor.getByText(/^全图上下游/u)).toHaveCount(0)
        await expect.poll(() => canvas.evaluate((viewport) => {
          const area = viewport.closest('.erp-chain-design__canvas-area')
          return Math.abs(area.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom)
        }), { message: '全图明细的画布占满底部空间' }).toBeLessThanOrEqual(1)
      }
      await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
      const grain = grainControl(editor)
      const assertGrainCards = async () => {
        for (const [name, description] of [
          ['链路概览', '每条链路一张卡'],
          ['业务步骤', '看办理顺序和参与岗位'],
          ['节点明细', '进一步显示单据、记录和结果'],
        ]) {
          const radio = grain.getByRole('radio', { name, exact: true })
          await expect(radio).toHaveAccessibleDescription(description)
          const card = radio.locator('xpath=ancestor::label[1]')
          const caption = card.getByText(description, { exact: true })
          await expect(caption).toBeVisible()
          const bounds = await card.boundingBox()
          const text = await caption.boundingBox()
          assert(text.x >= bounds.x && text.y + text.height <= bounds.y + bounds.height && text.x + text.width <= bounds.x + bounds.width + 1, '说明完整显示在对应卡片内')
        }
      }
      await assertGrainCards()
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await grain.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/granularity-cards.png` })
      }
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('链路概览')
      await chooseGranularity(editor, '业务步骤')
      await assertFullMapCanvas()
      const fullStepCount = await canvas.locator('[data-design-node]').count()
      const sections = canvas.locator('[data-chain-section]')
      const stepSections = await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))
      assert(stepSections.includes('sales_to_production') && stepSections.includes('purchase_to_inventory'))
      await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await chooseGranularity(editor, '节点明细')
      assert(await canvas.locator('[data-design-node]').count() > fullStepCount, '全流程细档补充各链单据与结果')
      await expect(canvas.locator('[data-design-node$=":purchase_order_approval"]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await page.setViewportSize({ width: 1280, height: 900 })
      await assertFullMapCanvas()
      const detailedCount = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(detailedCount).toHaveText(/^\d{3} 个节点$/u)
      await expect.poll(() => detailedCount.evaluate((summary) => {
        const box = summary.getBoundingClientRect()
        const role = summary.parentElement.querySelector('[data-picker="role"]').closest('.erp-chain-design__role-filter').getBoundingClientRect()
        return box.top < role.bottom && box.bottom > role.top
      }), { message: '1280px 全图节点明细的三位数摘要仍在阅读设置行' }).toBe(true)
      await page.setViewportSize({ width: 1920, height: 1080 })
      await page.reload()
      await canvas.waitFor({ state: 'visible' })
      await expect.poll(() => sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))).toEqual(stepSections)
      await assertFullMapCanvas()
      const globalImpact = editor.getByRole('checkbox', { name: '横切影响', exact: true })
      const exceptionLayer = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      const rejectedOrder = canvas.locator('[data-design-node$=":reject_sales_order"]')
      await expect(rejectedOrder).toHaveCount(0)
      await exceptionLayer.check()
      await expect(rejectedOrder).toHaveCount(1)
      await assertFullMapCanvas()
      const horizontalNodes = await nodePositions()
      const lanes = canvas.locator('.erp-chain-design__lane')
      const edgePaths = () => canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll((edges) => edges.map((edge) => edge.getAttribute('d')))
      const horizontalEdges = await edgePaths()
      await click('切换画布为纵向布局')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.getByRole('button', { name: '适应画布全图' })).toHaveAttribute('aria-pressed', 'true')
      for (const key of await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))) {
        const columns = await lanes.evaluateAll((items, key) => items.filter((item) => item.dataset.laneChain === key).map((item) => item.getBoundingClientRect().toJSON()).sort((a, b) => a.left - b.left), key)
        assert(columns.length && columns.every((column, index) => !index || column.left >= columns[index - 1].right - 0.01), `${key} 纵向泳道按领域分列`)
      }
      const verticalNodes = await nodePositions()
      assert.deepEqual(verticalNodes.map(({ id }) => id), horizontalNodes.map(({ id }) => id))
      assert.notDeepEqual(verticalNodes, horizontalNodes)
      assert.notDeepEqual(await edgePaths(), horizontalEdges)
      await page.reload()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(exceptionLayer).toBeChecked()
      await click('切换画布为横向布局')
      assert.deepEqual(await nodePositions(), horizontalNodes)
      assert.deepEqual(await edgePaths(), horizontalEdges)
      await exceptionLayer.uncheck()
      await expect(rejectedOrder).toHaveCount(0)
      await globalImpact.check()
      await expect(globalImpact).toBeChecked()
      await assertFullMapCanvas()
      await globalImpact.uncheck()
      await chooseGranularity(editor, '链路概览')
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(11)
      const scopeSummary = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(scopeSummary).toHaveText('11 条链路')
      await expect(crossChain).toHaveCount(0)
      await expect(editor.getByRole('group', { name: '显示内容', exact: true })).toHaveCount(0)
      const roleTrigger = editor.getByRole('button', { name: /^岗位高亮：/u })
      const rolePanel = page.getByRole('dialog', { name: '选择高亮岗位', exact: true })
      const clearRole = rolePanel.getByRole('button', { name: '全链路视角', exact: true })
      const pickRoles = async (...names) => {
        await roleTrigger.click()
        await clearRole.click()
        for (const name of names) await rolePanel.getByRole('checkbox', { name, exact: true }).check()
        await page.keyboard.press('Escape')
        await expect(rolePanel).toBeHidden()
        await expect(roleTrigger).toBeFocused()
      }
      await roleTrigger.press('ArrowDown')
      await expect(clearRole).toBeFocused()
      await expect(rolePanel.getByRole('group', { name: '本图有节点' })).toHaveCount(0)
      await expect(rolePanel.getByRole('group', { name: '本图暂无节点' }).getByRole('checkbox', { name: '品质' })).toBeVisible()
      await expect(rolePanel).toContainText('进入业务步骤或节点明细后，可查看办理岗位。')
      await clearRole.press('Escape')
      await expect(roleTrigger).toBeFocused()
      const legend = editor.getByRole('dialog', { name: '画布图例', exact: true })
      await click('图例与操作说明')
      await expect(legend.locator('[data-legend-edge]')).toHaveCount(1)
      await expect(legend.locator('[data-legend-edge="known"]')).toBeVisible()
      await expect(legend.getByText('拖线提示', { exact: true })).toHaveCount(0)
      await legend.press('Escape')
      await expect(crossChainEdges).toHaveCount(2)
      await click('查看步骤：销售受理到生产准备')
      await click('用途与交接')
      await expect(card).toContainText('用途与交接')
      await expect(card).toContainText('从什么开始')
      await expect(card).toContainText('交出什么结果')
      await click('关闭画布说明')
      await page.goBack()
      const scopeTrigger = editor.getByRole('button', { name: '流程范围：业务全流程地图', exact: true })
      const picker = page.getByRole('dialog', { name: '选择流程范围', exact: true })
      await scopeTrigger.press('ArrowDown')
      const selectedScope = picker.getByRole('button', { pressed: true })
      await expect(selectedScope).toBeFocused()
      await expect(selectedScope).toHaveText('业务全流程地图')
      await expect(picker.getByRole('group')).toHaveCount(4)
      await expect(picker.getByRole('group').getByRole('button')).toHaveCount(11)
      assert(await picker.locator('.erp-chain-design__picker-options').evaluate((list) => list.scrollHeight <= list.clientHeight + 1), '桌面无需滚动即可看到所有范围')
      await selectedScope.press('End')
      const lastScope = picker.getByRole('button', { name: '采购入库的退货、调整与冲正', exact: true })
      await expect(lastScope).toBeFocused()
      await lastScope.press('Escape')
      await expect(picker).toBeHidden()
      await expect(scopeTrigger).toBeFocused()
      await scopeTrigger.click()
      await expect(selectedScope).toBeFocused()
      await selectedScope.press('ArrowRight')
      const salesScope = picker.getByRole('button', { name: '销售受理到生产准备', exact: true })
      await expect(salesScope).toBeFocused()
      await salesScope.press('Enter')
      await expect(picker).toBeHidden()
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeFocused()
      await expect(crossChain).toHaveCount(0)
      await expect(layoutTrigger(editor)).toBeEnabled()
      // Single-chain fit may prefer a staged layout. Verify an explicit lane selection and its restoration.
      await chooseLayout(editor, '业务泳道')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(0)
      await expect(editor.locator('.erp-chain-design__lane')).toHaveCount(6)
      const laneStyles = await editor.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.map((lane) => {
        const style = getComputedStyle(lane)
        return { background: style.backgroundColor, border: style.borderTopColor, borderWidth: parseFloat(style.borderTopWidth), labelColor: getComputedStyle(lane.querySelector('strong')).color }
      }))
      assert.equal(new Set(laneStyles.map((lane) => lane.background)).size, 6, '各领域泳道使用各自底色')
      assert(laneStyles.every((lane) => lane.borderWidth >= 1 && lane.background !== lane.border && lane.labelColor !== lane.background), '底色、边界与标题保持可区分的层次')
      await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(editor.getByRole('button', { name: '重置画布为 100%', exact: true })).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(() => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.every((lane) => {
        const area = lane.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const box = lane.getBoundingClientRect()
        return box.left >= area.left && box.right <= area.right + 1 && box.top >= area.top && box.bottom <= area.bottom + 1
      })), { message: '适应全图包含完整泳道标题和边框' }).toBe(true)
      const assertLaneGaps = async () => {
        const gaps = await canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
          const scale = lanes[0].getBoundingClientRect().height / lanes[0].offsetHeight
          const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
          return boxes.slice(1).map((box, i) => (box.top - boxes[i].bottom) / scale)
        })
        assert.equal(gaps.length, 5)
        assert(gaps.every((gap) => Math.abs(gap - 8) < 1), `节点明细的相邻泳道净距应为 8，实际为 ${gaps.join('、')}`)
      }
      await assertLaneGaps()
      const mainlinePositions = await nodePositions()
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-mainline.png` })
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-styles.json`, JSON.stringify(laneStyles, null, 2))
      }
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      await expect(editor.getByRole('checkbox', { name: '过账后纠正', exact: true })).toHaveCount(0)
      await expect(editor.getByRole('checkbox', { name: '横切影响', exact: true })).toHaveCount(0)
      await page.setViewportSize({ width: 390, height: 844 })
      await assertGrainCards()
      for (const radio of await grain.getByRole('radio').all()) {
        const box = await radio.locator('xpath=ancestor::label[1]').boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= 391, '窄屏每档颗粒度均可直接点击')
      }
      const layerPicker = editor.locator('button[data-picker="layers"]')
      await expect(layerPicker).toHaveText('显示内容（已选 2 项）')
      await layerPicker.click()
      const layerDialog = page.getByRole('dialog', { name: '显示内容', exact: true })
      await expect(layerDialog.getByRole('checkbox')).toHaveCount(2)
      const narrowNormal = layerDialog.getByRole('checkbox', { name: '主线' })
      await narrowNormal.uncheck()
      await expect(layerPicker).toHaveText('显示内容（已选 1 项）')
      await narrowNormal.check()
      await narrowNormal.press('Escape')
      await expect(layerDialog).toBeHidden()
      await expect(layerPicker).toBeFocused()
      await page.setViewportSize({ width: 1920, height: 1080 })
      await expect(layerPicker).toHaveCount(0)
      await expect(editor.getByRole('checkbox', { name: '异常与回接', exact: true })).toBeChecked()
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      await assertLaneGaps()
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(0)
      assert.deepEqual(await nodePositions(), mainlinePositions, '展开收起分支不改变主线节点位置')
      await search.fill('入库应付')
      await search.press('Enter')
      await editor.getByRole('group', { name: '匹配链路' }).getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
      await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeHidden()
      const roleMatches = canvas.locator('[data-role-highlighted]')
      const present = rolePanel.getByRole('group', { name: '本图有节点', exact: true })
      const absent = rolePanel.getByRole('group', { name: '本图暂无节点', exact: true })
      const roleGeometry = () => canvas.evaluate((el) => ({
        camera: el.querySelector('.erp-chain-design__surface').style.transform,
        nodes: [...el.querySelectorAll('[data-design-node]')].map((n) => [n.dataset.designNode, n.style.left, n.style.top]),
        edges: [...el.querySelectorAll('[data-design-edge]')].map((edge) => [edge.dataset.edgeFrom, edge.dataset.edgeTo, edge.querySelector('.erp-chain-design__edge').getAttribute('d')]),
      }))
      await expect(editor.getByRole('group', { name: '显示内容', exact: true }).getByRole('checkbox')).toHaveCount(5)
      await expect(editor.getByRole('button', { name: '上下游关系图', exact: true })).toHaveCount(0)
      await click('图例与操作说明')
      await expect(legend.locator('[data-current-legend] [data-legend-edge]')).not.toHaveCount(0)
      await expect(legend.locator('[data-legend-edge="unknown"]')).toHaveCount(0)
      await legend.press('Escape')
      await click('用途与交接')
      const direct = card.getByRole('region', { name: '直接交接', exact: true })
      await expect(direct.getByRole('button')).toHaveCount(7)
      await direct.getByRole('button', { name: '交接至 采购入库的退货、调整与冲正', exact: true }).press('Enter')
      await expect(card).toContainText('过账后退货或调整')
      await click('查看对方步骤')
      await expect(canvas.getByRole('button', { name: '查看节点：冲正采购退货', exact: true })).toBeVisible()
      await page.goBack()
      await expect(card).toContainText('过账后退货或调整')
      await click('关闭画布说明')
      await click('用途与交接')
      await direct.getByRole('button', { name: '来自 销售受理到生产准备', exact: true }).press('Enter')
      await expect(card).toContainText('销售受理到生产准备 → 采购下单到入库应付')
      await expect(card).toContainText('对方交接节点')
      await click('查看对方步骤')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-map-scope', 'local')
      await page.goBack()
      await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await expect(card).toContainText('用料批准后按厂商生成采购单')
      await click('关闭画布说明')
      const exceptions = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      await exceptions.check()
      await normalRelations.uncheck()
      await expect(canvas.locator('[data-design-node$=":reject_purchase_order"]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-node$=":approve_purchase_order"]')).toHaveCount(0)
      await expect(exceptions).toBeChecked()
      await expect(normalRelations).not.toBeChecked()
      await exceptions.uncheck()
      await normalRelations.check()
      await chooseGranularity(editor, '业务步骤')
      const beforeRole = await roleGeometry()
      await roleTrigger.click()
      const quality = present.getByRole('checkbox', { name: '品质', exact: true })
      const warehouse = present.getByRole('checkbox', { name: '仓库', exact: true })
      const financeRelease = absent.getByRole('checkbox', { name: '记录财务放行分工', exact: true })
      await expect(quality).toHaveAccessibleDescription('当前画布有 1 个相关节点')
      await expect(warehouse).toHaveAccessibleDescription('当前画布有 3 个相关节点')
      await expect(financeRelease).toBeEnabled()
      await quality.check()
      await expect(roleMatches).toHaveCount(1)
      await warehouse.check()
      await expect(roleMatches).toHaveCount(4)
      await expect(rolePanel).toBeVisible()
      await quality.uncheck()
      await expect(roleMatches).toHaveCount(3)
      await warehouse.uncheck()
      await financeRelease.check()
      await expect(roleMatches).toHaveCount(0)
      await expect(roleTrigger).toContainText('记录财务放行分工 · 0 个节点')
      await clearRole.click()
      await expect(rolePanel.getByRole('checkbox', { checked: true })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(canvas.locator('[data-dimmed]')).toHaveCount(0)
      assert.deepEqual(await roleGeometry(), beforeRole, '岗位选择和清除保留节点、连线及镜头')
      await chooseGranularity(editor, '节点明细')
      await pickRoles('品质', '仓库')
      const sharedNode = canvas.getByRole('button', { name: '查看节点：合格行待入库', exact: true })
      await expect(sharedNode.locator('[data-role-label]')).toHaveText('共同 · 仓库、品质')
      await expect(sharedNode.locator('.erp-chain-design__node-type-name')).toHaveText('业务记录 ·')
      await expect(sharedNode).toHaveAccessibleDescription(/高亮岗位：共同 · 仓库、品质/u)
      const inspectionNode = canvas.getByRole('button', { name: '查看节点：IQC 确认本行检验通过', exact: true })
      await expect(inspectionNode.locator('[data-role-label]')).toHaveText('品质')
      await expect(inspectionNode.locator('.erp-chain-design__node-type-name')).toHaveText('业务动作 ·')
      await expect(canvas.getByRole('button', { name: '查看节点：仓库确认本次合格行入库', exact: true }).locator('[data-role-label]')).toHaveText('仓库')
      await sharedNode.click()
      await expect(card).toContainText('共同 · 仓库、品质')
      await click('关闭画布说明')
      await chooseGranularity(editor, '业务步骤')
      await pickRoles('品质')
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      const expandedRoleCount = await roleMatches.count()
      assert(expandedRoleCount > 1, '分支包含更多品质节点')
      await roleTrigger.click()
      await expect(quality).toHaveAccessibleDescription(`当前画布有 ${expandedRoleCount} 个相关节点`)
      await clearRole.click()
      await page.keyboard.press('Escape')
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      const rejectEdge = canvas.locator('[data-design-edge][data-edge-to$=":reject_purchase_order"]')
      await chooseGranularity(editor, '链路概览')
      await expect(rejectEdge).toHaveCount(0)
      await click('查看步骤：采购下单到入库应付')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(crossChain).toHaveCount(0)
      await expect(rejectEdge).toHaveCount(0)
      const beforeBranches = await nodePositions()
      await exceptions.focus()
      await exceptions.press('Space')
      await expect(exceptions).toBeFocused()
      await expect(rejectEdge).toHaveCount(1)
      await exceptions.uncheck()
      await expect(rejectEdge).toHaveCount(0)
      assert.deepEqual(await nodePositions(), beforeBranches, '切换分支不移动主线步骤')
      await chooseGranularity(editor, '业务步骤')
      await click('适应画布全图')
      const normalPositions = await nodePositions()
      const readScale = () => surface.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
      const normalScale = await readScale()
      await click('查看节点：自动建立逐行待检 IQC')
      await expect(card).toBeVisible()
      await expect.poll(readScale).toBe(normalScale)
      await click('适应画布全图')
      await expectCanvasFits(editor)
      const selectedPositions = await nodePositions()
      for (const previous of normalPositions) assert.deepEqual(selectedPositions.find((node) => node.id === previous.id), previous, '原位查看不移动原节点')
      await expect(card.getByLabel('已登记上游', { exact: true })).toContainText('上游 · 2')
      await expect(card.getByLabel('已登记下游', { exact: true })).toContainText('下游 · 2')
      await card.getByRole('tab', { name: '状态', exact: true }).click()
      await expect(card.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '查看状态对象', exact: true }) })).toContainText('质量检验')
      await expect(card.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
      await click('关闭画布说明')
      await click('放大画布')
      const beforeFocus = await camera()
      const iqc = canvas.getByRole('button', { name: '查看节点：自动建立逐行待检 IQC', exact: true })
      await iqc.press('Enter')
      assert.equal(await camera(), beforeFocus, '点选节点时保留手动镜头')
      await click('聚焦此处')
      await expect(editor.getByRole('button', { name: '回到整体', exact: true })).toHaveCount(0)
      await page.goBack()
      await expect(exceptions).not.toBeChecked()
      await click('关闭画布说明')
      assert.equal(await camera(), beforeFocus, '聚焦后返回恢复整体镜头与筛选')
      await expect(iqc).toBeFocused()
      await search.fill('创建来料纠正检验')
      await search.press('Enter')
      await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeVisible()
      await click('适应画布全图')
      const correctionResult = editor.getByRole('button', { name: '查看：创建来料纠正检验', exact: true })
      await correctionResult.press('Enter')
      await expect(card).toBeFocused()
      await card.press('Escape')
      await expect(card).toBeHidden()
      await expect(correctionResult).toBeFocused()
      await correctionResult.press('Enter')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.getByRole('button', { name: '查看节点：创建来料纠正检验', exact: true })).toHaveCount(0)
      await click('适应画布全图')
      await expectCanvasFits(editor)
      await card.getByRole('button', { name: '展开此节点', exact: true }).click()
      await expect(canvas.getByRole('button', { name: '查看节点：创建来料纠正检验', exact: true })).toBeVisible()
      await click('关闭画布说明')
      await click('查看节点：提交采购订单')
      await card.getByRole('tab', { name: '审批', exact: true }).click()
      await expect(card.getByRole('tab', { name: '全部分支', selected: true })).toBeVisible()
      await card.getByRole('tab', { name: '驳回', exact: true }).click()
      await expect(card.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
      await expect(editor.locator('[data-design-edge][data-highlighted][data-edge-to$=":reject_purchase_order"]')).toHaveCount(1)
      await expect(editor.locator('[data-design-edge][data-highlighted][data-edge-to$=":approve_purchase_order"]')).toHaveCount(0)
      assert(await editor.locator('[data-design-edge][data-highlighted] .erp-chain-design__edge').evaluateAll((lines) => lines.every((line) => {
        const markerId = /^url\(#(.+)\)$/.exec(line.getAttribute('marker-end'))?.[1]
        const arrow = document.getElementById(markerId)?.querySelector('path')
        return arrow && getComputedStyle(arrow).fill === getComputedStyle(line).stroke
      })), '所选审批路径的线条与箭头使用同一高亮色')
      await click('关闭画布说明')
      await search.fill('IQC')
      await search.press('Enter')
      await click('查看节点：自动建立逐行待检 IQC')
      await choose('查看一条链路交接', '质检拒绝进入处置')
      await click('适应画布全图')
      await expectCanvasFits(editor)
      await card.getByRole('button', { name: '查看对方步骤', exact: true }).click()
      await expect(editor.locator('.erp-chain-design__toolbar')).toContainText('未入库来料质检拒收')
      await search.fill('补换')
      await search.press('Enter')
      await page.goBack()
      await expect(search).toHaveValue('IQC')
      await expectCanvasFits(editor)
      await expect(card).toContainText('质检拒绝进入处置')
      await click('关闭画布说明')
      await pickRoles('品质', '仓库')
      await click('缩小画布')
      await page.reload()
      await expect(editor).toBeVisible()
      await expect(roleTrigger).toHaveAccessibleName('岗位高亮：已选 2 个岗位')
      await expectCanvasFits(editor)
      await chooseLayout(editor, '业务泳道')
      await pickRoles('仓库')
      await click('适应画布全图')
      const readWorking = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
      await chooseChainScope(page, '业务全流程地图')
      await assertOverviewReading(page, editor, assert, assertNoHorizontalOverflow)
      await expect(editor.getByRole('group', { name: '显示内容', exact: true })).toHaveCount(0)
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await assertNoHorizontalOverflow(page)
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await chooseLayout(editor, '阶段排布')
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      const beforeReload = await readWorking()
      await page.reload()
      await expect(layoutTrigger(editor)).toContainText('阶段排布')
      await expect(editor.getByRole('checkbox', { name: '异常与回接', exact: true })).toBeChecked()
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      assert.deepEqual(await readWorking(), beforeReload, '刷新恢复本页的流程范围、排布和分支')
      assert.deepEqual(writes.get(page), [], '流程阅读和模拟示例不调用业务写接口')
    },
  }
}

async function assertOverviewNeighbors(page, editor, assert, assertNoHorizontalOverflow) {
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const camera = () => canvas.locator('.erp-chain-design__surface').evaluate((element) => element.style.transform)
  const readDraft = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
  const bringIntoCanvas = (control) => expect.poll(async () => {
    const [area, box] = await Promise.all([canvas.boundingBox(), control.boundingBox()])
    if (!area || !box) return false
    if (box.y >= area.y + 8 && box.y + box.height <= area.y + area.height - 8) return true
    const dy = box.y + box.height / 2 - (area.y + area.height / 2)
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
    await page.mouse.wheel(0, dy)
    return false
  }, { message: `滚动画布可完整看到 ${control}` }).toBe(true)

  const production = '生产执行、成品入库与包装'
  const productionControl = canvas.getByRole('button', { name: `查看上下游（7）：${production}`, exact: true })
  await expect(canvas.locator('[data-overview-band]')).toHaveCount(4)
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await expect(canvas.locator('[data-design-edge] [data-readable-label]')).toHaveText(['进入生产', '包装完成'])
  await expect(canvas.locator('[data-neighbor-wire]')).toHaveCount(0)
  await expect(productionControl).toBeVisible()
  // The 640px camera can survive until the next ResizeObserver delivery.
  // Capture the restored desktop view before checking the round trip.
  await expect.poll(camera, { message: '宽屏主业务流恢复原始比例后再记录位置' }).toMatch(/scale\(1\)$/u)
  await expectCanvasFits(editor)
  const before = await readDraft()
  const overviewCamera = await camera()
  await productionControl.press('Enter')
  const panel = canvas.getByRole('region', { name: `${production}的上下游`, exact: true })
  await expect(panel).toBeVisible()
  await expect(productionControl).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('region', { name: '上游', exact: true }).getByRole('button')).toHaveCount(4)
  await expect(panel.getByRole('region', { name: '下游', exact: true }).getByRole('button')).toHaveCount(1)
  await expect(panel.locator('[data-overview-relation]')).toHaveCount(7)
  await expect(panel.locator('[data-neighbor-wire]')).toHaveCount(5)
  await expect(panel.locator('[data-neighbor-wire] [data-label-placement="inline"]')).toHaveCount(5)
  assert(await panel.evaluate((element) => {
    const current = element.querySelector('[data-neighbor-current]').getBoundingClientRect()
    const ports = new Map([...element.querySelectorAll('[data-overview-relation]')].map((port) => [port.dataset.overviewRelation, port]))
    return [...element.querySelectorAll('[data-neighbor-wire]')].every((wire) => {
      const port = ports.get(wire.dataset.neighborWire)
      const peer = port.getBoundingClientRect()
      const incoming = port.closest('[data-neighbor-side]').dataset.neighborSide === 'upstream'
      const path = wire.querySelector('.erp-chain-design__edge')
      const matrix = path.getScreenCTM()
      const start = path.getPointAtLength(0).matrixTransform(matrix)
      const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix)
      const source = incoming ? peer : current
      const target = incoming ? current : peer
      const frame = wire.querySelector('.erp-chain-design__edge-label rect')
      return !path.getAttribute('d').includes(' C ') && Math.abs(frame.getBoundingClientRect().height / matrix.a - 28) < 0.2 &&
        Math.abs(frame.rx.baseVal.value - 14) < 0.2 &&
        Math.abs(start.x - source.right) < 2 && Math.abs(end.x - target.left) < 3 &&
        start.y > source.top && start.y < source.bottom && end.y > target.top && end.y < target.bottom &&
        end.x > start.x && path.getAttribute('marker-end')
    })
  }), '普通连线按业务方向连接两侧的链路和中心卡片')
  assert(await panel.evaluate((element) => {
    const band = element.parentElement.querySelector('[data-overview-band="primary"]').getBoundingClientRect()
    return element.getBoundingClientRect().top > band.bottom
  }), '上下游面板在当前业务分组下展开')
  const details = panel.locator('[data-neighbor-selection]')
  const supply = panel.getByRole('button', { name: /合格材料供应生产/u })
  await bringIntoCanvas(supply)
  const supplyWire = panel.locator(`[data-neighbor-wire="${await supply.getAttribute('data-overview-relation')}"]`)
  await supplyWire.locator('.erp-chain-design__edge-label').click()
  await expect(supply).toHaveAttribute('aria-pressed', 'true')
  await expect(details).toContainText('合格材料供应生产')
  const exceptionTrack = panel.getByRole('region', { name: '生产异常决策与执行的异常与回接', exact: true })
  await expect(exceptionTrack.locator('[data-direction="downstream"]')).toHaveText('在制异常')
  const condition = exceptionTrack.getByRole('button', { name: /生产异常决策与执行 → 生产执行、成品入库与包装/u })
  await expect(condition).toHaveAttribute('data-direction', 'upstream')
  await bringIntoCanvas(condition)
  await condition.click()
  await expect(details).toContainText('让步原批或返工重做新批按条件继续；报废原批终止')
  await expect(canvas.locator('[data-overview-endpoint]')).toHaveCount(2)
  await expect(canvas.locator('[data-design-node="map:production_exception"]')).toHaveAttribute('data-overview-endpoint', 'true')
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  assert.deepEqual(await readDraft(), before, '阅读上下游不改阅读位置')
  const otherSteps = panel.getByRole('button', { name: '查看对方步骤', exact: true })
  await bringIntoCanvas(otherSteps)
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-local-relations.png`, animations: 'disabled' })
  }
  const panelCamera = await camera()
  await otherSteps.click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
  await expect(editor.getByRole('button', { name: '流程范围：生产异常决策与执行', exact: true })).toBeVisible()
  await page.goBack()
  await expect(condition).toHaveAttribute('aria-pressed', 'true')
  await expect(otherSteps).toBeFocused()
  await expect.poll(camera).toBe(panelCamera)
  await otherSteps.press('Escape')
  await expect(panel).toBeHidden()
  await expect(productionControl).toBeFocused()
  await expect.poll(camera).toBe(overviewCamera)
  assert.deepEqual(await readDraft(), before, '返回与收起保留阅读位置')

  await productionControl.press('Enter')
  await condition.press('Enter')
  const switchLayout = editor.locator('[data-diagram-layout-action="toggle"]')
  for (const direction of ['TB', 'LR']) {
    await switchLayout.press('Enter')
    await expect(canvas).toHaveAttribute('data-direction', direction)
    await expect(productionControl).toHaveAttribute('aria-expanded', 'true')
    await expect(condition).toHaveAttribute('aria-pressed', 'true')
    await expect(details).toBeInViewport({ ratio: 0.9 })
    await expect(switchLayout).toBeFocused()
    await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  }
  await otherSteps.press('Escape')
  await expect(panel).toBeHidden()
  await expect(productionControl).toBeFocused()
  await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.setViewportSize({ width: 705, height: 985 })
  const fitWidth = editor.getByRole('button', { name: '适配画布宽度', exact: true })
  await fitWidth.click()
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  const purchase = canvas.getByRole('button', { name: '查看上下游（7）：采购下单到入库应付', exact: true })
  await bringIntoCanvas(purchase)
  await purchase.click()
  const purchasePanel = canvas.getByRole('region', { name: '采购下单到入库应付的上下游', exact: true })
  const replacement = purchasePanel.getByRole('button', { name: /采购拒收处置 → 采购下单到入库应付/u })
  await bringIntoCanvas(replacement)
  await replacement.click()
  await expect(purchasePanel.locator('[data-neighbor-selection]')).toContainText('补换待收重新进入收货与检验')
  await bringIntoCanvas(purchasePanel.getByRole('button', { name: '查看对方步骤', exact: true }))
  await assertNoHorizontalOverflow(page)
  await page.setViewportSize({ width: 465, height: 985 })
  await expect(purchasePanel.locator('.erp-chain-design__neighbor-lines')).toBeHidden()
  assert(await purchasePanel.evaluate((element) => {
    const upstream = element.querySelector('[data-neighbor-side="upstream"]').getBoundingClientRect()
    const current = element.querySelector('[data-neighbor-current]').getBoundingClientRect()
    const downstream = element.querySelector('[data-neighbor-side="downstream"]').getBoundingClientRect()
    return upstream.bottom < current.top && current.bottom < downstream.top && element.scrollWidth <= element.clientWidth + 1
  }), '窄屏纵向列出上游、当前链路和下游')
  await page.setViewportSize({ width: 705, height: 985 })
  await replacement.press('Escape')
  await expect(purchase).toBeFocused()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
  const fullCamera = await camera()
  await editor.getByRole('button', { name: '放大画布', exact: true }).click()
  await expect.poll(camera).not.toBe(fullCamera)
  const zoomedCamera = await camera()
  const productionSteps = canvas.getByRole('button', { name: `查看步骤：${production}`, exact: true })
  await productionSteps.click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'all')
  await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline')
  await page.goBack()
  await expect(productionSteps).toBeFocused()
  await expect.poll(camera).toBe(zoomedCamera)
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
}

async function assertOverviewReading(page, editor, assert, assertNoHorizontalOverflow) {
  await page.setViewportSize({ width: 1280, height: 720 })
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const purchase = '采购下单到入库应付'
  const purchaseCard = canvas.getByRole('button', { name: `查看步骤：${purchase}`, exact: true })
  const cards = canvas.locator('[data-overview-card]')
  await expect(cards).toHaveCount(11)
  await page.evaluate((key) => {
    const saved = JSON.parse(sessionStorage.getItem(key))
    saved.presentation.layers = ['mainline', 'supply', 'exception', 'correction', 'impact']
    saved.map.expandedChains = ['purchase_to_inventory', 'purchase_quality_disposition', 'production_to_inventory']
    sessionStorage.setItem(key, JSON.stringify(saved))
  }, readingKey)
  await page.reload()
  await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
  await expect(canvas.getByRole('button', { name: /^(展开|收起)步骤：/u })).toHaveCount(0)
  await expect(editor.getByRole('group', { name: '显示内容', exact: true })).toHaveCount(0)
  await expect(editor.getByRole('group', { name: '展开一步', exact: true })).toHaveCount(0)
  const band = canvas.locator('[data-overview-band]')
  await expect(band).toHaveCount(4)
  assert(await band.evaluateAll((bands) => bands.every((node) => {
    return getComputedStyle(node).boxShadow === 'none' &&
      ['::before', '::after'].every((part) => ['none', 'normal'].includes(getComputedStyle(node, part).content))
  })), '分组使用平面底色和边框')
  assert(await cards.evaluateAll((cards) => cards.every((card) => {
    const label = card.querySelector('.erp-chain-design__node-body')
    const title = label.querySelector('strong').getBoundingClientRect()
    const body = label.getBoundingClientRect()
    const bounds = card.getBoundingClientRect()
    const trigger = card.querySelector('[data-overview-neighbors-trigger]')
    const related = trigger.getBoundingClientRect()
    return Math.abs(body.right - related.left) < 1 && Math.abs(body.top - related.top) < 1 &&
      Math.abs(body.height - related.height) < 1 && title.right < related.left &&
      related.right <= bounds.right && related.bottom <= bounds.bottom &&
      parseFloat(getComputedStyle(trigger).borderInlineStartWidth) > 0
  })), '卡片左侧进入链路，右侧是等高的上下游点击区')
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/overview-main-lines.png`, animations: 'disabled' })
  }

  await purchaseCard.click()
  // Opening a different chain from the overview starts in node detail.
  await expect(canvas).toHaveAttribute('data-view-mode', 'all')
  await expect(grainControl(editor).getByRole('radio', { checked: true })).toHaveAccessibleName('节点明细')
  await expect(editor.getByRole('button', { name: `流程范围：${purchase}`, exact: true })).toBeVisible()
  await expect(canvas.getByRole('button', { name: '查看节点：登记采购到货实点', exact: true })).toHaveCount(1)
  await expect(canvas.getByRole('button', { name: '查看节点：创建采购拒收处置', exact: true })).toHaveCount(0)
  await expect(band).toHaveCount(0)
  await expect(cards).toHaveCount(0)
  await page.goBack()
  await expect(purchaseCard).toBeFocused()
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await assertNoHorizontalOverflow(page)
}

async function assertCompactExplorerLayout(page, editor, assert, assertNoHorizontalOverflow) {
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const canvasGeometry = () => canvas.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height }
  })
  const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
  const list = editor.getByLabel('匹配节点', { exact: true })
  const readViews = () => page.evaluate((key) => ({
    durable: localStorage.getItem(key), working: sessionStorage.getItem(key),
  }), workingKey)
  const original = await readViews()
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 816 })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
    await waitForFiniteAnimations(page, { selector: '.erp-chain-design__canvas-bar' })
    const rows = await editor.evaluate((root) => {
      const box = (selector) => root.querySelector(selector).getBoundingClientRect()
      const header = box('.erp-dev-page-header')
      const tools = box('[aria-label="链路探索工具"]')
      const search = box('[aria-label="链路探索工具"] .erp-search-input')
      const scope = box('[data-picker="scope"].erp-chain-design__picker-trigger')
      const display = box('.erp-chain-design__granularity')
      const displayElement = root.querySelector('.erp-chain-design__grain-card small')
      const role = box('[data-picker="role"].erp-chain-design__picker-trigger')
      const actions = box('.erp-chain-design__canvas-actions')
      const graph = box('.erp-chain-design__viewport')
      const actionRow = root.querySelector('[aria-label="显示内容与画布操作"]')
      const actionBounds = actionRow.getBoundingClientRect()
      const controls = [...actionRow.children].map((item) => item.getBoundingClientRect())
      return {
        pickersFit: [...root.querySelectorAll('.erp-chain-design__picker-trigger')].every((button) =>
          button.getBoundingClientRect().right <= button.parentElement.getBoundingClientRect().right + 1
        ),
        searchInContentToolbar: header.bottom <= tools.top && search.top >= tools.top &&
          search.bottom <= tools.bottom && search.left >= tools.left && search.right <= tools.right,
        scopeInContentToolbar: scope.top >= tools.top && scope.bottom <= tools.bottom && scope.right <= tools.right,
        sharedViewRow: display.top < role.bottom && role.top < display.bottom,
        sharedActionRow: controls.every((item, index) =>
          Math.abs((item.top + item.bottom) - (actions.top + actions.bottom)) <= 2 &&
          item.left >= actionBounds.left && item.right <= actionBounds.right + 1 &&
          (index === 0 || controls[index - 1].right <= item.left)
        ),
        actionsAboveGraph: actions.bottom <= graph.top + 1,
        actionsBelowSettings: actions.top >= Math.max(scope.bottom, display.bottom, role.bottom),
        lastControlGap: graph.top - actions.bottom,
        diagramControlsHeight: graph.top - tools.bottom,
        canvasHeight: graph.height,
        captionLine: parseFloat(getComputedStyle(displayElement).lineHeight),
      }
    })
    assert(rows.pickersFit, `${width}px 范围和岗位按钮不压住相邻控件`)
    assert(rows.searchInContentToolbar, `${width}px 链路搜索在页头下方的正文工具栏完整显示`)
    assert(rows.scopeInContentToolbar, `${width}px 链路范围与搜索位于页面筛选区`)
    assert(rows.sharedViewRow, `${width}px 展示粒度及岗位高亮同排可用`)
    assert(rows.sharedActionRow, `${width}px 显示内容、用途与画布操作同排且互不遮挡`)
    assert(rows.actionsAboveGraph && rows.lastControlGap <= 8, `${width}px 画布操作紧贴图的上边界`)
    assert(rows.actionsBelowSettings, '画布操作位于阅读设置下方')
    assert(rows.diagramControlsHeight <= 95 + rows.captionLine && rows.canvasHeight >= 500,
      `${width}px 看图设置保持紧凑，首屏留出至少 500px 画布，实测 ${JSON.stringify(rows)}`)
  }
  await page.setViewportSize({ width: 1920, height: 816 })
  await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeHidden()
  await expect(search).toBeVisible()
  const usedWidth = () => canvas.evaluate((element) => ({
    canvas: element.getBoundingClientRect().width,
    workspace: element.closest('.erp-chain-design__workspace').clientWidth,
  }))
  await expect.poll(async () => {
    const { canvas, workspace } = await usedWidth()
    return Math.abs(canvas - workspace)
  }, { message: '初始画布占满工作区' }).toBeLessThanOrEqual(2)
  await search.press('Enter')
  await expect(list).toBeVisible()
  await expect.poll(async () => {
    const { canvas, workspace } = await usedWidth()
    return workspace - canvas
  }, { message: '打开节点库后为右侧结果留出空间' }).toBeGreaterThan(250)
  await verifyReadingDivider(page, '调整节点查找结果宽度', { right: true })
  const initial = await canvas.boundingBox()
  assert(initial.height >= 560, '常见桌面窗口保留至少 560px 画布，容纳入口及范围两行页头')
  const libraryBox = await editor.getByRole('complementary', { name: '业务节点查找结果', exact: true }).boundingBox()
  const libraryWidth = libraryBox.width
  assert(libraryBox.x >= initial.x + initial.width - 1, '搜索结果在画布右侧展开')
  const visibleItems = await list.evaluate((element) => {
    const area = element.getBoundingClientRect()
    return [...element.children].filter((node) => {
      const box = node.getBoundingClientRect()
      return box.top >= area.top && box.bottom <= area.bottom
    }).length
  })
  assert(visibleItems >= 5, '节点库首屏完整展示至少五项，并保留原字号和搜索筛选')
  await search.fill('采购')
  await search.press('Enter')
  await list.evaluate((element) => { element.scrollTop = 160 })
  const scrollTop = await list.evaluate((element) => element.scrollTop)
  await editor.getByRole('button', { name: '收起查找结果', exact: true }).click()
  await expect(search).toBeVisible()
  await expect(list).toBeHidden()
  await expect.poll(async () => (await canvas.boundingBox()).width,
    { message: '收起节点库把横向空间交还画布' }).toBeGreaterThanOrEqual(initial.width + libraryWidth - 1)
  await search.press('Enter')
  await expect(search).toHaveValue('采购')
  assert.equal(await list.evaluate((element) => element.scrollTop), scrollTop, '展开后保留节点库滚动位置')
  await search.fill('')
  await search.press('Enter')
  await list.evaluate((element) => { element.scrollTop = 0 })
  for (const size of [
    { width: 1920, height: 816 },
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(size)
    await assertNoHorizontalOverflow(page)
    await expect(editor.getByRole('button', { name: '导出当前范围', exact: true })).toBeInViewport()
    const beforeLegend = await canvasGeometry()
    const trigger = editor.getByRole('button', { name: '图例与操作说明', exact: true })
    await trigger.click()
    const legend = editor.getByRole('dialog', { name: '画布图例', exact: true })
    await expect(legend).toBeVisible()
    await expect(legend.locator('[data-current-legend] [data-type]')).not.toHaveCount(0)
    await expect(legend.locator('[data-complete-legend]')).toHaveCount(0)
    await legend.getByText('查看完整图例', { exact: true }).click()
    await expect(legend.locator('[data-complete-legend] [data-type]')).toHaveCount(9)
    const bounds = await legend.boundingBox()
    assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= size.width && bounds.y + bounds.height <= size.height, '图例一键可看且不超出窗口')
    assert.deepEqual(await canvasGeometry(), beforeLegend, '打开图例不挤动画布；短窗口滚动不改变文档内布局')
    await legend.press('Escape')
    await expect(legend).toBeHidden()
    await expect(trigger).toBeFocused()
  }
  assert.deepEqual(await readViews(), original, '布局收起、搜索、图例和窗口变化保留当前探索记录')
  await page.setViewportSize({ width: 1920, height: 1080 })
}

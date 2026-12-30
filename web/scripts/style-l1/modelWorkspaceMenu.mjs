import { expect } from 'playwright/test'
import { measureWorkbenchAreas } from './pageLayoutAreas.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { composition } from '../../src/dev-workbench/config/devModelIndex.mjs'
import { modelLibrary } from '../../src/dev-workbench/config/devModelLibrary.mjs'
import { modelDirectoryCounts } from '../../src/dev-workbench/config/devBusinessComposition.mjs'
import { archiveDetail } from '../../src/dev-workbench/config/devNodeArchive.mjs'
import { directoryCanvasLocation, directoryUseURL } from '../../src/dev-workbench/config/devModelWorkspace.mjs'
import { devFlowExplorerChainURL } from '../../src/dev-workbench/config/devRoutes.mjs'
import { approvalDefinitionURL, decisionRuleURL, stateRuleURL } from '../../src/dev-workbench/pages/devFlowStateQuery.mjs'

export async function selectModelTool(page, label) {
  const map = ['17 环节履约总图', '11 链跨链交接'].includes(label)
  const directory = label === '节点契约字典'
  const group = page.getByRole('tablist', { name: '业务地图视图', exact: true })
  const primary = group.getByRole('tab', {
    name: directory ? /^L2 节点契约字典/u : map ? 'L0 订单履约全景' : 'L1 业务链与推演 (11 链)',
    exact: true,
  })
  if ((await primary.getAttribute('aria-selected')) !== 'true') await primary.click()
  await expect(primary).toHaveAttribute('aria-selected', 'true')
  const header = page.locator('.erp-dev-page-header__navigation').filter({ has: group })
  await expect(header.getByRole('tablist')).toHaveCount(1)
  // L0 页头先于按需加载的正文切换，等操作区挂载再检查页签。
  const toolbar = (map ? page.locator('.erp-model-page') : page).locator('[data-workbench-area="operations"]')
  if (map) await toolbar.waitFor({ state: 'visible', timeout: 15_000 })
  const section = toolbar.getByRole('tablist', { name: '建模内容', exact: true })
  if (directory) {
    await expect(section).toHaveCount(0)
    await expect(toolbar.getByRole('button', { name: /^建模分类：/u })).toBeVisible()
  } else {
    await expect(section).toHaveClass(/erp-navigation-tabs--boxed/u)
    await expect(section.getByRole('tab')).toHaveText(map ? ['17 环节履约总图', '11 链跨链交接'] : ['阶段路线', '节点拓扑'])
    const item = section.getByRole('tab', { name: label, exact: true })
    await item.click()
    await expect(item).toHaveAttribute('aria-selected', 'true')
  }
  await expect(page.getByRole('dialog', { name: '全部功能' })).toHaveCount(0)
}

// 按当前登记核对每个实际地址，禁止只到目录、定位相邻对象或跳到 ERP。
export async function verifyArchiveLinks(root) {
  await expect(root.locator('[formaction], [role="link"]:not(a), .erp-model-bridge a, .erp-model-binding a')).toHaveCount(0)
  const id = await root.evaluate((element) => element.closest('[data-selected-node]').dataset.selectedNode)
  const entry = composition.get(id)
  const { target, mode } = directoryCanvasLocation(modelLibrary, entry.node, modelDirectoryCounts(modelLibrary))
  const { approvals, changes, tables, model } = archiveDetail(DEV_FLOW_STATE_CATALOG, modelLibrary, composition, entry)
  const allowed = new Set([
    devFlowExplorerChainURL(target.chainKey, target.id, mode),
    ...entry.uses.map(directoryUseURL),
    ...approvals.map(({ flow, step }) => approvalDefinitionURL(flow, step.key)),
    ...tables.map(({ value }) => decisionRuleURL(value.key)),
    ...changes.map(({ value }) => stateRuleURL(value.flow.key, { transition: value.key })),
    ...[...model.states.before, ...model.states.after].map((s) => stateRuleURL(s.machineKey, { state: s.stateKey })),
    ...entry.node.machineKeys.map((key) => stateRuleURL(key)),
  ])
  const links = await root.locator('a, [href]').evaluateAll((items) => items.map((item) => item.getAttribute('href')))
  expect(links.filter((href) => !allowed.has(href)), id).toEqual([])
}

export async function verifyNodeSlice(root, label) {
  await expect(root.getByRole('group', { name: '节点查阅方式' })).toHaveCount(0)
  await expect(root.locator('[data-graph-status]:not([data-graph-status="rendered"])')).toHaveCount(0)
  const report = await root.evaluate(measureWorkbenchAreas, { panesOnly: true })
  expect(report.errors, label).toEqual([])
}

export async function verifyNodeRelations(root, label) {
  const views = root.getByRole('group', { name: '节点关系图', exact: true })
  await expect(views.getByRole('button', { name: '办理路径', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(root.getByRole('region', { name: '输入、办理与结果', exact: true })).toBeVisible()
  await verifyNodeSlice(root, label)
  const relations = views.getByRole('button', { name: '任务与单据', exact: true })
  await relations.click()
  await expect(relations).toHaveAttribute('aria-pressed', 'true')
  await expect(root.getByRole('region', { name: '任务与单据关系图' })).toHaveCount(1)
  await expect(root.getByRole('region', { name: '任务与单据关系图', exact: true })).toBeVisible()
  await expect(root.locator('[data-business-flow]')).toHaveCount(1)
  await verifyNodeSlice(root, label)
}

export async function chooseNodeObject(root, label, option, count) {
  const trigger = root.getByRole('button', { name: new RegExp(`^${label}：`, 'u') })
  if (typeof option === 'string' && await trigger.getAttribute('aria-label') === `${label}：${option}`) return
  await trigger.click()
  const popup = root.page().getByRole('dialog', { name: `选择${label}`, exact: true })
  const items = popup.locator('button[aria-pressed]')
  if (count) await expect(items).toHaveCount(count)
  const item = typeof option === 'number' ? items.nth(option) : popup.getByRole('button', { name: option, exact: true })
  const text = await item.locator('.erp-filter-chip__label').innerText()
  await item.click()
  await expect(trigger).toHaveAccessibleName(`${label}：${text}`)
}

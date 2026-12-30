import { readdirSync, readFileSync } from 'node:fs'
import { expect } from 'playwright/test'
import { domainTools } from './devWorkspaceNavigation.mjs'
import { wireConflicts, wireSegments } from '../../src/common/components/diagram/wireGeometry.mjs'
import { chooseDiagramOverview } from './diagramViewControlsAssertions.mjs'
import { DEV_WEB_INSTANCE_PATH } from '../devWebInstance.mjs'
import { GEMINI_DELEGATION_API, SUBAGENT_POLICY_API } from '../../src/dev-workbench/config/devSubagentPolicy.mjs'
import { assertHighlightedEdge, readEdgeLabelPaint } from './mermaidGraphAssertions.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { measureWorkbenchAreas, workbenchAreas } from './pageLayoutAreas.mjs'
import { readPageMetrics } from './pageLayoutMetrics.mjs'
import { selectAppearance } from './devWorkbenchThemeScenarios.mjs'
import { setDensity } from './tableDensity.mjs'
import { assertMermaidCentered, assertMermaidFits, assertMermaidZoomMode, waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import { verifyLegendDivider, verifyReadingDivider } from './splitDividerAssertions.mjs'
import { CHAT_EFFORTS, COLLABORATION_SKILL, readAgentRoles } from '../../src/dev-workbench/config/devProjectSkillsRoles.mjs'
import { AGENT_ROLES_LOCATION, HARNESS_LOCATION } from '../../src/dev-workbench/config/devWorkspaceDocumentViews.mjs'
import { extractMarkdownHeadings } from '../../src/common/components/markdown/anchors.mjs'
import { inspectProjectSkillExecutionGuides, PROJECT_SKILL_STEP_FIELDS } from '../../src/dev-workbench/config/devProjectSkills.mjs'

const renderedText = (source) => source
  .replace(/`([^`]+)`/gu, '$1')
  .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')

const sourceFor = (skill) => readFileSync(new URL(`../../../${skill.sourcePath}`, import.meta.url), 'utf8')
const copyName = '复制调用名称'

async function verifyAreas(page, mode = 'light', empty = false) {
  const root = page.locator('.erp-dev-workspace-page')
  await expect.poll(() => root.evaluate(measureWorkbenchAreas, { selectors: workbenchAreas, mode })
    .then(({ kinds, errors }) => ({ kinds, errors }))).toEqual({
    kinds: empty ? ['title', 'content'] : ['title', 'operations', 'content'], errors: [],
  })
}

async function verifyHarness(page, assertNoHorizontalOverflow) {
  const header = page.locator('.erp-dev-page-header')
  const tabs = header.getByRole('tablist', { name: 'Agent 规范与约束视图', exact: true })
  const tab = (name) => tabs.getByRole('tab', { name, exact: true })
  const catalog = tab('项目 Skill')
  const mapping = tab('CLI 与门禁映射')
  const table = page.getByRole('table', { name: 'CLI 与门禁映射', exact: true })
  const rows = table.locator('tbody tr')
  const detail = page.getByRole('dialog', { name: '核验与查证' })
  const search = page.getByRole('searchbox', { name: '搜索约束与门禁' })
  const filters = page.getByRole('group', { name: '按约束领域筛选' })
  const close = detail.getByRole('button', { name: '关闭核验与查证' })
  expect((await domainTools(page)).find((item) => item.current)?.label).toBe('Agent 规范与约束')
  await expect(header.getByRole('heading', { level: 1 })).toHaveText('Agent 规范与约束')
  await expect(tabs.getByRole('tab')).toHaveText(['项目 Skill', '项目规则', 'Agent 分工', 'CLI 与门禁映射'])
  await expect(page.locator('.erp-dev-document-workspace__subnav')).toHaveCount(0)
  await verifyAreas(page)
  await catalog.press('ArrowRight')
  await expect(tab('项目规则')).toBeFocused()
  await expect(page.getByRole('table', { name: '项目规则对照' })).toBeVisible()
  await verifyAreas(page)
  await tab('项目规则').press('ArrowRight')
  await expect(tab('Agent 分工')).toHaveAttribute('aria-selected', 'true')
  await tab('Agent 分工').press('ArrowRight')
  await expect(mapping).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(new URL(HARNESS_LOCATION, page.url()).href)
  await expect(rows).toHaveCount(10)
  await expect(rows.locator('button, a')).toHaveCount(0)
  await verifyAreas(page)
  await page.getByRole('button', { name: '核验说明' }).click()
  await expect(page.getByText('CLI 契约与门禁 Harness', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '核验说明' }).click()
  await rows.first().click()
  await expect(detail.locator('code')).toHaveText('node scripts/qa/business-map.mjs --rules')
  await expect(detail.getByRole('link', { name: '业务节点五元组' })).toHaveAttribute('href', /#node-paradigm-and-formula$/u)
  await expect(rows.filter({ hasText: '视图唯一归属与反冗余' })).toHaveCount(1)
  const parityRow = rows.filter({ hasText: '建模与 ERP 六维映射' })
  await parityRow.click()
  await expect(detail).toContainText('六维映射审计')
  await close.click()
  await expect(parityRow).toBeFocused()
  await filters.getByText('业务建模', { exact: true }).click()
  await expect(rows).toHaveCount(4)
  await search.fill('ERP-parity')
  await expect(rows).toHaveCount(2)
  const formula = rows.filter({ hasText: '业务公式与计算口径' })
  await formula.press('Enter')
  await expect(detail).toContainText('公式审计')
  const position = page.url()
  const query = new URL(position).searchParams
  expect([query.get('domain'), query.get('q'), query.get('check')]).toEqual(['model', 'ERP-parity', 'formulas'])
  await page.reload()
  await expect(search).toHaveValue('ERP-parity')
  await expect(detail).toContainText('公式审计')
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => { window.copiedHarnessCommand = text }
  })
  await detail.getByRole('button', { name: '复制命令' }).click()
  expect(await page.evaluate(() => window.copiedHarnessCommand)).toBe('node scripts/qa/business-map.mjs --erp-parity')
  const evidence = detail.getByRole('link', { name: '查看同源真源核对' })
  await evidence.click()
  await expect(page.locator('[data-model-review="truth"]')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(position)
  await expect(evidence).toBeFocused()
  await expect(search).toHaveValue('ERP-parity')
  await detail.press('Escape')
  await expect(formula).toBeFocused()
  await catalog.click()
  await expect(page).toHaveURL(new URL('/__dev/project-skills', page.url()).href)
  await mapping.click()
  await expect(search).toHaveValue('ERP-parity')
  await expect(rows).toHaveCount(2)
  await search.fill('无匹配的命令')
  await expect(page.getByText('没有匹配的约束或门禁', { exact: true })).toBeVisible()
  await verifyAreas(page)
  await page.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(rows).toHaveCount(10)
  await selectAppearance(page, 'dark', 'blue')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await verifyAreas(page, 'dark')
    const migration = rows.filter({ hasText: '数据库 Schema' })
    await migration.press('Space')
    await expect(detail.locator('code')).toHaveText(['bash scripts/qa/db-guard.sh', 'make -C server migrate_check'])
    await assertNoHorizontalOverflow(page, `CLI 与门禁映射 ${width}`)
    await close.click()
    await expect(migration).toBeFocused()
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  for (const [label, selector] of [
    ['项目规则', '.erp-project-rules__table'], ['Agent 分工', '.erp-dev-skills-roles__table'], ['项目 Skill', '.erp-dev-skills__workspace'],
  ]) {
    await tab(label).click()
    await page.locator(selector).waitFor()
    await verifyAreas(page, 'dark')
  }
  await selectAppearance(page, 'light', 'blue')
  const globalSearchButton = header.getByRole('button', { name: '打开全局搜索', exact: true })
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true })
  const globalField = dialog.getByRole('searchbox', { name: '搜索控制台', exact: true })
  await globalSearchButton.click()
  for (const [term, destination] of [['AI 工程约束', ''], ['工程规范与 Skill', ''], ['AGENTS.md', '?view=rules'],
    ['子代理', '?view=agent-roles'], ['CLI Harness', '?view=harness']]) {
    await globalField.fill(term)
    await expect(dialog.locator(`a[href="/__dev/project-skills${destination}"]`)).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  // 延迟真实响应，分别核对无操作的读取态、失败恢复以及不依赖 Skill 服务的静态映射。
  const api = '**/__dev/api/project-skills'
  let release
  const pending = new Promise((resolve) => { release = resolve })
  await page.route(api, async (route) => {
    await pending
    await route.fulfill({ status: 503, body: '{}' })
  }, { times: 1 })
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('.erp-dev-skills__state').waitFor()
    await verifyAreas(page, 'light', true)
  } finally {
    release()
  }
  await expect(page.getByRole('alert').filter({ hasText: '项目 Skill 暂时无法读取' })).toBeVisible()
  await verifyAreas(page)
  await mapping.click()
  await expect(rows).toHaveCount(10)
  await verifyAreas(page)
  await catalog.click()
  await expect(page.locator('.erp-dev-skills__workspace')).toBeVisible()
}

async function openTopic(page, name, topic, params = {}) {
  const query = new URLSearchParams({ skill: `plush-${name}`, topic, ...params })
  await page.goto(new URL(`/__dev/project-skills?${query}`, page.url()).href)
}

const routeEnd = (page, outcome) =>
  page.locator(`g.node[data-skill-route-end="${outcome}"]`)

const routeNode = (page, label) =>
  page.locator(`g.node[data-skill-route="active"][aria-label*="${label}"]`)

async function verifyCondition(page, condition, result, endpoint) {
  const button = page.getByRole('region', { name: '执行流程', exact: true })
    .getByRole('button', { name: condition, exact: true })
  await button.click()
  await expect(button).toHaveAttribute('data-skill-route', 'active')
  const target = routeEnd(page, result)
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  await expect(target).toHaveAttribute('aria-label', new RegExp(endpoint, 'u'))
  await expect(page.getByRole('region', { name: '执行步骤详情' }).getByRole('heading')).toContainText(endpoint)
}

async function verifyFit(page, graph, assert) {
  await chooseDiagramOverview(graph.locator('[data-diagram-zoom-action="fit-all"]'))
  await waitForFiniteAnimations(page, { selector: '.erp-dev-skills__workspace' })
  await waitForMermaidFit(page, graph)
  await assertMermaidZoomMode(graph, assert, 'fit-all')
  await assertMermaidFits(graph, assert)
  await assertMermaidCentered(graph, assert)
}

async function verifyReadableGraph(page, graph, assert, label) {
  await verifyFit(page, graph, assert)
  // 全图检查和用户主动恢复原生字号分别取证。
  await graph.locator('[data-diagram-zoom-action="reset"]').click()
  await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'reset')
  const reading = await graph.locator('.erp-markdown-mermaid__canvas > svg').evaluate((svg) => {
    const labels = [...svg.querySelectorAll('g.node text, g.edgeLabel text')]
      .filter((text) => text.textContent.trim())
    return {
      labels: labels.length,
      scale: svg.getBoundingClientRect().width / svg.viewBox.baseVal.width,
      minHeight: Math.min(...labels.map((text) => text.getBoundingClientRect().height)),
    }
  })
  expect(reading.labels, label).toBeGreaterThan(0)
  expect(reading.scale, label).toBeCloseTo(1, 1)
  expect(reading.minHeight, label).toBeGreaterThanOrEqual(14)
  await graph.locator('[data-diagram-zoom-action="fit-all"]').click()
  await verifyFit(page, graph, assert)
  return reading.minHeight
}

async function verifyProjectRules(page, assertNoHorizontalOverflow) {
  const fixture = await installDatabaseMigrationFixture(page)
  fixture.summary.operations = [fixture.operation]
  const rules = page.getByRole('tab', { name: '项目规则', exact: true })
  const table = page.getByRole('table', { name: '项目规则对照' })
  const detail = page.getByRole('dialog', { name: '规则依据' })
  const row = table.getByRole('row').filter({ hasText: '开发库迁移' })
  const search = page.getByRole('searchbox', { name: '搜索项目规则' })
  await rules.click()
  await expect(table.getByRole('rowheader')).toHaveCount(11)
  await expect(table.getByText('需核对')).toHaveCount(0)
  await expect(table.getByText('开发库迁移')).toBeVisible()
  await expect(table.getByText('页面与交互')).toBeInViewport()
  await search.fill('人类可读 AI')
  const readability = table.getByRole('row').filter({ hasText: '全项目可读性' })
  await expect(table.getByRole('rowheader')).toHaveCount(1)
  await readability.getByRole('rowheader').click()
  await expect(detail.getByRole('link', { name: '查看完整流程' })).toHaveAttribute('href', /skill=plush-workbench-visualization&topic=visual-review&step=verify/u)
  await expect(detail.getByRole('navigation', { name: '规则关联图' }).getByRole('link', { name: '链路实测', exact: true })).toHaveAttribute('href', '/__dev/business-chain-audit')
  await detail.press('Escape')
  await expect(readability).toBeFocused()
  await search.fill('')
  await expect(table.getByRole('columnheader')).toHaveText(['场景', '按约定执行', '先确认', '禁止或暂停', '关联 Skill', '执行入口'])
  await expect(row.locator('a, button')).toHaveCount(0)
  await expect(row).toContainText('数据库迁移')
  await expect(row).toContainText('实时环境与运行操作')
  const git = table.getByRole('row').filter({ hasText: 'Git 提交与推送' })
  await git.getByRole('rowheader').click()
  await expect(detail.getByText('未关联单次回执')).toBeVisible()
  await expect(detail.getByRole('link', { name: '查看回执' })).toHaveCount(0)
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await waitForFiniteAnimations(page)
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/rule-relations.png` })
  }
  await detail.press('Escape')
  await expect(detail).toBeHidden()
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await waitForFiniteAnimations(page)
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/project-rules.png` })
  }
  await page.getByRole('group', { name: '按工程场景筛选' }).getByText('验证与交付').click()
  await expect(table.getByRole('rowheader')).toHaveCount(4)
  await search.fill('恢复演练')
  await expect(table.getByRole('rowheader')).toHaveCount(1)
  await row.press('Enter')
  await expect(detail.getByText('核对共享开发库风险', { exact: true })).toBeVisible()
  const relation = detail.getByRole('navigation', { name: '规则关联图' })
  await expect(relation.getByRole('link', { name: '数据库迁移', exact: true })).toHaveAttribute('href', '/__dev/database-migration')
  const skillLink = detail.getByRole('link', { name: '查看完整流程' })
  await expect(skillLink).toHaveAttribute('href', /skill=plush-operations-governance&topic=release&step=ready/u)
  await expect(detail.locator('a[href*="skill=plush-operations-governance"][href*="step=ready"]')).toHaveCount(1)
  await expect(relation.getByRole('listitem')).toHaveCount(5)
  await expect(relation.getByRole('link', { name: '$plush-operations-governance' })).toHaveAttribute('href', /SKILL.md/u)
  await expect(relation.getByRole('link', { name: '查看回执' })).toHaveAttribute('href', `/__dev/database-migration?view=history&operation=${fixture.operation.id}`)
  await expect(relation.getByText('等待确认', { exact: true })).toBeVisible()
  const chapter = relation.getByRole('link', { name: '部署、迁移与收口', exact: true })
  await expect(chapter).toHaveAttribute('href', /path=AGENTS.md#/u)
  await expect(detail.getByRole('link', { name: /部署、迁移与收口 · 第 \d+ 行/u })).toHaveAttribute('href', await chapter.getAttribute('href'))
  await page.reload()
  await expect(detail.getByText('核对共享开发库风险', { exact: true })).toBeVisible()
  await detail.getByRole('link', { name: '查看完整流程' }).click()
  await expect(page.getByRole('heading', { name: '核对共享开发库风险', exact: true })).toBeVisible()
  await page.goBack()
  await expect(detail).toBeVisible()
  await detail.press('Escape')
  await expect(detail).toBeHidden()
  await expect(row).toBeFocused()
  await expect(search).toHaveValue('恢复演练')
  await search.fill('无匹配项目规则')
  await expect(page.getByText('没有匹配的项目规则', { exact: true })).toBeVisible()
  await verifyAreas(page)
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(table.getByRole('rowheader')).toHaveCount(11)
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 820 })
    await expect(row).toBeVisible()
    await assertNoHorizontalOverflow(page, `项目规则 ${width}`)
    await row.getByRole('rowheader').click()
    await expect(detail).toBeVisible()
    await expect(relation.getByText('关联 Skill', { exact: true })).toBeVisible()
    await assertNoHorizontalOverflow(page, `规则依据 ${width}`)
    await detail.getByRole('button', { name: '关闭规则依据' }).click()
    await expect(detail).toBeHidden()
  }
  expect(fixture.actions).toEqual([])
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.getByRole('tab', { name: '项目 Skill', exact: true }).click()
}

async function verifySubagentSwitch(page, assertNoHorizontalOverflow) {
  const instance = await page.request.get(new URL(DEV_WEB_INSTANCE_PATH, page.url()).href)
  const region = page.getByRole('region', { name: 'Codex 子代理全局设置' })
  const gemini = page.getByRole('region', { name: 'Gemini 调用设置' })
  if ((await instance.json()).kind !== 'plush-workbench-dev') {
    await expect(region).toHaveCount(0)
    await expect(gemini).toHaveCount(0)
    return
  }
  const operations = page.locator('[data-workbench-area="operations"]')
  const settings = page.locator('[data-workbench-area="content"]').getByRole('group', { name: '委派设置' })
  await expect(settings.getByRole('region')).toHaveCount(2)
  await expect(operations.locator('.erp-dev-subagents, h2')).toHaveCount(0)
  const endpoint = new URL(SUBAGENT_POLICY_API, page.url()).href
  const mode = (name) => region.getByRole('radio', { name, exact: true })
  const selected = async (name) => {
    await expect(mode(name)).toBeChecked()
    await expect(region.getByRole('radio', { checked: true })).toHaveCount(1)
  }
  const revision = (digit) => String(digit).repeat(32)
  const gate = new URL(GEMINI_DELEGATION_API, page.url()).href
  const allow = gemini.getByRole('switch', { name: 'Gemini 调用 Codex' })
  let state = { enabled: true, revision: revision(5) }
  const changes = []
  const gateFixture = async (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      const body = request.postDataJSON()
      expect(request.headers()['x-csrf-token']).toBe('isolated-delegation')
      expect(body).toEqual({ enabled: !state.enabled, revision: state.revision })
      changes.push(body.enabled)
      state = { enabled: body.enabled, revision: revision(5 + changes.length) }
    }
    await route.fulfill({ json: { ...state, csrfToken: 'isolated-delegation' } })
  }
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
  let local = { mode: 'on-demand', enabled: true, day: today, revision: revision(1) }
  let remote = { ...local }
  const writes = []
  let isolatedReads = 0
  const fixture = async (route) => {
    const request = route.request()
    if (request.method() === 'GET') isolatedReads += 1
    if (request.method() === 'POST') {
      const body = request.postDataJSON()
      expect(request.headers()['x-csrf-token']).toBe('isolated-session')
      expect(body.local).toBe(local.revision)
      expect(body.remote).toBe(remote?.revision ?? null)
      writes.push(body.action)
      if (body.action === 'set') {
        local = { mode: body.mode, enabled: body.mode !== 'off', day: null, revision: revision(writes.length + 1) }
        remote = writes.length === 1 ? null : { ...local }
      } else {
        remote = { ...local }
      }
    }
    await route.fulfill({ json: { local, remote, csrfToken: 'isolated-session' } })
  }
  await page.route(endpoint, fixture)
  await page.route(gate, gateFixture)
  try {
    await page.reload()
    await expect(allow).toHaveAttribute('aria-checked', 'true')
    await page.setViewportSize({ width: 1280, height: 800 })
    const before = await allow.boundingBox()
    await allow.click()
    await expect(gemini).toContainText('改用 Helium 或 Neon')
    const after = await allow.boundingBox()
    expect(Math.abs(before.x - after.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(before.y - after.y)).toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.reload()
    await expect(allow).toHaveAttribute('aria-checked', 'false')
    expect(writes).toEqual([])
    await expect(region.locator('#subagent-behavior')).toHaveText('按需委派子任务 · 仅限今天')
    await expect(region.getByRole('button')).toHaveCount(0)
    await expect(region.getByRole('heading', { name: 'Codex 子代理', exact: true })).toBeVisible()
    await expect(region.locator('.erp-dev-subagents__hint')).toHaveCount(0)
    await expect(region).not.toContainText(/子代理默认继承|Gemini 起手/u)
    const centers = await region.locator('.erp-dev-subagents__main, .erp-dev-subagents__result')
      .evaluateAll((nodes) => nodes.map((node) => node.offsetTop + node.offsetHeight / 2))
    expect(Math.abs(centers[0] - centers[1])).toBeLessThanOrEqual(1)
    await selected('按需')
    await expect(region.getByRole('radio')).toHaveCount(3)
    await expect(settings.getByRole('switch')).toHaveCount(1)
    const [codexBox, geminiBox] = await Promise.all([region.locator('[aria-label="Codex 子代理模式"]').boundingBox(), allow.boundingBox()])
    expect(Math.abs(codexBox.y + codexBox.height / 2 - geminiBox.y - geminiBox.height / 2)).toBeLessThanOrEqual(1)
    expect(codexBox.x + codexBox.width).toBeLessThan(geminiBox.x)
    await expect(region).toContainText('SSH 按需')
    expect(isolatedReads).toBeGreaterThan(0)
    await mode('关闭').press('Space')
    await expect(region).toContainText('Mac 关闭')
    await expect(region.locator('#subagent-behavior')).toHaveText('默认单代理')
    await expect(region).toContainText('SSH 未核实')
    await page.setViewportSize({ width: 390, height: 844 })
    await assertNoHorizontalOverflow(page, '子代理同步失败')
    await expect(settings.getByRole('switch')).toHaveCount(1)
    expect((await gemini.boundingBox()).y).toBeGreaterThan((await region.boundingBox()).y)
    await region.getByRole('button', { name: '重试同步' }).click()
    await expect(region).toContainText('SSH 关闭')
    await expect(region.getByRole('alert')).toHaveCount(0)
    await page.reload()
    await selected('关闭')
    await region.getByText('按需', { exact: true }).click()
    await expect(region).toContainText('SSH 按需')
    await expect(region.locator('#subagent-behavior')).toHaveText('按需委派子任务')
    await selected('按需')
    const lead = (name) => operations.getByRole('group', { name: '选择分工视图' }).getByRole('button', { name, exact: true })
    await lead('Gemini 起手').click()
    await expect(region.getByRole('heading')).toHaveText('Codex 子代理')
    await selected('按需')
    await region.getByText('火力全开', { exact: true }).click()
    await expect(region).toContainText('SSH 火力全开')
    await page.reload()
    await selected('火力全开')
    await expect(region).toContainText('Mac 火力全开')
    await assertNoHorizontalOverflow(page, '火力全开')
    await lead('Codex 起手').click()
    await selected('火力全开')
    await expect(allow).toHaveAttribute('aria-checked', 'false')
    await region.getByText('按需', { exact: true }).click()
    await selected('按需')
    await expect(region).toContainText('SSH 按需')
    expect(writes).toEqual(['set', 'retry', 'set', 'set', 'set'])
    await expect(allow).toHaveAttribute('aria-checked', 'false')
    await allow.click()
    await expect(allow).toHaveAttribute('aria-checked', 'true')
    expect(changes).toEqual([false, true])
    await lead('双端对照').click()
    await selected('按需')
  } finally {
    await page.unroute(gate, gateFixture)
    await page.unroute(endpoint, fixture)
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.reload()
  }
}

async function verifyRoleFlow(page, mode, width, assertNoHorizontalOverflow) {
  const flow = page.getByRole('figure', { name: 'Gemini 起手协作流程' })
  const brains = flow.getByRole('group', { name: '起手主脑' }).getByRole('button')
  const choices = flow.getByRole('group', { name: '协作路线' }).getByRole('button')
  const gate = flow.getByRole('region', { name: '当前阶段门禁' })
  const stage = (id) => flow.locator(`[data-graph-node="${id}"]`)
  const edge = (from, to) => flow.locator(`[data-from="${from}"][data-to="${to}"]`)
  const map = flow.locator('svg.erp-role-flow__map')
  await expect(page.getByRole('table', { name: '按任务对照协作分工' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '起手路线对照' })).toHaveCount(0)
  await expect(page.getByRole('searchbox', { name: '搜索任务', exact: true })).toHaveCount(0)
  await expect(brains).toHaveText(['Carbon 起手', 'Neon 起手'])
  await expect(brains.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(choices).toHaveText([
    '高风险与高保真（显式前置审计）', '常规实施（审施合一）', '开关关闭 / 零额度（内部梯队降级）',
  ])
  await expect(choices.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(gate.locator('dt')).toHaveText(['执行模型', '准入条件', '熔断红线', '输出交接物'])
  for (const [brainIndex, brain] of ['Carbon', 'Neon'].entries()) {
    const neon = brain === 'Neon'
    await brains.nth(brainIndex).click()
    await expect(brains.nth(brainIndex)).toHaveAttribute('aria-pressed', 'true')
    for (const [index, route] of ['audit', 'routine', 'local'].entries()) {
      const local = route === 'local'
      await choices.nth(index).click()
      await expect(choices.nth(index)).toHaveAttribute('aria-pressed', 'true')
      await expect(stage('plan')).toHaveAttribute('aria-pressed', 'true')
      await expect(gate).toContainText('连续 3 步未收口即下放')
      const expectedNodes = local ? (neon ? 3 : 4) : 7
      const expectedEdges = local ? (neon ? 3 : 4) : 8
      await expect(flow.locator('[data-graph-node]')).toHaveCount(expectedNodes)
      await expect(edge('review', local ? (neon ? 'plan' : 'local') : 'code')).toContainText('缺口打回同线程')
      await expect(flow.locator('.erp-dev-visualization__figure')).toBeVisible()
      await expect(flow.locator('[data-diagram-legend-target]')).toBeVisible()
      await expect(map).toBeVisible()
      await expect(map.locator('[data-lane]')).toHaveText(
        neon ? [/Neon/u, /Helium/u, /Codex \(Astra\)/u] : [/Carbon/u, /Neon \/ Helium/u, /Codex \(Astra\)/u]
      )
      await expect(map.locator('[data-lane]').last()).toHaveAttribute('data-inactive', String(local))
      await expect(map.locator('[data-from] path[marker-end]')).toHaveCount(expectedEdges)
      await expect(map.locator('g[data-graph-node][role="button"]')).toHaveCount(expectedNodes)
      const drawing = await map.evaluate((svg) => {
        const vb = svg.viewBox.baseVal
        const svgRect = svg.getBoundingClientRect()
        const scaleX = svgRect.width / vb.width
        const scaleY = svgRect.height / vb.height
        const wires = [...svg.querySelectorAll('[data-from] path[marker-end]')]
        const elements = [...svg.querySelectorAll('text, g[data-graph-node] rect')]
          .filter((element) => !element.closest('g[data-graph-node]') || element.tagName === 'rect')
        const boxes = elements.map((element) => element.getBoundingClientRect())
        const overlaps = boxes.some((a, i) => boxes.slice(i + 1).some((b) =>
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom))
        const clipped = elements
          .filter((element) => element.tagName === 'text')
          .some((element) => {
            const rect = element.getBoundingClientRect()
            const left = (rect.left - svgRect.left) / scaleX + vb.x
            const right = (rect.right - svgRect.left) / scaleX + vb.x
            const top = (rect.top - svgRect.top) / scaleY + vb.y
            const bottom = (rect.bottom - svgRect.top) / scaleY + vb.y
            return left < vb.x - 1 || right > vb.x + vb.width + 1 || top < vb.y - 1 || bottom > vb.y + vb.height + 1
          })
        return { overlaps, clipped, paths: wires.map((path) => path.getAttribute('d')) }
      })
      expect(drawing.overlaps).toBe(false)
      expect(drawing.clipped).toBe(false)
      expect(wireConflicts(drawing.paths.map((path) => wireSegments(path)))).toEqual([])
      if (local) {
        await expect(flow).toContainText('本路线不调用 Codex')
        await expect(stage('audit')).toHaveCount(0)
        await expect(stage('code')).toHaveCount(0)
        if (neon) {
          await expect(stage('local')).toHaveCount(0)
          await expect(gate).toContainText('Neon 直出原型')
        } else {
          await stage('local').click()
          await expect(gate).toContainText('Neon / Helium')
          await expect(gate).toContainText('关闭时不查额度')
        }
      } else {
        await expect(stage('audit')).toContainText(route === 'audit' ? '施工前源码反例审计' : '审施合一')
        await expect(edge('audit', 'code')).toContainText('无冲突放行')
        await expect(edge('audit', 'judge')).toContainText('发现硬反例停写上报')
        await expect(edge('judge', 'code')).toContainText('裁决同线程续发')
        await expect(edge('code', 'verify')).toContainText('沙箱外验证交接')
        await stage('audit').click()
        await expect(gate).toContainText('唯一真源、状态机、并发锁、事务一致性与共享控件反例')
        await stage('audit').press('Tab')
        await expect(stage('judge')).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(gate).toContainText(neon ? '手切 Carbon' : '限 1 轮，未收敛停写交负责人')
        await stage('code').press('Space')
        await expect(gate).toContainText('Helium codex-worker 零轮询')
        await expect(stage('code')).toHaveAttribute('aria-pressed', 'true')
      }
      await stage('verify').click()
      await expect(gate.locator('dd').first()).toHaveText('Helium')
      await expect(gate).toContainText('4K 实页图')
      await expect(flow.locator('[data-graph-node][aria-pressed="true"]')).toHaveCount(1)
      await expect(stage('verify')).toHaveAttribute('aria-pressed', 'true')
      await expect(stage('plan')).toHaveAttribute('aria-pressed', 'false')
      if (width >= 1440) await expect(gate).toBeInViewport({ ratio: 1 })
      await verifyAreas(page, mode)
      const failures = await flow.evaluate((root) => {
        const items = root.querySelectorAll('text, button, strong, span, dt, dd')
        return [...items].filter((item) => {
          if (parseFloat(getComputedStyle(item).fontSize) < 12) return true
          if (item instanceof SVGElement || item.closest('.ant-tooltip') ||
            item.classList.contains('erp-diagram-view-controls__trigger')) return false
          return (item.clientWidth && item.scrollWidth > item.clientWidth + 1) ||
            (item.clientHeight && item.scrollHeight > item.clientHeight + 1)
        }).map((item) => item.textContent)
      })
      expect(failures).toEqual([])
      await assertNoHorizontalOverflow(page, `协作流程 ${brain} ${mode} ${width} ${route}`)
    }
  }
}

async function verifyAgentRoles(page, snapshot, assertNoHorizontalOverflow) {
  const collaboration = snapshot.skills.find(({ name }) => name === COLLABORATION_SKILL)
  const roles = readAgentRoles(sourceFor(collaboration))
  expect(collaboration.agentRoles).toEqual(roles)
  expect(roles.tasks).toHaveLength(11)
  const tab = page.getByRole('tab', { name: 'Agent 分工', exact: true })
  const skills = page.getByRole('tab', { name: '项目 Skill', exact: true })
  await tab.click()
  await verifySubagentSwitch(page, assertNoHorizontalOverflow)
  const table = page.getByRole('table', { name: '按任务对照协作分工' })
  const search = page.getByRole('searchbox', { name: '搜索任务', exact: true })
  const filters = page.getByRole('group', { name: '选择分工视图' })
  await expect(table.getByRole('rowheader')).toHaveCount(roles.tasks.length)
  const root = page.locator('.erp-dev-workspace-page')
  const routesRegion = page.getByRole('region', { name: '起手路线对照' })
  const flowButton = page.getByRole('group', { name: '分工查阅方式' }).getByRole('button', { name: '协作流程', exact: true })
  const rulesButton = page.getByRole('button', { name: '起手与授权规则', exact: true })
  const returnButton = page.getByRole('group', { name: '分工查阅方式' }).getByRole('button', { name: '协作分工' })
  await expect(rulesButton).toBeVisible()
  await expect(returnButton).toBeVisible()
  await expect(routesRegion).toHaveCount(0)
  await expect(table.getByRole('columnheader')).toHaveText(['任务场景', 'Codex 起手', 'Gemini 起手', '网页协作（仅 Codex）'])
  await expect(table).toHaveAttribute('data-table-lines', 'appearance')
  await expect(root.getByText('11 项 · 点选行查看交接与验收依据', { exact: true })).toBeVisible()
  const refresh = root.locator(workbenchAreas.operations).getByRole('button', { name: '重新读取 Skill' })
  await expect(refresh).toHaveClass(/erp-business-toolbar-button/u)
  for (const density of ['紧凑', '标准']) {
    await setDensity(page, density)
    const areas = await root.evaluate(measureWorkbenchAreas, { selectors: workbenchAreas, mode: 'light' })
    expect(areas.kinds).toEqual(['title', 'operations', 'content'])
    expect(areas.errors).toEqual([])
    const metrics = await readPageMetrics(root, Object.values(workbenchAreas), AGENT_ROLES_LOCATION)
    expect(metrics.errors).toEqual([])
    expect(metrics.tables).toContainEqual(expect.objectContaining({
      owner: '按任务对照协作分工', type: 'native', headerCells: 4, bodyCells: 4,
    }))
    expect(metrics.buttons.length).toBeGreaterThan(0)
    const choices = page.getByRole('group', { name: '分工查阅方式' }).getByRole('button')
    await expect(choices).toHaveText(['协作分工', '协作流程', '起手与授权规则'])
    const sizes = await choices.evaluateAll((buttons) => buttons.map((button) => [button.clientHeight, button.scrollWidth <= button.clientWidth]))
    expect(sizes[0][0]).toBeGreaterThan(0)
    expect(sizes).toEqual(Array(3).fill([sizes[0][0], true]))
    await expect(table.locator('tbody tr').last()).toBeInViewport({ ratio: 1 })
  }
  const details = page.getByRole('dialog', { name: '协作交接' })
  const close = details.getByRole('button', { name: '关闭协作交接' })
  for (const mode of ['dark', 'light']) {
    await selectAppearance(page, mode, 'blue')
    for (const [width, height, count] of [[1920, 1080, 11], [1440, 900, 8], [1280, 800, 6], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await verifyAreas(page, mode)
      if (count) await expect(table.locator('tbody tr').nth(count - 1)).toBeInViewport({ ratio: 1 })
      else await expect(table.locator('tbody tr').first()).toBeInViewport()
      expect(await table.evaluate((node) => node.parentElement.scrollWidth - node.parentElement.clientWidth)).toBe(0)
      await assertNoHorizontalOverflow(page, `任务分工 ${mode} ${width}`)
      await search.fill('核心架构最终评审 Pro')
      await expect(table.getByRole('rowheader')).toHaveCount(1)
      await table.locator('tbody tr').click()
      await expect(details.getByRole('heading', { name: '核心架构最终评审' })).toBeVisible()
      await assertNoHorizontalOverflow(page, `协作交接 ${mode} ${width}`)
      await close.click()
      await expect(details).toBeHidden()
      await flowButton.click()
      await verifyRoleFlow(page, mode, width, assertNoHorizontalOverflow)
      await rulesButton.click()
      await expect(routesRegion).toBeVisible()
      await verifyAreas(page, mode)
      expect(await routesRegion.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
      await assertNoHorizontalOverflow(page, `起手与授权规则 ${mode} ${width}`)
      await returnButton.click()
      await expect(search).toHaveValue('核心架构最终评审 Pro')
      await search.fill('')
      await expect(table.getByRole('rowheader')).toHaveCount(11)
    }
    await page.setViewportSize({ width: 1920, height: 1080 })
  }
  await rulesButton.press('Enter')
  await expect(routesRegion.getByRole('table').getByRole('columnheader')).toHaveText(['核对项', 'Codex 起手', 'Gemini 起手'])
  await expect(table).toHaveCount(0)
  await expect(returnButton).toBeInViewport()
  await returnButton.press('Enter')
  await expect(returnButton).toBeFocused()
  await expect(table.locator('tbody tr').first()).toBeInViewport()
  const divider = page.getByRole('slider', { name: '调整右侧面板宽度' })
  const taskRow = (task) => table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: task.name, exact: true }) })
  const fullWidth = (await table.boundingBox()).width
  await expect(table.locator('tbody tr')).toHaveCount(roles.tasks.length)
  await expect(details).toHaveCount(0)
  await expect(divider).toHaveCount(0)
  const [first, second] = roles.tasks
  await taskRow(first).press('Enter')
  await expect(details).toContainText(first.evidence)
  await expect(details).toContainText(first.chat)
  await expect(taskRow(first)).not.toContainText(first.chat)
  await expect(details).toContainText(`${roles.model} · ${first.effort}`)
  await expect(details.locator('.erp-dev-skills-roles__signal')).toBeVisible()
  await expect(divider).toBeVisible()
  await expect(taskRow(first)).toHaveAttribute('aria-current', 'true')
  await expect(table.locator('tbody tr')).toHaveCount(roles.tasks.length)
  await expect(table.locator('td[colspan]')).toHaveCount(0)
  const left = await table.boundingBox()
  const right = await details.boundingBox()
  expect(left.x + left.width).toBeLessThan(right.x)
  expect(right.width / page.viewportSize().width).toBeCloseTo(0.35, 1)
  const tableGeometry = () => table.evaluate((node) => ({
    heights: [...node.tBodies[0].rows].map((row) => row.offsetHeight),
    top: node.getBoundingClientRect().top,
  }))
  const beforeSwitch = await tableGeometry()
  await taskRow(second).click()
  await expect(details).toHaveCount(1)
  await expect(details).toContainText(second.evidence)
  await expect(details.getByRole('heading', { name: second.name })).toBeVisible()
  await expect(taskRow(first)).not.toHaveAttribute('aria-current', 'true')
  await expect(taskRow(second)).toHaveAttribute('aria-current', 'true')
  expect(await tableGeometry()).toEqual(beforeSwitch)
  await taskRow(second).click()
  await expect(details).toBeVisible()
  const grip = await divider.boundingBox()
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await details.boundingBox()).width).toBeCloseTo(right.width - 60, 0)
  await close.click()
  await expect(details).toBeHidden()
  await expect(taskRow(second)).toBeFocused()
  await expect.poll(async () => (await table.boundingBox()).width).toBeCloseTo(fullWidth, 0)
  for (const [query, effort, count] of [['Pro', 'Pro', 4], ['Astra Pro', 'Pro', 4], ['产品 pro', 'Pro', 1], ['不介入', '不介入', 3], ['按需', '按需', 4]]) {
    await search.fill(query)
    await expect(table.locator('tbody tr td:last-child')).toHaveText(Array(count).fill(effort))
  }
  await search.fill(roles.model)
  const matching = roles.tasks.filter((task) => CHAT_EFFORTS.includes(task.effort))
  expect(matching).toHaveLength(4)
  await expect(table.getByRole('rowheader')).toHaveCount(matching.length)
  for (const task of matching) {
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: task.name, exact: true }) })
    await expect(row).toContainText(task.effort)
    await expect(row).not.toContainText(roles.model)
    const signal = row.locator('.erp-dev-skills-roles__signal')
    await expect(signal).toBeVisible()
    await expect(signal.locator('i[data-active="true"]')).toHaveCount(CHAT_EFFORTS.indexOf(task.effort) + 1)
  }
  await taskRow(first).click()
  await expect(details).toContainText(first.name)
  await expect.poll(async () => (await details.boundingBox()).width).toBeCloseTo(right.width - 60, 0)
  await search.fill('验收')
  // 同时命中任务名和职责中的「验收条件」。
  await expect(table.getByRole('rowheader')).toHaveText([
    /需求梳理与产品规划.*产品/u, /高保真交互原型与视觉验收.*产品/u, /代码梳理与任务拆解.*工程/u,
  ])
  await expect(details).toHaveCount(0)
  await filters.getByRole('button', { name: 'Codex 起手' }).click()
  await expect(table.getByRole('rowheader')).toHaveCount(3)
  const review = roles.tasks.find(({ name }) => name.includes('视觉验收'))
  await taskRow(review).click()
  await expect(details).toContainText(review.name)
  await rulesButton.click()
  await expect(details).toHaveCount(0)
  await returnButton.click()
  await expect(details).toContainText(review.name)
  await flowButton.click()
  await expect(details).toHaveCount(0)
  await expect(page.getByRole('figure', { name: 'Gemini 起手协作流程' })).toBeVisible()
  await rulesButton.click()
  await expect(page.getByRole('figure', { name: 'Gemini 起手协作流程' })).toHaveCount(0)
  await expect(details).toHaveCount(0)
  await returnButton.click()
  await expect(returnButton).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => details.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true)
  await expect(search).toHaveValue('验收')
  await expect(taskRow(review)).toHaveAttribute('aria-current', 'true')
  await expect(details).toContainText(review.evidence)
  const planning = first
  await taskRow(planning).click()
  await expect(taskRow(planning)).toHaveAttribute('aria-current', 'true')
  await expect(details).toContainText(planning.evidence)
  await skills.click()
  await tab.click()
  await expect(details).toContainText(planning.recovery)
  await page.reload()
  await expect(search).toHaveValue('验收')
  await expect(details).toContainText(planning.end)
  await rulesButton.click()
  const rules = root.locator('.erp-dev-skills-roles__notice')
  await expect(rules).toBeVisible()
  for (const [label, rule] of [
    ['Codex 模型', roles.codexRule],
    ['Gemini 模型', roles.geminiRule],
    ['调用边界', roles.boundaryRule],
  ]) {
    await expect(rules.getByText(label, { exact: true })).toBeVisible()
    await expect(rules.locator(`dt:text-is("${label}") + dd`)).toHaveText(rule)
  }
  await expect(rules).toContainText(`${roles.model} ${roles.defaultEffort}`)
  await expect(rules).toContainText(roles.webRule)
  await expect(rules).toContainText('发送前核实目标、模型、档位和速度')
  await expect(rules).toContainText(roles.jointRule)
  await expect(routesRegion).toBeVisible()
  for (const route of roles.entryRoutes) {
    await expect(routesRegion).toContainText(route.entry)
    for (const field of ['scope', 'planning', 'delivery', 'review', 'boundary']) {
      await expect(routesRegion).toContainText(route[field])
    }
  }
  await expect(rules.locator('input')).toHaveCount(0)
  await returnButton.click()
  await expect(rules).toHaveCount(0)
  await expect(table).not.toContainText(roles.model)
  await expect(table).toContainText(planning.effort)
  const verifyModel = async () => {
    await expect(root.locator('.erp-dev-skills-roles__tools')).toHaveText(`网页默认 · ${roles.model} ${roles.defaultEffort}`)
    await expect(root.locator(workbenchAreas.operations)).not.toContainText(/(产品|工程) · \d+ 项/u)
  }
  await verifyModel()
  for (const width of [390, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    await expect(details).toContainText(planning.evidence)
    if (width <= 1280) {
      await expect(divider).toHaveCount(0)
      await expect(table).toBeHidden()
    } else {
      await expect(divider).toBeVisible()
      await expect(table.getByRole('columnheader')).toHaveCount(4)
    }
    await assertNoHorizontalOverflow(page, `Agent 分工 ${width}`)
    if (width === 390) {
      await close.click()
      await expect(taskRow(planning)).toBeFocused()
      await expect(search).toHaveValue('验收')
      await taskRow(planning).click()
      await expect(details).toContainText(planning.end)
    }
  }
  const changed = structuredClone(snapshot)
  const updated = changed.skills.find(({ name }) => name === COLLABORATION_SKILL).agentRoles
  updated.model = '重新读取的网页型号'
  await page.route('**/__dev/api/project-skills', (route) => route.fulfill({ json: changed }), { times: 1 })
  const refreshed = page.waitForResponse((response) => response.url().endsWith('/__dev/api/project-skills'))
  await refresh.click()
  expect((await refreshed).ok()).toBe(true)
  await expect(root.locator('.erp-dev-skills-roles__tools')).toContainText(updated.model)
  await expect(table).not.toContainText(updated.model)
  await expect(details).toContainText(updated.model)
  await expect(table).not.toContainText(roles.model)
  await expect(details).toContainText(planning.evidence)
  await expect(search).toHaveValue('验收')
  const invalid = structuredClone(snapshot)
  invalid.skills.find(({ name }) => name === COLLABORATION_SKILL).agentRoles = null
  await page.route('**/__dev/api/project-skills', (route) => route.fulfill({ json: invalid }), { times: 1 })
  await page.reload()
  const problem = page.getByRole('alert').filter({ hasText: 'Agent 分工暂时无法读取' })
  await expect(problem).toBeVisible()
  await expect(details).toBeHidden()
  await expect(table).toHaveCount(0)
  await verifyAreas(page)
  await page.getByRole('button', { name: '重新读取', exact: true }).click()
  await expect(details).toContainText(planning.evidence)
  await verifyModel()
  await details.press('Escape')
  await expect(details).toBeHidden()
  await expect(search).toHaveValue('验收')
  await search.fill('无匹配场景')
  await expect(page.getByText('没有匹配的任务', { exact: true })).toBeVisible()
  await verifyAreas(page)
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(table.getByRole('rowheader')).toHaveCount(roles.tasks.length)
  await expect(details).toHaveCount(0)
  const prototypeTask = roles.tasks.find(({ name }) => name.includes('高保真'))
  const implementation = roles.tasks.find(({ name }) => name.includes('正式前后端'))
  const names = roles.tasks.map(({ name }) => name)
  const rowNames = () => table.getByRole('rowheader').evaluateAll((cells) => cells.map((cell) => cell.getAttribute('aria-label')))
  await filters.getByRole('button', { name: 'Gemini 起手' }).click()
  await expect(root.locator('.erp-dev-skills-roles__tools')).toHaveCount(0)
  await expect(table.getByRole('rowheader')).toHaveCount(names.length)
  expect(await rowNames()).toEqual(names)
  await expect(table).not.toContainText(roles.model)
  await expect(table.locator('.erp-dev-skills-roles__signal')).toHaveCount(0)
  await expect(taskRow(implementation)).toContainText(implementation.gemini)
  await taskRow(prototypeTask).click()
  await expect(details).toContainText('Gemini · 起点')
  await expect(details).toContainText(prototypeTask.start)
  await expect(details).toContainText('网页协作须转 Codex 会话')
  await expect(details).toContainText(prototypeTask.gemini)
  await filters.getByRole('button', { name: 'Codex 起手' }).click()
  await expect(table.getByRole('rowheader')).toHaveCount(names.length)
  await expect(root.locator('.erp-dev-skills-roles__tools')).toContainText(roles.model)
  expect(await rowNames()).toEqual(names)
  await expect(details).toContainText('Codex · 起点')
  await expect(details).toContainText(prototypeTask.codex)
  await expect(details).toContainText(prototypeTask.evidence)
  await expect(details).toContainText('本地完成 · 网页不介入')
  await close.click()
  await expect(taskRow(prototypeTask)).toBeFocused()
  await expect(taskRow(implementation)).toContainText(implementation.codex)
  const local = roles.tasks.filter(({ effort }) => effort === '按需')
  expect(local).toHaveLength(4)
  for (const task of local) await expect(taskRow(task).locator('td').last()).toHaveText('按需')
  await taskRow(local.find(({ name }) => name.includes('页面布局'))).click()
  await expect(details).toContainText('本地主力 · 网页按需介入')
  await expect(details).toContainText('重要交互取舍定稿前')
  await expect(details).toContainText('委托出稿须用户明确指定')
  await close.click()
  await filters.getByRole('button', { name: '双端对照' }).click()
  await expect(table.getByRole('rowheader')).toHaveCount(names.length)
  expect(await rowNames()).toEqual(names)
  await expect(taskRow(prototypeTask)).toContainText(prototypeTask.codex)
  await expect(taskRow(prototypeTask)).toContainText(prototypeTask.gemini)
  await filters.getByRole('button', { name: '联合裁定', exact: true }).click()
  await expect(table.getByRole('rowheader')).toHaveCount(3)
  await table.locator('tbody tr').first().press('Space')
  await expect(details).toContainText('负责人按需征询 · 联合裁定')
  await expect(details).toContainText('独立核查 · 负责人汇总')
  await expect(details).toContainText('仅负责人切入时')
  await close.click()
  await filters.getByRole('button', { name: '双端对照', exact: true }).click()
  await skills.click()
}

export function createDevProjectSkillsScenarios({ assert, assertNoHorizontalOverflow }) {
  return [{
    name: 'dev-project-skills-guidance-desktop-light',
    path: '/__dev/project-skills',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    expectedConsoleErrorPatterns: [/Failed to load resource: the server responded with a status of 503/u],
    verify: async (page) => {
      const workspace = page.locator('.erp-dev-skills__workspace')
      const documentProblem = page.getByRole('button', { name: '文档与链接 · 需处理', exact: true })
      const flowProblem = page.getByRole('button', { name: '流程检查 · 需处理', exact: true })
      const diagnostics = page.locator('.erp-dev-skills__diagnostics:visible')
      const expectClean = async () => {
        await expect(workspace).toBeVisible()
        await expect(page.locator('.erp-dev-skills > .erp-workbench-toolbar, .erp-dev-skills__health')).toHaveCount(0)
        await expect(page.getByRole('button', { name: /文档与链接 · 通过|流程检查 · 通过|刷新与检查/u })).toHaveCount(0)
      }
      await expectClean()
      const response = await page.request.get(new URL('/__dev/api/project-skills', page.url()).href)
      assert.equal(response.status(), 200)
      const snapshot = await response.json()
      const skillNames = readdirSync(new URL('../../../.agents/skills/', import.meta.url), { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
      assert.deepEqual(snapshot.skills.map(({ name }) => name).sort(), skillNames)
      assert.equal(snapshot.health.status, 'ok')
      assert.equal(snapshot.flowHealth.status, 'ok')
      assert.equal(await page.locator('.erp-dev-skills__item').count(), snapshot.skills.length)
      const search = page.getByRole('textbox', { name: '搜索任务或 Skill' })
      const detail = page.getByRole('region', { name: '执行步骤详情' })
      const graph = page.locator('.erp-dev-skills__detail [data-mermaid-status="rendered"]')
      const topicTabs = page.getByRole('tablist', { name: '执行专题' })
      const directory = page.locator('.erp-dev-skills__list')

      await verifyHarness(page, assertNoHorizontalOverflow)
      await verifyProjectRules(page, assertNoHorizontalOverflow)
      await verifyAgentRoles(page, snapshot, assertNoHorizontalOverflow)
      await expect(graph).toBeVisible()
      const content = page.getByRole('region', { name: '当前 Skill 详情' })
      await expect(content.getByRole('link', { name: '查看 Skill 正文' })).toHaveAttribute('href', /SKILL.md$/u)
      const legend = graph.getByRole('complementary', { name: '画布图例' })
      const legendGrip = graph.getByRole('slider', { name: '调整图例宽度' })
      const plot = graph.getByRole('region', { name: 'Skill 执行流程画布' })
      const resetRoute = graph.getByRole('button', { name: '重置路线', exact: true })
      await expect(graph.getByText(/^(阅读路线|选中步骤|当前路线|其他路线)$/u)).toHaveCount(0)
      await expect(resetRoute).toHaveCount(0)
      const expectSideLegend = async () => {
        await expect(legendGrip).toBeVisible()
        await expect.poll(async () => {
          const drawing = await plot.boundingBox()
          const panel = await legend.boundingBox()
          return panel.x >= drawing.x + drawing.width && Math.abs(panel.y - drawing.y) <= 1
        }, { message: '图例与画布顶端对齐并位于右侧' }).toBe(true)
      }
      await expect(detail.locator('dl')).toBeVisible()
      await expect(detail.getByRole('button', { name: '步骤详情', exact: true })).toHaveCount(0)
      await expect(detail.getByRole('link', { name: '原文依据' })).toBeVisible()
      await expectSideLegend()
      await expect(plot).toBeInViewport({ ratio: 1 })
      await verifyFit(page, graph, assert)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/skill-legend.png` })
      await verifyLegendDivider(page, graph, { mermaid: true })
      const initialURL = page.url()
      await expect(graph.locator('[data-diagram-notation="bpmn"]')).toHaveText('BPMN 2.0')
      await expect(legend.locator('[data-line-kind]')).toHaveCount(1)
      await expect(legend.locator('[data-line-kind="main"]')).toContainText('顺序流')
      await expect(legend.locator('.erp-connections__other')).toHaveCount(0)
      const conditionKind = legend.locator('[data-path-meaning="condition"]')
      const lit = graph.locator('path[data-graph-wire][data-connection-focus="lit"]')
      await conditionKind.hover()
      await expect(lit).not.toHaveCount(0)
      await conditionKind.click()
      await expect(conditionKind).toHaveAttribute('aria-pressed', 'true')
      await expect(legend.locator('[data-line-kind="terminal"]')).toHaveCount(0)
      await expect(legend).not.toContainText('停止点')
      await expect(graph.locator('g.node.diagramBranchTerminal[data-connection-focus="lit"]')).toHaveCount(1)
      await expect(legend.locator('.erp-connections__detail')).toHaveCount(0)
      await conditionKind.press('ArrowRight')
      await expect(lit).toHaveCount(1)
      const firstWire = await lit.getAttribute('data-graph-wire')
      await conditionKind.press('ArrowRight')
      await expect(lit).not.toHaveAttribute('data-graph-wire', firstWire)
      await conditionKind.press('Escape')
      await expect(conditionKind).toHaveAttribute('aria-pressed', 'true')
      // 沿第一条曲线找距离线心 6 个屏幕像素的空处，不借用条件文字或相邻线的命中区。
      const point = await plot.locator('path[data-graph-wire]').first().evaluate((path) => {
        const matrix = path.getScreenCTM()
        const at = (length) => path.getPointAtLength(length).matrixTransform(matrix)
        for (let i = 1; i < 20; i++) {
          const offset = path.getTotalLength() * i / 20
          const p = at(offset)
          const q = at(offset + 1)
          const unit = 6 / Math.hypot(q.x - p.x, q.y - p.y)
          const x = p.x + (q.y - p.y) * unit
          const y = p.y - (q.x - p.x) * unit
          const target = document.elementFromPoint(x, y)
          if (target?.matches('.erp-connections__hit') && target.dataset.graphEdge === path.dataset.graphWire) {
            return { x, y, key: path.dataset.graphWire }
          }
        }
        return null
      })
      assert(point, '缩放后连线两侧仍应便于点击')
      await page.mouse.click(point.x, point.y)
      await expect(lit).toHaveAttribute('data-graph-wire', point.key)
      await expect(lit).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(lit).not.toHaveAttribute('data-graph-wire', point.key)
      await expect(lit).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(conditionKind).toHaveAttribute('aria-pressed', 'true')
      await expect(page).toHaveURL(initialURL)
      await legend.getByRole('button', { name: '清除', exact: true }).click()
      await expect(lit).toHaveCount(0)
      await expect(content.getByRole('button', { name: '收起目录' })).toHaveCount(0)
      await expect(directory).toBeVisible()
      await expect(graph).toBeVisible()
      await expect(detail.locator('dl')).toBeVisible()
      await expectSideLegend()
      await verifyFit(page, graph, assert)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/skill-side-details.png` })
      await expectSideLegend()
      await expect(page.getByRole('slider', { name: '调整执行步骤详情宽度' })).toBeVisible()
      const chartBox = await graph.boundingBox()
      const stepBox = await detail.boundingBox()
      assert(stepBox.x >= chartBox.x + chartBox.width && Math.abs(stepBox.y - chartBox.y) <= 2, '宽屏详情紧邻流程图右侧')
      const svg = await graph.locator('.erp-markdown-mermaid__canvas > svg').elementHandle()
      const selectedStep = await detail.getByRole('heading').innerText()
      await verifyFit(page, graph, assert)
      await graph.locator('[data-diagram-zoom-action="zoom-in"]').click()
      const zoomBefore = await graph.locator('[data-mermaid-zoom]').getAttribute('data-mermaid-zoom')
      const stepGrip = page.getByRole('slider', { name: '调整执行步骤详情宽度' })
      const originalStepWidth = await stepGrip.getAttribute('aria-valuenow')
      const listResize = await verifyReadingDivider(page, '调整 Skill 目录宽度', { keep: true })
      await stepGrip.press('Home')
      await expectSideLegend()
      await stepGrip.press('Enter')
      const stepResize = await verifyReadingDivider(page, '调整执行步骤详情宽度', { right: true, keep: true })
      await expectSideLegend()
      await expect(listResize.handle).toHaveAttribute('aria-valuenow', String(listResize.adjusted))
      await expect(detail.getByRole('heading')).toHaveText(selectedStep)
      await expect(graph.locator('[data-mermaid-zoom]')).toHaveAttribute('data-mermaid-zoom', zoomBefore)
      assert(await svg.evaluate((element) => element.isConnected), '调整阅读空间保留原图')
      await svg.dispose()
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/skill-directory-steps.png` })
      await page.reload()
      await expect(graph).toBeVisible()
      await expect(listResize.handle).toHaveAttribute('aria-valuenow', String(listResize.adjusted))
      await expect(stepResize.handle).toHaveAttribute('aria-valuenow', String(stepResize.adjusted))
      await verifyFit(page, graph, assert)
      await expectSideLegend()
      await page.setViewportSize({ width: 750, height: 840 })
      await verifyFit(page, graph, assert)
      await expect(listResize.handle).toHaveCount(0)
      await expect(stepResize.handle).toHaveCount(0)
      await expect(legendGrip).toHaveCount(0)
      const stacked = await graph.boundingBox()
      const above = await detail.getByRole('heading').boundingBox()
      const below = await detail.locator('dl').boundingBox()
      assert(above.y + above.height <= stacked.y && below.y >= stacked.y + stacked.height, '单列保留步骤标题，说明排在图下')
      await assertNoHorizontalOverflow(page, 'Skill 阅读窄栏')
      await page.setViewportSize({ width: 1920, height: 1080 })
      await expect(stepResize.handle).toHaveAttribute('aria-valuenow', String(stepResize.adjusted))
      // 详情默认宽度由目录右侧的剩余空间计算，分别核对两次复位。
      await stepResize.handle.press('Enter')
      await expect(stepResize.handle).toHaveAttribute('aria-valuenow', String(stepResize.initial))
      await listResize.handle.press('Enter')
      await expect(stepResize.handle).toHaveAttribute('aria-valuenow', originalStepWidth)
      await page.setViewportSize({ width: 1280, height: 800 })
      await expect(stepResize.handle).toHaveCount(0)
      await expectSideLegend()
      await verifyFit(page, graph, assert)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/skill-side-laptop.png` })
      await page.setViewportSize({ width: 1920, height: 1080 })
      await topicTabs.getByRole('tab', { selected: true }).press('End')
      await expect(topicTabs.getByRole('tab', { selected: true })).toHaveText('GitLab CI 与合并请求')
      await search.fill('gitlab_ci')
      await search.press('Enter')
      await expect(page.locator('.erp-dev-skills__item')).toHaveCount(1)
      await expect(detail).toContainText('查流水线与作业')
      await expect(detail.locator('[data-step-field="operation"] dd')).toContainText('gitlab_ci')
      await expect(topicTabs.getByRole('tab', { selected: true })).toHaveText('GitLab CI 与合并请求')
      await page.getByRole('button', { name: copyName, exact: true }).click()
      await expect(page.getByText('Skill 调用名称已复制', { exact: true })).toBeVisible()
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new DOMException('模拟剪贴板拒绝访问', 'NotAllowedError') }
      })
      await page.getByRole('button', { name: copyName, exact: true }).click()
      await expect(page.getByText('复制失败，请手动复制页面中的调用名称', { exact: true })).toBeVisible()

      let verifiedTopics = 0
      let verifiedSteps = 0
      let smallestLabelHeight = Infinity
      for (const skill of snapshot.skills) {
        const source = sourceFor(skill)
        const { topics, errors } = inspectProjectSkillExecutionGuides(source)
        assert.deepEqual(errors, [])
        assert.deepEqual(skill.topics, topics)
        assert(topics.length > 0, `${skill.name} needs execution topics`)
        await search.fill(skill.name)
        await search.press('Enter')
        await expect(page).toHaveURL((url) => url.searchParams.get('q') === skill.name)
        await directory.getByRole('button', { name: skill.title, exact: true }).click()
        await expect(page).toHaveURL((url) =>
          url.searchParams.get('q') === skill.name && url.searchParams.get('skill') === skill.name
        )
        await expect(page.locator('.erp-dev-skills__name')).toHaveText(`$${skill.name}`)
        await expect(page.getByRole('button', { name: /查看全图|仅看本路径|重置条件/u })).toHaveCount(0)
        await expect(page.getByRole('region', { name: '当前任务走哪条路' })).toHaveCount(0)
        await expect(page.getByRole('list', { name: '当前路径的步骤' })).toHaveCount(0)
        for (const [topicIndex, topic] of topics.entries()) {
          if (topicIndex > 0) {
            await topicTabs.getByRole('tab', { name: topic.title, exact: true }).click()
            assert.equal(new URL(page.url()).searchParams.get('topic'), topic.id)
            assert.equal(new URL(page.url()).searchParams.get('step'), null)
          }
          if (topics.length > 1) {
            await expect(topicTabs.getByRole('tab', { selected: true })).toHaveText(topic.title)
          } else {
            await expect(topicTabs).toHaveCount(0)
          }
          await expect(graph).toBeVisible()
          await verifyFit(page, graph, assert)
          await expect(graph.locator('g.node[role="button"]')).toHaveCount(topic.nodes.length)
          const exits = Map.groupBy(topic.edges, (edge) => edge.from)
          const gatewayCount = [...exits.values()].filter((group) => group.length > 1).length
          const endCount = topic.nodes.filter(({ id }) => !exits.has(id)).length
          const extra = 1 + gatewayCount + endCount
          await expect(graph.locator('g.node:not([role="button"])')).toHaveCount(extra)
          const wires = graph.locator('path[data-graph-wire]')
          await expect(wires).toHaveCount(topic.edges.length + extra)
          await expect(legend.locator('[data-line-kind="main"] b')).toHaveText(String(topic.edges.length + extra))
          assert(await wires.evaluateAll((paths) => paths.every((wire) =>
            ['none', '0px', '0'].includes(getComputedStyle(wire).strokeDasharray) && wire.hasAttribute('marker-end'))))
          for (const [symbol, count] of Object.entries({ start: 1, exclusive: gatewayCount, end: endCount, task: topic.nodes.length })) {
            const key = legend.locator(`[data-symbol-kind="${symbol}"]`)
            if (count) await expect(key.locator('b')).toHaveText(String(count))
            else await expect(key).toHaveCount(0)
          }
          await expect(graph.getByRole('button', { name: topic.nodes.find(({ id }) => id === topic.entry).label, exact: true }))
            .toHaveAttribute('aria-pressed', 'true')
          for (const node of topic.nodes) {
            const trigger = graph.locator(`g.node[data-mermaid-node-id="${node.id}"]`)
            await trigger.press('Enter')
            await trigger.press('Escape')
            await expect(trigger).toHaveAttribute('aria-pressed', 'true')
            await expect(detail.locator('.erp-dev-skills__step-field')).toHaveCount(4)
            for (const field of PROJECT_SKILL_STEP_FIELDS) {
              const block = detail.locator(`[data-step-field="${field.key}"]`)
              await expect(block.locator('dt')).toHaveText(field.label)
              await expect(block.locator('dd')).toHaveText(renderedText(node[field.key]))
            }
            assert.equal(new URL(page.url()).searchParams.get('topic'), topic.id)
            assert.equal(new URL(page.url()).searchParams.get('step'), node.id)
            verifiedSteps += 1
          }
          const selected = topic.nodes.at(-1)
          const selectedURL = page.url()
          const heading = extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6])
            .find((item) => item.id === selected.headingId || item.aliases.includes(selected.headingId))
          assert(heading)
          await detail.getByRole('link', { name: '原文依据' }).click()
          await expect(page.getByRole('heading', { name: heading.title, exact: true })).toBeVisible()
          assert.equal(new URL(page.url()).searchParams.get('path'), skill.sourcePath)
          assert.equal(new URL(page.url()).hash, `#${selected.headingId}`)
          await page.goBack()
          await expect(page).toHaveURL(selectedURL)
          await expect(graph.locator(`g.node[data-mermaid-node-id="${selected.id}"]`)).toHaveAttribute('aria-pressed', 'true')
          await expect(search).toHaveValue(skill.name)
          for (const width of [1024, 1280, 1920]) {
            await page.setViewportSize({ width, height: 1080 })
            const label = `${skill.name}/${topic.id} ${width}`
            smallestLabelHeight = Math.min(smallestLabelHeight, await verifyReadableGraph(page, graph, assert, label))
            await assertNoHorizontalOverflow(page, label)
            if (width >= 1280) await expectSideLegend()
            await expect(detail.locator('[data-step-field="failure"]')).toBeVisible()
          }
          verifiedTopics += 1
        }
      }
      assert.equal(verifiedTopics, snapshot.flowHealth.topicCount)
      console.log(`[skill-execution] skills=${snapshot.skills.length} topics=${verifiedTopics} steps=${verifiedSteps} native_min_label_height_css_px=${smallestLabelHeight.toFixed(1)}`)

      await page.setViewportSize({ width: 1280, height: 720 })
      await openTopic(page, 'chat-collaboration', 'chat-handoff')
      const summary = page.locator('.erp-dev-skills__summary')
      await expect(summary).toBeInViewport({ ratio: 1 })
      await expect(summary).toContainText('先核本轮限制和预授权范围')
      const authorization = detail.getByRole('link', { name: '项目预授权' })
      await expect(authorization).toHaveAttribute('href', /SKILL\.md#chat-preauthorization$/u)
      await authorization.click()
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && url.hash === '#chat-preauthorization')
      await page.goBack()
      await expect(detail).toContainText('说明任务')
      await expect(graph.getByRole('group', { name: 'Skill 执行流程视图操作' })).toBeInViewport({ ratio: 1 })
      await expect(graph.getByRole('region', { name: 'Skill 执行流程画布' })).toBeInViewport({ ratio: 0.75 })
      await expect(detail.getByRole('heading')).toBeInViewport({ ratio: 1 })
      const directoryWidth = await page.getByRole('region', { name: '项目 Skill 目录' }).evaluate((element) => element.getBoundingClientRect().width)
      const available = await listResize.handle.evaluate((node) => node.parentElement.clientWidth - node.offsetWidth)
      assert.equal(directoryWidth, Math.min(420, Math.round(available / 4)), '目录恢复为可用宽度的四分之一，并受目录上限约束')
      const branch = graph.getByRole('button', { name: '实施、验证或送验', exact: true })
      const originalPaint = await readEdgeLabelPaint(branch)
      await branch.press('Enter')
      await expect(detail.getByRole('heading')).toContainText('本地执行与验证')
      await assertHighlightedEdge(branch, originalPaint)
      const chosenRoute = page.url()
      await conditionKind.click()
      await expect(conditionKind).toHaveAttribute('aria-pressed', 'true')
      await legend.getByRole('button', { name: '清除', exact: true }).click()
      await expect(page).toHaveURL(chosenRoute)
      await expect(graph.locator('path[data-skill-route="active"]').first()).toHaveCSS('stroke-width', '3px')
      await assertHighlightedEdge(branch, originalPaint)
      await expect(legend).toBeVisible()
      await resetRoute.click()
      await expect(resetRoute).toHaveCount(0)
      assert.deepEqual(await readEdgeLabelPaint(branch), originalPaint)
      await expect(legend).toBeVisible()
      const task = routeEnd(page, 'condition')
      await expect(task).toHaveAttribute('aria-label', '你 · 说明任务')
      await expect(graph.locator('g.node polygon.label-container')).toHaveCount(3)
      const shape = await task.locator('rect.label-container[rx]').boundingBox()
      const ring = await graph.locator('rect.erp-mermaid-selection-ring').boundingBox()
      assert(shape && ring, '当前任务显示圆角任务和选中轮廓')
      const gaps = [
        shape.x - ring.x, ring.x + ring.width - shape.x - shape.width,
        shape.y - ring.y, ring.y + ring.height - shape.y - shape.height,
      ]
      assert(Math.min(...gaps) > 0 && Math.max(...gaps) - Math.min(...gaps) < 0.5,
        `任务四边与选中轮廓应等距，实际间距为 ${gaps.join('、')}`)
      await expect(page).toHaveURL((url) => !url.searchParams.has('conditions'))
      await verifyCondition(page, '仅查会话、本地讨论或备稿', 'end', '本地交付')
      await expect(page.getByRole('button', { name: '获准送验且本地通过', exact: true })).toHaveCount(0)
      await verifyCondition(page, '获准讨论、评审或出稿', 'condition', '读取并整理')
      await expect(page.getByRole('button', { name: '获准送验且本地通过', exact: true })).toHaveCount(0)
      await verifyCondition(page, '实施、验证或送验', 'condition', '本地执行与验证')
      await expect(page.getByRole('button', { name: '所需材料齐备', exact: true })).toHaveCount(0)
      await verifyCondition(page, '本轮在本地结束', 'end', '本地交付')
      await verifyCondition(page, '本地验证受阻且仍需网页验收', 'stop', '保留材料')
      await expect(page.getByRole('button', { name: '所需材料齐备', exact: true })).toHaveCount(0)
      await verifyCondition(page, '获准送验且本地通过', 'condition', '读取并整理')
      await verifyCondition(page, '必要材料缺失', 'stop', '保留材料')
      await verifyCondition(page, '所需材料齐备', 'end', '继续网页协作')
      const handoffURL = page.url()
      const handoff = detail.getByRole('link', { name: '网页查证与验收', exact: true })
      await handoff.click()
      await expect(page).toHaveURL((url) => url.searchParams.get('topic') === 'chat-web-acceptance')
      await expect(detail.getByRole('heading')).toContainText('核实目标与来源')
      await page.goBack()
      await expect(page).toHaveURL(handoffURL)
      await expect(detail.getByRole('heading')).toContainText('继续网页协作')
      await handoff.click()
      await verifyCondition(page, '模式待核或条件缺失', 'stop', '保留材料')
      await verifyCondition(page, '模式与条件已核实', 'condition', '发送并确认送达')
      await verifyCondition(page, '模式不符', 'stop', '保留材料')
      await verifyCondition(page, '模式或送达待核', 'condition', '回查原消息')
      await expect(detail.locator('[data-step-field="operation"]')).toContainText('按同一 ID 回查会话模式和本轮消息')
      await expect(routeNode(page, '查证并作答')).toHaveCount(0)
      await verifyCondition(page, '模式不符或送达未知', 'stop', '保留材料')
      await verifyCondition(page, '读回确认模式及完整送达', 'condition', '读回答复与产物')
      await verifyCondition(page, '停滞或关键证据不可读', 'stop', '保留材料')
      await verifyCondition(page, '答复及产物可回查', 'condition', '核验证据')
      await verifyCondition(page, '缺口当前无法解决', 'stop', '保留材料')
      await verifyCondition(page, '证据不足，已补证', 'return', '核实目标与来源')
      await page.reload()
      await expect(graph.getByRole('button', { name: '证据不足，已补证', exact: true })).toHaveAttribute('data-skill-route', 'active')
      await expect(graph.getByRole('button', { name: '不通过，已修复复测', exact: true })).toHaveAttribute('data-skill-route', 'alternative')
      await verifyCondition(page, '不通过，已修复复测', 'return', '核实目标与来源')
      await expect(routeNode(page, '交付本轮结果')).toHaveCount(0)
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await expect(page.getByRole('button', { name: '意见已核或验收通过', exact: true })).toHaveCount(0)
      await verifyCondition(page, '模式与条件已核实', 'condition', '发送并确认送达')
      await verifyCondition(page, '模式相符且完整送达', 'condition', '读回答复与产物')
      await verifyCondition(page, '答复及产物可回查', 'condition', '核验证据')
      await verifyCondition(page, '意见已核或验收通过', 'end', '交付本轮结果')
      const completeURL = page.url()
      assert.equal(new URL(completeURL).searchParams.get('conditions'),
        'target:send,send:sources,readback:verify,verify:finish')
      await page.reload()
      await expect(page.getByRole('button', { name: '意见已核或验收通过', exact: true })).toHaveAttribute('data-skill-route', 'active')
      await detail.getByRole('link', { name: '原文依据' }).click()
      await expect(page).toHaveURL((url) => url.hash === '#chat-acceptance')
      await page.goBack()
      await expect(page).toHaveURL(completeURL)
      await expect(detail.getByRole('heading')).toContainText('交付本轮结果')
      await expect(graph).toBeVisible()
      await verifyReadableGraph(page, graph, assert, '网页查证与验收 1280 × 720')
      await expect(graph.locator('path[data-graph-wire="target:send"]')).toHaveAttribute('data-skill-route', 'active')
      const activeRouteShadow = await graph.locator('path[data-graph-wire="target:send"]').evaluate((edge) => {
        const style = getComputedStyle(edge)
        const info = style.getPropertyValue('--erp-visual-info-text').trim().slice(1)
        const rgb = [0, 2, 4].map((offset) => Number.parseInt(info.slice(offset, offset + 2), 16))
        return style.filter.includes(`rgb(${rgb.join(', ')})`)
      })
      expect(activeRouteShadow).toBe(true)
      const returns = graph.locator('path[data-graph-wire^="verify:target:condition:"]')
      await expect(returns).toHaveCount(2)
      await expect(returns.first()).toHaveAttribute('data-skill-route', 'alternative')
      await expect(returns.last()).toHaveAttribute('data-skill-route', 'alternative')
      await expect(graph.locator('path[data-graph-wire="target:blocked"]')).toHaveAttribute('marker-end', /^url\(/u)
      await expect(graph.locator('g.edgeLabel').getByText('不通过，已修复复测', { exact: true })).toBeVisible()
      const zoomLabel = graph.locator('[data-diagram-zoom-label]')
      const initialZoom = await zoomLabel.innerText()
      await graph.getByRole('button', { name: '放大Skill 执行流程', exact: true }).click()
      await expect(zoomLabel).not.toHaveText(initialZoom)
      const zoomBeforeSelection = await zoomLabel.innerText()
      expect(Number.parseFloat(zoomBeforeSelection)).toBeGreaterThan(Number.parseFloat(initialZoom))
      await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'reading')
      const alternatives = graph.locator('g.node[data-mermaid-node-id="blocked"]')
      await alternatives.press('Enter')
      await expect(alternatives).toHaveAttribute('aria-pressed', 'true')
      await expect(alternatives).toHaveAttribute('data-skill-route', 'alternative')
      await expect(detail.getByText('停止点', { exact: true })).toBeVisible()
      await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'reading')
      await expect(zoomLabel).toHaveText(zoomBeforeSelection)
      await graph.getByRole('button', { name: '适应Skill 执行流程全图', exact: true }).click()
      await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'fit-all')
      const openFullscreen = graph.getByRole('button', { name: '全屏查看Skill 执行流程', exact: true })
      await openFullscreen.click()
      const closeFullscreen = graph.getByRole('button', { name: '退出Skill 执行流程全屏', exact: true })
      await expect(closeFullscreen).toBeVisible()
      await verifyReadableGraph(page, graph, assert, '网页查证与验收全屏')
      await graph.getByRole('button', { name: '适应Skill 执行流程全图', exact: true }).click()
      await expect.poll(() => graph.locator('.erp-markdown-mermaid__canvas > svg').evaluate((svg) => {
        const labels = [...svg.querySelectorAll('.edgeLabels .edgeLabel')]
          .filter((label) => label.textContent.trim())
          .map((label) => ({
            name: label.textContent.trim(),
            rect: label.getBoundingClientRect(),
          }))
        return labels.flatMap(({ name, rect }, index) => labels.slice(index + 1)
          .filter(({ rect: other }) => (
            Math.min(rect.right, other.right) - Math.max(rect.left, other.left) > 2 &&
            Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top) > 2
          ))
          .map(({ name: other }) => [name, other]))
      })).toEqual([])
      await closeFullscreen.press('Escape')
      await expect(openFullscreen).toBeFocused()
      await graph.getByRole('button', { name: '切换Skill 执行流程为纵向布局', exact: true }).click()
      await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
      await verifyReadableGraph(page, graph, assert, '网页查证与验收纵向')
      await assertNoHorizontalOverflow(page, '跨会话路线和全图 1280')

      await openTopic(page, 'chat-collaboration', 'chat-web-acceptance', {
        conditions: 'target:send,send:sources,readback:verify,verify:target', step: 'target', view: 'all',
      })
      await expect(page.getByText('链接中的条件已失效', { exact: true })).toBeVisible()
      await expect(detail.getByRole('heading')).toContainText('核验证据')
      await expect(routeEnd(page, 'condition')).toHaveAttribute('data-mermaid-node-id', 'verify')
      await openTopic(page, 'chat-collaboration', 'chat-web-acceptance')
      await verifyCondition(page, '模式与条件已核实', 'condition', '发送并确认送达')
      await verifyCondition(page, '模式相符且完整送达', 'condition', '读回答复与产物')
      await verifyCondition(page, '生成失败或聊天已满', 'end', '判断恢复条件')
      await detail.getByRole('link', { name: '重试与续接', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('topic') === 'chat-recovery')
      await verifyCondition(page, '结果未知或条件不符', 'stop', '保留现场')
      await verifyCondition(page, '确认未送达', 'condition', '回查恢复结果')
      await expect(routeNode(page, '原回答重试')).toHaveCount(0)
      await verifyCondition(page, '已送达且生成失败', 'condition', '回查恢复结果')
      await expect(routeNode(page, '补缺一次')).toHaveCount(0)
      await verifyCondition(page, '再次生成失败且可重试', 'return', '回查原请求')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await verifyCondition(page, '单聊长度已满', 'condition', '核对续接权限')
      await verifyCondition(page, '限定原会话', 'stop', '保留现场')
      await verifyCondition(page, '允许且有合适起点', 'condition', '创建分支')
      await verifyCondition(page, '创建结果未知', 'stop', '保留现场')
      await verifyCondition(page, '明确失败或再次满', 'condition', '回查恢复结果')
      await expect(routeNode(page, '新建空白聊天')).toHaveCount(1)
      await page.reload()
      await expect(routeNode(page, '核对并交接')).toHaveCount(1)
      await verifyCondition(page, '待核或已达上限', 'stop', '保留现场')
      await verifyCondition(page, '分支已核实', 'condition', '回查恢复结果')
      await expect(routeNode(page, '新建空白聊天')).toHaveCount(0)
      await verifyCondition(page, '恢复已核实', 'end', '继续查证')
      await detail.getByRole('link', { name: '网页查证与验收', exact: true }).click()
      await expect(detail.getByRole('heading')).toContainText('读回答复与产物')

      await openTopic(page, 'workbench-visualization', 'visual-review')
      await verifyCondition(page, '仅评估或设计', 'end', '给出建议')
      await expect(routeNode(page, '改进视图')).toHaveCount(0)
      await verifyCondition(page, '已获实施授权', 'condition', '验收结果')
      await verifyCondition(page, '误读或故障', 'return', '选择表达')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await verifyCondition(page, '已获实施授权', 'condition', '验收结果')
      await verifyCondition(page, '缺证据', 'stop', '记录缺口')
      await verifyCondition(page, '通过', 'end', '交付对照')
      await page.reload()
      await expect(routeEnd(page, 'end')).toHaveAttribute('aria-label', /交付对照/u)

      await openTopic(page, 'manual-acceptance-governance', 'plan')
      await verifyCondition(page, 'Local plan', 'end', '交付计划结果')
      await verifyCondition(page, '需要运行检查', 'condition', '核对环境门禁')
      await verifyCondition(page, '条件缺失', 'stop', '记录阻断与缺口')
      await openTopic(page, 'manual-acceptance-governance', 'local')
      await verifyCondition(page, '复用已有批次', 'condition', '核对同批读回')
      await verifyCondition(page, '已就绪且本轮只核对就绪', 'end', '形成验收结果')
      await expect(routeNode(page, '准备授权模拟数据')).toHaveCount(0)
      await verifyCondition(page, '确需且已授权准备', 'condition', '准备授权模拟数据')
      await verifyCondition(page, '准备完成', 'condition', '核对同批读回')
      await verifyCondition(page, '阻断已定位且授权修数据', 'return', '选择批次处理')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await expect(routeEnd(page, 'condition')).toHaveAttribute('aria-pressed', 'true')

      await openTopic(page, 'seed-import-governance', 'batch')
      await verifyCondition(page, '数据和验证合同均未变化', 'end', '核对结果与回收')
      await expect(routeNode(page, '核对可复用批次')).toHaveCount(1)
      await verifyCondition(page, '只有验证合同变化', 'end', '核对结果与回收')
      await expect(routeNode(page, '同批数据重验')).toHaveCount(1)
      await verifyCondition(page, '数据合同或造数逻辑变化', 'condition', '审查运行计划')
      await verifyCondition(page, '只需计划且范围已核清', 'end', '交付刷新计划')
      await expect(routeNode(page, '刷新变化与依赖')).toHaveCount(0)
      await verifyCondition(page, '需要刷新但缺执行条件', 'stop', '记录刷新阻断')
      await verifyCondition(page, '范围明确且写入已授权', 'condition', '刷新变化与依赖')
      await verifyCondition(page, '未完成且结果待核', 'stop', '记录刷新阻断')
      await expect(detail.locator('[data-step-field="operation"] dd')).toContainText('先读回')

      await openTopic(page, 'operations-governance', 'diagnose')
      await verifyCondition(page, '只读核验完成', 'condition', '复验现场结果')
      await verifyCondition(page, '仍失败且可继续定位', 'return', '核对失败真源')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await verifyCondition(page, '只读核验完成', 'condition', '复验现场结果')
      await verifyCondition(page, '缺少必要证据或条件', 'stop', '记录核验受阻')
      await verifyCondition(page, '只读结论已核实或修复通过', 'end', '交付诊断与证据')
      await expect(routeNode(page, '执行授权修复')).toHaveCount(0)
      await page.reload()
      await expect(routeEnd(page, 'end')).toHaveAttribute('aria-label', /交付诊断与证据/u)

      await openTopic(page, 'operations-governance', 'release', {
        conditions: 'prepare:confirm,confirm:execute,execute:smoke', step: 'smoke',
      })
      await expect(page.getByText('链接中的条件已失效', { exact: true })).toBeVisible()
      await expect(detail.getByRole('heading', { name: '生成可审计划' })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      await expect(page).toHaveURL((url) => !url.searchParams.has('conditions') && url.searchParams.get('step') === 'prepare')
      await verifyCondition(page, '仅准备计划且预检通过', 'end', '交付可审计划')
      await verifyCondition(page, '预检阻断', 'stop', '记录阻断')
      await verifyCondition(page, '共享开发库已就绪且需执行', 'condition', '核对共享开发库风险')
      await verifyCondition(page, '风险未确认或用户暂缓', 'stop', '记录阻断')
      await expect(routeNode(page, '通过正式入口执行')).toHaveCount(0)
      await verifyCondition(page, '常规变更或风险计划已确认', 'condition', '复核执行前条件')
      await verifyCondition(page, '授权、身份或恢复条件未满足', 'stop', '记录阻断')
      await verifyCondition(page, '计划漂移且可重新准备', 'return', '生成可审计划')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await verifyCondition(page, '正式目标预检通过且需执行', 'condition', '核对正式目标差异')
      await verifyCondition(page, '差异缺失或不符', 'stop', '记录阻断')
      await verifyCondition(page, '目标和差异均可核实', 'condition', '复核执行前条件')
      await verifyCondition(page, '计划有效且已授权', 'condition', '通过正式入口执行')
      await verifyCondition(page, '执行成功', 'condition', '核对目标结果')
      await verifyCondition(page, '核验失败或证据不足', 'stop', '记录阻断')
      await verifyCondition(page, '健康、业务和对账均通过', 'end', '交付目标运行回执')
      await verifyCondition(page, '失败或结果未知', 'stop', '只读核对实际状态')
      await expect(detail.locator('[data-step-field="operation"] dd')).toContainText('读回')

      const validURL = page.url()
      let unavailable = true
      await page.route('**/__dev/api/project-skills', (route) => unavailable
        ? route.fulfill({ status: 503, body: '{}' }) : route.continue())
      await page.reload()
      const networkError = page.getByRole('alert').filter({ hasText: '项目 Skill 暂时无法读取' })
      await expect(networkError).toContainText('请检查工作区文件或开发服务后重试')
      await expect(workspace).toHaveCount(0)
      await expect(page.locator('.erp-dev-skills__health')).toHaveCount(0)
      await expect(page).toHaveURL(validURL)
      unavailable = false
      await verifyAreas(page)
      await page.getByRole('button', { name: '重新读取', exact: true }).click()
      await expectClean()
      await expect(networkError).toHaveCount(0)
      await expect(detail.getByRole('heading')).toContainText('只读核对实际状态')
      await expect(page).toHaveURL(validURL)
      await page.unroute('**/__dev/api/project-skills')

      await openTopic(page, 'test-governance', 'unknown-topic', { step: 'unknown-step', conditions: 'unknown:branch' })
      await expect(page.getByText('链接中的专题已失效', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.get('topic'), 'select')
      assert.equal(new URL(page.url()).searchParams.has('conditions'), false)
      await openTopic(page, 'test-governance', 'run', { step: 'unknown-step', conditions: 'unknown:branch' })
      await expect(page.getByText('链接中的步骤、条件已失效', { exact: true })).toBeVisible()
      await expect(detail.getByRole('heading', { name: '核对结果摘要' })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('step') === 'summary' && !url.searchParams.has('conditions'))
      await expect(routeEnd(page, 'condition')).toHaveAttribute('aria-label', /核对结果摘要/u)
      await openTopic(page, 'unknown-skill', 'verify')
      await expect(page.getByText('链接中的Skill已失效', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.get('skill'), 'plush-chat-collaboration')

      const testSkill = snapshot.skills.find((skill) => skill.name === 'plush-test-governance')
      const documentError = '目录引用的章节不存在'
      const brokenDocs = structuredClone(snapshot)
      brokenDocs.health = { status: 'failed', errors: [documentError] }
      await page.route('**/__dev/api/project-skills', (route) => route.fulfill({ json: brokenDocs }))
      await page.goto(new URL('/__dev/project-skills', page.url()).href)
      await documentProblem.click()
      await expect(diagnostics).toContainText('检查 Skill 文件、元数据、目录登记和正文引用。')
      await expect(diagnostics).toContainText(documentError)
      await expect(flowProblem).toHaveCount(0)
      await expect(detail).toBeVisible()
      await page.unroute('**/__dev/api/project-skills')

      const testSource = sourceFor(testSkill)
      const malformedSources = [
        testSource.replace('scope --> risk', 'scope --> missingNode').replace('](#test-workflow)', '](#invalid-source)'),
        testSource.replace('## 执行流程 / Execution Guide', '## 暂无执行指引'),
        testSource.replace('ready["交付计划<br/>或转执行"]', 'ready(["暂缓"])'),
      ]
      for (const [index, source] of malformedSources.entries()) {
        const execution = inspectProjectSkillExecutionGuides(source)
        const broken = structuredClone(snapshot)
        const entry = broken.skills.find((skill) => skill.name === testSkill.name)
        entry.topics = execution.topics
        entry.flowIssues = execution.errors
        broken.flowHealth = {
          status: 'failed',
          topicCount: broken.skills.flatMap((skill) => skill.topics).length,
          passingTopics: broken.skills.flatMap((skill) => skill.topics).filter(({ check }) => check.status === 'ok').length,
        }
        await page.route('**/__dev/api/project-skills', (route) => route.fulfill({ json: broken }))
        await openTopic(page, 'test-governance', 'select')
        const malformed = page.getByRole('alert').filter({ hasText: '执行流程暂时无法显示' })
        await expect(malformed).toBeVisible()
        await expect(documentProblem).toHaveCount(0)
        await expect(page.getByRole('link', { name: '查看 Skill 正文', exact: true })).toBeVisible()
        await expect(detail).toHaveCount(0)
        await flowProblem.click()
        await expect(diagnostics).toContainText(['连线指向不存在的节点', '缺少「执行流程 / Execution Guide」章节', '无法到达正常终点'][index])
        if (index === 0) {
          await expect(diagnostics).toContainText('无法走到')
          await expect(diagnostics).toContainText('原文章节 #invalid-source 不存在')
          await flowProblem.click()
          await expect(diagnostics).toHaveCount(0)
          await directory.getByRole('button', { name: '跨会话协作', exact: true }).click()
          await flowProblem.click()
          await expect(diagnostics).toContainText(/专题的结构检查，覆盖连线/u)
          await expect(diagnostics).toContainText(/本地改动与 Chat 协作.*可达 6 \/ 6/u)
          await expect(diagnostics).toContainText('正常终点 2 个，停止点 1 个')
          await flowProblem.click()
          await directory.getByRole('button', { name: testSkill.title }).click()
          await topicTabs.getByRole('tab', { name: '执行与结果判断', exact: true }).click()
          await expect(detail).toBeVisible()
        }
        await page.unroute('**/__dev/api/project-skills')
      }
      const inconsistent = structuredClone(snapshot)
      const current = inconsistent.skills.find(({ name }) => name === testSkill.name).topics.find(({ id }) => id === 'select')
      current.stopIds.push('ready')
      await page.route('**/__dev/api/project-skills', (route) => route.fulfill({ json: inconsistent }))
      await openTopic(page, 'test-governance', 'select')
      await expect(page.getByRole('alert')).toContainText('无法到达正常终点')
      await flowProblem.click()
      await expect(diagnostics).toContainText(
        `通过 ${snapshot.flowHealth.passingTopics - 1} / ${snapshot.flowHealth.topicCount} 个专题`
      )
      await page.unroute('**/__dev/api/project-skills')
      await page.reload()
      await expectClean()
      await expect(detail).toBeVisible()
      await expect(page.getByText('执行流程暂时无法显示', { exact: true })).toHaveCount(0)

      await search.fill('没有匹配的 Skill 示例')
      await search.press('Enter')
      await expect(page.getByText('没有匹配的 Skill', { exact: true })).toBeVisible()
      await verifyAreas(page)
      await expect(graph).toHaveCount(0)
      assert.equal(new URL(page.url()).searchParams.has('topic'), false)
      assert.equal(new URL(page.url()).searchParams.has('step'), false)
    },
  }]
}

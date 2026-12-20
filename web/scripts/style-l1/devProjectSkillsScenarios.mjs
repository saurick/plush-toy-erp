import { readdirSync, readFileSync } from 'node:fs'
import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertMermaidCentered, assertMermaidFits, assertMermaidZoomMode, waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import { verifyReadingDivider } from './splitDividerAssertions.mjs'
import { COLLABORATION_SKILL, readAgentRoles } from '../../src/dev-workbench/config/devProjectSkillsRoles.mjs'
import { extractMarkdownHeadings } from '../../src/common/components/markdown/anchors.mjs'
import { inspectProjectSkillExecutionGuides, PROJECT_SKILL_STEP_FIELDS } from '../../src/dev-workbench/config/devProjectSkills.mjs'

const renderedText = (source) => source
  .replace(/`([^`]+)`/gu, '$1')
  .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')

const sourceFor = (skill) => readFileSync(new URL(`../../../${skill.sourcePath}`, import.meta.url), 'utf8')
const copyName = '复制调用名称'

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
  await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'fit-all')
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

async function verifyAgentRoles(page, snapshot, assertNoHorizontalOverflow) {
  const collaboration = snapshot.skills.find(({ name }) => name === COLLABORATION_SKILL)
  const roles = readAgentRoles(sourceFor(collaboration))
  expect(collaboration.agentRoles).toEqual(roles)
  const tab = page.getByRole('tab', { name: 'Agent 分工', exact: true })
  const skills = page.getByRole('tab', { name: '项目 Skill', exact: true })
  await tab.click()
  const table = page.getByRole('table', { name: '按任务对照协作分工' })
  const search = page.getByRole('searchbox', { name: '搜索任务', exact: true })
  const filters = page.getByRole('group', { name: '按主导方筛选' })
  await expect(table.getByRole('button')).toHaveCount(roles.tasks.length)
  await search.fill('高保真')
  await expect(table.getByRole('button')).toHaveCount(2)
  await filters.getByRole('button', { name: 'Codex 主导' }).click()
  await expect(table.getByRole('button')).toHaveCount(1)
  const erp = roles.tasks.find(({ name, lead }) => name.includes('高保真') && lead === 'Codex')
  await table.getByRole('button', { name: erp.name }).click()
  await expect(table).toContainText(erp.evidence)
  await skills.click()
  await tab.click()
  await expect(table).toContainText(erp.recovery)
  await page.reload()
  await expect(search).toHaveValue('高保真')
  await expect(table).toContainText(erp.end)
  const settings = page.getByRole('button', { name: '版本与规则' })
  await settings.click()
  await expect(page.getByText(roles.webRule, { exact: false })).toBeVisible()
  await page.locator('.erp-dev-skills .ant-select-selector').click()
  await page.locator('.ant-select-dropdown:visible').getByText('新版模型（模拟）', { exact: true }).click()
  await expect(page.getByText(/仅在当前页面预演/u)).toBeVisible()
  for (const width of [390, 1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    await assertNoHorizontalOverflow(page, `Agent 分工 ${width}`)
  }
  const invalid = structuredClone(snapshot)
  invalid.skills.find(({ name }) => name === COLLABORATION_SKILL).agentRoles = null
  await page.route('**/__dev/api/project-skills', (route) => route.fulfill({ json: invalid }), { times: 1 })
  await page.reload()
  const problem = page.getByRole('alert').filter({ hasText: 'Agent 分工暂时无法读取' })
  await expect(problem).toBeVisible()
  await expect(table).toHaveCount(0)
  await problem.getByRole('button', { name: '重新读取' }).click()
  await expect(table).toContainText(erp.evidence)
  await expect(page.getByText(roles.model, { exact: true })).toBeVisible()
  await search.fill('无匹配场景')
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(table.getByRole('button')).toHaveCount(roles.tasks.length)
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

      await verifyAgentRoles(page, snapshot, assertNoHorizontalOverflow)
      await expect(graph).toBeVisible()
      const content = page.getByRole('region', { name: '当前 Skill 详情' })
      await expect(content.getByRole('link', { name: '查看 Skill 正文' })).toHaveAttribute('href', /SKILL.md$/u)
      const chartBox = await graph.boundingBox()
      const stepBox = await detail.boundingBox()
      assert(stepBox.x >= chartBox.x + chartBox.width && Math.abs(stepBox.y - chartBox.y) <= 2, '宽屏详情紧邻流程图右侧')
      const svg = await graph.locator('.erp-markdown-mermaid__canvas > svg').elementHandle()
      const selectedStep = await detail.getByRole('heading').innerText()
      await verifyFit(page, graph, assert)
      await graph.locator('[data-diagram-zoom-action="zoom-in"]').click()
      const zoomBefore = await graph.locator('[data-mermaid-zoom]').getAttribute('data-mermaid-zoom')
      const listResize = await verifyReadingDivider(page, '调整 Skill 目录宽度', { keep: true })
      const stepResize = await verifyReadingDivider(page, '调整执行步骤详情宽度', { right: true, keep: true })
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
      await page.setViewportSize({ width: 750, height: 840 })
      await verifyFit(page, graph, assert)
      await expect(listResize.handle).toHaveCount(0)
      await expect(stepResize.handle).toHaveCount(0)
      await assertNoHorizontalOverflow(page, 'Skill 阅读窄栏')
      await page.setViewportSize({ width: 1920, height: 1080 })
      await expect(stepResize.handle).toHaveAttribute('aria-valuenow', String(stepResize.adjusted))
      await stepResize.handle.press('Enter')
      await listResize.handle.press('Enter')
      await expect(stepResize.handle).toHaveAttribute('aria-valuenow', String(stepResize.initial))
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
          await expect(graph.locator('g.node:not([role="button"])')).toHaveCount(0)
          await expect(graph.locator('path[data-graph-wire]')).toHaveCount(topic.edges.length)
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
      await graph.getByRole('button', { name: '实施、验证或送验', exact: true }).press('Enter')
      await expect(detail.getByRole('heading')).toContainText('本地执行与验证')
      await graph.getByRole('button', { name: '清除选择', exact: true }).click()
      const diamond = routeEnd(page, 'condition')
      await expect(diamond).toHaveAttribute('aria-label', '你 · 说明任务')
      const shape = await diamond.locator('polygon.label-container').boundingBox()
      const ring = await graph.locator('polygon.erp-mermaid-selection-ring').boundingBox()
      assert(shape && ring, '当前任务显示菱形和选中轮廓')
      const gaps = [
        shape.x - ring.x, ring.x + ring.width - shape.x - shape.width,
        shape.y - ring.y, ring.y + ring.height - shape.y - shape.height,
      ]
      assert(Math.min(...gaps) > 0 && Math.max(...gaps) - Math.min(...gaps) < 0.5,
        `菱形四个顶点与选中轮廓应等距，实际间距为 ${gaps.join('、')}`)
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
      await graph.getByRole('button', { name: '放大Skill 执行流程', exact: true }).click()
      const zoomLabel = graph.locator('[data-diagram-zoom-label]')
      const zoomBeforeSelection = await zoomLabel.innerText()
      const alternatives = graph.locator('g.node[data-mermaid-node-id="blocked"]')
      await alternatives.press('Enter')
      await expect(alternatives).toHaveAttribute('aria-pressed', 'true')
      await expect(alternatives).toHaveAttribute('data-skill-route', 'alternative')
      await expect(detail.getByText('停止点', { exact: true })).toBeVisible()
      await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'manual')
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
      await verifyCondition(page, '共享开发库已就绪且需执行', 'condition', '核对共享开发库当次确认')
      await verifyCondition(page, '尚未确认或用户暂缓', 'stop', '记录阻断')
      await expect(routeNode(page, '通过正式入口执行')).toHaveCount(0)
      await verifyCondition(page, '已确认同次有效计划', 'condition', '复核执行前条件')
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
      await networkError.getByRole('button', { name: '重新读取', exact: true }).click()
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
      await expect(graph).toHaveCount(0)
      assert.equal(new URL(page.url()).searchParams.has('topic'), false)
      assert.equal(new URL(page.url()).searchParams.has('step'), false)
    },
  }]
}

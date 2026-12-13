import { readFileSync } from 'node:fs'
import { expect } from 'playwright/test'
import { extractMarkdownHeadings } from '../../src/common/components/markdown/anchors.mjs'
import { inspectProjectSkillExecutionGuides, PROJECT_SKILL_STEP_FIELDS } from '../../src/dev-workbench/config/devProjectSkills.mjs'

const renderedText = (source) => source
  .replace(/`([^`]+)`/gu, '$1')
  .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')

const sourceFor = (skill) => readFileSync(new URL(`../../../${skill.sourcePath}`, import.meta.url), 'utf8')
const documentsPassed = '文档与链接 · 通过'
const flowPassed = '流程检查 · 通过'
const copyName = '复制调用名称'

async function openTopic(page, name, topic, params = {}) {
  const query = new URLSearchParams({ skill: `plush-${name}`, topic, ...params })
  await page.goto(new URL(`/__dev/project-skills?${query}`, page.url()).href)
}

async function verifyCondition(page, condition, result, endpoint) {
  const button = page.getByRole('region', { name: '当前任务走哪条路' })
    .getByRole('button', { name: condition, exact: true })
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  const status = page.locator('.erp-dev-skills__route-status')
  await expect(status).toHaveAttribute('data-outcome', result)
  if (endpoint) await expect(status).toContainText(endpoint)
}

async function verifyReadableGraph(graph, label) {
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
  return reading.minHeight
}

export function createDevProjectSkillsScenarios({ assert, assertNoHorizontalOverflow }) {
  return [{
    name: 'dev-project-skills-guidance-desktop-light',
    path: '/__dev/project-skills',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    expectedConsoleErrorPatterns: [/Failed to load resource: the server responded with a status of 503/u],
    verify: async (page) => {
      const flowStatus = page.getByRole('button', { name: flowPassed, exact: true })
      await expect(flowStatus).toBeVisible()
      const response = await page.request.get(new URL('/__dev/api/project-skills', page.url()).href)
      assert.equal(response.status(), 200)
      const snapshot = await response.json()
      assert.equal(snapshot.skills.length, 12)
      assert.equal(snapshot.flowHealth.status, 'ok')
      assert.equal(await page.locator('.erp-dev-skills__item').count(), snapshot.skills.length)
      const search = page.getByRole('textbox', { name: '搜索任务或 Skill' })
      const detail = page.getByRole('region', { name: '执行步骤详情' })
      const graph = page.locator('.erp-dev-skills__detail [data-mermaid-status="rendered"]')
      const topicSelect = page.locator('.erp-dev-skills__topic-tools .ant-select-selector')
      const directory = page.locator('.erp-dev-skills__list')

      const documentStatus = page.getByRole('button', { name: documentsPassed, exact: true })
      await documentStatus.click()
      await expect(page.getByText('检查 Skill 文件、元数据、目录登记和正文引用。')).toBeVisible()
      await flowStatus.click()
      await expect(page.getByText(/专题的结构检查，覆盖连线/u)).toBeVisible()
      await expect(page.getByText(/本地改动与 Chat 协作.*可达 10 \/ 10/u)).toBeVisible()

      await search.fill('gitlab_ci')
      await search.press('Enter')
      await expect(page.locator('.erp-dev-skills__item')).toHaveCount(1)
      await expect(detail).toContainText('查流水线与作业')
      await expect(detail.locator('[data-step-field="operation"] dd')).toContainText('gitlab_ci')
      await expect(page.locator('.erp-dev-skills__topic-tools .ant-select-selection-item')).toHaveText('GitLab CI 与合并请求')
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
        await page.getByRole('button', { name: '查看全图', exact: true }).click()
        for (const [topicIndex, topic] of topics.entries()) {
          if (topicIndex > 0) {
            await topicSelect.click()
            await page.locator('.ant-select-dropdown:visible').getByText(topic.title, { exact: true }).click()
            assert.equal(new URL(page.url()).searchParams.get('topic'), topic.id)
            assert.equal(new URL(page.url()).searchParams.get('step'), null)
          }
          await expect(page.locator('.erp-dev-skills__topic-tools .ant-select-selection-item')).toHaveText(topic.title)
          await expect(graph).toBeVisible()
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
          await detail.getByRole('link', { name: '查看 Skill 正文' }).click()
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
            smallestLabelHeight = Math.min(smallestLabelHeight, await verifyReadableGraph(graph, label))
            await assertNoHorizontalOverflow(page, label)
            await expect(detail.locator('[data-step-field="failure"]')).toBeVisible()
          }
          verifiedTopics += 1
        }
      }
      assert.equal(verifiedTopics, snapshot.flowHealth.topicCount)
      console.log(`[skill-execution] skills=${snapshot.skills.length} topics=${verifiedTopics} steps=${verifiedSteps} min_label_height_css_px=${smallestLabelHeight.toFixed(1)}`)

      await page.setViewportSize({ width: 1280, height: 720 })
      await openTopic(page, 'chat-collaboration', 'chat-handoff')
      const summary = page.locator('.erp-dev-skills__topic-tools + p')
      await expect(summary).toBeInViewport({ ratio: 1 })
      await expect(summary).toContainText('你附的会话')
      await expect(summary).toContainText('plush-toy-erp｜Codex 协作的普通 Chat')
      await expect(summary).toContainText('送达、答复或产物和证据对上才完成')
      await expect(page.locator('.erp-dev-skills__conditions')).toBeInViewport({ ratio: 1 })
      await expect(detail.getByRole('heading')).toBeInViewport({ ratio: 1 })
      const directoryWidth = await page.getByRole('region', { name: '项目 Skill 目录' }).evaluate((element) => element.getBoundingClientRect().width)
      assert(directoryWidth <= 245, `目录宽度 ${directoryWidth}px`)
      await verifyCondition(page, '实施或验证', 'condition', '本地执行与验证')
      await verifyCondition(page, '本轮在本地结束', 'end', '交付本轮结果')
      await verifyCondition(page, '本地验证受阻且仍需网页验收', 'stop', '保留材料')
      await verifyCondition(page, '明确网页验收且本地验证通过', 'condition', '读取并整理')
      await verifyCondition(page, '必要材料缺失', 'stop', '保留材料')
      await verifyCondition(page, '所需材料齐备', 'condition', '核实目标与来源')
      await verifyCondition(page, '条件缺失', 'stop', '保留材料')
      await verifyCondition(page, '核验通过', 'condition', '发送并确认送达')
      await verifyCondition(page, '送达待核或失败', 'stop', '保留材料')
      await verifyCondition(page, '确认本轮已送达', 'condition', '查证并作答')
      await verifyCondition(page, '必要答复或产物受阻', 'stop', '保留材料')
      await verifyCondition(page, '等待并读回答复或产物', 'condition', '读回答复与产物')
      await verifyCondition(page, '关键依据或产物仍受阻', 'stop', '保留材料')
      await verifyCondition(page, '答复及产物可回查', 'condition', '核验证据')
      await verifyCondition(page, '必要证据仍有缺口', 'stop', '保留材料')
      await verifyCondition(page, '所需验收证据齐备', 'end', '交付本轮结果')
      const completeURL = page.url()
      assert.equal(new URL(completeURL).searchParams.get('conditions'),
        'request:local,local:prepare,prepare:target,target:send,send:sources,sources:readback,readback:verify,verify:finish')
      await page.reload()
      await expect(page.getByRole('button', { name: '所需验收证据齐备', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await detail.getByRole('link', { name: '查看 Skill 正文' }).click()
      await expect(page).toHaveURL((url) => url.hash === '#chat-entry')
      await page.goBack()
      await expect(page).toHaveURL(completeURL)
      await expect(detail.getByRole('heading')).toContainText('交付本轮结果')
      await page.getByRole('button', { name: '查看全图', exact: true }).click()
      await expect(graph.locator('path[data-graph-wire="local:prepare"]')).toHaveAttribute('data-skill-route', 'active')
      const activeRouteShadow = await graph.locator('path[data-graph-wire="local:prepare"]').evaluate((edge) => {
        const style = getComputedStyle(edge)
        const info = style.getPropertyValue('--erp-visual-info-text').trim().slice(1)
        const rgb = [0, 2, 4].map((offset) => Number.parseInt(info.slice(offset, offset + 2), 16))
        return style.filter.includes(`rgb(${rgb.join(', ')})`)
      })
      expect(activeRouteShadow).toBe(true)
      await expect(graph.locator('path[data-graph-wire="local:finish"]')).toHaveAttribute('data-skill-route', 'alternative')
      await expect(graph.locator('path[data-graph-wire="target:blocked"]')).toHaveAttribute('marker-end', /^url\(/u)
      await expect(graph.locator('g.edgeLabel').getByText('明确网页验收且本地验证通过', { exact: true })).toBeVisible()
      await graph.getByRole('button', { name: '放大Skill 执行流程', exact: true }).click()
      const zoomLabel = graph.locator('[data-diagram-zoom-label]')
      const zoomBeforeSelection = await zoomLabel.innerText()
      const alternatives = graph.locator('g.node[data-mermaid-node-id="blocked"]')
      await alternatives.press('Enter')
      await expect(alternatives).toHaveAttribute('aria-pressed', 'true')
      await expect(detail.getByText('备选步骤', { exact: true })).toBeVisible()
      await expect(graph).toHaveAttribute('data-mermaid-zoom-mode', 'manual')
      await expect(zoomLabel).toHaveText(zoomBeforeSelection)
      await assertNoHorizontalOverflow(page, '跨会话路线和全图 1280')

      await openTopic(page, 'manual-acceptance-governance', 'plan')
      await verifyCondition(page, 'Local plan', 'end', '交付计划结果')
      await verifyCondition(page, '需要运行检查', 'condition', '核对环境门禁')
      await verifyCondition(page, '条件缺失', 'stop', '记录阻断与缺口')
      await openTopic(page, 'manual-acceptance-governance', 'local')
      await verifyCondition(page, '复用已有批次', 'condition', '核对同批读回')
      await verifyCondition(page, '已就绪且本轮只核对就绪', 'end', '形成验收结果')
      await expect(page.getByRole('list', { name: '当前路径的步骤' })).not.toContainText('准备授权模拟数据')
      await verifyCondition(page, '确需且已授权准备', 'condition', '准备授权模拟数据')
      await verifyCondition(page, '准备完成', 'condition', '核对同批读回')
      await verifyCondition(page, '阻断已定位且授权修数据', 'return', '选择批次处理')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await expect(page.locator('.erp-dev-skills__route-status')).toHaveAttribute('data-outcome', 'condition')

      await openTopic(page, 'seed-import-governance', 'batch')
      await verifyCondition(page, '数据和验证合同均未变化', 'end', '核对结果与回收')
      await expect(page.getByRole('list', { name: '当前路径的步骤' })).toContainText('核对可复用批次')
      await verifyCondition(page, '只有验证合同变化', 'end', '核对结果与回收')
      await expect(page.getByRole('list', { name: '当前路径的步骤' })).toContainText('同批数据重验')
      await verifyCondition(page, '数据合同或造数逻辑变化', 'condition', '审查运行计划')
      await verifyCondition(page, '仅计划或缺执行条件', 'stop', '保存刷新计划或阻断')
      await verifyCondition(page, '范围明确且写入已授权', 'condition', '刷新变化与依赖')
      await verifyCondition(page, '未完成且结果待核', 'stop', '保存刷新计划或阻断')
      await expect(detail.locator('[data-step-field="operation"] dd')).toContainText('先读回')

      await openTopic(page, 'operations-governance', 'release')
      await verifyCondition(page, '仅准备计划且预检通过', 'end', '交付可审计划')
      await verifyCondition(page, '预检阻断', 'stop', '记录阻断')
      await verifyCondition(page, '预检通过且本轮包含实际执行', 'condition', '复核执行前条件')
      await verifyCondition(page, '授权、身份或恢复条件未满足', 'stop', '记录阻断')
      await verifyCondition(page, '计划漂移且可重新准备', 'return', '生成可审计划')
      await page.getByRole('button', { name: '重新判断', exact: true }).click()
      await verifyCondition(page, '预检通过且本轮包含实际执行', 'condition', '复核执行前条件')
      await verifyCondition(page, '计划有效且已授权', 'condition', '通过正式入口执行')
      await verifyCondition(page, '失败或结果未知', 'stop', '只读核对实际状态')
      await expect(detail.locator('[data-step-field="operation"] dd')).toContainText('读回')

      const validURL = page.url()
      let unavailable = true
      await page.route('**/__dev/api/project-skills', (route) => unavailable
        ? route.fulfill({ status: 503, body: '{}' }) : route.continue())
      await page.getByRole('button', { name: '刷新与检查', exact: true }).click()
      const networkError = page.getByRole('alert').filter({ hasText: '项目 Skill 暂时无法读取' })
      await expect(networkError).toContainText('以下为上次读取')
      await expect(page.getByRole('button', { name: /上次检查 · 待核实/u })).toHaveCount(2)
      await expect(detail.getByRole('heading')).toContainText('只读核对实际状态')
      await expect(page).toHaveURL(validURL)
      unavailable = false
      await networkError.getByRole('button', { name: '重新读取', exact: true }).click()
      await expect(flowStatus).toBeVisible()
      await expect(page).toHaveURL(validURL)
      await page.unroute('**/__dev/api/project-skills')

      await openTopic(page, 'test-governance', 'unknown-topic', { step: 'unknown-step', conditions: 'unknown:branch' })
      await expect(page.getByText('链接中的专题已失效', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.get('topic'), 'select')
      assert.equal(new URL(page.url()).searchParams.has('conditions'), false)
      await openTopic(page, 'test-governance', 'run', { step: 'unknown-step', conditions: 'unknown:branch' })
      await expect(page.getByText('链接中的步骤、条件已失效', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.get('step'), 'run')
      await openTopic(page, 'unknown-skill', 'verify')
      await expect(page.getByText('链接中的Skill已失效', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '保存有效位置', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.get('skill'), 'plush-chat-collaboration')

      const testSkill = snapshot.skills.find((skill) => skill.name === 'plush-test-governance')
      const testSource = sourceFor(testSkill)
      const malformedSources = [
        testSource.replace('scope --> risk', 'scope --> missingNode').replace('](#test-workflow)', '](#invalid-source)'),
        testSource.replace('## 执行流程 / Execution Guide', '## 暂无执行指引'),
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
        await expect(documentStatus).toBeVisible()
        await expect(flowStatus).toHaveCount(0)
        await expect(malformed.getByRole('link', { name: '查看 Skill 正文' })).toBeVisible()
        await expect(detail).toHaveCount(0)
        const flowProblem = page.getByRole('button', { name: '流程检查 · 需处理', exact: true })
        await flowProblem.click()
        const diagnostics = page.locator('.erp-dev-skills__diagnostics:visible')
        await expect(diagnostics).toContainText(index === 0 ? '连线指向不存在的节点' : '缺少「执行流程 / Execution Guide」章节')
        if (index === 0) {
          await expect(diagnostics).toContainText('无法走到')
          await expect(diagnostics).toContainText('原文章节 #invalid-source 不存在')
          await flowProblem.click()
          await expect(diagnostics).toHaveCount(0)
          await topicSelect.click()
          await page.locator('.ant-select-dropdown:visible').getByText('执行与结果判断', { exact: true }).click()
          await expect(detail).toBeVisible()
        }
        await page.unroute('**/__dev/api/project-skills')
      }
      await page.reload()
      await expect(flowStatus).toBeVisible()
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

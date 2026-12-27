import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildProjectSkillDiagram,
  buildProjectSkillReadingChart,
  checkProjectSkillRoutes,
  filterProjectSkills,
  findProjectSkillSearchPosition,
  inspectProjectSkillExecutionGuides,
  PROJECT_SKILL_STEP_FIELDS,
  resolveProjectSkillRoute,
} from './devProjectSkills.mjs'
import { buildDevDocsItems } from './devDocs.mjs'
import { buildProjectRules, filterProjectRules, projectRuleSkillLocation } from './devProjectSkillsRules.mjs'
import { PROJECT_RULES_LOCATION, resolveEngineeringDocumentView } from './devWorkspaceDocumentViews.mjs'
import { filterAgentTasks, NODE_RULES_REFERENCE, readAgentRoles } from './devProjectSkillsRoles.mjs'
import { resolveDevDocsMarkdownHref } from '../pages/devDocsNavigation.mjs'

const skills = [
  {
    name: 'plush-page',
    title: '页面治理',
    scope: '表单 DOM',
    summary: '页面布局',
  },
  {
    name: 'plush-test',
    title: '测试治理',
    scope: '浏览器测试',
    summary: '验证范围',
  },
]

test('search supports task text, names and multiple terms without a second routing registry', () => {
  assert.deepEqual(filterProjectSkills(skills, 'DOM 页面'), [skills[0]])
  assert.deepEqual(filterProjectSkills(skills, 'PLUSH-TEST'), [skills[1]])
  assert.deepEqual(filterProjectSkills(skills, '不存在'), [])
  assert.deepEqual(filterProjectSkills(skills, '  '), skills)
})

const stepFixture = (id) => [
  `- \`${id}\` [核对结果](#source-rules)`,
  '  - 前置条件：已有明确目标。',
  '  - 具体操作：运行 `check` 并读取结果。',
  '  - 完成标准：身份与结果一致。',
  '  - 失败处理：保留现场并定位原因。',
].join('\n')

const topicFixture = (id, count = 1) => [
  `### 执行与核对 / ${id}`,
  '',
  '本专题只核对本次目标。',
  '',
  '```mermaid',
  'flowchart LR',
  ...Array.from({ length: count }, (_, index) => `  step${index}["核对结果"]`),
  ...Array.from({ length: count - 1 }, (_, index) => `  step${index} --> step${index + 1}`),
  '```',
  '',
  ...Array.from({ length: count }, (_, index) => stepFixture(`step${index}`)),
].join('\n')

const guideFixture = (topics = [topicFixture('inspect')]) => [
  '<a id="source-rules"></a>',
  '## 正式规则',
  '',
  '按当前目标核对。',
  '',
  '## 执行流程 / Execution Guide',
  '',
  ...topics,
].join('\n')

test('reads topic identity, scope and four step fields from the same Markdown', () => {
  const { topics, errors } = inspectProjectSkillExecutionGuides(guideFixture([topicFixture('inspect'), topicFixture('recovery')]))
  assert.deepEqual(errors, [])
  assert.deepEqual(topics.map((topic) => topic.id), ['inspect', 'recovery'])
  assert.equal(topics[0].title, '执行与核对')
  assert.equal(topics[0].summary, '本专题只核对本次目标。')
  assert.deepEqual(topics[0].nodes[0], {
    id: 'step0',
    label: '核对结果',
    headingId: 'source-rules',
    preconditions: '已有明确目标。',
    operation: '运行 `check` 并读取结果。',
    completion: '身份与结果一致。',
    failure: '保留现场并定位原因。',
  })
  assert.equal(inspectProjectSkillExecutionGuides('```md\n## 执行流程 / Execution Guide\n```').errors[0].code, 'guide-heading')
  assert.equal(inspectProjectSkillExecutionGuides().errors[0].code, 'guide-heading')
  assert.equal(inspectProjectSkillExecutionGuides(`${guideFixture()}\n\n## 后续章节\n\n### 不属于执行专题`).topics.length, 1)
})

test('malformed execution guides diagnose each failed check and retain valid neighboring topics', () => {
  const source = guideFixture()
  const invalid = [
    [source.replace('### 执行与核对 / inspect', '### 没有专题标识'), 'topic-heading'],
    [source.replace('本专题只核对本次目标。', ''), 'topic-scope'],
    [source.replace('flowchart LR', 'flowchart'), 'direction'],
    [source.replace('#source-rules)', '#missing-rule)'), 'source-anchor'],
    [source.replace('  - 失败处理：保留现场并定位原因。', ''), 'missing-field'],
    [source.replace('  - 前置条件：已有明确目标。', '  - 备注：没有前置条件。'), 'step-field'],
    [source.replace('  - 具体操作：运行 `check` 并读取结果。', '  - 具体操作：'), 'step-field'],
    [`${source}\n  - 失败处理：重复字段。`, 'step-field'],
    [`${source}\n${stepFixture('step0')}`, 'duplicate-step'],
    [source.replace('  step0["核对结果"]', '  other["无说明节点"]'), 'missing-node'],
    [source.replace('  step0["核对结果"]', '  step0["核对结果"]\n  step0 --> missing'), 'edge-reference'],
    [source.replace('  step0["核对结果"]', '  step0["核对结果"]\n  step0 -.-> missing'), 'graph-syntax'],
    [source.replace('```mermaid\nflowchart LR', '```mermaid\nflowchart LR\n  step0["重复节点"]'), 'duplicate-node'],
    [guideFixture([topicFixture('same'), topicFixture('same')]), 'duplicate-topic'],
    [guideFixture([]), 'missing-topics'],
  ]
  for (const [candidate, code] of invalid) {
    const result = inspectProjectSkillExecutionGuides(candidate)
    const errors = [...result.errors, ...result.topics.flatMap((topic) => topic.check.errors)]
    assert(errors.some((issue) => issue.code === code), code)
  }
  const neighboring = inspectProjectSkillExecutionGuides(guideFixture([
    topicFixture('broken', 2).replace('step0 --> step1', 'step0 --> invalid'),
    topicFixture('valid'),
  ]))
  assert.deepEqual(neighboring.topics.map((topic) => topic.check.status), ['failed', 'ok'])
  assert.deepEqual(neighboring.topics[0].check.errors.map(({ code }) => code), ['edge-reference', 'unreachable'])
  assert.equal(neighboring.topics[0].check.reachableCount, 1)
})

test('execution topics enforce the static graph size boundary', () => {
  const valid = inspectProjectSkillExecutionGuides(guideFixture([topicFixture('boundary', 12)])).topics[0]
  assert.equal(valid.nodes.length, 12)
  assert.equal(valid.check.reachableCount, 12)
  assert.equal(valid.check.status, 'ok')
  const oversized = inspectProjectSkillExecutionGuides(guideFixture([topicFixture('oversized', 13)])).topics[0]
  assert(oversized.check.errors.some(({ code }) => code === 'graph-size'))
})

test('separate conditions reaching one step bind to distinct graph wires', () => {
  const source = guideFixture([topicFixture('parallel', 2).replace('step0 --> step1', [
    'step0 -->|已完成| step1', '  step0 -->|已明确阻断| step1',
  ].join('\n'))])
  const topic = inspectProjectSkillExecutionGuides(source).topics[0]
  assert.equal(topic.check.status, 'ok')
  assert.equal(topic.check.endCount, 1)
  const reordered = inspectProjectSkillExecutionGuides(source.replace(
    'step0 -->|已完成| step1\n  step0 -->|已明确阻断| step1',
    'step0 -->|已明确阻断| step1\n  step0 -->|已完成| step1'
  )).topics[0]
  assert.equal(reordered.edges[0].condition, '已明确阻断')
  const snapshot = checkProjectSkillRoutes({
    ...reordered,
    edges: reordered.edges.map((edge, index) => ({ ...edge, key: topic.edges[index].key })),
  })
  assert.deepEqual(snapshot.edges, reordered.edges)
  assert.equal(new Set(topic.edges.map(({ key }) => key)).size, 2)
  for (const { key, condition } of topic.edges) {
    assert.equal(resolveProjectSkillRoute(reordered, [key]).edges[0].condition, condition)
  }
  for (const oldKey of ['step0:step1', 'step0:step1:1']) {
    assert.equal(resolveProjectSkillRoute(topic, [oldKey]).outcome, 'condition')
  }
  const renamed = inspectProjectSkillExecutionGuides(source.replace('已完成', '完成,已核实')).topics[0]
  assert.equal(resolveProjectSkillRoute(renamed, [topic.edges[0].key]).outcome, 'condition')
  assert(!renamed.edges[0].key.includes(','))
  for (const { id, condition } of topic.edges) {
    assert(buildProjectSkillReadingChart(topic).includes(`SK_choice_step0 ${id}@-->|"${condition}"| step1`))
  }
})

test('图例与实际连线共用主线、条件和回接分类，停止点与正常出口分开', () => {
  const source = guideFixture([topicFixture('inspect', 4)])
    .replace('flowchart LR', 'flowchart LR\n  %% mainline: step0 step1 step2')
    .replace('step3["核对结果"]', 'step3(["暂缓"])')
    .replace('step0 --> step1', 'step0 -->|可继续| step1\n  step0 -->|缺少依据| step3')
    .replace('step1 --> step2', 'step1 -->|通过| step2\n  step1 -->|复核| step0')
    .replace('step2 --> step3', '')
  const { topics, errors } = inspectProjectSkillExecutionGuides(source)
  assert.deepEqual(errors, [])
  const { nodes, edges, chart } = buildProjectSkillDiagram(topics[0])
  assert.deepEqual(nodes.filter((node) => node.terminal).map((node) => node.key), ['step3'])
  assert.ok(edges.every(({ kind }) => kind === 'main'))
  const original = edges.filter((edge) => edge.sourceStep)
  assert.equal(nodes.filter(({ symbol }) => symbol === 'exclusive').length, 2)
  assert.equal(nodes.filter(({ symbol }) => symbol === 'end').length, 2)
  assert.equal(nodes.filter(({ symbol }) => symbol === 'start').length, 1)
  assert.deepEqual(original.map(({ tone, label }) => [tone, label]), [
    ['main', '可继续'], ['branch', '缺少依据'], ['main', '通过'], ['recovery', '复核'],
  ])
  assert.equal(chart, buildProjectSkillReadingChart(topics[0]))
  assert.deepEqual(original.map(({ key }) => key), topics[0].edges.map(({ key }) => key))
})

test('a stop, an unreachable end or a return alone cannot complete a topic', () => {
  const source = guideFixture([topicFixture('check', 3)])
  const check = (text) => inspectProjectSkillExecutionGuides(text).topics[0].check
  const onlyStop = source.replace('step2["核对结果"]', 'step2(["等待授权"])')
  const onlyReturn = source.replace('step1 --> step2', 'step1 --> step2\n  step2 --> step0')
  for (const invalid of [onlyStop, onlyReturn]) {
    const result = check(invalid)
    assert.equal(result.endCount, 0)
    assert(result.errors.some(({ code }) => code === 'missing-end'))
  }
  const branch = source.replace('step0 --> step1', 'step0 -->|核对| step1\n  step0 -->|交接| step2')
  const trapped = check(branch.replace('step1 --> step2', 'step1 --> step1'))
  assert(trapped.errors.some(({ code, message }) => code === 'no-exit' && message.includes('step1')))
  assert(check(branch.replace('|交接|', '')).errors.some(({ code }) => code === 'branch-condition'))
  assert(check(source.replace('step1 --> step2', 'step1 -->|通过| step2')).errors.some(({ code }) => code === 'single-condition'))
})

test('interactive checks use the supplied graph and never upgrade a failed source check', () => {
  const [topic] = inspectProjectSkillExecutionGuides(guideFixture([topicFixture('readback', 2)])).topics
  const halted = checkProjectSkillRoutes({ ...topic, stopIds: ['step1'] })
  assert.equal(halted.check.status, 'failed')
  assert.equal(halted.check.endCount, 0)
  assert.equal(topic.check.status, 'ok')
  assert.equal(checkProjectSkillRoutes({ ...halted, stopIds: [] }).check.status, 'failed')
})

test('routes follow the declared entry and preserve an explicit stop, return, and valid choice prefix', () => {
  const source = guideFixture([topicFixture('routes', 4)
    .replace('step0["核对结果"]', 'step0{"选条件"}')
    .replace('step3["核对结果"]', 'step3(["停止"])')
    .replace('  step1 --> step2\n  step2 --> step3', [
      '  step1 -->|通过| step2', '  step1 -->|回接| step0', '  step1 -->|缺条件| step3',
    ].join('\n'))])
  const topic = inspectProjectSkillExecutionGuides(source).topics[0]
  assert.equal(topic.check.status, 'ok')
  const expectations = [
    [[], 'condition', ['step0', 'step1']],
    [['step1:step2'], 'end', ['step0', 'step1', 'step2']],
    [['step1:step3'], 'stop', ['step0', 'step1', 'step3']],
    [['step1:step0'], 'return', ['step0', 'step1', 'step0']],
    [['step2:step3'], 'condition', ['step0', 'step1']],
  ]
  for (const [choices, outcome, path] of expectations) {
    const route = resolveProjectSkillRoute(topic, choices)
    assert.equal(route.outcome, outcome)
    assert.deepEqual(route.path, path)
  }
  assert.deepEqual(resolveProjectSkillRoute(topic, ['step1:step3', 'stale']).choices, ['step1:step3'])
  assert.deepEqual(resolveProjectSkillRoute(topic, ['step2:step3']).choices, [])
  const invalid = inspectProjectSkillExecutionGuides(source.replace('  step0 --> step1', '  step0 --> step1\n  step3 --> step0'))
  assert(invalid.topics[0].check.errors.some(({ code }) => code === 'stop-edge'))
})

test('every project Skill exposes complete execution topics with reachable nodes and source-backed steps', () => {
  const names = readdirSync(new URL('../../../../.agents/skills/', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  assert(names.length > 0)
  for (const name of names) {
    const source = readFileSync(new URL(`../../../../.agents/skills/${name}/SKILL.md`, import.meta.url), 'utf8')
    const { topics, errors } = inspectProjectSkillExecutionGuides(source)
    assert.deepEqual(errors, [], name)
    assert(topics.length > 0, `${name} must expose execution topics`)
    for (const topic of topics) {
      assert.equal(topic.check.status, 'ok', `${name}/${topic.id}`)
      assert.equal(topic.check.nodeCount, topic.check.reachableCount, `${name}/${topic.id}`)
      const outcomes = new Set()
      const visit = (choices) => {
        const route = resolveProjectSkillRoute(topic, choices)
        if (route.outcome !== 'condition') {
          outcomes.add(route.outcome)
          return
        }
        for (const { key } of route.decisions.at(-1).options) visit([...choices, key])
      }
      visit([])
      assert(outcomes.has('end'), `${name}/${topic.id} must have a selectable normal end`)
      if (topic.stopIds.length) assert(outcomes.has('stop'), `${name}/${topic.id} must reach a stop`)
      for (const node of topic.nodes) {
        assert(PROJECT_SKILL_STEP_FIELDS.every((field) => node[field.key].trim().length > 0))
        const stepHeading = `- \`${node.id}\` [${node.label}]`
        const broken = inspectProjectSkillExecutionGuides(
          source.replace(`${stepHeading}(#${node.headingId})`, `${stepHeading}(#missing-section)`)
        ).topics.find(({ id }) => id === topic.id)
        assert(broken.check.errors.some(({ code }) => code === 'source-anchor'),
          `${name}/${topic.id}/${node.id} must resolve its source rule`)
      }
    }
  }
})

test('agent roles reflect changes to the collaboration Skill and reject ambiguous rules', () => {
  const source = readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8')
  const roles = readAgentRoles(source)
  assert.match(roles.jointRule, /负责人.*Codex.*ChatGPT.*按需.*Gemini.*两端不互调/u)
  assert.ok(roles.geminiRule.includes('Antigravity'))
  assert.ok(roles.boundaryRule.includes('单一写入者'))
  const spec = readFileSync(new URL(`../../../../${NODE_RULES_REFERENCE.path}`, import.meta.url), 'utf8')
  assert.ok(spec.includes(`id="${NODE_RULES_REFERENCE.headingId}"`))
  assert.equal(NODE_RULES_REFERENCE.command, 'node scripts/qa/business-map.mjs --rules')
  const cli = readFileSync(new URL('../../../../scripts/qa/business-map.mjs', import.meta.url), 'utf8')
  assert.ok(cli.includes(`${NODE_RULES_REFERENCE.path}#${NODE_RULES_REFERENCE.headingId}`))
  assert.ok(cli.includes('--rules'))
  assert.ok(roles.boundaryRule.includes('百分比额度'))
  assert.ok(roles.boundaryRule.includes('严禁 Codex 调用 Gemini'))
  assert.deepEqual(roles.entryRoutes.map(({ entry }) => entry), ['Gemini 起手', 'Codex 起手'])
  assert.ok(roles.entryRoutes.every((route) => route.planning && route.delivery && route.review && route.boundary))
  assert.ok(roles.entryRoutes[0].boundary.includes('百分比额度'))
  assert.ok(roles.entryRoutes[1].boundary.includes('严禁直接或间接调用 Gemini'))
  assert.match(roles.entryRoutes[0].review, /默认只读.*分级.*反例.*写入授权.*唯一写入者.*阻塞与严重问题/u)
  assert.match(roles.entryRoutes[0].delivery, /写入授权.*唯一写入者/u)
  const [gemini] = roles.entryRoutes
  assert.match(gemini.scope, /全场景/u)
  assert.match(gemini.planning, /问答、评估、审查默认只读.*获准实施、修复或跑测.*无锁.*百分比额度 > 0%.*自动派单/u)
  assert.match(gemini.delivery, /本机 Codex.*write: true.*多文件.*数据库迁移.*自动化回归.*Gemini 停写等待/u)
  assert.match(gemini.delivery, /独立高保真原型.*可视化.*1–2 处极小文案或样式微调.*Gemini.*本地实测/u)
  assert.match(gemini.boundary, /0% 默认不调.*用户明确指定.*自动降级.*Gemini.*本地完成并实测.*注明额度状态/u)
  assert.match(gemini.review, /Codex 验证后.*Gemini 只读复核 git diff.*门禁回执.*真实画面.*同一 Codex 会话续修/u)
  assert.match(gemini.review, /Gemini 自改正式代码.*有额度.*自动.*只读 codex_review/u)
  assert.match(roles.boundaryRule, /无锁.*> 0%.*授权自动覆盖.*write: true.*无需另行点名/u)
  assert.match(roles.boundaryRule, /百分比额度归零默认不调，除非用户明确指定无额度仍调用/u)
  const codex = roles.entryRoutes[1]
  assert.match(codex.scope, /全场景/u)
  assert.match(codex.delivery, /独立.*高保真交互原型.*可视化.*同宽实测.*获准实施.*仅获跑测授权时不改代码/u)
  assert.ok(roles.tasks.every(({ codex, gemini }) => codex && gemini))
  assert.equal(roles.tasks.filter(({ category }) => category === '产品').length, 4)
  assert.equal(roles.tasks.filter(({ category }) => category === '工程').length, 12)
  assert.equal(roles.tasks.filter(({ decision }) => decision === '常规').length, 11)
  const joint = roles.tasks.filter(({ decision }) => decision === '联合')
  assert.equal(joint.length, 5)
  assert.ok(joint.every(({ gemini }) => gemini.startsWith('仅负责人切入时')))
  const prototypes = roles.tasks.filter(({ name }) => name.includes('高保真'))
  assert.equal(prototypes.length, 1)
  for (const route of ['codex', 'gemini']) assert.match(prototypes[0][route], /独立制作高保真交互原型.*同宽实测/u)
  assert.match(prototypes[0].recovery, /转正式实现另核授权/u)
  const first = roles.tasks[0]
  assert.match(roles.webRule, /仅用户明确指定时使用 Pro/u)
  assert.equal(roles.tasks.filter((task) => task.effort === 'Pro').length, 0)
  const taskFor = (keyword) => roles.tasks.find(({ name }) => name.includes(keyword))
  assert.match(taskFor('页面布局').chat, /重要交互取舍.*定稿前.*独立比较.*出稿须用户明确指定/u)
  assert.match(taskFor('大范围代码梳理').gemini, /获准.*无锁、有额度.*自动派单并停写等待/u)
  assert.match(taskFor('浏览器自动化测试').codex, /仅获跑测授权时不改代码/u)
  assert.match(taskFor('本地独立代码审查').codex, /默认只读.*跨模块/u)
  assert.match(taskFor('正式前后端开发').gemini, /派本机 Codex.*停写等待.*独立复核/u)
  assert.match(taskFor('固定版本正式验收').gemini, /负责人转 Codex 会话/u)
  for (const keyword of ['视觉验收', '本地独立代码审查']) {
    const task = taskFor(keyword)
    assert.match(task.gemini, /默认只读.*写入授权.*唯一写入者.*源码.*阻塞与严重问题/u)
    assert.match(task.end, /当前写入者.*分级问题与反例|分级问题与反例.*当前写入者/u)
  }
  for (const [keyword, decision, category, effort] of [
    ['需求讨论', '常规', '产品', 'High'], ['领域边界方案评审', '常规', '工程', 'High'],
    ['固定版本正式验收', '常规', '工程', 'XHigh'], ['页面布局', '常规', '产品', '按需'],
    ['高保真交互原型', '常规', '产品', '不介入'], ['视觉验收', '常规', '产品', '不介入'],
    ['大范围代码梳理', '常规', '工程', '不介入'], ['本地独立代码审查', '常规', '工程', '不介入'],
    ['前后端开发', '常规', '工程', '按需'], ['浏览器自动化测试', '常规', '工程', '按需'],
    ['Git 收口', '常规', '工程', '按需'], ['重大业务决策', '联合', '工程', 'XHigh'],
    ['核心架构最终评审', '联合', '工程', 'Max'], ['高风险决策', '联合', '工程', 'XHigh'],
    ['重大业务闭环终审', '联合', '工程', 'XHigh'], ['多轮未解决', '联合', '工程', 'XHigh'],
  ]) {
    assert.equal(taskFor(keyword).decision, decision, keyword)
    assert.equal(taskFor(keyword).category, category, keyword)
    assert.equal(taskFor(keyword).effort, effort, keyword)
  }
  assert.match(roles.model, /Astra$/u)
  const modelRow = `| 网页模型 | ${roles.model} |`
  const geminiSettingRow = `| Gemini | ${roles.geminiRule} |`
  const boundaryRow = `| 调用边界 | ${roles.boundaryRule} |`
  const changed = source.replace(modelRow, '| 网页模型 | 新版基准 |')
  const next = readAgentRoles(changed.replaceAll('\n', '\r\n'))
  assert.equal(next.model, '新版基准')
  assert.deepEqual(next.entryRoutes, roles.entryRoutes)
  assert.deepEqual(next.tasks, roles.tasks)
  const updated = readAgentRoles(source.replace(first.evidence, '新版交付依据'))
  assert.equal(updated.tasks[0].evidence, '新版交付依据')
  const row = source.split('\n').find((line) => line.startsWith(`| ${first.name} |`))
  const geminiTaskRow = source.split('\n').find((line) => line.startsWith('| 本地独立代码审查与跨模块排查 |'))
  const geminiRouteRow = source.split('\n').find((line) => line.startsWith('| Gemini 起手 |'))
  for (const broken of [
    source.replace(row, `${row}\n${row}`),
    source.replace(row, row.replace('| 常规 |', '| Codex |')),
    source.replace(row, row.replace(first.chat, '')),
    source.replace(row, row.replace(first.gemini, '')),
    source.replace(row, row.replace(first.codex, '')),
    source.replace(row, row.replace(first.effort, 'Pro')),
    ...['按需', 'Medium', 'High', 'XHigh', 'Max', 'Pro'].map((effort) =>
      source.replace(geminiTaskRow, geminiTaskRow.replace('| 工程 | 不介入 |', `| 工程 | ${effort} |`))),
    source.replace('| 工程 | Max |', '| 工程 | 按需 |'),
    source.replace('| 工程 | Max |', '| 工程 | 不介入 |'),
    source.replace('| 工程 | Max |', '| 工程 | Pro |'),
    source.replace('| 工程 | 按需 |', '| 工程 | 不介入 |'),
    source.replace('| 联合裁定 |', '| 未知设置 |'),
    source.replace('id="entry-routes"', 'id="missing-routes"'),
    source.replace(geminiRouteRow, geminiRouteRow.replace('| Gemini 起手 |', '| 未知起手 |')),
    source.replace(geminiRouteRow, geminiRouteRow.replace(roles.entryRoutes[0].boundary, '')),
    source.replace('id="agent-roles"', 'id="missing"'),
    source.replace(modelRow, '| 其他 | 未知 |'),
    source.replace(geminiSettingRow, '| 其他 | 未知 |'),
    source.replace(boundaryRow, '| 其他 | 未知 |'),
    source.replace(modelRow, `${modelRow}\n${modelRow}`),
    source.replace(modelRow, '| 网页模型 | 按需 |'),
    source.replace(row, row.replace('| 产品 |', '| 未知 |')),
    source.replace(row, row.replace('| 产品 |', '| 按需 |')),
    source.replace('| 工程 | 按需 |', '| 按需 | 按需 |'),
    source.replace(modelRow, '| 网页模型 | 不介入 |'),
  ]) assert.equal(readAgentRoles(broken), null)
})

test('分工检索按完整词核对档位与参与方式，保留其他字段的组合搜索', () => {
  const roles = readAgentRoles(readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8'))
  const find = (keyword, view = '') => filterAgentTasks(roles, view, keyword)
  for (const [effort, count] of [['High', 2], ['XHigh', 5], ['Max', 1], ['按需', 4], ['不介入', 4]]) {
    const matches = find(effort.toLowerCase())
    assert.equal(matches.length, count, effort)
    assert.ok(matches.every((task) => task.effort === effort))
    assert.deepEqual(find(effort, 'Codex'), matches)
    assert.deepEqual(find(effort, 'Gemini'), [])
  }
  assert.deepEqual(find('  产品   HIGH  ').map((task) => task.name), ['需求讨论、业务梳理与产品规划'])
  assert.deepEqual(find('独立比较 按需').map((task) => task.name), ['页面布局、交互设计与方案比较'])
  assert.deepEqual(find('High XHigh'), [])
  assert.deepEqual(find('不介入 自动化'), [])
  assert.deepEqual(find('Pro'), [])
  const withOverrideNote = { ...roles, tasks: [{ ...roles.tasks[0], chat: '用户明确指定时才用 Pro' }] }
  assert.deepEqual(filterAgentTasks(withOverrideNote, '', 'pro'), [])
  assert.equal(filterAgentTasks(withOverrideNote, '', '明确指定').length, 1)
  assert.equal(find('XHigh', '联合').length, 4)
  assert.equal(find(roles.model).length, 8)
  assert.deepEqual(find(roles.model, 'Gemini'), [])
  assert.equal(find('高保真', 'Gemini').length, 1)
})

test('search matches an actual step and its source-backed topic', () => {
  const source = readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8')
  const { topics } = inspectProjectSkillExecutionGuides(source)
  const skill = { name: 'plush-chat-collaboration', topics }
  assert.deepEqual(filterProjectSkills([skill], 'GITLAB_CI'), [skill])
  assert.deepEqual(findProjectSkillSearchPosition(topics, 'gitlab_ci'), { topic: 'gitlab-evidence', step: 'ci' })
  assert.deepEqual(findProjectSkillSearchPosition(topics, 'GitLab CI 与合并请求'), { topic: 'gitlab-evidence' })
  assert.deepEqual(findProjectSkillSearchPosition(topics, 'list_projects list_threads'), {
    topic: 'chat-handoff', step: 'prepare',
  })
  for (const [query, step] of [
    ['send_message_to_thread', 'send'],
    ['set_thread_title', 'send'],
    ['read_thread', 'readback'],
  ]) {
    assert.deepEqual(findProjectSkillSearchPosition(topics, query), { topic: 'chat-web-acceptance', step })
  }
})

test('the Chat guide keeps read-only lookup local and stops before an unverified send or retry', () => {
  const source = readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8')
  const { topics } = inspectProjectSkillExecutionGuides(source)
  const topic = topics.find(({ id }) => id === 'chat-handoff')
  const web = topics.find(({ id }) => id === 'chat-web-acceptance')
  const readingChart = buildProjectSkillReadingChart(web)
  assert.deepEqual(findProjectSkillSearchPosition(topics, '左上角当前模式为 ChatGPT'), { topic: web.id, step: 'target' })
  assert.deepEqual(findProjectSkillSearchPosition(topics, 'isWork'), { topic: web.id, step: 'send' })
  const wire = (from, to) => web.edges.find((edge) => edge.from === from && edge.to === to).id
  assert(!readingChart.includes(`class ${wire('target', 'send')} diagramConditionWire`))
  assert(readingChart.includes(`class ${wire('target', 'blocked')} diagramConditionWire`))
  assert(readingChart.includes(`class ${wire('verify', 'target')} diagramReturnWire`))
  const invalidMainline = inspectProjectSkillExecutionGuides(
    source.replace('mainline: target send sources readback verify finish', 'mainline: target verify finish')
  ).topics.find(({ id }) => id === 'chat-web-acceptance')
  assert(invalidMainline.check.errors.some(({ code }) => code === 'mainline'))
  const lookup = topic.edges.find(({ condition }) => condition?.includes('仅查会话'))
  assert.ok(lookup)
  const readOnly = resolveProjectSkillRoute(topic, [lookup.key, 'local:prepare'])
  assert.equal(readOnly.outcome, 'end')
  assert.deepEqual(readOnly.path, ['request', 'finish'])
  assert.deepEqual(readOnly.choices, [lookup.key])
  assert.deepEqual(findProjectSkillSearchPosition(topics, '项目预授权'), { topic: 'chat-handoff', step: 'request' })
  assert.equal(resolveProjectSkillRoute(topic, ['request:local', 'local:finish']).outcome, 'end')
  for (const branch of [['request:local', 'local:blocked'], ['request:prepare', 'prepare:blocked']]) {
    const route = resolveProjectSkillRoute(topic, branch)
    assert.equal(route.outcome, 'stop')
    assert.equal(route.path.includes('ready'), false)
  }
  // 新模块可先讨论，但送验必须从本地验证进入。旧链接里的后续选择不能跳过前置条件。
  const entry = resolveProjectSkillRoute(topic, ['local:prepare', 'prepare:ready'])
  assert.deepEqual(entry.path, ['request'])
  assert.deepEqual(entry.decisions[0].options.map(({ condition, to }) => [condition, to]), [
    ['仅查会话、本地讨论或备稿', 'finish'],
    ['实施、验证或送验', 'local'],
    ['获准讨论、评审或出稿', 'prepare'],
  ])
  const discussion = resolveProjectSkillRoute(topic, ['request:prepare', 'prepare:ready'])
  assert.deepEqual(discussion.path, ['request', 'prepare', 'ready'])
  const pendingLocal = resolveProjectSkillRoute(topic, ['request:local', 'prepare:ready'])
  assert.equal(pendingLocal.outcome, 'condition')
  assert.deepEqual(pendingLocal.path, ['request', 'local'])
  assert.deepEqual(pendingLocal.decisions.at(-1).options.map(({ condition, to }) => [condition, to]), [
    ['本轮在本地结束', 'finish'],
    ['获准送验且本地通过', 'prepare'],
    ['本地验证受阻且仍需网页验收', 'blocked'],
  ])
  const blockedLocal = resolveProjectSkillRoute(topic, ['request:local', 'local:blocked', 'prepare:ready'])
  assert.deepEqual(blockedLocal.path, ['request', 'local', 'blocked'])
  const acceptedLocal = resolveProjectSkillRoute(topic, ['request:local', 'local:prepare', 'prepare:ready'])
  assert.deepEqual(acceptedLocal.path, ['request', 'local', 'prepare', 'ready'])

  for (const branch of [['target:blocked'], ['target:send', 'send:blocked']]) {
    const route = resolveProjectSkillRoute(web, branch)
    assert.equal(route.outcome, 'stop')
    assert.equal(route.path.includes('sources'), false)
  }
  const pending = ['target:send', 'send:delivery']
  assert.equal(resolveProjectSkillRoute(web, pending).outcome, 'condition')
  assert.equal(resolveProjectSkillRoute(web, pending).path.at(-1), 'delivery')
  assert.deepEqual(resolveProjectSkillRoute(web, pending).decisions.at(-1).options.map(({ to }) => to), ['sources', 'blocked', 'recovery'])
  assert.equal(resolveProjectSkillRoute(web, [...pending, 'delivery:blocked']).outcome, 'stop')
  assert.equal(resolveProjectSkillRoute(web, [...pending, 'delivery:sources']).path.at(-1), 'readback')

  for (const route of [
    ['target:send', 'send:recovery'],
    [...pending, 'delivery:recovery'],
    ['target:send', 'send:sources', 'readback:recovery'],
  ]) {
    const result = resolveProjectSkillRoute(web, route)
    assert.equal(result.outcome, 'end')
    assert.equal(result.path.at(-1), 'recovery')
    assert.equal(result.path.includes('finish'), false)
  }

  const review = ['target:send', 'send:sources', 'readback:verify']
  assert.equal(resolveProjectSkillRoute(web, [...review, 'verify:blocked']).outcome, 'stop')
  const { options } = resolveProjectSkillRoute(web, review).decisions.at(-1)
  assert.deepEqual(resolveProjectSkillRoute(web, [...review, 'verify:target']).choices, review)
  for (const condition of ['证据不足，已补证', '不通过，已修复复测']) {
    const choice = options.find((option) => option.condition === condition)
    assert.ok(choice)
    const recheck = resolveProjectSkillRoute(web, [...review, choice.key])
    assert.equal(recheck.outcome, 'return')
    assert.equal(recheck.path.at(-1), 'target')
    assert.equal(recheck.path.includes('finish'), false)
  }
  assert.equal(options.find(({ to }) => to === 'finish').condition, '意见已核或验收通过')
  assert.equal(resolveProjectSkillRoute(web, [...review, 'verify:finish']).outcome, 'end')
})

test('Chat recovery separates missing messages, failed answers and full chats without blind retries', () => {
  const source = readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8')
  const { topics } = inspectProjectSkillExecutionGuides(source)
  const recovery = topics.find(({ id }) => id === 'chat-recovery')
  const route = (...choices) => resolveProjectSkillRoute(recovery, choices)
  const branch = ['state:full', 'full:branch']
  for (const choices of [
    ['state:stop'], ['state:full', 'full:stop'], [...branch, 'branch:stop'], ['state:retry', 'check:stop'],
  ]) {
    const stopped = route(...choices, 'check:resume')
    assert.equal(stopped.outcome, 'stop')
    assert.equal(stopped.path.includes('resume'), false)
    assert.equal(stopped.path.includes('fresh'), false)
  }
  for (const action of ['retry', 'resend']) {
    assert.deepEqual(route(`state:${action}`, 'check:resume').path, ['state', action, 'check', 'resume'])
  }
  const retry = route('state:retry', 'check:state')
  assert.equal(retry.outcome, 'return')
  assert.deepEqual(retry.path, ['state', 'retry', 'check', 'state'])
  for (const [choices, steps] of [
    [[...branch, 'branch:handoff'], ['branch']],
    [[...branch, 'branch:fresh'], ['branch', 'fresh']],
    [['state:full', 'full:fresh'], ['fresh']],
  ]) {
    assert.deepEqual(route(...choices, 'check:resume').path, ['state', 'full', ...steps, 'handoff', 'check', 'resume'])
  }
  assert.match(source, /回执且原会话核实缺失.*最多一次/u)
  assert.match(source, /重复执行风险.*最多两次.*不新增用户消息/u)
  assert.match(source, /跨聊天、跨回合不重置，回修另计/u)
  assert.match(source, /指定原会话、禁止新建.*不自动「添加到项目来源」/u)
  assert.match(source, /分支再次满时.*新建一次.*新聊天仍满即停/u)
  assert.match(source, /snapshotId.*expectedHead.*漂移先对齐/u)
})

test('existing document catalog and relative-link navigation support Skill sources and reference headings', () => {
  const loadSource = async () => '# 页面治理'
  const docs = buildDevDocsItems({
    '../../../../.agents/skills/plush-page/SKILL.md': loadSource,
    '../../../../.agents/skills/plush-page/references/layout.md': '# 布局',
  })
  assert.equal(
    docs.find((doc) => doc.path.endsWith('SKILL.md')).loadSource,
    loadSource
  )
  assert.deepEqual(
    resolveDevDocsMarkdownHref(
      'references/layout.md#layout',
      '.agents/skills/plush-page/SKILL.md'
    ),
    {
      path: '.agents/skills/plush-page/references/layout.md',
      headingId: 'layout',
    }
  )
  assert.deepEqual(
    resolveDevDocsMarkdownHref(
      '../../../docs/guide.md',
      '.agents/skills/plush-page/SKILL.md'
    ),
    {
      path: 'docs/guide.md',
      headingId: '',
    }
  )
})

test('project rules bind each scenario to the current AGENTS paragraph and a valid Skill branch', () => {
  const source = readFileSync(new URL('../../../../AGENTS.md', import.meta.url), 'utf8')
  const catalog = readdirSync(new URL('../../../../.agents/skills/', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map(({ name }) => {
      const markdown = readFileSync(new URL(`../../../../.agents/skills/${name}/SKILL.md`, import.meta.url), 'utf8')
      return { name, topics: inspectProjectSkillExecutionGuides(markdown).topics }
    })
  const rows = buildProjectRules(source, catalog)
  assert.equal(resolveEngineeringDocumentView(new URLSearchParams('view=rules')), PROJECT_RULES_LOCATION)
  assert.equal(new Set(rows.map(({ id }) => id)).size, rows.length)
  assert.deepEqual(filterProjectRules(rows, 'issues', ''), [])
  for (const row of rows) {
    assert.ok(row.sources.length && row.branches.length > 1, row.id)
    const link = new URL(projectRuleSkillLocation(row), 'http://localhost')
    assert.equal(link.pathname, '/__dev/project-skills')
    assert.equal(link.searchParams.get('skill'), row.skill.name)
    assert.equal(link.searchParams.get('topic'), row.topic.id)
    assert.equal(link.searchParams.get('step'), row.node.id)
    assert.equal(projectRuleSkillLocation(row, 'missing-node'), null)
    assert.ok(row.destination.to.startsWith('/__dev/'))
    assert.ok(filterProjectRules(rows, '', row.destination.label).includes(row))
    assert.ok(row.references.every(([, to]) => to !== row.destination.to))
    assert.ok(row.branches.every(({ condition, target }) => condition && target.id), row.id)
    for (const item of row.sources) assert.equal(source.split(/\r?\n/u)[item.line - 1], `- ${item.text}`)
  }
  assert.deepEqual(filterProjectRules(rows, 'delivery', '开发库 恢复演练').map((item) => item.id), ['migration'])
  const [reading] = filterProjectRules(rows, 'implementation', '人类可读 AI')
  assert.equal(reading.id, 'workbench-reading')
  assert.equal(reading.destination.to, '/__dev/business-chain-audit')
  assert.match(projectRuleSkillLocation(reading), /skill=plush-workbench-visualization&topic=visual-review&step=verify/u)
  const lostRule = buildProjectRules(source.replace('禁止让人解读机器输出才能判断', '待核实'), catalog)
  assert.deepEqual(filterProjectRules(lostRule, 'issues', '').map((row) => row.id), [reading.id])
  assert.deepEqual(filterProjectRules(rows, '', '数据库迁移').map((item) => item.id), ['migration'])
  assert.equal(filterProjectRules(rows, 'implementation', 'Git 提交').length, 0)
  assert.ok(filterProjectRules(rows, 'collaboration', 'worktree').some(({ id }) => id === 'collaboration'))
  const collaboration = rows.find(({ id }) => id === 'collaboration')
  assert.ok(collaboration.cells.every((cell) => !cell.missing))
  assert.match(collaboration.cells[0].label, /共用 main，单一写入者.*两端均可独立做高保真原型.*Gemini 起手时.*百分比额度.*单向调用本机 Codex/u)
  assert.match(source, /本轮实施、修复或跑测授权自动覆盖.*本机 Codex.*write: true.*唯一写入者.*仅准跑测时只跑测/u)
  assert.match(source, /派单期间 Gemini 停写等待.*只读复核.*git diff.*同一 Codex 会话续修.*只读 `codex_review`/u)
  assert.match(collaboration.cells[0].label, /无锁.*自动单向调用.*停写等待并复核/u)
  assert.match(collaboration.cells[1].label, /零额度默认由 Gemini 本地完成.*用户明确指定/u)
  assert.match(collaboration.cells[2].label, /严禁 Codex 调用 Gemini/u)
  assert.deepEqual(collaboration.cells[2].sources.map(({ heading }) => heading), ['Git 与交接', '个人开发方式与工作区'])
  for (const phrase of ['均可统筹产品与工程全场景', '严禁 Codex 调用 Gemini', '确认 Codex 仍有百分比额度时单向调用本机 Codex']) {
    const changed = buildProjectRules(source.replace(phrase, '待核实'), catalog)
    assert.deepEqual(filterProjectRules(changed, 'issues', '').map(({ id }) => id), ['collaboration'])
  }
  const missing = buildProjectRules(source.replace('通过审计与恢复演练后自动迁移', '另行审查'), catalog)
  const affected = filterProjectRules(missing, 'issues', '')
  assert.deepEqual(affected.map((item) => item.id), ['migration'])
  assert.equal(affected[0].cells[0].label, '原文需核对')
  const divergent = structuredClone(catalog)
  divergent.find((skill) => skill.name === 'plush-operations-governance')
    .topics.find((topic) => topic.id === 'release').nodes.find((node) => node.id === 'ready').operation = '每次等待确认'
  assert.equal(buildProjectRules(source, divergent).find((row) => row.id === 'migration').mismatch, true)
  assert.ok(buildProjectRules(source, []).every((row) => row.issue && !row.branches.length && !projectRuleSkillLocation(row)))
  assert.equal(rows.find(({ id }) => id === 'git').destination.purpose, '查阅')
  assert.equal(rows.find(({ id }) => id === 'changes').destination.purpose, '登记')
})

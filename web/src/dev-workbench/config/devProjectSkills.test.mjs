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
import { extractMarkdownAnchorIds } from '../../common/components/markdown/anchors.mjs'
import { filterHarnessChecks, harnessChecks, harnessDomains, harnessNode } from './devProjectSkillsHarness.mjs'
import { resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'
import { PROJECT_RULES_LOCATION, HARNESS_LOCATION } from './devWorkspaceDocumentViews.mjs'
import { filterAgentTasks, NODE_RULES_REFERENCE, readAgentRoles, roleFlow, roleFlowBrains, roleFlowModes } from './devProjectSkillsRoles.mjs'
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
    ['main', '可继续'], ['condition', '缺少依据'], ['main', '通过'], ['return', '复核'],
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
  assert.match(roles.boundaryRule, /仅 Gemini.*开关开启且有百分比额度.*单向调本机 Codex.*单一写入者.*高风险、新模块、迁移与高保真转开发.*只读审计反例.*审施合一.*硬反例停写上报.*限 1 轮/u)
  assert.match(roles.boundaryRule, /脏改动.*index\.lock.*迁移、Git 和发布分别核实授权/u)
  assert.match(source, /施工前源码反例审计（Preflight Audit）.*无锁.*百分比额度 > 0%.*Neon.*高保真转开发.*只读 Codex.*Schema.*状态机.*并发锁.*事务一致性.*共享控件.*Sol.*无冲突同线程直接实施.*限 1 轮.*未收敛.*交负责人/u)
  assert.match(source, /本地工具连续 3 步未收口即硬熔断/u)
  assert.match(source, /关闭或状态未知时不查额度、不调用 Codex.*已开始任务自然结束.*原写入者退出.*仅排查或仅准跑测时不改代码/u)
  assert.doesNotMatch(source, /Carbon 独立制作|极小微调.*直办|各自可独立完成布局/u)
  assert.match(roles.codexRule, /按需时低风险任务默认单代理.*独立复核.*火力全开.*并行委派.*关闭时.*子代理默认继承会话模型和推理档位.*新会话.*已有会话/u)
  assert.match(roles.geminiRule, /Carbon\/Neon 双主脑.*Carbon 起手只做规划定界、反例裁决与只读终审.*Neon 起手可直出高保真.*免套娃.*手切 Carbon.*本地 3 步硬熔断/u)
  assert.deepEqual(roles.entryRoutes.map(({ entry }) => entry), ['Gemini 起手', 'Codex 起手'])
  const [gemini, codex] = roles.entryRoutes
  assert.match(gemini.scope, /Carbon\/Neon 双主脑.*Carbon 起手.*禁写高保真.*Neon 起手.*直出高保真.*免套娃.*3 步硬熔断.*本机验证交 Helium/u)
  assert.match(gemini.planning, /先核调用开关，开启才查百分比额度.*高风险、新模块、迁移、Neon 高保真.*只读 Codex.*审施合一.*无冲突同线程实施.*硬反例停写上报.*限 1 轮.*交负责人/u)
  assert.match(gemini.delivery, /停写等待.*Helium codex-worker 零轮询.*本机 Codex 独占改码.*write: true.*沙箱外.*DB.*门禁.*截图交 Helium/u)
  assert.match(gemini.review, /差异、门禁回执与实页图.*当前主脑（Carbon\/Neon）只读终审.*仍获准.*原 Codex 会话续修.*仅用户指定或高风险确需.*只读 codex_review/u)
  assert.doesNotMatch(gemini.review, /有额度自动调|自改正式代码后.*自动调/u)
  assert.match(gemini.boundary, /无网页预授权.*关闭或未知不查额度、不调 Codex.*额度不明不调.*0% 默认不调.*用户明确指定.*降级说明状态.*Neon.*Helium.*负责人转 Codex 会话/u)
  assert.match(codex.scope, /独立.*高保真原型与可视化.*同宽实测/u)
  assert.match(codex.planning, /两端问答、评估和审查默认只读.*按授权邀网页评审/u)
  assert.match(codex.delivery, /两端审查先核实源码.*仅获写入授权且为唯一写入者.*直修阻塞与严重问题/u)
  assert.match(codex.review, /分级问题与反例交当前写入者.*固定版本送网页验收.*跨模块覆盖/u)
  assert.match(codex.boundary, /严禁直接或间接调用 Gemini.*不唤醒会话/u)

  assert.deepEqual(roles.tasks.map(({ name, decision, category, effort }) => [name, decision, category, effort]), [
    ['需求梳理与产品规划', '常规', '产品', 'Pro'],
    ['页面布局与交互方案比较', '常规', '产品', '按需'],
    ['高保真交互原型与视觉验收', '常规', '产品', '不介入'],
    ['代码梳理与任务拆解', '常规', '工程', '不介入'],
    ['独立代码审查与跨模块排查', '常规', '工程', '不介入'],
    ['正式前后端开发与工程落地', '常规', '工程', '按需'],
    ['浏览器自动化测试与调试', '常规', '工程', '按需'],
    ['Git 收口、迁移与发布核验', '常规', '工程', '按需'],
    ['核心架构与高风险迁移决策', '联合', '工程', 'Pro'],
    ['核心架构最终评审', '联合', '工程', 'Pro'],
    ['重大业务闭环发布前终审', '联合', '工程', 'Pro'],
  ])
  for (const task of roles.tasks) {
    if (task.decision === '联合') assert.match(task.gemini, /^仅负责人切入时/u)
    for (const field of ['codex', 'gemini', 'chat', 'start', 'end', 'evidence', 'recovery']) {
      const text = task[field]
      if (field === 'chat' && task.effort === '不介入') {
        assert.equal(text, '本地完成')
        continue
      }
      assert.ok(text.length >= 14 && text.length <= 28, `${task.name} / ${field} · ${text}`)
      assert.doesNotMatch(text, /默认只读|唯一写入者|停写等待|仅准跑测|(?:^|\s)(?:Medium|High|XHigh|Max|Pro)(?:\s|$)/iu)
      assert.ok(!text.includes(roles.model))
    }
  }
  const [first, layout, prototype, breakdown, review, development, automation, release] = roles.tasks
  assert.equal(roles.defaultEffort, 'Pro')
  assert.match(roles.webRule, /用户指定优先.*按需介入.*沿用网页默认档.*不自动购买额度/u)
  const defaultRow = '| 网页默认档 | Pro |'
  const changedDefault = readAgentRoles(source.replace(defaultRow, '| 网页默认档 | Max |'))
  assert.equal(changedDefault.defaultEffort, 'Max')
  assert.deepEqual(changedDefault.tasks, roles.tasks.map((task) =>
    task.effort === 'Pro' ? { ...task, effort: 'Max' } : task))
  assert.match(first.gemini, /Carbon\/Neon定边界.*高风险派Codex审反例/u)
  assert.match(layout.chat, /重要交互取舍.*定稿前.*独立比较.*出稿须用户明确指定/u)
  assert.match(layout.gemini, /Carbon定布局派Neon.*Neon起手直调并实测/u)
  assert.match(prototype.codex, /独立制作高保真.*同宽实测/u)
  assert.match(prototype.gemini, /Carbon派Neon编码.*Neon起手直出原型并实测/u)
  assert.match(prototype.recovery, /转正式实现另核授权/u)
  assert.match(breakdown.gemini, /Carbon\/Neon定界.*Codex\/Helium查码/u)
  assert.match(review.codex, /源码.*跨模块.*反例/u)
  assert.match(review.gemini, /Codex\/Helium初筛.*Carbon\/Neon裁决/u)
  assert.match(development.gemini, /Codex 审施合一独占改码.*Helium 跑本机门禁/u)
  assert.match(automation.gemini, /Codex\/Helium跑测.*Carbon\/Neon终审/u)
  assert.match(release.gemini, /授权、基线与恢复条件.*门禁.*回执/u)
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
  const geminiTaskRow = source.split('\n').find((line) => line.startsWith(`| ${review.name} |`))
  const geminiRouteRow = source.split('\n').find((line) => line.startsWith('| Gemini 起手 |'))
  for (const broken of [
    source.replace(row, `${row}\n${row}`),
    source.replace(row, row.replace('| 常规 |', '| Codex |')),
    source.replace(row, row.replace(first.chat, '')),
    source.replace(row, row.replace(first.gemini, '')),
    source.replace(row, row.replace(first.codex, '')),
    source.replace(defaultRow, ''),
    source.replace(defaultRow, '| 网页默认档 | 按需 |'),
    source.replace(defaultRow, '| 网页默认档 | 未知 |'),
    source.replace(row, row.replace('| 产品 | 默认 |', '| 产品 | 未知 |')),
    ...['按需', '默认', 'Medium', 'High', 'XHigh', 'Max', 'Pro'].map((effort) =>
      source.replace(geminiTaskRow, geminiTaskRow.replace('| 工程 | 不介入 |', `| 工程 | ${effort} |`))),
    source.replace('| 工程 | 默认 |', '| 工程 | 按需 |'),
    source.replace('| 工程 | 默认 |', '| 工程 | 不介入 |'),
    source.replace('| 工程 | 默认 |', '| 工程 | 未知 |'),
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

test('协作流程保留冲突裁决、同线程回修、Carbon/Neon 双主脑与无 Codex 降级路径', () => {
  assert.deepEqual(roleFlowBrains.map(({ value }) => value), ['Carbon', 'Neon'])
  assert.deepEqual(roleFlowModes.map(({ value }) => value), ['audit', 'routine', 'local'])
  for (const { value: brain } of roleFlowBrains) {
    const neon = brain === 'Neon'
    for (const { value } of roleFlowModes) {
      const { nodes, edges } = roleFlow(value, brain)
      const ids = nodes.map(({ id }) => id)
      assert.equal(new Set(ids).size, nodes.length)
      assert.ok(nodes.every(({ entry, model, stop, output }) => entry && model && stop && output))
      assert.equal(nodes[0].model, brain)
      assert.match(nodes[0].stop, neon ? /连续 3 步未收口即下放/u : /不写高保真.*连续 3 步未收口即下放/u)
      assert.ok(edges.every(([from, to, label]) => ids.includes(from) && ids.includes(to) && label))
      const links = edges.map(([from, to]) => [from, to])
      if (value === 'local') {
        if (neon) {
          assert.deepEqual(ids, ['plan', 'verify', 'review'])
          assert.deepEqual(links, [['plan', 'verify'], ['verify', 'review'], ['review', 'plan']])
        } else {
          assert.deepEqual(ids, ['plan', 'local', 'verify', 'review'])
          assert.deepEqual(links, [['plan', 'local'], ['local', 'verify'], ['verify', 'review'], ['review', 'local']])
        }
        assert.ok(nodes.every(({ model }) => !model.includes('Codex')))
        continue
      }
      assert.deepEqual(links, [
        ['plan', 'prepare'], ['prepare', 'audit'], ['audit', 'code'], ['audit', 'judge'],
        ['judge', 'code'], ['code', 'verify'], ['verify', 'review'], ['review', 'code'],
      ])
      const stage = (id) => nodes.find((node) => node.id === id)
      assert.equal(stage('prepare').model, neon || value === 'routine' ? 'Helium' : 'Neon / Helium')
      assert.match(stage('audit').hint, value === 'audit' ? /只读/u : /审施合一.*同线程/u)
      assert.match(stage('judge').stop, neon ? /限 1 轮.*手切 Carbon/u : /限 1 轮.*交负责人/u)
      assert.match(stage('code').stop, /Helium codex-worker 零轮询/u)
      assert.match(stage('code').stop, /超时或重启.*轮次.*进程.*差异.*原写入者退出/u)
      assert.match(stage('review').entry, /决定版本.*执行轮次.*同版门禁回执/u)
      assert.equal(stage('verify').model, 'Helium')
      assert.equal(stage('review').model, brain)
    }
  }
})

test('分工检索按完整词核对档位与参与方式，保留其他字段的组合搜索', () => {
  const roles = readAgentRoles(readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8'))
  const find = (keyword, view = '') => filterAgentTasks(roles, view, keyword)
  for (const [effort, count] of [['Pro', 4], ['按需', 4], ['不介入', 3]]) {
    const matches = find(effort.toLowerCase())
    assert.equal(matches.length, count, effort)
    assert.ok(matches.every((task) => task.effort === effort))
    assert.deepEqual(find(effort, 'Codex'), matches)
    assert.deepEqual(find(effort, 'Gemini'), [])
  }
  assert.deepEqual(find('  产品   PRO  ').map((task) => task.name), ['需求梳理与产品规划'])
  assert.deepEqual(find('独立比较 按需').map((task) => task.name), ['页面布局与交互方案比较'])
  assert.deepEqual(find('High XHigh'), [])
  assert.deepEqual(find('不介入 自动化'), [])
  assert.deepEqual(find('Astra Pro'), find(roles.model))
  assert.deepEqual(find('Pro 按需'), [])
  const mixed = {
    ...roles,
    tasks: [
      { ...roles.tasks[0], effort: 'XHigh', chat: '用户指定 Pro 时调整' },
      { ...roles.tasks[1], effort: 'High' },
    ],
  }
  assert.deepEqual(filterAgentTasks(mixed, '', 'pro'), [])
  assert.deepEqual(filterAgentTasks(mixed, '', 'high'), [mixed.tasks[1]])
  assert.deepEqual(filterAgentTasks(mixed, '', '用户指定'), [mixed.tasks[0]])
  assert.equal(find('Pro', '联合').length, 3)
  assert.equal(find(roles.model).length, 4)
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
  assert.equal(resolveDevWorkspaceTool('/__dev/project-skills', '?view=rules').view.label, '项目规则')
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
  // 共享工作区原文还规定了数据库迁移的串行互斥。
  assert.deepEqual(filterProjectRules(rows, '', '数据库迁移').map((item) => item.id), ['migration', 'collaboration'])
  assert.deepEqual(filterProjectRules(rows, 'delivery', '数据库迁移').map((item) => item.id), ['migration'])
  assert.equal(filterProjectRules(rows, 'implementation', 'Git 提交').length, 0)
  assert.ok(filterProjectRules(rows, 'collaboration', 'worktree').some(({ id }) => id === 'collaboration'))
  const validation = rows.find(({ id }) => id === 'validation')
  assert.match(validation.cells[0].label, /复用有效证据.*冲突、失效或覆盖不足.*复验/u)
  assert.match(validation.sources.map(({ text }) => text).join(' '), /同版同范围同状态.*有效证据.*按影响补查复验.*正式门禁照常执行/u)
  for (const clause of ['优先复用同版同范围同状态的有效证据', '证据冲突、失效或覆盖不足时按影响补查复验']) {
    const changed = buildProjectRules(source.replace(clause, '待核实'), catalog)
    assert.deepEqual(filterProjectRules(changed, 'issues', '').map(({ id }) => id), ['validation'])
  }
  const collaboration = rows.find(({ id }) => id === 'collaboration')
  assert.ok(collaboration.cells.every((cell) => !cell.missing))
  assert.match(collaboration.cells[0].label, /共用 main，单会话内单一写入者.*互不重叠模块可并行.*热点模块或共享生成物排队.*Gemini 双主脑.*Carbon 起手.*Neon\/Codex.*Neon 起手.*直出高保真.*免套娃.*3 步硬熔断.*本机验证交 Helium/u)
  assert.match(source, /Gemini 起手支持双主脑.*Carbon 起手只做讨论规划、交互规格、反例裁决与只读终审.*Neon 起手统筹定界终审并可直接产出高保真原型.*免套娃派 Neon.*本地工具连续 3 步未收口即硬熔断下放.*刷库、服务端口、门禁锁与截图交 Helium/u)
  assert.match(source, /开启、无锁且 Codex 百分比额度 > 0%.*本轮实施、修复或跑测授权自动覆盖.*本机 Codex.*write: true.*唯一写入者.*仅排查或仅准跑测时不改代码/u)
  assert.match(source, /高风险、新模块、迁移或 Neon（含起手直出与子代理产出）高保真转开发前先派只读 Codex.*施工前源码反例审计.*审施合一.*无冲突同线程实施.*硬反例停写上报当前主脑.*限 1 轮.*手切 Carbon/u)
  assert.match(source, /派单期间本会话 Gemini 停写等待.*只读复核.*git diff.*同一 Codex 会话续修.*仅用户指定或高风险确需独立复核.*只读 `codex_review`/u)
  assert.match(collaboration.cells[1].label, /开关开启、无锁且百分比额度 > 0%.*单向委派本机 Codex.*关闭或未知不查额度、不调用.*零额度须用户明确指定.*Neon 或 Helium/u)
  assert.match(source, /关闭或未知时不查额度、不调用 Codex.*已开始任务自然结束/u)
  assert.match(collaboration.cells[2].label, /只读源码反例审计.*审施合一.*硬反例停写上报.*限 1 轮.*手切 Carbon.*严禁 Codex 调用 Gemini/u)
  assert.deepEqual(collaboration.cells[2].sources.map(({ heading }) => heading), ['Git 与交接', '个人开发方式与工作区'])
  const punctuation = source.replace('main`，单会话', 'main`。单会话')
  assert.deepEqual(filterProjectRules(buildProjectRules(punctuation, catalog), 'issues', ''), [])
  for (const phrase of ['单会话内单一写入者', '默认不传 `--scope` 免 Worktree 并行直跑', 'Worktree 须明确授权', 'Carbon 起手只做讨论规划', 'Neon 起手统筹定界终审并可直接产出高保真原型', '3 步未收口即硬熔断下放', '严禁 Codex 调用 Gemini',
    '开启、无锁且 Codex 百分比额度 > 0%', '施工前源码反例审计', '常规实施审施合一', 'Neon 起手可提示手切 Carbon']) {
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

test('CLI 映射只列已登记的只读命令，核对来源锚点和质量验证落点', () => {
  assert.equal(harnessNode.label, 'CLI 契约与门禁 Harness')
  assert.equal(HARNESS_LOCATION, '/__dev/project-skills?view=harness')
  assert.equal(PROJECT_RULES_LOCATION, '/__dev/project-skills?view=rules')
  const parity = 'node scripts/qa/business-map.mjs --erp-parity'
  assert.deepEqual(harnessChecks.map(({ id, commands }) => [id, ...commands]), [
    ['nodes', NODE_RULES_REFERENCE.command],
    ['view-ownership', 'node scripts/qa/run-test-gate.mjs --kind node --label dev-view-ownership -- node --test web/src/dev-workbench/config/devViewOwnership.test.mjs'],
    ['parity', parity], ['formulas', parity],
    ['skills', 'node scripts/qa/skill-health.mjs', 'node scripts/qa/check-source-probes.mjs'], ['rules', 'bash scripts/qa/agents-size.sh'],
    ['contracts', 'node scripts/gen-public-contracts.mjs --check'], ['layout', 'pnpm --dir web css'],
    ['migration', 'bash scripts/qa/db-guard.sh', 'make -C server migrate_check'],
    ['git', 'GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --cached --name-only'],
  ])
  assert.equal(harnessChecks.find((row) => row.id === 'contracts').related.to, '/__dev/integration?view=changes')
  for (const row of harnessChecks) {
    assert(row.constraint && row.example && row.inspect && row.gate)
    assert(!Object.hasOwn(row, 'status'))
    assert(harnessDomains.some(({ value }) => value && value === row.domain))
    if (row.source.path) {
      const doc = readFileSync(new URL(`../../../../${row.source.path}`, import.meta.url), 'utf8')
      if (row.source.headingId) assert(extractMarkdownAnchorIds(doc).has(row.source.headingId), row.source.path)
    }
    for (const target of [row.source, row.related, row.evidence].filter((item) => item?.to)) {
      assert(target.to.startsWith('/__dev/'))
      const { pathname, search } = new URL(target.to, 'http://localhost')
      const { tool, view } = resolveDevWorkspaceTool(pathname, search)
      if (target === row.evidence) {
        assert.equal(tool.areaKey, 'quality')
        assert(target.label.endsWith(view.label), row.id)
      }
    }
  }
})

test('CLI 映射支持跨列检索、领域交集和无匹配结果', () => {
  const ids = (domain, q) => filterHarnessChecks(domain, q).map((row) => row.id)
  assert.deepEqual(ids('model', 'ERP-PARITY  公式'), ['formulas'])
  assert.deepEqual(ids('model', 'ERP-PARITY'), ['parity', 'formulas'])
  assert.deepEqual(ids('guidance', 'AGENTS.md 32'), ['rules'])
  assert.deepEqual(ids('', 'commit-scope.py'), ['git'])
  assert.deepEqual(ids('delivery', 'CSS'), [])
  assert.deepEqual(ids('unknown', ''), [])
  assert.deepEqual(ids('', '不存在的约束'), [])
})

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildProjectSkillReadingChart,
  checkProjectSkillRoutes,
  filterProjectSkills,
  findProjectSkillSearchPosition,
  inspectProjectSkillExecutionGuides,
  PROJECT_SKILL_STEP_FIELDS,
  resolveProjectSkillRoute,
} from './devProjectSkills.mjs'
import { buildDevDocsItems } from './devDocs.mjs'
import { readAgentRoles } from './devProjectSkillsRoles.mjs'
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
    assert(buildProjectSkillReadingChart(topic).includes(`step0 ${id}@-->|"${condition}"| step1`))
  }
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
  assert.deepEqual(roles.tasks.filter(({ name }) => name.includes('高保真')).map(({ lead }) => lead), ['ChatGPT', 'Codex'])
  const first = roles.tasks[0]
  const changed = source.replace(roles.model, '新版基准').replace(first.evidence, '新版交付依据')
  const updated = readAgentRoles(changed.replaceAll('\n', '\r\n'))
  assert.equal(updated.model, '新版基准')
  assert.equal(updated.tasks[0].evidence, '新版交付依据')
  const row = source.split('\n').find((line) => line.startsWith(`| ${first.name} |`))
  for (const broken of [
    source.replace(row, `${row}\n${row}`),
    source.replace(row, row.replace(first.chat, '')),
    source.replace(row, row.replace(first.effort, 'Pro')),
    source.replace('id="agent-roles"', 'id="missing"'),
    source.replace('| 版本基准 |', '| 其他 |'),
  ]) assert.equal(readAgentRoles(broken), null)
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

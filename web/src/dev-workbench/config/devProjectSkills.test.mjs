import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import {
  filterProjectSkills,
  findProjectSkillSearchPosition,
  inspectProjectSkillExecutionGuides,
  PROJECT_SKILL_STEP_FIELDS,
  resolveProjectSkillRoute,
} from './devProjectSkills.mjs'
import { buildDevDocsItems } from './devDocs.mjs'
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
  assert.deepEqual(topic.edges.map(({ key }) => key), ['step0:step1', 'step0:step1:1'])
  for (const { id, condition } of topic.edges) {
    assert(topic.chart.includes(`step0 ${id}@-->|${condition}| step1`))
  }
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

test('search matches an actual step and its source-backed topic', () => {
  const source = readFileSync(new URL('../../../../.agents/skills/plush-chat-collaboration/SKILL.md', import.meta.url), 'utf8')
  const { topics } = inspectProjectSkillExecutionGuides(source)
  const skill = { name: 'plush-chat-collaboration', topics }
  assert.deepEqual(filterProjectSkills([skill], 'GITLAB_CI'), [skill])
  assert.deepEqual(findProjectSkillSearchPosition(topics, 'gitlab_ci'), { topic: 'gitlab-evidence', step: 'ci' })
  assert.deepEqual(findProjectSkillSearchPosition(topics, 'GitLab CI 与合并请求'), { topic: 'gitlab-evidence' })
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

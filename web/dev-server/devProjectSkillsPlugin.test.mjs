import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { validateSkillRoot } from '../../scripts/qa/skill-health.mjs'
import {
  createDevProjectSkillsPlugin,
  readProjectSkills,
} from './devProjectSkillsPlugin.mjs'

const executionGuide = [
  '',
  '<a id="rules"></a>',
  '## 正式规则',
  '',
  '## 执行流程 / Execution Guide',
  '',
  '### 核对 / inspect',
  '',
  '核对实际结果。',
  '',
  '```mermaid',
  'flowchart LR',
  '  confirm["核对"]',
  '  report["报告"]',
  '  confirm --> report',
  '```',
  '',
  ...['confirm', 'report'].map((step) => [
    `- \`${step}\` [${step}](#rules)`,
    '  - 前置条件：明确目标。',
    '  - 具体操作：检查结果。',
    '  - 完成标准：结果可以核对。',
    '  - 失败处理：保留差异。',
  ].join('\n')),
].join('\n')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plush-project-skills-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), content)
  }
  write(
    '.agents/skills/README.md',
    '| Skill | 适用范围 |\n| --- | --- |\n| `$plush-one` | 页面与布局 |\n| `$plush-two` | 测试判断 |\n'
  )
  write('docs/guide.md', '# Guide\n\n## Evidence\n')
  for (const name of ['plush-one', 'plush-two']) {
    write(
      `.agents/skills/${name}/SKILL.md`,
      `---\nname: ${name}\ndescription: 页面治理。Use for page changes.\n---\n# Skill\n${executionGuide}\n`
    )
    write(
      `.agents/skills/${name}/agents/openai.yaml`,
      `interface:\n  display_name: "Example Skill"\n  short_description: "Inspect project task boundaries and evidence"\n  default_prompt: "Use $${name} to inspect this task."\n`
    )
  }
  return { root, write }
}

test('projects source metadata and task index while leaving reference checks to the validator', (t) => {
  const { root } = fixture(t)
  fs.appendFileSync(
    path.join(root, '.agents/skills/plush-one/SKILL.md'),
    '\n按需使用 $plush-two。\n[依据](../../../docs/guide.md#evidence)\n[External](https://example.com)\n```md\n$plush-one $plush-example\n[Example](missing.md)\n```\n'
  )
  const data = readProjectSkills(root)
  assert.equal(data.health.status, 'ok')
  assert.deepEqual(data.flowHealth, { status: 'ok', topicCount: 2, passingTopics: 2 })
  assert.equal(data.skills.length, 2)
  assert(!Number.isNaN(Date.parse(data.checkedAt)))
  assert.equal(data.source, '.agents/skills')
  const skill = data.skills[0]
  assert.deepEqual({ ...skill, topics: undefined }, {
    name: 'plush-one',
    title: '页面治理',
    scope: '页面与布局',
    summary: 'Inspect project task boundaries and evidence',
    sourcePath: '.agents/skills/plush-one/SKILL.md',
    issues: [],
    flowIssues: [],
    topics: undefined,
  })
  assert.equal(skill.topics[0].check.reachableCount, 2)
  assert(!JSON.stringify(data).includes(root))
})

test('uses the current source for flow checks and keeps document and topic failures distinct', (t) => {
  const { root } = fixture(t)
  const file = path.join(root, '.agents/skills/plush-one/SKILL.md')
  const source = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, source.replace('confirm --> report', 'confirm --> unknown'))
  const invalid = readProjectSkills(root)
  assert.equal(invalid.health.status, 'ok')
  assert.deepEqual(invalid.flowHealth, { status: 'failed', topicCount: 2, passingTopics: 1 })
  const [invalidSkill, validSkill] = invalid.skills
  assert.deepEqual(invalidSkill.topics[0].check.errors.map(({ code }) => code), ['edge-reference', 'unreachable'])
  assert.equal(validSkill.topics[0].check.status, 'ok')

  fs.writeFileSync(file, source.replace('](#rules)', '](#missing)'))
  const missingSource = readProjectSkills(root)
  assert.equal(missingSource.health.status, 'failed')
  assert(missingSource.skills[0].topics[0].check.errors.some(({ code }) => code === 'source-anchor'))

  fs.writeFileSync(file, source)
  assert.equal(readProjectSkills(root).flowHealth.status, 'ok')
})

test('keeps invalid and missing entries visible, using exactly the existing health diagnostics', (t) => {
  const { root, write } = fixture(t)
  write(
    '.agents/skills/plush-one/agents/openai.yaml',
    'interface:\n  display_name: [invalid]\n'
  )
  fs.appendFileSync(
    path.join(root, '.agents/skills/plush-one/SKILL.md'),
    '\n[失效依据](missing.md)\n'
  )
  const data = readProjectSkills(root)
  assert.equal(data.health.status, 'failed')
  assert.equal(data.skills.length, 2)
  assert(data.skills[0].issues.length > 0)
  assert.deepEqual(
    data.health.errors,
    validateSkillRoot(root).errors.map((error) =>
      error.replaceAll(`${root}/`, '')
    )
  )
  fs.rmSync(path.join(root, '.agents/skills/README.md'))
  const missing = readProjectSkills(root)
  assert.equal(missing.health.status, 'failed')
  assert.deepEqual(missing.skills, [])
})

function middleware(readSnapshot) {
  let handler
  createDevProjectSkillsPlugin({ readSnapshot }).configureServer({
    middlewares: {
      use: (value) => {
        handler = value
      },
    },
  })
  return async (overrides = {}) => {
    const headers = {}
    const result = { status: 200, next: false, body: null, headers }
    await handler(
      {
        url: '/__dev/api/project-skills',
        method: 'GET',
        socket: { remoteAddress: '127.0.0.1' },
        headers: { host: '127.0.0.1:15200' },
        ...overrides,
      },
      {
        setHeader: (name, value) => {
          headers[name] = value
        },
        writeHead: (status, values) => {
          result.status = status
          Object.assign(headers, values)
        },
        end: (body) => {
          result.body = JSON.parse(body)
        },
      },
      () => {
        result.next = true
      }
    )
    return result
  }
}

test('fixed endpoint accepts only trusted, parameter-free reads and never executes client input', async () => {
  let reads = 0
  const run = middleware(() => {
    reads += 1
    return { health: { status: 'ok' }, skills: [] }
  })
  const valid = await run()
  assert.equal(valid.status, 200)
  assert.equal(valid.headers['cache-control'], 'no-store')
  assert.equal(valid.headers['x-content-type-options'], 'nosniff')
  assert.equal((await run({ url: '/__dev/api/other' })).next, true)
  for (const url of [
    '?path=/etc/passwd',
    '?command=sh',
    '?root=..',
    '?target=production',
  ]) {
    assert.equal(
      (await run({ url: `/__dev/api/project-skills${url}` })).status,
      400
    )
  }
  assert.equal((await run({ method: 'POST' })).status, 405)
  assert.equal(
    (await run({ headers: { host: '127.0.0.1:15200', 'content-length': '1' } }))
      .status,
    400
  )
  assert.equal(
    (
      await run({
        headers: { host: '127.0.0.1:15200', origin: 'https://example.com' },
      })
    ).status,
    403
  )
  assert.equal(
    (
      await run({
        headers: { host: '127.0.0.1:15200', 'sec-fetch-site': 'cross-site' },
      })
    ).status,
    403
  )
  assert.equal(
    (await run({ socket: { remoteAddress: '203.0.113.1' } })).status,
    403
  )
  assert.equal(reads, 1)
})

test('read failures return a stable message without internal paths', async () => {
  const run = middleware(() => {
    throw new Error('/private/path with internal diagnostics')
  })
  const response = await run()
  assert.equal(response.status, 503)
  assert(!JSON.stringify(response).includes('/private/path'))
})

test('Skill 文件增改删只通知快照失效，忽略相邻目录并在服务关闭时解除监听', (t) => {
  const { root } = fixture(t)
  const directory = path.join(root, '.agents/skills')
  const watcher = new EventEmitter()
  const httpServer = new EventEmitter()
  const watched = []
  const messages = []
  watcher.add = (file) => watched.push(file)
  createDevProjectSkillsPlugin({ projectRoot: root }).configureServer({
    watcher,
    httpServer,
    ws: { send: (message) => messages.push(message) },
    middlewares: { use() {} },
  })
  assert.deepEqual(watched, [directory])
  watcher.emit('all', 'change', path.join(root, '.agents/skills-other/SKILL.md'))
  watcher.emit('all', 'change', path.join(root, 'AGENTS.md'))
  watcher.emit('all', 'addDir', path.join(directory, 'plush-three'))
  assert.equal(messages.length, 0)
  watcher.emit('all', 'add', path.join(directory, 'plush-one/agents/openai.yaml'))
  watcher.emit('all', 'change', path.join(directory, 'plush-one/SKILL.md'))
  watcher.emit('all', 'unlink', path.join(directory, 'README.md'))
  assert.deepEqual(messages, Array(3).fill({ type: 'custom', event: 'plush:project-skills-update' }))
  httpServer.emit('close')
  assert.equal(watcher.listenerCount('all'), 0)
})

test('dev middleware hot-loads updated parser modules through Vite ssrLoadModule', async (t) => {
  const { root, write } = fixture(t)
  write(
    '.agents/skills/README.md',
    '| Skill | 适用范围 |\n| --- | --- |\n| `$plush-chat-collaboration` | 跨会话协作 |\n'
  )
  write(
    '.agents/skills/plush-chat-collaboration/SKILL.md',
    `---\nname: plush-chat-collaboration\ndescription: 协作。\n---\n# Skill\n${executionGuide}\n`
  )
  write(
    '.agents/skills/plush-chat-collaboration/agents/openai.yaml',
    'interface:\n  display_name: "Collab"\n  short_description: "Collab"\n  default_prompt: "Use $plush-chat-collaboration"\n'
  )
  let version = 1
  let handler
  createDevProjectSkillsPlugin({ projectRoot: root }).configureServer({
    middlewares: { use: (value) => { handler = value } },
    ssrLoadModule: async (id) => {
      if (id.endsWith('/devProjectSkillsRoles.mjs')) {
        return { readAgentRoles: () => ({ model: `v${version}`, entryRoutes: [{ entry: 'Gemini 起手' }], tasks: [] }) }
      }
      return {
        inspectProjectSkillExecutionGuides: () => ({ topics: [], errors: [] }),
      }
    },
  })
  const call = async () => {
    const result = { status: 200, body: null }
    await handler(
      { url: '/__dev/api/project-skills', method: 'GET', socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:15202' } },
      { writeHead: (status) => { result.status = status }, end: (body) => { result.body = JSON.parse(body) } },
      () => {}
    )
    return result
  }
  const first = await call()
  assert.equal(first.status, 200)
  assert.equal(first.body.skills.find((s) => s.name === 'plush-chat-collaboration').agentRoles.model, 'v1')
  version = 2
  const second = await call()
  assert.equal(second.body.skills.find((s) => s.name === 'plush-chat-collaboration').agentRoles.model, 'v2')
})

test('Skill 快照复用同一解析结果，原地更新会重新读取', async (t) => {
  const { root } = fixture(t)
  let handler
  let parses = 0
  const parser = { inspectProjectSkillExecutionGuides() { parses++; return { topics: [], errors: [] } } }
  createDevProjectSkillsPlugin({ projectRoot: root }).configureServer({
    middlewares: { use(value) { handler = value } },
    ssrLoadModule: async () => parser,
  })
  const call = () => handler({
    url: '/__dev/api/project-skills',
    method: 'GET',
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:15202' },
  }, { writeHead(code) { assert.equal(code, 200) }, end() {} }, assert.fail)
  await Promise.all([call(), call()])
  assert.equal(parses, 2)
  await call()
  assert.equal(parses, 2)
  fs.appendFileSync(path.join(root, '.agents/skills/plush-one/SKILL.md'), '\n变化\n')
  await call()
  assert.equal(parses, 4)
})

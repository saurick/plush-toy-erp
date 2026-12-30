import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createDevSubagentPolicyPlugin, runGeminiDelegation, runSubagentPolicy } from './devSubagentPolicyPlugin.mjs'
import { GEMINI_DELEGATION_API, policySynced, SUBAGENT_POLICY_API } from '../src/dev-workbench/config/devSubagentPolicy.mjs'

const local = { mode: 'on-demand', enabled: true, revision: '1'.repeat(32), day: null }
const remote = { mode: 'on-demand', enabled: true, revision: '2'.repeat(32), day: null }
const change = { action: 'set', mode: 'off', local: local.revision, remote: remote.revision }

function client(run, localWorkbench = true, delegate = undefined) {
  let handler
  createDevSubagentPolicyPlugin({ localWorkbench, run, delegate }).configureServer({
    middlewares: { use(fn) { handler = fn } },
  })
  return async ({ body, csrf, headers, method = body ? 'POST' : 'GET', url = SUBAGENT_POLICY_API, address = '127.0.0.1' } = {}) => {
    const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
      method,
      url,
      socket: { remoteAddress: address },
      headers: {
        host: '127.0.0.1:15202',
        origin: 'http://127.0.0.1:15202',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        'x-csrf-token': csrf,
        ...headers,
      },
    })
    const res = {
      writeHead(status, values) { this.status = status; assert.equal(values['cache-control'], 'no-store') },
      setHeader() {},
      end(text) { this.body = JSON.parse(text) },
    }
    await handler(req, res, () => { res.passed = true })
    return res
  }
}

test('本机策略只接受同源、固定目标、有令牌及修订的明确切换', async () => {
  const calls = []
  const run = async (input) => { calls.push(input); return { local, remote } }
  const invoke = client(run)
  assert.equal((await client(run, false)()).status, 403)
  assert.equal((await invoke({ url: '/__dev/api/project-skills' })).passed, true)
  const csrf = (await invoke()).body.csrfToken
  assert.ok(csrf)
  for (const bad of [
    { address: '192.168.1.2' }, { headers: { host: 'example.org' } }, { headers: { 'x-forwarded-for': '127.0.0.1' } },
    { headers: { 'sec-fetch-site': 'cross-site' } }, { headers: { origin: 'http://localhost:15203' } },
    { csrf: 'wrong' }, { csrf: undefined },
  ]) assert.equal((await invoke({ csrf, body: change, ...bad })).status, 403)
  assert.equal((await invoke({ method: 'DELETE' })).status, 405)
  assert.equal((await invoke({ url: `${SUBAGENT_POLICY_API}?path=other` })).status, 400)
  assert.equal((await invoke({ csrf, body: change, headers: { 'content-type': 'text/plain' } })).status, 415)
  for (const body of [{ ...change, peer: 'extra' }, { ...change, enabled: true }, { ...change, mode: 'auto' }, { ...change, mode: ['full'] }, { ...change, action: 'retry' },
    { ...change, local: '' }, { ...change, remote: [] }, { ...change, command: 'x'.repeat(600) }]) {
    assert.equal((await invoke({ csrf, body })).status, 400)
  }
  assert.deepEqual(calls, [undefined])
  await invoke({ body: change, csrf })
  assert.deepEqual(calls[1], change)
})

test('同步期间不并发写入，冲突与未知结果分开，错误不带环境信息', async () => {
  let release
  const pending = new Promise((resolve) => { release = resolve })
  let started
  const writing = new Promise((resolve) => { started = resolve })
  const invoke = client(async (input) => {
    if (!input) return { local, remote }
    started()
    await pending
    return { conflict: true }
  })
  const csrf = (await invoke()).body.csrfToken
  const first = invoke({ csrf, body: change })
  await writing
  assert.equal((await invoke()).status, 409)
  assert.equal((await invoke({ csrf, body: change })).status, 409)
  release()
  assert.equal((await first).status, 409)
  for (const run of [() => { throw new Error('private') }, () => ({ local, remote: {} })]) {
    const result = await client(run)()
    assert.equal(result.status, 503)
    assert.deepEqual(result.body, {})
  }
})

test('隔离安装与聊天共用同一状态，SSH 缺失不伪报成功，过期修订不能回写', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'codex-policy-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = join(home, '.codex')
  const script = join(dir, 'subagents.py')
  const journal = join(dir, 'subagents.jsonl')
  await mkdir(dir)
  const invoke = client((input) => runSubagentPolicy(input, home))
  assert.equal((await invoke()).status, 503)
  await copyFile(new URL('./codex-subagents.py', import.meta.url), script)
  const cli = (action) => JSON.parse(execFileSync('python3', ['-I', script, action], { encoding: 'utf8' }))
  const original = cli('init-today')
  assert.ok(original.day)
  assert.equal(original.mode, 'on-demand')
  const { mode: _mode, ...legacy } = original
  await writeFile(journal, `${JSON.stringify(legacy)}\n`)
  const { body: status } = await invoke()
  assert.deepEqual(status.local, original)
  const [cached, repeated] = await Promise.all([runSubagentPolicy(undefined, home), runSubagentPolicy(undefined, home)])
  assert.equal(cached, repeated)
  assert.equal(cached.local.revision, original.revision)
  assert.equal(status.remote, null)
  const off = { csrf: status.csrfToken, body: { ...change, local: original.revision, remote: null } }
  const result = await invoke(off)
  assert.equal(result.status, 200)
  assert.equal(policySynced(result.body), false)
  const saved = cli('mode')
  assert.equal(saved.mode, 'off')
  assert.equal(saved.enabled, false)
  assert.equal(saved.day, null)
  assert.equal((await invoke(off)).status, 409)
  const retry = { action: 'retry', local: saved.revision, remote: null }
  assert.deepEqual((await invoke({ csrf: status.csrfToken, body: retry })).body.local, saved)
  assert.equal((await readFile(journal, 'utf8')).trim().split('\n').length, 2)
  const demand = cli('on').local
  assert.equal(demand.mode, 'on-demand')
  assert.equal((await invoke()).body.local.enabled, true)
  const full = await invoke({ csrf: status.csrfToken, body: { ...off.body, local: demand.revision, mode: 'full' } })
  assert.equal(full.status, 200)
  assert.equal(full.body.local.mode, 'full')
  assert.equal(full.body.local.enabled, true)
  assert.equal(policySynced({ local: full.body.local, remote: demand }), false)
  assert.deepEqual(cli('mode'), full.body.local)
  assert.deepEqual(cli('full').local, full.body.local)
  assert.equal(cli('today').local.mode, 'on-demand')
  assert.equal(cli('full').local.day, null)
  assert.equal(cli('off').local.mode, 'off')
  for (const invalid of [{ mode: 'unknown' }, { mode: 'full', enabled: false }, { mode: 'full', day: original.day }]) {
    await writeFile(journal, `${JSON.stringify({ ...demand, ...invalid })}\n`)
    assert.equal((await invoke()).status, 503)
  }
  const expired = { ...original, day: '2000-01-01' }
  await writeFile(journal, `${JSON.stringify(expired)}\n`)
  assert.equal(cli('mode').enabled, false)
  const previous = join(dir, 'previous')
  await rename(journal, previous)
  await symlink(previous, journal)
  assert.equal((await invoke()).status, 503)
  await rm(journal)
  await writeFile(journal, 'bad')
  assert.equal((await invoke()).status, 503)
})

test('SSH 接收端核实安装目录和版本，旧修订不能覆盖后续选择', async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'codex-replica-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  const script = join(home, 'subagents.py')
  await copyFile(new URL('./codex-subagents.py', import.meta.url), script)
  const version = createHash('sha256').update(await readFile(script)).digest('hex')
  const invoke = (action, envelope) => JSON.parse(execFileSync('python3', ['-I', script, action], {
    input: JSON.stringify(envelope),
    encoding: 'utf8',
    stdio: 'pipe',
  }))
  const initial = invoke('init-off')
  const command = { expected: initial.revision, mode: 'full', day: null }
  assert.throws(() => invoke('replica', { home, version: 'wrong', command }))
  assert.throws(() => invoke('replica', { home: 'wrong', version, command }))
  assert.deepEqual(invoke('mode'), initial)
  const updated = invoke('replica', { home, version, command })
  assert.equal(updated.enabled, true)
  assert.equal(updated.mode, 'full')
  assert.notEqual(updated.revision, initial.revision)
  assert.deepEqual(invoke('replica', { home, version, command: { ...command, mode: 'off' } }), updated)
  assert.deepEqual(invoke('replica', { home, version, command: null }), updated)
})

test('Gemini 调用开关独立校验来源、令牌和修订，不写入子代理设置', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'gemini-delegation-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = join(home, '.codex')
  await mkdir(dir)
  const script = join(dir, 'gemini-delegation.py')
  const journal = join(dir, 'gemini-delegation.jsonl')
  const cli = (action) => JSON.parse(execFileSync('python3', ['-I', script, action], { encoding: 'utf8' }))
  const delegate = (intent) => runGeminiDelegation(intent, home)
  const run = (intent) => {
    assert.equal(intent, undefined)
    return { local, remote }
  }
  const invoke = client(run, true, delegate)
  const url = GEMINI_DELEGATION_API
  assert.equal((await client(run, false, delegate)({ url })).status, 403)
  assert.equal((await invoke({ url })).status, 503)
  await copyFile(new URL('./gemini-delegation.py', import.meta.url), script)
  assert.equal((await invoke({ url })).status, 503)
  const initial = cli('init-on')
  const { body: snapshot } = await invoke({ url })
  assert.equal(snapshot.enabled, true)
  assert.equal(initial.revision, snapshot.revision)
  const csrf = snapshot.csrfToken
  const body = { revision: initial.revision, enabled: false }
  const other = (await invoke()).body.csrfToken
  for (const invalid of [
    { csrf: other }, { csrf: '' }, { address: '192.168.0.2' }, { headers: { forwarded: 'proxy' } },
    { headers: { origin: 'http://localhost:15202' } }, { headers: { 'sec-fetch-site': 'cross-site' } },
  ]) assert.equal((await invoke({ url, csrf, body, ...invalid })).status, 403)
  for (const extra of [{ enabled: 0 }, { command: 'on' }, { remote: null }, { revision: 'x' }]) {
    assert.equal((await invoke({ url, csrf, body: { ...body, ...extra } })).status, 400)
  }
  const off = await invoke({ url, csrf, body })
  assert.equal(off.status, 200)
  assert.equal(off.body.enabled, false)
  assert.equal(cli('status').revision, off.body.revision)
  assert.equal(cli('off').revision, off.body.revision)
  assert.equal((await invoke({ url, csrf, body })).status, 409)
  const on = cli('on')
  assert.equal((await invoke({ url })).body.revision, on.revision)
  assert.equal(on.enabled, true)
  assert.deepEqual((await readFile(journal, 'utf8')).trim().split('\n').map((line) => JSON.parse(line).source),
    ['install', 'workbench', 'chat'])
  await writeFile(journal, 'invalid')
  assert.equal((await invoke({ url })).status, 503)
  assert.equal((await invoke({ url, csrf, body })).status, 503)
  assert.equal(await readFile(journal, 'utf8'), 'invalid')
  await writeFile(script, 'print("untrusted")')
  assert.equal((await invoke({ url })).status, 503)
})

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import http from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  DEV_WEB_INSTANCE_PATH,
  isViteProcessCommand,
  prepareWebInstance,
  readWebInstance,
  verifyWebEntry,
  stopWebInstance,
  webInstanceSignature,
} from './devWebInstance.mjs'
import { canListenOnPort } from './localPort.mjs'

test('Vite ownership recognizes only this runtime guard and rejects arbitrary preloads', () => {
  const executable = '/runtime/node'
  const bootstrap = '/Library/Application Support/Guard/node-test-bootstrap.cjs'
  const runtime = { executable, execArgv: ['--require', bootstrap] }
  assert.equal(isViteProcessCommand(`${executable} --require ${bootstrap} /repo/web/node_modules/vite/bin/vite.js`, runtime), true)
  assert.equal(isViteProcessCommand(`${executable} --require ${bootstrap} --import /repo/web/scripts/viteParentLifetime.mjs /repo/web/node_modules/vite/bin/vite.js`, runtime), true)
  assert.equal(isViteProcessCommand(`${executable} --require /other/node-test-bootstrap.cjs /repo/web/node_modules/vite/bin/vite.js`, runtime), false)
  assert.equal(isViteProcessCommand(`${executable} --require ${bootstrap} -e server /repo/web/node_modules/vite/bin/vite.js`, runtime), false)
  assert.equal(isViteProcessCommand(`${executable} --require ${bootstrap} /repo/web/server.js`, runtime), false)
  assert.equal(isViteProcessCommand('node --import /repo/My Projects/web/scripts/viteParentLifetime.mjs /repo/My Projects/web/node_modules/vite/bin/vite.js'), true)
  assert.equal(isViteProcessCommand('node --import file:///repo/My%20Projects/web/scripts/viteParentLifetime.mjs /repo/My Projects/web/node_modules/vite/bin/vite.js'), true)
  assert.equal(isViteProcessCommand('node /repo/web/server.js /repo/web/node_modules/vite/bin/vite.js'), false)
  assert.equal(isViteProcessCommand('/My Runtime/bin/node -e test /repo/My Projects/web/node_modules/vite/bin/vite.js'), false)
})

test('已有前端必须匹配真实工作区、后端、客户、模式和 Vite 参数', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-web-instance-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const options = {
    projectRoot: root,
    apiOrigin: 'http://127.0.0.1:8300',
    frontendOnly: false,
    viteArgs: [],
    customerKey: '',
  }
  const signature = webInstanceSignature(options)
  assert.equal(
    webInstanceSignature({ ...options, apiOrigin: `${options.apiOrigin}/` }),
    signature
  )
  for (const change of [
    { projectRoot: os.tmpdir() },
    { apiOrigin: 'http://127.0.0.1:18300' },
    { frontendOnly: true },
    { viteArgs: ['--mode', 'staging'] },
    { customerKey: 'demo' },
  ]) {
    assert.notEqual(webInstanceSignature({ ...options, ...change }), signature)
  }
})

test('迁移服务代码变化后不能复用旧进程，文档、页面和测试变化不要求重启', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-web-source-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (name, content) => {
    const file = path.join(root, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const plugin = 'web/dev-server/devDatabaseMigrationPlugin.mjs'
  write(plugin, 'export const auditBeforeStop = false')
  const options = {
    projectRoot: root,
    apiOrigin: 'http://127.0.0.1:8300',
    frontendOnly: false,
    viteArgs: [],
  }
  const loadedSignature = webInstanceSignature(options)
  write('README.md', '说明')
  write('web/src/Page.jsx', 'export default () => null')
  write('web/dev-server/devDatabaseMigrationPlugin.test.mjs', 'test()')
  assert.equal(webInstanceSignature(options), loadedSignature)

  const lockfile = 'web/pnpm-lock.yaml'
  write(lockfile, 'patchedDependencies: {}')
  const installed = webInstanceSignature(options)
  write(lockfile, 'patchedDependencies: { workbook: { hash: changed } }')
  assert.notEqual(webInstanceSignature(options), installed)
  rmSync(path.join(root, lockfile))
  assert.equal(webInstanceSignature(options), loadedSignature)

  write(plugin, 'export const auditBeforeStop = true')
  const currentSignature = webInstanceSignature(options)
  assert.notEqual(currentSignature, loadedSignature)
  await assert.rejects(
    prepareWebInstance(
      { ...options, port: 15200, signature: currentSignature },
      {
        available: async () => false,
        readInstance: async () => ({
          pid: 123,
          signature: loadedSignature,
          recovery: false,
        }),
        stop: () =>
          assert.fail('code changes do not authorize stopping a process'),
      }
    ),
    /开发服务代码已更新.*pnpm start --local --restart/u
  )
  for (const file of [
    'web/dev-server/nested/newRuntime.mjs',
    'web/vite.shared.mjs',
    'web/scripts/openDevBrowser.js',
    'scripts/local-migration.mjs',
    'scripts/qa/db-guard.mjs',
    'scripts/qa/database-programmability.mjs',
    'scripts/local-database-roles.mjs',
    'scripts/local-runtime-bundle.mjs',
    'scripts/local-runtime-rehearsal.mjs',
  ]) {
    const before = webInstanceSignature(options)
    write(file, 'export const revision = 1')
    assert.notEqual(webInstanceSignature(options), before)
    rmSync(path.join(root, file))
    // Empty directories do not change the code that a process has loaded.
    assert.equal(webInstanceSignature(options), before)
  }
  rmSync(path.join(root, plugin))
  assert.notEqual(webInstanceSignature(options), currentSignature)
})

test('真实占用端口仅复用同配置服务，普通 HTTP/HTML、恢复状态不符均阻断', async (t) => {
  let body = {
    kind: 'plush-web-dev',
    pid: process.pid,
    signature: 'expected',
    recovery: false,
  }
  const server = http.createServer((request, response) => {
    assert.equal(request.url, DEV_WEB_INSTANCE_PATH)
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(body))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const { port } = server.address()
  const options = {
    port,
    projectRoot: os.tmpdir(),
    signature: 'expected',
    recoveryMode: '',
  }
  assert.deepEqual(await prepareWebInstance(options), {
    reused: true,
    pid: process.pid,
  })
  await assert.rejects(
    prepareWebInstance({ ...options, signature: 'other' }),
    /配置不同/u
  )
  await assert.rejects(
    prepareWebInstance({
      ...options,
      signature: 'other',
      restartCommand: 'pnpm restart',
    }),
    /pnpm restart。未停止任何服务/u
  )
  await assert.rejects(
    prepareWebInstance({ ...options, recoveryMode: 'database-migration' }),
    /配置不同/u
  )
  body = { ...body, recovery: true }
  assert.equal(
    (
      await prepareWebInstance({
        ...options,
        recoveryMode: 'database-migration',
      })
    ).reused,
    true
  )
  body = '<html>another server</html>'
  assert.equal(await readWebInstance(port), null)
  await assert.rejects(prepareWebInstance(options), /未停止任何服务/u)
})

const owned = {
  pid: 123,
  cwd: '/repo/web',
  command: 'node /repo/web/node_modules/vite/bin/vite.js',
  started: 'now',
  owned: true,
}

test('客户普通启动复用同配置，自动替换旧配置、旧代码或无实例摘要的本工作区 Vite', async () => {
  const options = {
    port: 15210,
    projectRoot: '/repo',
    signature: 'current',
    recoveryMode: '',
    replaceStale: true,
  }
  assert.deepEqual(
    await prepareWebInstance(options, {
      available: async () => false,
      readInstance: async () => ({
        kind: 'plush-web-dev',
        pid: 123,
        signature: 'current',
        recovery: false,
      }),
      stop: () => assert.fail('同配置服务应继续复用'),
    }),
    { reused: true, pid: 123 }
  )
  for (const instance of [
    { pid: 123, signature: 'old', recovery: false },
    { pid: 123, signature: 'current', recovery: true },
    null,
  ]) {
    const calls = []
    const output = []
    assert.deepEqual(
      await prepareWebInstance(options, {
        available: async () => false,
        readInstance: async () => instance,
        stop: async (...args) => calls.push(args),
        writeLine: (line) => output.push(line),
      }),
      { reused: false }
    )
    assert.deepEqual(calls, [[15210, '/repo/web', { workbench: false, expected: instance }]])
    assert.match(output.join('\n'), /已停止本工作区旧前端.*15210/u)
  }
})

test('迁移预检失败时保留现有站点，空闲端口仍可提供恢复页', async () => {
  const target = {
    port: 15200,
    projectRoot: '/repo',
    signature: 'new',
    recoveryMode: 'database-migration',
  }
  for (const restart of [true, false]) {
    for (const instance of [null, { pid: 123, signature: 'old', recovery: false }]) {
      await assert.rejects(
        prepareWebInstance({ ...target, restart, replaceStale: true }, {
          available: async () => false,
          readInstance: async () => instance,
          stop: () => assert.fail('不能停止现有业务站点'),
        }),
        /启动预检未通过.*保留端口 15200.*start:isolated/u
      )
    }
  }
  assert.deepEqual(await prepareWebInstance(target, {
    available: async () => true,
    stop: () => assert.fail('空闲端口无需停止进程'),
  }), { reused: false })
})

test('客户自动替换不能绕过进程归属或吞掉停止失败', async () => {
  const options = {
    port: 15210,
    projectRoot: '/repo',
    signature: 'current',
    replaceStale: true,
  }
  for (const listeners of [
    [{ ...owned, owned: false }],
    [owned, { ...owned, pid: 456, owned: false }],
  ]) {
    const output = []
    await assert.rejects(
      prepareWebInstance(options, {
        available: async () => false,
        readInstance: async () => null,
        stop: (port, webRoot) =>
          stopWebInstance(port, webRoot, {
            inspect: async () => listeners,
            kill: () => assert.fail('不能停止其他程序或工作区'),
          }),
        writeLine: (line) => output.push(line),
      }),
      /未停止任何服务/u
    )
    assert.deepEqual(output, [])
  }
  await assert.rejects(
    prepareWebInstance(options, {
      available: async () => false,
      readInstance: async () => null,
      stop: async () => {
        throw new Error('停止未完成')
      },
      writeLine: () => assert.fail('停止失败不能报告替换成功'),
    }),
    /停止未完成/u
  )
})

test('客户自动替换真实 Vite 后固定端口可重新监听，同目录普通 Node 服务保留', { timeout: 30_000 }, async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-web-takeover-'))
  const webRoot = path.join(root, 'web')
  mkdirSync(webRoot)
  writeFileSync(
    path.join(webRoot, 'vite.config.mjs'),
    `export default {
      server: { host: '127.0.0.1', port: Number(process.env.TEST_PORT), strictPort: true },
      plugins: [{ name: 'test-instance', configureServer(server) {
        server.middlewares.use('${DEV_WEB_INSTANCE_PATH}', (_req, res) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ kind: 'plush-web-dev', pid: process.pid,
            signature: process.env.TEST_SIGNATURE, recovery: false }));
        });
      } }],
    }`
  )
  const probe = http.createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  const children = []
  t.after(async () => {
    for (const { child, closed } of children) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM')
      }
      await closed
    }
    rmSync(root, { recursive: true, force: true })
  })
  const start = async (signature, vite = true) => {
    const viteCLI = path.join(
      path.dirname(createRequire(import.meta.url).resolve('vite/package.json')),
      'bin/vite.js'
    )
    const child = spawn(
      process.execPath,
      vite
        ? [viteCLI, '--config', 'vite.config.mjs']
        : [
            '-e',
            `require('node:http').createServer((_req,res)=>res.end('other')).listen(${port},'127.0.0.1',()=>process.send(process.pid))`,
          ],
      {
        cwd: webRoot,
        env: {
          ...process.env,
          TEST_PORT: String(port),
          TEST_SIGNATURE: signature,
        },
        stdio: ['ignore', 'pipe', 'pipe', vite ? 'ignore' : 'ipc'],
      }
    )
    // A bind probe can take the port while the other server is starting.
    let listeningPid
    child.once('message', (pid) => { listeningPid = pid })
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    const closed = once(child, 'close')
    children.push({ child, closed })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      assert.equal(child.exitCode, null, output)
      if (
        vite
          ? (await readWebInstance(port))?.pid === child.pid
          : listeningPid === child.pid
      ) {
        return { child, closed }
      }
      await delay(50)
    }
    assert.fail(`临时服务未启动：${output}`)
  }
  const options = {
    port,
    projectRoot: root,
    signature: 'current',
    replaceStale: true,
  }
  const old = await start('old')
  const output = []
  assert.deepEqual(
    await prepareWebInstance(options, { writeLine: (line) => output.push(line) }),
    { reused: false }
  )
  await old.closed
  assert.equal(await canListenOnPort(port), true)
  assert.match(output.join('\n'), /已停止本工作区旧前端/u)
  const current = await start('current')
  assert.deepEqual(await prepareWebInstance(options), {
    reused: true,
    pid: current.child.pid,
  })
  current.child.kill('SIGTERM')
  await current.closed
  const other = await start('', false)
  await assert.rejects(
    prepareWebInstance(options),
    /属于其他程序或工作区.*未停止任何服务/u
  )
  assert.equal(other.child.exitCode, null)
  assert.equal(await canListenOnPort(port), false)
})

test('显式重启必须在两次归属核对一致后仅向目标 PID 发送 SIGTERM', async () => {
  let inspections = 0
  const killed = []
  await stopWebInstance(15210, '/repo/web', {
    inspect: async () => {
      inspections += 1
      return [owned]
    },
    kill: (pid) => killed.push(pid),
    available: async () => true,
  })
  assert.equal(inspections, 2)
  assert.deepEqual(killed, [123])
})

test('控制台与 ERP 前端不能停止对方的监听进程', async () => {
  const workbench = { ...owned, command: 'node /repo/web/node_modules/vite/bin/vite.js --config vite.workbench.config.mjs' }
  for (const [listener, options, message] of [
    [workbench, {}, /独立控制台/u],
    [owned, { workbench: true }, /ERP 开发前端/u],
  ]) {
    await assert.rejects(stopWebInstance(15200, '/repo/web', {
      ...options,
      inspect: async () => [listener],
      kill: () => assert.fail('不同运行入口不得发送停止信号'),
    }), message)
  }
})

test('其他程序、混合占用、PID 重用和检查失败不能进入停服', async () => {
  for (const snapshots of [
    [[{ ...owned, owned: false }]],
    [[owned, { ...owned, pid: 456, owned: false }]],
    [[owned], [{ ...owned, started: 'later' }]],
    [[owned], []],
  ]) {
    let index = 0
    await assert.rejects(
      stopWebInstance(15210, '/repo/web', {
        inspect: async () => snapshots[index++],
        kill: () => assert.fail('must not signal an unverified process'),
      }),
      /未停止任何服务/u
    )
  }
  await assert.rejects(
    stopWebInstance(15210, '/repo/web', {
      inspect: async () => {
        throw new Error('inspection unavailable')
      },
      kill: () => assert.fail('must not signal on inspection failure'),
    }),
    /inspection unavailable/u
  )
})

test('重启超时保留现场，不发送 SIGKILL 或停止新占用者', async () => {
  const killed = []
  await assert.rejects(
    stopWebInstance(15210, '/repo/web', {
      inspect: async () => [owned],
      kill: (pid) => killed.push(pid),
      available: async () => false,
      pause: async () => {},
    }),
    /未强制结束进程/u
  )
  assert.deepEqual(killed, [123])
})

test('空闲端口不查询进程或复用状态，重启占用端口必须走归属守卫', async () => {
  assert.deepEqual(
    await prepareWebInstance(
      { port: 15210 },
      {
        available: async () => true,
        readInstance: () => assert.fail('unnecessary HTTP request'),
        stop: () => assert.fail('unnecessary stop'),
      }
    ),
    { reused: false }
  )
  const calls = []
  await prepareWebInstance(
    { port: 15210, projectRoot: '/repo', restart: true },
    {
      available: async () => false,
      stop: async (...args) => calls.push(args),
    }
  )
  assert.deepEqual(calls, [[15210, '/repo/web', { workbench: false, expected: undefined }]])
})

test('两端就绪信号核对角色、进程、签名和实际 HTML，服务退出能取消检查', async () => {
  for (const workbench of [false, true]) {
    const target = {
      port: workbench ? 15202 : 15200,
      pid: 121,
      signature: 'active',
      workbench,
      signal: new AbortController().signal,
    }
    const instance = {
      kind: workbench ? 'plush-workbench-dev' : 'plush-web-dev',
      pid: target.pid,
      signature: target.signature,
      recovery: false,
    }
    const entry = workbench ? '/src/dev-workbench/standalone.jsx' : '/src/index.jsx'
    const fetchPage = async () => new Response(`<script src="${entry}"></script>`, { headers: { 'content-type': 'text/html' } })
    const read = async () => instance
    const ready = await verifyWebEntry(target, { read, fetchPage })
    assert.equal(ready.url, `http://127.0.0.1:${target.port}${workbench ? '/__dev' : '/erp'}`)
    for (const mismatch of [{ pid: 222 }, { signature: 'old' }, { kind: 'other' }]) {
      await assert.rejects(verifyWebEntry(target, {
        read: async () => ({ ...instance, ...mismatch }),
        fetchPage: () => assert.fail('不能把其他服务当成本次启动'),
      }), /不匹配/u)
    }
    await assert.rejects(verifyWebEntry(target, {
      read,
      fetchPage: async () => new Response('<html/>', { headers: { 'content-type': 'text/html' } }),
    }), /应用不符/u)
    await assert.rejects(verifyWebEntry({ ...target, signal: AbortSignal.abort() }, { read, fetchPage }), { name: 'AbortError' })
  }
})

test('控制台只复用自己的实例，重启始终传递控制台归属', async () => {
  const target = {
    port: 15202,
    projectRoot: '/repo',
    signature: 'current',
    workbench: true,
    replaceStale: true,
  }
  const calls = []
  const options = {
    available: async () => false,
    readInstance: async () => ({
      kind: 'plush-workbench-dev',
      pid: 123,
      signature: 'current',
      recovery: false,
    }),
    stop: async (...args) => calls.push(args),
    writeLine: () => {},
  }
  assert.equal((await prepareWebInstance(target, options)).reused, true)
  assert.equal(calls.length, 0)
  await prepareWebInstance({ ...target, restart: true }, options)
  await prepareWebInstance({ ...target, signature: 'changed' }, options)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], [15202, '/repo/web', { workbench: true, expected: undefined }])
  assert.deepEqual(calls[1], [15202, '/repo/web', { workbench: true, expected: await options.readInstance() }])
})

test('停旧实例和页面读取期间更换 PID 都不得误判', async () => {
  const initial = { pid: 123, kind: 'plush-web-dev', signature: 'old', recovery: true }
  const replacement = { ...initial, pid: 555, recovery: false }
  await assert.rejects(stopWebInstance(15200, '/repo/web', {
    inspect: async () => [{ ...owned, pid: 555 }],
    expected: initial,
    readInstance: async () => replacement,
    kill: () => assert.fail('不能停止另一次启动的服务'),
  }), /实例已变化/u)
  let live = initial
  await assert.rejects(verifyWebEntry({ ...initial, port: 15200, signal: AbortSignal.timeout(2000) }, {
    read: async () => live,
    fetchPage: async () => {
      live = replacement
      return new Response('/src/index.jsx', { headers: { 'content-type': 'text/html' } })
    },
  }), /实例已变化/u)
})

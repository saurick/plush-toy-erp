import assert from 'node:assert/strict'
import test from 'node:test'
import { webLaunchSettings } from './startWebDev.mjs'
import { parseWorkbenchArgs } from './startWorkbenchDev.mjs'

const ports = { web: 15200, auxStart: 15200, http: 8300, style: 6175 }

test('控制台默认使用专用端口，显式启停不会复用 ERP 端口', () => {
  assert.deepEqual(parseWorkbenchArgs([], ports, {}), { action: 'start', port: 15202 })
  assert.deepEqual(parseWorkbenchArgs(['--stop'], ports, { PORT: '15272' }), { action: 'stop', port: 15272 })
  assert.deepEqual(parseWorkbenchArgs(['--restart', '--port=15273'], ports, {}), { action: 'restart', port: 15273 })
  assert.throws(() => parseWorkbenchArgs(['--stop', '--port', '15200'], ports, {}), /ERP/u)
  for (const args of [['--stop', '--restart'], ['--port'], ['--help'], ['--port=8300'], ['--config', 'vite.config.mjs']]) {
    assert.throws(() => parseWorkbenchArgs(args, ports, {}))
  }
})

test('启动身份区分专用库与监听策略，不记录密钥', () => {
  const first = { PLUSH_WORKBENCH_CHANGE_STATE_DIR: '/a', PLUSH_GITLAB_READ_TOKEN: 'private-test-token' }
  const settings = webLaunchSettings('/fixture', first, {})
  assert.doesNotMatch(JSON.stringify(settings), /private-test-token/u)
  assert.notDeepEqual(settings, webLaunchSettings('/fixture', { PLUSH_WORKBENCH_CHANGE_STATE_DIR: '/b' }, {}))
  assert.notDeepEqual(settings, webLaunchSettings('/fixture', first, { PLUSH_DEV_WORKBENCH_ACCESS: 'private-network' }))
  assert.notDeepEqual(settings, webLaunchSettings('/fixture', first, { PLUSH_DEV_HTTPS_ORIGIN: 'https://example.invalid' }))
})

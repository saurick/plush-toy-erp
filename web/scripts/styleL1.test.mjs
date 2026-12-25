import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  getStyleL1ContextOptions,
  resolveStyleL1BrowserName,
  resolveStyleL1OutputDirectory,
} from './styleL1.mjs'

test('Style L1 rejects an unknown engine instead of producing Chromium evidence', () => {
  assert.equal(resolveStyleL1BrowserName(), 'chromium')
  assert.equal(resolveStyleL1BrowserName('webkit'), 'webkit')
  assert.throws(() => resolveStyleL1BrowserName('safari'), /STYLE_L1_BROWSER/)
  assert.throws(() => resolveStyleL1BrowserName('firefox'), /STYLE_L1_BROWSER/)
})

test('local Chrome checks cannot replace CI or overwrite the default browser report', () => {
  assert.equal(resolveStyleL1BrowserName('chrome', {}), 'chrome')
  for (const env of [{ CI: '1' }, { GITLAB_CI: 'true' }]) {
    assert.equal(resolveStyleL1BrowserName(undefined, env), 'chromium')
    assert.throws(() => resolveStyleL1BrowserName('chrome', env), /仅用于本地/)
  }
  const root = path.resolve(import.meta.dirname, '../..')
  const web = path.join(root, 'web')
  const reports = path.join(web, 'output', 'playwright')
  assert.equal(resolveStyleL1OutputDirectory(root, web), path.join(reports, 'style-l1'))
  assert.equal(
    resolveStyleL1OutputDirectory(root, web, '', 'chrome'),
    path.join(reports, 'style-l1-chrome')
  )
  assert.equal(
    resolveStyleL1OutputDirectory(root, web, '', 'webkit'),
    path.join(reports, 'style-l1-webkit')
  )
  const custom = path.join(root, 'output', 'compatibility')
  assert.equal(resolveStyleL1OutputDirectory(root, web, custom, 'chrome'), custom)
  assert.throws(() => resolveStyleL1OutputDirectory(root, web, web, 'chrome'), /STYLE_L1_OUTPUT_DIR/)
})

test('phone regressions enable mobile layout and touch while preserving explicit scenario settings', () => {
  const viewport = { width: 390, height: 844 }
  assert.deepEqual(getStyleL1ContextOptions({ viewport }), {
    viewport,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  })
  assert.deepEqual(
    getStyleL1ContextOptions({ viewport, isMobile: false, hasTouch: false }),
    {
      viewport,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
    }
  )
  assert.equal(
    getStyleL1ContextOptions({ viewport: { width: 1440, height: 900 } })
      .isMobile,
    false
  )
})

test('Style L1 preserves screenshot density and restricts operator credentials to scenes visiting DEV', () => {
  const viewport = { width: 1920, height: 1080 }
  const env = {
    PLUSH_DEV_OPERATOR_USERNAME: 'operator-test',
    PLUSH_DEV_OPERATOR_PASSWORD: 'placeholder',
  }
  const options = getStyleL1ContextOptions(
    {
      path: '/__dev/testing?view=pressure',
      viewport,
      deviceScaleFactor: 2,
    },
    env
  )
  assert.equal(options.deviceScaleFactor, 2)
  assert.deepEqual(options.httpCredentials, {
    username: env.PLUSH_DEV_OPERATOR_USERNAME,
    password: env.PLUSH_DEV_OPERATOR_PASSWORD,
  })
  assert.deepEqual(
    getStyleL1ContextOptions(
      { path: '/m/boss/tasks', viewport, visitsDevWorkbench: true },
      env
    ).httpCredentials,
    options.httpCredentials
  )
  assert.equal(
    getStyleL1ContextOptions({ path: '/erp', viewport }, env).httpCredentials,
    undefined
  )
  assert.equal(
    getStyleL1ContextOptions({ path: '/__dev/testing', viewport }, {})
      .httpCredentials,
    undefined
  )
})

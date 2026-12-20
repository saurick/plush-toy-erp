import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { once } from 'node:events'
import { randomUUID, createHash, X509Certificate } from 'node:crypto'
import { readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createStandaloneWorkbenchServer } from '../dev-server/standaloneWorkbench.mjs'
import { hashWorkbenchPassword } from '../dev-server/workbenchSession.mjs'
import { createQualityGateStyleSummary } from './style-l1/devQualityGateScenarios.mjs'
import { buildQualityGateGovernance } from '../../scripts/qa/quality-gate-catalog.mjs'
import { assertButtonSpacing } from './style-l1/buttonSpacingAssertions.mjs'
import { assertControlPreviewThemeIsolation } from './style-l1/controlThemeAssertions.mjs'
import { openERPAppearance } from './style-l1/themeAssertions.mjs'
import { waitForFiniteAnimations } from './style-l1/browserReadiness.mjs'
import { createDevToolbarExampleScenarios } from './style-l1/devToolbarExampleScenarios.mjs'
import { createDevSharedComponentScenarios } from './style-l1/devSharedComponentScenarios.mjs'
import { assertNoHorizontalOverflow } from './style-l1/pageAssertions.mjs'
import {
  assertRepositoryIdentityEqual,
  readRepositoryIdentity,
} from '../../scripts/qa/lib/repository-identity.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const staticRoot = process.env.WORKBENCH_SMOKE_STATIC_ROOT || path.join(root, 'web/build-workbench')
const output =
  process.env.WORKBENCH_SMOKE_OUTPUT_DIR ||
  path.join(root, 'output/qa/workbench-artifact-browser')
const buildBytes = await readFile(path.join(staticRoot, 'workbench-build.json'))
const build = JSON.parse(buildBytes)
assertRepositoryIdentityEqual(
  build.repository,
  await readRepositoryIdentity(root)
)
assert.doesNotMatch(
  await readFile(path.join(staticRoot, 'workbench.html'), 'utf8'),
  /src\/dev-workbench\/standalone/u
)
await mkdir(output, { recursive: true })
const password = `fixture-${randomUUID()}`

let time = Date.now()
let writes = 0
const requests = []
const checks = []
const errors = []
const certificateRoot = await mkdtemp(
  path.join(os.tmpdir(), 'workbench-browser-tls-')
)
let server
let proxy
let browser
try {
  const keyPath = path.join(certificateRoot, 'key.pem')
  const certPath = path.join(certificateRoot, 'cert.pem')
  const configPath = path.join(certificateRoot, 'openssl.cnf')
  await writeFile(
    configPath,
    '[req]\ndistinguished_name=dn\nx509_extensions=v3\n[dn]\n[v3]\nsubjectAltName=DNS:workbench.localhost\n'
  )
  await promisify(execFile)(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '1',
      '-subj',
      '/CN=workbench.localhost',
      '-config',
      configPath,
    ],
    { timeout: 15000 }
  )
  const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)])
  const spki = createHash('sha256')
    .update(
      new X509Certificate(cert).publicKey.export({
        type: 'spki',
        format: 'der',
      })
    )
    .digest('base64')
  // Only this ephemeral test certificate is trusted by this fresh browser process.
  // TLS verification elsewhere and the user's trust store are unchanged.
  proxy = https.createServer({ key, cert }, (request, response) => {
    const outgoing = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path: request.url,
        method: request.method,
        timeout: 10000,
        headers: {
          ...request.headers,
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '203.0.113.42',
        },
      },
      (incoming) => {
        response.writeHead(incoming.statusCode, incoming.headers)
        incoming.pipe(response)
      }
    )
    outgoing.on('timeout', () =>
      outgoing.destroy(new Error('fixture proxy timeout'))
    )
    outgoing.on('error', () => {
      response.writeHead(502)
      response.end('fixture proxy unavailable')
    })
    request.pipe(outgoing)
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const origin = `https://workbench.localhost:${proxy.address().port}`
  server = await createStandaloneWorkbenchServer({
    projectRoot: root,
    staticRoot,
    httpsOrigin: origin,
    maintenanceFile: path.join(output, 'unused-release.lock'),
    credentials: {
      username: 'operator',
      passwordHash: await hashWorkbenchPassword(password),
      now: () => time,
    },
    writeEvent: () => {},
    plugins: [
      {
        configureServer: ({ middlewares }) =>
          middlewares.use((request, response, next) => {
            const { pathname } = new URL(request.url, origin)
            if (
              !pathname.startsWith('/__dev/api/') &&
              !pathname.startsWith('/rpc') &&
              !pathname.startsWith('/templates')
            ) {
              return next()
            }
            if (request.method !== 'GET') {
              writes++
              response.writeHead(409)
              response.end('{}')
              return
            }
            const quality = pathname === '/__dev/api/qa/quality-gates'
            const governance = pathname === '/__dev/api/qa/quality-gates/governance'
            const summary = createQualityGateStyleSummary('passed')
            response.writeHead(quality || governance ? 200 : 503, {
              'content-type': 'application/json',
            })
            response.end(
              JSON.stringify(
                quality
                  ? summary
                  : governance ? buildQualityGateGovernance({ changedFiles: [], operations: [], receipts: {}, repository: summary.repository, filter: 'all', q: '' })
                    : { message: '隔离验收中未提供该数据' }
              )
            )
          }),
      },
    ],
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  browser = await chromium.launch({
    headless: true,
    args: [
      `--ignore-certificate-errors-spki-list=${spki}`,
      '--no-proxy-server',
    ],
  })
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
  })
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    assert.equal(
      url.origin,
      origin,
      `unexpected outbound request: ${url.origin}`
    )
    requests.push({ method: request.method(), path: url.pathname })
    await route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (error) => { errors.push(error.message); console.error('[workbench:pageerror]', error.stack || error.message) })
  const login = async (username = 'operator', secret = password) => {
    await page.getByLabel('工作台账号', { exact: true }).fill(username)
    await page.getByLabel('密码', { exact: true }).fill(secret)
    await page.getByRole('button', { name: '登录工作台', exact: true }).click()
  }
  const previewRedirect = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/erp-design-preview.html' && response.status() === 303
  )
  await page.goto(`${origin}/erp-design-preview.html`)
  await previewRedirect
  assert.equal(new URL(page.url()).pathname, '/__dev/login')
  await page.goto(`${origin}/__dev/quality-gates?view=run`)
  await page
    .getByRole('heading', { name: '研发效能工作台', exact: true })
    .waitFor()
  await login()
  await page.getByRole('heading', { name: '质量门禁', exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('view'), 'run')
  await page.getByRole('tab', { name: '服务端检查', exact: true }).waitFor()
  await page.getByRole('tab', { name: '本机诊断', selected: true, exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: /运行本机/u }).count(), 0)
  checks.push(
    'login restores deep link and the built standalone diagnostic branch'
  )

  await page.goto(`${origin}/__dev/quality-gates?view=governance&guide=hooks`)
  await page.getByRole('heading', { name: 'Hook 入口与调用关系', exact: true }).waitFor()
  await page.getByRole('button', { name: '提交标题校验', exact: true }).click()
  await page.screenshot({ path: path.join(output, 'quality-gate-hooks.png') })
  await page.getByRole('button', { name: '进入对应流程', exact: true }).click()
  await page.locator('[data-mermaid-node-id="MSG"]').first().waitFor()
  await page.getByRole('region', { name: '门禁节点说明', exact: true }).getByText('提交标题检查', { exact: true }).waitFor()
  await page.getByRole('link', { name: '查看本地提交规则', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Hook 入口', exact: true }).click()
  await page.getByRole('link', { name: '查看 Git Hook 规则', exact: true }).waitFor()
  await page.goto(`${origin}/__dev/quality-gates?view=governance&guide=tests`)
  await page.waitForURL((url) => url.searchParams.get('guide') === 'catalog')
  await page.getByRole('tab', { name: '门禁目录', exact: true, selected: true }).waitFor()
  assert.equal(await page.getByRole('tab', { name: '测试结构', exact: true }).count(), 0)
  assert.equal(requests.some(({ path }) => path === '/__dev/api/qa/quality-gates/test-directory'), false)
  await assertNoHorizontalOverflow(page, 'built quality gate rules')
  checks.push('built quality rules preserve Hook-to-node navigation, provide project rule links, and recover the retired deep link')
  await page.goto(`${origin}/__dev/quality-gates?view=run`)
  await page.getByRole('tab', { name: '服务端检查', selected: true, exact: true }).waitFor()

  await openERPAppearance(page)
  const appearance = page.getByRole('dialog', { name: '外观与密度' })
  for (const [label, mode] of [['暗色', 'dark'], ['浅色', 'light']]) {
    await appearance.getByText(label, { exact: true }).click()
    await page.waitForFunction((expected) => document.documentElement.dataset.erpTheme === expected, mode)
    await waitForFiniteAnimations(page, { selector: '.ant-modal-root' })
    await assertButtonSpacing(appearance, `built-workbench-${mode}`)
  }
  await appearance.getByRole('button', { name: '关闭', exact: true }).click()
  await appearance.waitFor({ state: 'hidden' })
  checks.push('built standalone consumes the shared button baseline in both themes')

  const previewStart = requests.length
  await page.goto(`${origin}/__dev/ui-design?page=desktop`)
  const preview = page.frameLocator('iframe.erp-dev-erp-design-frame')
  await preview.locator('#root[data-erp-path="/erp/dashboard"]').waitFor({ state: 'attached' })
  await preview.getByText('演示管理员', { exact: true }).first().waitFor()
  await preview.getByText('SO-STYLE-L1', { exact: true }).first().waitFor()
  const policy = await page.evaluate(async () => (await fetch('/erp-design-preview.html')).headers.get('content-security-policy'))
  assert.match(policy, /connect-src 'none'/u)
  assert.match(policy, /form-action 'none'/u)
  assert.equal(requests.slice(previewStart).some(({ path }) => /^\/(?:rpc|templates)(?:\/|$)/u.test(path)), false)
  checks.push('built preview requires a workbench session and runs real ERP routes with an offline transport')

  await page.goto(`${origin}/__dev/ui-design?page=controls&control=actions`)
  const previewEvidence = await assertControlPreviewThemeIsolation(page)
  await writeFile(path.join(output, 'control-preview-theme.json'), JSON.stringify(previewEvidence, null, 2))
  checks.push('built standalone isolates preview controls and portals across all root/local theme combinations')

  for (const scenario of createDevToolbarExampleScenarios({ assert, assertNoHorizontalOverflow, outputDir: output })
    .filter(({ name }) => ['dev-ui-toolbar-composition', 'dev-ui-purchase-production-tabs'].includes(name))) {
    await scenario.beforeNavigate(page)
    try {
      await page.goto(`${origin}${scenario.path}`)
      await scenario.verify(page)
    } finally {
      await page.unroute('**/rpc/**')
    }
  }
  checks.push('built standalone compares purchase/production tab responsibilities and reuses the four-business toolbar with local-only state and downloads')

  const componentScenarios = createDevSharedComponentScenarios({ assert, assertNoHorizontalOverflow, outputDir: output })
  const desktopViewport = page.viewportSize()
  for (const name of ['dev-ui-shared-component-catalog', 'dev-ui-component-directory-search', 'dev-ui-sample-outline-rendering']) {
    const scenario = componentScenarios.find((entry) => entry.name === name)
    await page.setViewportSize(scenario.viewport)
    await page.goto(`${origin}${scenario.path}`)
    await scenario.verify(page)
  }
  await page.setViewportSize(desktopViewport)
  checks.push('built component catalog retains guidance, directory search restores keyboard navigation, and sample outlines retain visible edges')

  await page.goto(
    `${origin}/__dev/flow-explorer?chain=purchase_to_inventory&step=purchase_quality%3Aposts_fact%3Apurchase_accepted`
  )
  const verificationDrawer = page.getByRole('dialog', { name: '规则与验证', exact: true })
  const purchaseStep = verificationDrawer.getByRole('region', {
    name: '交接规则与验证',
    exact: true,
  })
  await purchaseStep.waitFor()
  await purchaseStep.getByRole('tab', { name: '办理规则', exact: true }).click()
  await purchaseStep.getByText(/库存由仓库另行入账/u).waitFor()
  assert.match(await purchaseStep.innerText(), /库存由仓库另行入账/u)
  assert.equal(
    await purchaseStep.getByRole('button', { name: /运行/u }).count(),
    0
  )
  const purchaseRules = purchaseStep.getByRole('link', { name: '查看本链业务流程与岗位规则', exact: true })
  const purchaseRulesURL = new URL(await purchaseRules.getAttribute('href'), page.url())
  assert.equal(purchaseRulesURL.searchParams.get('path'), 'docs/business/workflow/业务与协同流程地图.md')
  assert.equal(decodeURIComponent(purchaseRulesURL.hash), '#采购到货质检与入库')
  assert.equal(await purchaseRules.getAttribute('target'), '_blank')
  assert.equal(await purchaseStep.getAttribute('data-chain-step-verification'), 'purchase_quality:posts_fact:purchase_accepted')
  await verificationDrawer.getByRole('button', { name: '关闭', exact: true }).click()
  await verificationDrawer.waitFor({ state: 'hidden' })
  await page.locator('[data-design-node="step:purchase_accepted:posts_fact:purchase_lot"]').click()
  await page
    .getByRole('button', {
      name: '查看仓库确认本次合格行入库的规则与验证',
      exact: true,
    })
    .click()
  await purchaseStep.getByRole('tab', { name: '办理规则', exact: true }).click()
  await purchaseStep.getByText(/待检与不合格行保留后续处理/u).waitFor()
  assert.match(await purchaseStep.innerText(), /待检与不合格行保留后续处理/u)
  await purchaseStep.getByRole('tab', { name: '验证证据', exact: true }).click()
  await purchaseStep.getByText('具名检查项与执行结果', { exact: true }).click()
  await purchaseStep.getByText('合格行入库与异常收尾', { exact: true }).waitFor()
  checks.push(
    'built procurement graph separates quality from inbound and links exact-step evidence without writes'
  )

  await page.goto(`${origin}/__dev/business-rules?view=states&flow=fact.finance_credit_note`)
  await page.getByRole('heading', { name: '规则与事实', exact: true }).waitFor()
  const creditNote = page.locator('[data-selected-flow="fact.finance_credit_note"]')
  await creditNote.locator('[data-business-flow][data-graph-status="rendered"]').waitFor()
  assert.equal(await creditNote.locator('[data-graph-node]').count(), 2)
  assert.equal(await creditNote.locator('[data-graph-wire]').count(), 1)
  assert.equal(await creditNote.locator('[data-rule-disclosure="规则来源"], [data-source-reference], .ant-typography-copy').count(), 0)
  assert.doesNotMatch(await creditNote.textContent(), /finance_credit_note(?:_repo)?\.go/u)
  const meanings = creditNote.locator('[data-rule-disclosure="状态对照"]')
  await meanings.locator('summary').click()
  assert.match(await meanings.innerText(), /POSTED/u)
  await meanings.locator('summary').click()
  assert.equal(await creditNote.locator('[data-graph-wire]').getAttribute('data-from'), 'REVERSED')
  assert.equal(await creditNote.locator('[data-graph-wire]').getAttribute('data-to'), 'POSTED')
  assert.match(await creditNote.innerText(), /不修改原行状态/u)
  const rulesTabs = page.getByRole('tablist', { name: '规则与事实视图', exact: true })
  await rulesTabs.getByRole('tab', { name: '业务事实', exact: true }).click()
  await rulesTabs.getByRole('tab', { name: '状态流转', exact: true }).click()
  await creditNote.waitFor()
  assert.equal(await rulesTabs.getByRole('tab', { name: '状态流转', exact: true }).evaluate((node) => node.ownerDocument.activeElement === node), true)
  await page.screenshot({ path: path.join(output, 'business-rules-credit-note-4k.png'), fullPage: true })
  checks.push('built business rules preserve classification selection and immutable red-entry references')

  await page.goto(`${origin}/__dev/quality`)
  await page.getByRole('heading', { name: '改动核对', exact: true }).waitFor()
  const testingTabs = page.getByRole('tablist', { name: '改动核对视图', exact: true })
  await testingTabs.getByRole('tab', { name: '本次验证', exact: true, selected: true }).waitFor()
  assert.deepEqual(await testingTabs.getByRole('tab').allTextContents(), ['本次验证', '风险与缺口', '测试指引'])
  const results = page.getByRole('region', { name: '最近验证结果', exact: true })
  await results.getByRole('group', { name: '验证路径', exact: true }).waitFor()
  await results.getByText('明细表', { exact: true }).click()
  await page.getByRole('table', { name: '最近验证结果', exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/__dev/quality')
  const deliveryReadCount = requests.filter(({ path }) => path === '/__dev/api/delivery/summary').length
  assert.deepEqual(await page.getByRole('group', { name: '质量验证工作入口', exact: true }).getByRole('link').allTextContents(), ['改动核对', '执行与证据', '用例与覆盖', '质量门禁'])
  const gitlab = page.getByRole('link', { name: 'GitLab 流水线', exact: true })
  assert.equal(await gitlab.getAttribute('href'), 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines?ref=main')
  await page.getByRole('navigation', { name: '开发页面导航' }).getByRole('link', { name: '质量门禁', exact: true }).click()
  await page.getByRole('tab', { name: '本机诊断', selected: true }).waitFor()
  await page.getByRole('tab', { name: '服务端检查', selected: true }).waitFor()
  assert.equal(await page.getByRole('tab', { name: '流水线' }).count(), 0)
  const qualityReadCount = requests.filter(({ path }) => path === '/__dev/api/qa/quality-gates').length
  assert.equal(requests.filter(({ path }) => path === '/__dev/api/delivery/summary').length, deliveryReadCount)
  const deliverySidebar = page.getByRole('navigation', { name: '开发页面导航', exact: true })
  await deliverySidebar.getByRole('link', { name: '交付实施', exact: true }).click()
  const deploymentTabs = page.getByRole('tablist', { name: '交付核对视图', exact: true })
  const preparation = deploymentTabs.getByRole('tab', { name: '交付概览', exact: true, selected: true })
  await preparation.waitFor()
  assert.deepEqual(await deploymentTabs.getByRole('tab').allTextContents(), ['交付概览', '环境核验', '数据库迁移'])
  const checklist = page.getByRole('region', { name: '交付状态', exact: true })
  await checklist.getByRole('group', { name: '交付状态', exact: true }).waitFor()
  await checklist.getByText('明细表', { exact: true }).click()
  await page.getByRole('table', { name: '交付状态', exact: true }).getByRole('rowheader', { name: '目标环境', exact: true }).waitFor()
  const afterPreparation = requests.filter(({ path }) => path === '/__dev/api/qa/quality-gates').length
  assert.equal(afterPreparation, qualityReadCount)
  await deploymentTabs.getByRole('tab', { name: '环境核验', exact: true }).click()
  assert.equal(new URL(page.url()).searchParams.get('section'), 'targets')
  const targetResults = page.getByRole('table', { name: '目标服务器验证结果', exact: true })
  await page
    .getByText('目标服务器状态读取失败，请重新读取。', { exact: true })
    .waitFor()
  assert.equal(
    await page
      .getByRole('table', { name: '目标服务器验证结果', exact: true })
      .locator('tbody tr')
      .count(),
    3
  )
  assert.equal(await targetResults.getByRole('rowheader', { name: 'GitLab CI', exact: true }).count(), 0)
  assert.equal(requests.filter(({ path }) => path === '/__dev/api/qa/quality-gates').length, afterPreparation)
  await page.goBack()
  await preparation.waitFor()
  await page.goBack()
  await page.getByRole('tab', { name: '本机诊断', exact: true, selected: true }).waitFor()
  await page.goForward()
  await preparation.waitFor()
  await page.goForward()
  await targetResults.waitFor()
  for (const width of [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    const dimensions = await page.evaluate(() => ({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }))
    assert(
      dimensions.scrollWidth <= dimensions.width + 1,
      JSON.stringify(dimensions)
    )
  }
  await page.screenshot({
    path: path.join(output, 'standalone-server-verification.png'),
  })
  checks.push(
    'built verification isolates target failure at three desktop widths'
  )
  await page.goto(`${origin}/__dev/testing?view=coverage`)
  await page.getByRole('heading', { name: '用例与覆盖', level: 1, exact: true }).waitFor()
  await page.locator('[aria-label="测试覆盖状态"]').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('view'), 'coverage')
  assert.equal(
    await page
      .getByRole('button', { name: '采集本地覆盖基线', exact: true })
      .count(),
    0
  )
  for (const endpoint of [
    '/__dev/api/qa/quality-gates/actions',
    '/__dev/api/qa/coverage/actions',
  ]) {
    const status = await page.evaluate(
      async (url) => (await fetch(url, { method: 'POST' })).status,
      endpoint
    )
    assert.equal(status, 403)
  }
  assert.equal(
    writes,
    0,
    'blocked generic actions must not reach a tool plugin'
  )
  checks.push(
    'local actions stay absent and the actual standalone server denies direct writes'
  )

  await page.goto(`${origin}/__dev/quality-gates?view=run`)
  await page.getByRole('tab', { name: '服务端检查', selected: true, exact: true }).waitFor()
  time += 2 * 60 * 60 * 1000
  await page.getByRole('button', { name: /刷新门禁状态/u }).click()
  await page.getByRole('button', { name: '登录工作台', exact: true }).waitFor()
  assert.match(
    new URL(page.url()).searchParams.get('returnTo'),
    /quality-gates\?view=run/u
  )
  await login()
  await page.getByRole('tab', { name: '服务端检查', selected: true, exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '页面工具', exact: true }).count(), 0)
  await page.getByRole('button', { name: '退出登录', exact: true }).click()
  await page.getByRole('button', { name: '登录工作台', exact: true }).waitFor()
  checks.push(
    'expired API sessions return to login, restore the view, and logout clears access'
  )
  await login()

  await page.route('**/__dev/auth/session', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }))
  await page.goto(`${origin}/__dev/quality-gates?view=run`)
  await page.getByText('暂时无法确认工作台登录状态', { exact: true }).waitFor()
  assert.equal(await page.locator('.erp-dev-workspace-nav').count(), 0)
  await page.unroute('**/__dev/auth/session')
  await page.getByRole('button', { name: '重新读取', exact: true }).click()
  await page.getByRole('heading', { name: '质量门禁', exact: true }).waitFor()
  await page.getByRole('button', { name: '退出登录', exact: true }).click()
  await page.getByRole('button', { name: '登录工作台', exact: true }).waitFor()
  checks.push('failed identity reads keep workbench tools unmounted and explicit retry restores the operator session')
  assert.deepEqual(errors, [])
  assert(
    requests.some(
      ({ path }) => path.startsWith('/assets/') && path.endsWith('.js')
    )
  )
  assert(
    !requests.some(
      ({ path }) => path.startsWith('/src/') || path.startsWith('/@vite')
    )
  )
  await writeFile(
    path.join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'passed',
        checks,
        buildIdentitySha256: createHash('sha256')
          .update(buildBytes)
          .digest('hex'),
        repository: build.repository,
        source: 'built-standalone-artifact',
        transport:
          'loopback HTTPS fixture proxy with ephemeral certificate pin',
        toolWrites: writes,
        requestCount: requests.length,
        dimensions: [1024, 1280, 1920],
      },
      null,
      2
    )
  )
  console.log(
    `[workbench:browser] passed ${checks.length} task paths; built artifact, no target connections`
  )
} catch (error) {
  const failedPage = browser?.contexts().flatMap((context) => context.pages()).at(-1)
  if (failedPage && !failedPage.isClosed()) {
    await writeFile(path.join(output, 'failure-page.txt'), await failedPage.locator('body').innerText()).catch(() => {})
    await failedPage.screenshot({ path: path.join(output, 'failure-page.png'), fullPage: true }).catch(() => {})
  }
  await writeFile(
    path.join(output, 'failure.json'),
    JSON.stringify({ checks, requests, errors, error: error.message }, null, 2)
  )
  throw error
} finally {
  await browser?.close()
  for (const listener of [proxy, server]) {
    listener?.closeAllConnections()
    if (listener?.listening) {
      await new Promise((resolve) => listener.close(resolve))
    }
  }
  await rm(certificateRoot, { recursive: true, force: true })
}

import { installMissingTestingCoverage } from './devTestingOverviewAssertions.mjs'
import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import {
  PURCHASE_INBOUND_CHAIN,
  PURCHASE_INBOUND_RECOVERY_FILE,
  PURCHASE_INBOUND_REPLAY_FILE,
  PURCHASE_INBOUND_STEP,
} from '../../../scripts/qa/lib/purchase-inbound-replay-evidence.mjs'

export function createDevPurchaseChainVerificationScenarios({
  assert,
  assertNoHorizontalOverflow,
  outputDir,
  path,
}) {
  const writes = new WeakMap()
  return [
    {
      name: 'dev-purchase-chain-verification',
      path: '/__dev/flow-explorer?chain=purchase_to_inventory',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        writes.set(page, [])
        page.on('request', (request) => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
            writes.get(page).push(request.url())
        })
        await page.route('**/__dev/api/qa/coverage', (route) =>
          route.fulfill({ json: { status: 'missing' } })
        )
      },
      verify: async (page) => {
        const editor = page.getByRole('region', { name: '流程探索', exact: true })
        await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
        const drawer = page.getByRole('dialog', { name: '规则与验证', exact: true })
        const detail = drawer.getByRole('region', { name: '交接规则与验证' })
        const showAction = async (nodeLabel, stepKey) => {
          await editor.locator(`[data-design-node="step:${stepKey}"]`).click()
          const opener = editor.getByRole('button', { name: `查看${nodeLabel}的规则与验证`, exact: true })
          await opener.click()
          await expect(detail).toHaveAttribute('data-chain-step-verification', stepKey)
          assert.equal(new URL(page.url()).searchParams.get('step'), stepKey)
          return opener
        }
        const quality = 'purchase_quality:posts_fact:purchase_accepted'
        await showAction('IQC 确认本行检验通过', quality)
        await expect(drawer.getByRole('combobox', { name: '本链动作' })).toBeVisible()
        await expect(detail).toHaveAttribute('aria-busy', 'false')
        await expect(detail.getByRole('table', { name: '当前动作的分层验证证据' })).toBeVisible()
        await detail.getByRole('tab', { name: '办理规则', exact: true }).click()
        await expect(detail).toContainText('品质')
        await expect(detail).toContainText('检验')
        await page.reload()
        await expect(detail.getByRole('tab', { name: '办理规则', exact: true, selected: true })).toBeVisible()
        assert.equal(new URL(page.url()).searchParams.get('step'), quality)
        await detail.getByRole('tab', { name: '验证证据', exact: true }).click()
        await detail.getByText('具名检查项与执行结果', { exact: true }).click()
        await expect(detail.locator('[data-step-rule="purchase-quality-handoff"]')).toBeVisible()
        await assertNoHorizontalOverflow(page)
        await page.screenshot({
          path: path.join(outputDir, 'dev-purchase-chain-quality-detail-4k.png'),
          fullPage: false,
        })
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()

        const inbound = 'purchase_accepted:posts_fact:purchase_lot'
        const inboundOpener = await showAction('仓库确认本次合格行入库', inbound)
        await detail.getByRole('tab', { name: '办理规则', exact: true }).click()
        await expect(detail).toContainText('待检与不合格行保留后续处理')
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()
        await expect(inboundOpener).toBeFocused()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await showAction('财务确认并过账应付', 'purchase_payable_draft:posts_fact:purchase_payable')
        await detail.getByRole('tab', { name: '办理规则', exact: true }).click()
        await expect(detail).toContainText('采购应付来源、计价与过账')
        await detail.getByRole('tab', { name: '验证证据', exact: true }).click()
        const reportLink = detail.getByRole('link', { name: '查看所选动作的链路实测报告', exact: true })
        const reportURL = new URL(await reportLink.getAttribute('href'), page.url())
        assert.equal(reportURL.searchParams.get('chain'), 'purchase_to_inventory')
        assert.equal(reportURL.searchParams.get('step'), 'purchase_payable_draft:posts_fact:purchase_payable')
        await reportLink.click()
        await expect(page).toHaveURL((url) => url.pathname === '/__dev/business-chain-audit' && url.searchParams.get('step') === reportURL.searchParams.get('step'))
        await page.getByRole('button', { name: '返回 财务确认并过账应付', exact: true }).click()
        await expect(detail).toHaveAttribute('data-chain-step-verification', reportURL.searchParams.get('step'))
        const originalViewport = page.viewportSize()
        for (const width of [1280, 1024]) {
          await page.setViewportSize({ width, height: 900 })
          await assertNoHorizontalOverflow(page)
          await expect.poll(async () => {
            const bounds = await drawer.boundingBox()
            return Boolean(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1)
          }).toBe(true)
        }
        await page.setViewportSize(originalViewport)
        assert.deepEqual(writes.get(page), [], '查看流程和核验报告保持只读')
      },
    },
    {
      name: 'dev-purchase-replay-evidence',
      path: '/__dev/quality',
      viewport: { width: 1280, height: 800 },
      beforeNavigate: async (page) => {
        await installMissingTestingCoverage(page)
        const file = PURCHASE_INBOUND_REPLAY_FILE
        const sourceCommit = 'a'.repeat(40)
        const batch = 'purchase-replay-fixture'
        const recoveryBatch = 'purchase-recovery-fixture'
        const generatedAt = '2026-11-28T00:00:00Z'
        const step = {
          key: PURCHASE_INBOUND_STEP,
          number: 7,
          label: '仓库确认本次合格行入库',
          status: 'failed',
          observed: '隔离演练读回库存存在差异。',
          evidence: [{ path: file, label: '重复确认回执' }],
          preconditions: [],
actions: [],
results: [],
facts: [],
        }
        writes.set(page, [])
        await page.route('**/__dev/api/**', (route) => {
          if (route.request().method() === 'GET') return route.fallback()
          writes.get(page).push(route.request().url())
          return route.fulfill({ status: 405, json: {} })
        })
        await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [
          { id: 'latest-other-chain', status: 'ready', chainKeys: ['order_to_shipment'] },
          { id: batch, status: 'ready', chainKeys: [PURCHASE_INBOUND_CHAIN], purchaseInboundEvidence: [file] },
          { id: recoveryBatch, status: 'ready', chainKeys: [PURCHASE_INBOUND_CHAIN], purchaseInboundEvidence: [PURCHASE_INBOUND_RECOVERY_FILE] },
        ] } }))
        await page.route('**/__dev/api/qa/business-chain-audit/report?*', (route) => {
          const requested = new URL(route.request().url()).searchParams.get('batch')
          assert([batch, recoveryBatch].includes(requested))
          const evidenceFile = requested === batch ? file : PURCHASE_INBOUND_RECOVERY_FILE
          const evidence = [{ path: evidenceFile, label: '采购入库回执' }]
          return route.fulfill({
            json: {
              batch: requested,
              freshness: 'historical',
              report: {
                generatedAt,
                scope: { sourceCommit, data: '一次性本机 PostgreSQL' },
                verdict: '隔离演练在重放后主动冲回入库。',
                findings: [],
                chains: [{ key: PURCHASE_INBOUND_CHAIN, label: '采购入库', status: 'failed', steps: [{ ...step, evidence }], evidence }],
              },
              files: [{ path: evidenceFile }],
            },
          })
        })
        await page.route('**/__dev/api/qa/business-chain-audit/artifact?*', (route) => {
          const request = new URL(route.request().url()).searchParams
          const repository = { commit: sourceCommit, fingerprint: 'b'.repeat(64) }
          if (request.get('file') === PURCHASE_INBOUND_RECOVERY_FILE) {
            assert.equal(request.get('batch'), recoveryBatch)
            return route.fulfill({ json: {
              schema: 'plush.purchase-inbound-recovery/v1',
              repository,
              receiptID: 3,
              receiptNo: 'IN-3',
              unitName: '件',
              before: { quantity: 0, transactions: 0 },
              original: { status: 'DRAFT', canPost: true },
              fault: { method: 'post_purchase_receipt', injected: true, browserFailureObserved: true, requestID: 'recovery-request', backendCode: 0, receiptID: 3 },
              reopened: { id: 3, number: 'IN-3', status: 'POSTED', itemPosted: true, visiblePosted: true },
              after: { quantity: 10, transactions: 1 },
              ledger: [{ id: 3, quantity: 10, direction: 1, sourceID: 3, sourceType: 'PURCHASE_RECEIPT' }],
              logs: [{ requestID: 'recovery-request', code: 0, traceID: 'd'.repeat(32) }],
            } })
          }
          assert.equal(request.get('batch'), batch)
          return route.fulfill({ json: {
            schema: 'plush.purchase-inbound-replay/v1',
            repository,
            receiptID: 1,
            initial: { quantity: 10, transactions: 1 },
            firstRequestID: 'first-request',
            replayStarted: true,
            replayRequestID: 'replay-request',
            replayCode: 0,
            after: { quantity: 0, transactions: 2 },
            snapshotUnchanged: false,
            ledger: [
              { id: 1, quantity: 10, direction: 1, sourceID: 1 },
              { id: 2, quantity: 10, direction: -1, sourceID: 1 },
            ],
            logs: ['first-request', 'replay-request'].map((requestID) => ({ requestID, code: 0, traceID: 'c'.repeat(32) })),
          } })
        })
      },
      verify: async (page) => {
        const origin = page.url()
        const map = page.getByRole('region', { name: '全项目测试流程', exact: true })
        const search = map.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
        await search.fill('仓库确认本次合格行入库')
        await search.press('Enter')
        await map.getByRole('button', { name: /^业务链与场景 .*仓库确认本次合格行入库$/u }).first().click()
        const replayTrigger = map.getByRole('button', { name: '查同请求重放回执', exact: true })
        await replayTrigger.press('Enter')
        const replayDialog = page.getByRole('dialog', { name: '查同请求重放回执', exact: true })
        await replayDialog.waitFor()
        assert.equal(page.url(), origin)
        const evidence = replayDialog.getByRole('region', { name: '采购入库重复确认回执' })
        await evidence.getByText('隔离演练在重放后主动冲回入库。', { exact: true }).waitFor()
        const assertions = evidence.getByRole('table', { name: '重复确认断言' })
        await expect(assertions.getByText('0 件', { exact: true })).toBeVisible()
        await expect(assertions.getByText('2 笔', { exact: true })).toBeVisible()
        await expect(evidence.getByRole('table', { name: '库存流水' }).locator('tbody tr')).toHaveCount(2)
        await expect(evidence.getByRole('table', { name: '匹配请求日志' }).locator('tbody tr')).toHaveCount(2)
        const artifact = evidence.getByRole('link', { name: '下载重复确认原始回执' })
        const url = new URL(await artifact.getAttribute('href'), page.url())
        assert.equal(url.searchParams.get('file'), PURCHASE_INBOUND_REPLAY_FILE)
        assert.equal(url.searchParams.get('batch'), 'purchase-replay-fixture')
        assert.deepEqual(writes.get(page), [])
        assert.equal(page.url(), origin)
        assert.equal(await page.getByRole('dialog').count(), 1)
        await assertNoHorizontalOverflow(page, '采购入库失败回执')
        await page.setViewportSize({ width: 390, height: 844 })
        await waitForFiniteAnimations(page)
        assert(await assertions.evaluate((table) => {
          const cells = table.tHead.rows[0].cells
          const expected = cells[2].getBoundingClientRect()
          const actual = cells[3].getBoundingClientRect()
          const clip = table.parentElement.getBoundingClientRect()
          return expected.left >= Math.max(clip.left, 0) - 1 && actual.right <= Math.min(clip.right, innerWidth) + 1
        }), '窄屏直接比较预期与实际')
        await assertNoHorizontalOverflow(page, '窄屏采购入库失败回执')
        await page.keyboard.press('Escape')
        await replayDialog.waitFor({ state: 'hidden' })
        await expect(replayTrigger).toBeFocused()
        const recoveryTrigger = map.getByRole('button', { name: '查响应丢失恢复回执', exact: true })
        await recoveryTrigger.click()
        const recovery = page.getByRole('dialog', { name: '查响应丢失恢复回执', exact: true })
        const recoveryAssertions = recovery.getByRole('table', { name: '响应丢失恢复断言' })
        await expect(recoveryAssertions.getByText('页面显示已过账', { exact: true })).toBeVisible()
        await expect(recovery.getByText('purchase-recovery-fixture', { exact: true })).toBeVisible()
        await expect(recovery.getByRole('link', { name: '下载响应丢失恢复原始回执' })).toBeVisible()
        assert.equal(await recovery.getByRole('table', { name: '重复确认断言' }).count(), 0)
        assert.equal(page.url(), origin)
        await page.setViewportSize({ width: 1280, height: 800 })
        await recovery.getByRole('button', { name: '查看同批链路步骤', exact: true }).click()
        await expect(recovery.getByRole('region', { name: '步骤明细' })).toBeVisible()
        await expect(recoveryAssertions).toBeHidden()
        await expect(recovery.getByRole('heading', { name: '链路实测报告', exact: true })).toBeFocused()
        await page.keyboard.press('Escape')
        await recovery.waitFor({ state: 'hidden' })

        const reportIndex = '**/__dev/api/qa/business-chain-audit'
        await page.route(reportIndex, (route) => route.fulfill({ json: { batches: [
          { id: 'old-contract', status: 'ready', chainKeys: [PURCHASE_INBOUND_CHAIN] },
        ] } }), { times: 1 })
        await recoveryTrigger.click()
        await expect(recovery.getByText('当前报告服务缺少采购回执索引。重载开发服务后可查阅该项回执。', { exact: true })).toBeVisible()
        await page.keyboard.press('Escape')
        await recovery.waitFor({ state: 'hidden' })
        await page.route(reportIndex, (route) => route.fulfill({ json: { batches: [
          { id: 'no-recovery-evidence', status: 'ready', chainKeys: [PURCHASE_INBOUND_CHAIN], purchaseInboundEvidence: [] },
        ] } }), { times: 1 })
        await recoveryTrigger.click()
        await expect(recovery.getByText('尚未采集所选采购入库用例的回执。', { exact: true })).toBeVisible()
        assert.deepEqual(writes.get(page), [])
      },
    },
  ]
}

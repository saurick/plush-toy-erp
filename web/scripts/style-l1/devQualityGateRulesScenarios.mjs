import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { QUALITY_GATE_FLOWS } from '../../src/dev-workbench/config/devQualityGateGuide.mjs'

export function createDevQualityGateRulesScenarios({
  assert,
  assertNoHorizontalOverflow,
}) {
  const states = new WeakMap()
  return [
    {
      name: 'dev-quality-gates-rules-desktop-light',
      path: '/__dev/quality-gates?view=governance&guide=hooks',
      viewport: { width: 1280, height: 800 },
      beforeNavigate: async (page) => {
        const state = { requests: [] }
        states.set(page, state)
        page.on('request', (request) => {
          const path = new URL(request.url()).pathname
          if (path.startsWith('/__dev/api/qa/')) state.requests.push(path)
        })
      },
      verify: async (page) => {
        const state = states.get(page)
        const rules = page.locator('.erp-dev-quality-guide')
        await page
          .getByRole('heading', { name: 'Hook 入口与调用关系', exact: true })
          .waitFor()
        assert.equal(
          await rules.locator('[data-quality-hook-file]').count(),
          10
        )
        assert.equal(await rules.getByRole('table').count(), 1)
        assert.match(await rules.innerText(), /提交和推送准备/u)
        assert.doesNotMatch(await rules.innerText(), /\.githooks\/|\.(?:sh|py|mjs)\b/u)
        await page.evaluate(() => {
          window.qualityRulesNav = document.querySelector(
            '[aria-label="门禁规则内容"]'
          )
        })
        const selectedHook = rules.locator('[data-quality-hook-file="scripts/git-hooks/commit-msg.sh"]')
        assert.equal(await rules.locator('tbody button').count(), 0)
        await selectedHook.getByRole('cell').last().click()
        const detail = page.getByRole('dialog', { name: '提交标题校验', exact: true })
        await detail.getByText('中文摘要是项目约定，当前正则并不检查摘要语言。', { exact: false }).waitFor()
        await detail.getByRole('button', { name: '进入对应流程', exact: true }).click()
        await rules.locator('[data-mermaid-node-id="MSG"]').first().waitFor()
        assert.equal(new URL(page.url()).searchParams.get('guide'), 'flows')
        await rules
          .getByRole('region', { name: '门禁节点说明', exact: true })
          .getByText('提交标题检查', { exact: true })
          .waitFor()
        await rules.locator('[data-mermaid-node-id="FIX"]').first().click()
        await rules
          .getByRole('region', { name: '门禁节点说明', exact: true })
          .getByText('修复后重审候选', { exact: true })
          .waitFor()
        await rules.getByRole('region', { name: '门禁节点说明' }).getByText(/从项目提交入口重新核对/u).waitFor()
        assert.equal(await rules.getByRole('button', { name: '返回 Hook 入口', exact: true }).count(), 0)
        await rules
          .getByRole('tab', { name: 'Hook 入口', exact: true })
          .click()
        await page.waitForFunction(() => document.activeElement?.getAttribute('data-quality-hook-file') === 'scripts/git-hooks/commit-msg.sh')
        await selectedHook.press('Enter')
        await detail.waitFor()
        assert.equal(await selectedHook.getAttribute('aria-expanded'), 'true')
        const hookRules = detail.getByRole('link', { name: '查看 Git Hook 规则', exact: true })
        assert.equal(new URL(await hookRules.getAttribute('href'), page.url()).searchParams.get('path'), 'scripts/README.md')
        assert.equal(await hookRules.getAttribute('target'), null)
        const sourceURL = page.url()
        await hookRules.click()
        await page.locator('.app-side-target .erp-dev-docs-markdown article, .app-side-target article.erp-dev-docs-markdown').first().waitFor()
        assert.equal(await selectedHook.getAttribute('aria-expanded'), 'true')
        await page.keyboard.press('Escape')
        await page.waitForURL(sourceURL)
        await page.waitForFunction(() => document.activeElement?.textContent.trim() === '查看 Git Hook 规则')
        await detail.locator('.app-panel-close').click()
        await detail.waitFor({ state: 'hidden' })
        assert.equal(await rules.getByRole('tab', { name: '测试结构', exact: true }).count(), 0)
        assert.equal(
          await page.evaluate(
            () =>
              window.qualityRulesNav ===
              document.querySelector('[aria-label="门禁规则内容"]')
          ),
          true
        )
        const retired = new URL('/__dev/api/qa/quality-gates/test-directory', page.url())
        assert.equal((await page.request.get(retired.href)).status(), 405)
        await page.goto(new URL('/__dev/quality-gates?view=governance&guide=tests&filter=all', page.url()).href)
        await page.waitForURL((url) => url.searchParams.get('guide') === 'catalog')
        assert.equal(new URL(page.url()).searchParams.get('filter'), 'all')
        await rules.getByRole('tab', { name: '门禁目录', exact: true, selected: true }).waitFor()
        assert.equal(await rules.getByRole('heading', { name: '测试结构与文件目录' }).count(), 0)
        await assertNoHorizontalOverflow(page, 'quality gate catalog')
        await page.getByRole('tab', { name: '执行流程', exact: true }).click()
        for (const flow of Object.values(QUALITY_GATE_FLOWS)) {
          const { title } = flow
          await chooseWorkbenchFilter(page, '门禁流程专题', flow.label)
          assert.equal(await page.locator('[data-workbench-area="operations"] [role="tablist"]').count(), 1)
          await rules
            .locator(
              '.erp-dev-quality-guide__diagram [data-mermaid-status="rendered"]'
            )
            .nth((flow.charts?.length || 1) - 1)
            .waitFor()
          const rulesLink = rules.getByRole('link', { name: flow.document.label, exact: true })
          const docsURL = new URL(await rulesLink.getAttribute('href'), page.url())
          assert.equal(docsURL.searchParams.get('path'), flow.document.path)
          assert.equal(decodeURIComponent(docsURL.hash), `#${flow.document.headingId}`)
          if (flow === QUALITY_GATE_FLOWS.affected) {
            await rules.locator('[data-mermaid-node-id="TARGET"]').first().click()
            await rules.getByRole('region', { name: '门禁节点说明' }).getByText(/项目 SKILL\.md 另测控制台路线/u).waitFor()
          }
          if (flow === QUALITY_GATE_FLOWS.ci) {
            await rules.locator('[data-mermaid-node-id="BROWSER"]').first().click()
            const explanation = rules.getByRole('region', { name: '门禁节点说明' })
            await explanation.getByText(/冷启动首次打开设计预览/u).waitFor()
            await explanation.getByText(/布局巡检按计划选入/u).waitFor()
            await explanation.getByText(/检查分组时间是否重叠/u).waitFor()
            await explanation.getByText(/立即记录各组失败原因/u).waitFor()
            await explanation.getByText(/失败后停止分派新场景/u).waitFor()
          }
          if (flow === QUALITY_GATE_FLOWS.push) {
            const explanation = rules.getByRole('region', { name: '门禁节点说明' })
            await rules.locator('[data-mermaid-node-id="HALT"]').first().click()
            await explanation.getByText(/修复后从首批重新准备/u).waitFor()
            await rules.locator('[data-mermaid-node-id="SHORT"]').first().click()
            await explanation.getByText(/每批最多 50 个测试文件/u).waitFor()
          }
          assert.equal(await rules.getByRole('heading', { name: '代码依据' }).count(), 0)
          const textSizes = await rules
            .locator('.erp-dev-quality-guide__diagram svg')
            .evaluateAll((elements) =>
              elements
                .filter((svg) => svg.querySelector('.node'))
                .map(
                  (svg) =>
                    (parseFloat(getComputedStyle(svg).fontSize) *
                      svg.getBoundingClientRect().width) /
                    Number(svg.getAttribute('viewBox').split(' ')[2])
                )
            )
          assert(
            textSizes.length > 0 && textSizes.every((size) => size >= 11),
            `${title}: diagram text ${textSizes.join(',')}`
          )
          assert.equal(
            await rules.locator('.erp-markdown-mermaid-error').count(),
            0
          )
          await assertNoHorizontalOverflow(page, title)
        }
        assert.equal(await rules.locator('tbody button').count(), 0)
        const tabs = rules.getByRole('tablist', { name: '门禁规则内容', exact: true })
        assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['门禁目录', 'Hook 入口', '执行流程'])
        const references = rules.getByRole('navigation', { name: '执行流程参考文档' })
        assert.deepEqual(await references.getByRole('link').allTextContents(), ['自动化测试策略', '门禁选择与完整检查', '发布门禁'])
        assert.deepEqual(state.requests, [], '通用规则及流程不依赖工作区或测试服务')
      },
    },
  ]
}

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { checkPlan, compareLayers, compile, fromWeb, publish, verify, web, workbenchPage } from './prototype.mjs'
import { measureWorkbenchAreas, workbenchAreas } from '../../../../web/scripts/style-l1/pageLayoutAreas.mjs'

const checker = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills/page-design-governance/scripts/check-prototype.mjs')
const measurements = join(web, 'scripts/style-l1/diagramFitMeasurements.mjs')

function checkScreens(stage, plan) {
  const args = [checker, plan.viewer === 'none' ? '--plain' : '--viewer']
  if (plan.viewer === 'project') args.push('--measure', measurements)
  for (const width of plan.widths) args.push('--width', String(width))
  for (const step of plan.steps) args.push('--click', step.click)
  args.push(join(stage, 'prototype.html'), join(stage, 'site/index.html'))
  let output
  let execError = null
  try {
    output = execFileSync(process.execPath, args, { cwd: web, encoding: 'utf8', timeout: 120000 })
  } catch (error) {
    execError = error
    output = String(error.stdout || '').trim()
    if (!output) throw error
  }
  const lines = output.trim().split('\n').filter(Boolean)
  let rawChecks
  try {
    rawChecks = lines.map(row => JSON.parse(row))
  } catch {
    if (execError) {
      console.error(output)
      throw execError
    }
    throw Error('检查器输出无法解析为 JSON')
  }
  // 整站/多工具原型切到纯表格、表单或设置步骤时可能无可见 DiagramViewer；仅允许非初始无图步骤忽略“缺少可见的适应全图按钮”。
  const checks = rawChecks.map(({ input, issues = [], ...row }) => {
    const normalized = plan.viewer !== 'none' && row.step > 0 && !row.viewers
      ? issues.filter(item => item !== '缺少可见的适应全图按钮')
      : issues
    return { target: input.endsWith('index.html') ? 'web' : 'chat', ...row, issues: normalized }
  })
  const failing = checks.filter(row => row.issues.length)
  if (failing.length) {
    for (const row of failing) console.error(JSON.stringify(row))
    throw Error('屏幕渲染检查未通过：' + failing.map(r => `${r.target}@${r.width}#${r.step}(${r.issues.join('、')})`).join('；'))
  }
  const expectedCount = plan.widths.length * 2 * (plan.steps.length + 1)
  assert(checks.length >= expectedCount, '检查结果不全，或存在未完成的交互步骤')
  const groups = new Map()
  for (const row of checks) {
    const key = `${row.target}:${row.width}:${row.variant}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  for (const [key, rows] of groups) {
    if (plan.viewer === 'none') {
      assert(rows.every(r => !r.viewers), `${key} 声明无查看器但出现了可见查看器`)
    } else {
      assert(rows.some(r => r.viewers > 0), `${key} 缺少至少一个含可见 DiagramViewer 的初始或交互画面`)
    }
  }
  return checks
}

async function snapshot(root, plan, reference) {
  const facts = {}
  for (const layer of plan.layers) {
    const selector = reference ? layer.reference || layer.selector : layer.selector
    const el = root.locator(selector).filter({ visible: true }).first()
    await el.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {
      throw Error(layer.name + ' 缺少可见的渲染证据：' + selector)
    })
    facts[layer.name] = await el.evaluate(node => {
      const s = getComputedStyle(node)
      const r = node.getBoundingClientRect()
      return {
        tag: node.localName, width: Math.round(r.width), height: Math.round(r.height),
        font: s.fontSize, weight: s.fontWeight, color: s.color, background: s.backgroundColor,
        radius: s.borderRadius, focusable: node.tabIndex >= 0,
        listMarkers: [...new Set([...node.querySelectorAll('li')].filter(item => item.getClientRects().length)
          .map(item => getComputedStyle(item).listStyleType))].sort().join(','),
      }
    })
  }
  return facts
}

// 旧实页可以是本次准备纠正的反例。只要求每一份候选在初始状态和各步操作后都满足分区合同与共享控件约束。
async function inspectLayout(root, plan, step, layout) {
  const nativeControls = await root.locator('select, dialog').count()
  assert.equal(nativeControls, 0, '原型禁止使用浏览器原生 select 或 dialog（步骤 ' + step + '），请复用 FixedFilterPicker / AppSelect / AppModal')
  const pages = root.locator('.erp-dev-workspace-page, [data-workbench-page]').filter({ visible: true })
  if (!workbenchPage(plan)) {
    assert(!(await pages.count()) && !(await root.locator('[data-workbench-area="title"]:visible, .erp-dev-page-header:visible').count()),
      '完整控制台页面不能按组件稿交付')
    return
  }
  assert.equal(await pages.count(), 1, '控制台整页须有唯一可见工作区')
  const area = await pages.evaluate(measureWorkbenchAreas, { selectors: workbenchAreas })
  assert.deepEqual(area.errors, [], '控制台分区不合格，步骤 ' + step + '：' + area.errors.join('、'))
  layout.push({ step, ...area })
}

async function compare(browser, stage, plan, width) {
  const result = { width, samples: [] }
  const hasReference = Boolean(plan.reference?.url)
  const origin = hasReference ? new URL(plan.reference.url).origin : null
  const targets = hasReference ? ['reference', 'chat', 'web'] : ['chat', 'web']
  // 每一端独立使用匿名上下文。基准仅放行同源读取，原型不得访问业务服务。
  for (const target of targets) {
    const reference = target === 'reference'
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block', offline: !reference })
    try {
      const errors = []
      page.on('pageerror', error => {
        const stackHead = String(error.stack || '').split('\n').map(line => line.trim()).find(line => line.startsWith('at ')) || ''
        errors.push(`${error.name}: ${error.message}${stackHead ? ` (${stackHead})` : ''}`)
      })
      await page.route('**/*', route => {
        const req = route.request()
        return reference && origin && new URL(req.url()).origin === origin && ['GET', 'HEAD'].includes(req.method())
          ? route.continue() : route.abort()
      })
      if (reference) {
        const response = await page.goto(plan.reference.url, { waitUntil: 'domcontentloaded', timeout: 15000 })
        assert(response?.ok() && page.url() === plan.reference.url, '实页不可用或已重定向，不能作为对照')
        await page.locator(plan.reference.selector).first().waitFor({ state: 'visible', timeout: 10000 })
      } else if (target === 'chat') {
        const fragment = await readFile(join(stage, 'prototype.html'), 'utf8')
        const src = ('<!doctype html><style>body{margin:0}</style><body>' + fragment)
          .replaceAll('&', '&amp;').replaceAll('"', '&quot;')
        await page.setContent('<!doctype html><style>body{margin:0}iframe{border:none;width:100%;height:900px;display:block}</style><iframe sandbox="allow-scripts" srcdoc="' + src + '"></iframe>')
      } else {
        await page.setContent(await readFile(join(stage, 'site/index.html'), 'utf8'))
      }
      const frame = target === 'chat' ? page.frames().find(f => f.url() === 'about:srcdoc') : page.mainFrame()
      assert(frame, '聊天沙箱未挂载')
      const variants = frame.locator('.viz-carousel > [data-variant]')
      const count = reference ? 0 : await variants.count()
      for (let i = 0; i < Math.max(count, 1); i++) {
        if (count > 1 && target === 'web') {
          await frame.getByRole('navigation', { name: '对比方案' }).getByRole('button').nth(i).click({ timeout: 3000 })
          assert(await variants.nth(i).isVisible(), '网页方案无法切换')
        } else if (count) {
          await variants.evaluateAll((nodes, idx) => nodes.forEach((n, j) => n.hidden = j !== idx), i)
        }
        const root = count ? variants.nth(i) : frame
        await root.locator(plan.layers[0][reference ? 'reference' : 'selector'] || plan.layers[0].selector)
          .first().waitFor({ state: 'visible', timeout: 5000 })
        await frame.evaluate(async () => {
          await document.fonts.ready
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))
        })
        const layout = []
        if (!reference) await inspectLayout(root, plan, 0, layout)
        else if (plan.scope === 'component') {
          const targetNode = root.locator(plan.reference.selector).first()
          assert(!await targetNode.evaluate(node => node.matches('.erp-dev-workspace-page, [data-workbench-page]') ||
            Boolean(node.querySelector('.erp-dev-page-header, [data-workbench-area="title"]'))), '组件基准不能包含整页')
        }
        const facts = await snapshot(root, plan, reference)
        const baseline = hasReference ? result.samples[0]?.facts : null
        const differences = reference ? {} : compareLayers(plan, baseline, facts)
        if (!reference) {
          if (target === 'web') {
            const chat = result.samples.filter(row => row.target === 'chat')[i]
            assert.deepEqual(facts, chat?.facts, '同宽下聊天与网页的组件尺寸或样式不一致')
          }
          const overflow = await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth)
          assert(overflow <= 1, target + ' 页面出现横向溢出 ' + overflow + 'px')
        }
        const image = target + '-' + width + '-' + (i + 1) + '.png'
        await page.screenshot({ path: join(stage, image), animations: 'disabled' })
        const steps = []
        if (!reference) {
          for (const step of plan.steps) {
            let expected = root.locator(step.expect).filter({ visible: true })
            if (step.text) expected = expected.filter({ hasText: step.text })
            assert(!(await expected.first().isVisible()), '预期结果在操作前已显示，不能证明交互发生：' + step.expect)
            await root.locator(step.click).click({ timeout: 3500 })
            await expected.first().waitFor({ state: 'visible', timeout: 3500 })
            steps.push(step.expect)
            await inspectLayout(root, plan, steps.length, layout)
          }
        }
        result.samples.push({ target, image, facts, differences, steps, layout })
      }
      assert(!errors.length, target + ' 运行错误 ' + errors.join(', '))
    } finally {
      await page.close()
    }
  }
  return result
}

async function run() {
  const rawArgs = process.argv.slice(2)
  const force = rawArgs.includes('--force')
  const positional = rawArgs.filter(a => a !== '--force')
  const [arg, file, extra] = positional
  assert(arg && file && !extra, '用法：node deliver.mjs --plan 方案.json | [--force] 方案.json 新版目录 | --verify 版本目录')
  if (arg === '--verify') return { destination: resolve(file), receipt: await verify(resolve(file)) }
  const manifest = resolve(arg === '--plan' ? file : arg)
  const plan = checkPlan(JSON.parse(await readFile(manifest, 'utf8')))
  if (arg === '--plan') {
    console.log(JSON.stringify(plan, null, 2))
    return null
  }
  const destination = resolve(file)
  const documents = await compile(plan, dirname(manifest))
  await publish(destination, plan, documents, async stage => {
    const screens = checkScreens(stage, plan)
    const browser = await fromWeb('playwright').chromium.launch({ headless: true })
    try {
      const comparisons = []
      for (const width of plan.widths) comparisons.push(await compare(browser, stage, plan, width))
      return { screens, comparisons }
    } finally {
      await browser.close()
    }
  }, { force })
  return { destination, receipt: await verify(destination) }
}

try {
  const outcome = await run()
  if (outcome?.receipt) {
    const { destination, receipt } = outcome
    const { layers, intent, mocked, issues, unverified } = receipt.plan
    console.log(JSON.stringify({
      directory: destination, result: receipt.result, intent, layers, imports: receipt.imports, mocked, issues, unverified,
      differences: receipt.evidence.comparisons.flatMap(({ width, samples }) =>
        samples.map(({ target, image, differences }) => ({ width, target, image, differences }))),
      pending: '逐张对照实页，核对使用上下文和组件来源。宿主展开、原生标注与人工验收独立确认。',
    }, null, 2))
  }
} catch (error) {
  console.error('[prototype] ' + error.message)
  process.exitCode = 1
}

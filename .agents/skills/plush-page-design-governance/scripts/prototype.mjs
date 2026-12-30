import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export const web = resolve(import.meta.dirname, '../../../../web')
export const fromWeb = createRequire(join(web, 'package.json'))
const hash = data => createHash('sha256').update(data).digest('hex')
const text = value => typeof value === 'string' && value.trim().length > 0
const list = value => Array.isArray(value) && value.every(text)
const SHARED_CONTROL_RULES = new Set(['no-restricted-imports', 'no-restricted-syntax', 'shared-controls/syntax'])

// 复用仓库既有 ESLint 共享控件守卫，防止原型在下拉、搜索、页签、弹窗与选线上退回原生 DOM 或绕过共享入口。
export async function checkSharedControls(plan, folder, files) {
  const scopePath = workbenchPage(plan)
    ? 'src/dev-workbench/pages/PrototypeEntry.jsx'
    : 'src/erp/pages/PrototypeEntry.jsx'
  const violations = []
  if (files.html !== undefined) {
    const htmlChecks = [
      [/<select\b/iu, '禁止原生 <select>，请使用 FixedFilterPicker / AppSelect / FilterSelect'],
      [/<dialog\b/iu, '禁止原生 <dialog>，业务弹窗用 BusinessModal，停靠详情用 AppPanel，系统弹窗用 AppModal'],
      [/role\s*=\s*["']tablist["']/iu, '禁止手写 role="tablist"，ERP 详情用 PageViewTabs，控制台视图用 WorkbenchViewSwitch'],
      [/<input\b[^>]*type\s*=\s*["'](?:date|datetime-local)["']/iu, '禁止原生日期输入，请使用共享日期组件'],
    ]
    for (const [pattern, message] of htmlChecks) {
      if (pattern.test(files.html)) violations.push(`${plan.entry}: ${message}`)
    }
  }
  if (files.scripts?.length) {
    const { ESLint } = fromWeb('eslint')
    const lint = new ESLint({
      cwd: web,
      overrideConfig: {
        settings: { react: { version: '18.3' } },
        rules: {
          'import/no-cycle': 'off',
          'tailwindcss/classnames-order': 'off',
          'tailwindcss/enforces-negative-arbitrary-values': 'off',
          'tailwindcss/enforces-shorthand': 'off',
          'tailwindcss/migration-from-tailwind-2': 'off',
          'tailwindcss/no-arbitrary-value': 'off',
          'tailwindcss/no-custom-classname': 'off',
          'tailwindcss/no-contradicting-classname': 'off',
          'tailwindcss/no-unnecessary-arbitrary-value': 'off',
        },
      },
    })
    for (const filePath of files.scripts) {
      const source = await readFile(filePath, 'utf8')
      const [result] = await lint.lintText(source, { filePath: scopePath })
      const hits = result.messages.filter(({ ruleId, fatal }) => fatal || SHARED_CONTROL_RULES.has(ruleId))
      for (const hit of hits) {
        const rel = filePath.startsWith(folder) ? filePath.slice(folder.length + 1) : filePath
        violations.push(`${rel}:${hit.line}: ${hit.message}`)
      }
    }
  }
  assert(!violations.length, '高保真原型违反共享控件边界（请复用项目正式组件）：\n' + violations.join('\n'))
}

export function workbenchPage(plan) {
  if (plan.scope === 'component') return false
  if (plan.reference?.url) return /^\/__dev(?:\/|$)/u.test(new URL(plan.reference.url).pathname)
  return plan.workbench === true
}

export function checkPlan(plan) {
  assert(text(plan.title) && text(plan.entry), '需要标题和当前任务的原型入口')
  if (plan.reference != null) {
    const url = new URL(plan.reference.url)
    assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname) &&
      !url.username && !url.password && text(plan.reference.selector), '基准必须是本机只读页面及可见定位器')
  }
  assert(plan.scope === undefined || ['page', 'component'].includes(plan.scope), 'scope 只能是 page 或 component')
  if (plan.scope === 'component' && plan.reference?.selector) {
    assert(!/^(?:body|html|#root|\.erp-dev-workspace-page)$/u.test(plan.reference.selector.trim()), '组件稿须指定局部基准')
  }
  assert(['none', 'project', 'independent'].includes(plan.viewer), '声明查看器类型 none / project / independent')
  assert(list(plan.mocked) && list(plan.issues) && list(plan.unverified), '逐项声明模拟、问题和未验范围，可为空数组')
  assert(text(plan.intent), '需要说明本次有意改变什么')
  const widths = plan.widths ?? [1440, 1024]
  assert(Array.isArray(widths) && widths.length && widths.every(w => Number.isInteger(w) && w >= 320 && w <= 3840), '视口宽度无效')
  assert(new Set(widths).size === widths.length && widths.includes(1024), '至少核对聊天展开宽度 1024，宽度不得重复')
  assert(Array.isArray(plan.layers) && plan.layers.length, '缺少按层选型')
  const names = new Set()
  for (const layer of plan.layers) {
    const { name, selector, mode, source, reason, standard } = layer
    assert(text(name) && text(selector) && !names.has(name) && name !== '__proto__', '每层需要唯一名称和可见选择器')
    names.add(name)
    if (mode === 'reuse') {
      assert(text(source) && source.startsWith('src/') && !source.includes('..') &&
        /\.[jt]sx?$/.test(source) && existsSync(resolve(web, source)), name + ' 缺少正式组件源码')
    } else {
      assert(mode === 'independent' && text(reason) && text(standard), name + ' 独立实现需要理由和设计依据')
    }
  }
  if (workbenchPage(plan)) {
    for (const name of ['title', 'content']) assert(names.has(name), '控制台整页缺少分层 ' + name)
  }
  if (plan.viewer !== 'none') {
    for (const name of ['viewer', 'canvas', 'content']) assert(names.has(name), '图形缺少独立核对层 ' + name)
    const layer = key => plan.layers.find(l => l.name === key)
    assert.equal(new Set(['viewer', 'canvas', 'content'].map(key => layer(key).selector)).size, 3,
      '工具栏、画布、内容须分别测量')
    assert(layer('viewer').mode === (plan.viewer === 'project' ? 'reuse' : 'independent'), '查看器选型与声明不一致')
    if (plan.viewer === 'project') {
      assert.equal(layer('viewer').source, 'src/common/components/diagram/DiagramViewer.jsx')
      assert(![layer('viewer').source, layer('canvas').source].filter(Boolean).includes(layer('content').source),
        '不能用查看器或画布代替图形内容的复用证据')
    }
  }
  assert(Array.isArray(plan.steps) && plan.steps.length, '至少提供一个可操作的验证步骤')
  for (const s of plan.steps) {
    assert(text(s.click) && text(s.expect) && (s.text === undefined || text(s.text)), '每步需要点击目标和预期可见结果')
  }
  return { ...plan, widths }
}

export function checkImports(plan, outputs) {
  return plan.layers.filter(l => l.mode === 'reuse').map(({ name, source }) => {
    const bytes = Object.values(outputs).flatMap(o => Object.entries(o.inputs))
      .filter(([input]) => resolve(web, input) === resolve(web, source))
      .reduce((total, [, part]) => total + part.bytesInOutput, 0)
    assert(bytes > 0, name + ' 声明复用但产物没有包含 ' + source)
    return { name, source, bytes }
  })
}

export function compareLayers(plan, baseline, candidate) {
  const differences = {}
  if (!baseline) return differences
  const strict = plan.strictLayerStyle === true || plan.compareMode === 'strict'
  for (const { name, mode } of plan.layers) {
    const actual = candidate[name]
    const base = baseline[name]
    if (!actual || !base) continue
    const changed = Object.keys(actual).filter(key => actual[key] !== base[key])
    if (changed.length) differences[name] = changed
    if (strict && mode === 'reuse') {
      const unexpected = changed.filter(key => key !== 'width' && key !== 'height')
      assert(!unexpected.length, name + ' 复用层与实页不一致：' + unexpected.join('、') +
        '。核对相同状态、主题和容器继承样式。')
    }
  }
  return differences
}

export async function compile(plan, folder) {
  const entry = resolve(folder, plan.entry)
  let fragment
  let imports
  if (entry.endsWith('.html')) {
    imports = checkImports(plan, {})
    fragment = await readFile(entry, 'utf8')
    assert(!/<(?:!doctype|html|body|iframe)\b/i.test(fragment), 'HTML 入口必须为自包含片段')
    await checkSharedControls(plan, folder, { html: fragment })
  } else {
    const { build } = createRequire(fromWeb.resolve('vite'))('esbuild')
    const bundle = await build({
      absWorkingDir: web, entryPoints: [entry], bundle: true, write: false, metafile: true,
      nodePaths: [join(web, 'node_modules')], alias: { '@': join(web, 'src') },
      jsx: 'automatic', minify: true, charset: 'utf8', legalComments: 'none', outdir: 'prototype', format: 'iife',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'true', 'import.meta.url': '"http://127.0.0.1/__dev/"' },
      loader: { '.md': 'text' },
      // 仅原生画布可省下不会执行的 Mermaid 懒加载分支，不替换查看器组件。
      plugins: [{
        name: 'workbench-base-styles',
        setup(api) {
          api.onLoad({ filter: /\/tailwind\.css$/ }, async ({ path }) => {
            if (path !== join(web, 'src/tailwind.css')) return
            const config = fromWeb('./tailwind.config.js').default
            const tailwind = fromWeb('tailwindcss')({
              ...config, content: [...config.content.map(pattern => join(web, pattern)), entry],
            })
            const css = await fromWeb('postcss')([fromWeb('autoprefixer')(), tailwind])
              .process(await readFile(path, 'utf8'), { from: path })
            return { loader: 'css', contents: css.css }
          })
        },
      }, ...(plan.nativeCanvas ? [{
        name: 'native-canvas',
        setup(api) {
          api.onResolve({ filter: /^(mermaid|\.\/mermaidIcons\.jsx)$/ }, args =>
            args.kind === 'dynamic-import' && args.importer === join(web, 'src/common/components/diagram/MermaidRenderer.jsx')
              ? { path: args.path, external: true } : undefined)
        },
      }] : [])],
    })
    const real = (target) => { try { return realpathSync(target) } catch { return resolve(target) } }
    const prototypeRoot = real(folder)
    const entryReal = real(entry)
    const prototypeScripts = [...new Set([
      entryReal,
      ...Object.keys(bundle.metafile.inputs)
        .map(input => real(resolve(web, input)))
        .filter(file => (file === entryReal || file.startsWith(prototypeRoot + '/')) && /\.[cm]?[jt]sx?$/u.test(file)),
    ])]
    await checkSharedControls(plan, prototypeRoot, { scripts: prototypeScripts })
    imports = checkImports(plan, bundle.metafile.outputs)
    const output = ext => bundle.outputFiles.find(f => f.path.endsWith(ext))?.text || ''
    const script = output('.js')
    assert(script && !/<\/script\b/i.test(script) && !/<\/style\b/i.test(output('.css')), '内嵌内容含结束标签')
    fragment = '<div id="prototype-root" lang="zh-CN"></div>\n<style>' + output('.css') + '</style>\n<script>' + script + '</script>'
  }
  const fragmentBytes = Buffer.byteLength(fragment)
  if (fragmentBytes >= 1_000_000) {
    console.warn(`[prototype] 聊天稿体积 ${(fragmentBytes / 1_000_000).toFixed(2)} MB（超过 1 MB 建议阈值）`)
  }
  assert(fragmentBytes < 3_000_000, '聊天稿超过 3 MB，请缩小演示范围，不得静默替换组件')
  const title = plan.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  // 聊天宿主提供方案切换器。独立网页只补同等的宿主操作，业务节点保留原实例。
  const switcher = `<script>(() => {
    const pages = [...document.querySelectorAll('.viz-carousel > [data-variant]')]
    if (pages.length < 2) return
    const nav = document.createElement('nav')
    nav.setAttribute('aria-label', '对比方案')
    for (const page of pages) {
      const button = document.createElement('button')
      button.textContent = page.dataset.variant
      button.setAttribute('aria-pressed', String(!page.hidden))
      button.onclick = () => pages.forEach((item, i) => {
        item.hidden = item !== page
        nav.children[i].setAttribute('aria-pressed', String(item === page))
      })
      nav.append(button)
    }
    document.body.prepend(nav)
  })()</script>`
  const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    title + '</title><style>body{margin:0}</style><body>' + fragment + switcher + '</body></html>'
  return { fragment, html, imports }
}

function evidenceFiles(plan, evidence) {
  const files = new Set()
  const hasReference = Boolean(plan.reference?.url)
  const expectedTargets = hasReference ? ['reference', 'chat', 'web'] : ['chat', 'web']
  assert.deepEqual(evidence.comparisons.map(c => c.width), plan.widths, '缺少同宽实页对照')
  for (const { width, samples } of evidence.comparisons) {
    const variants = samples.filter(s => s.target === 'chat').length
    assert(variants > 0 && samples.length === (hasReference ? 1 : 0) + variants * 2, '缺少双入口对照')
    for (const target of expectedTargets) {
      const rows = samples.filter(s => s.target === target)
      assert.equal(rows.length, target === 'reference' ? 1 : variants)
      for (const [i, row] of rows.entries()) {
        assert.equal(row.image, target + '-' + width + '-' + (i + 1) + '.png')
        files.add(row.image)
        for (const layer of plan.layers) assert(row.facts[layer.name], '缺少分层测量 ' + layer.name)
        if (target === 'reference') continue
        assert.deepEqual(row.steps, plan.steps.map(s => s.expect), '交互证据不全')
        if (workbenchPage(plan)) {
          assert.equal(row.layout?.length, plan.steps.length + 1, '缺少整页初始或交互后分区测量')
          for (const [step, area] of row.layout.entries()) {
            assert.equal(area.step, step, '分区测量步骤不符')
            assert.deepEqual(area.errors, [], '控制台页面分区检查未通过')
            assert(Array.isArray(area.kinds) && area.kinds.includes('title') && area.kinds.includes('content'), '控制台页面缺少主标题或正文分区')
          }
        }
        const checks = evidence.screens.filter(s => s.width === width && s.target === target && s.variant === i + 1)
        assert.deepEqual(checks.map(s => s.step), [0, ...plan.steps.map((_, index) => index + 1)], '渲染检查不全')
        assert(checks.every(s => !s.issues.length) &&
          (plan.viewer === 'none' ? checks.every(s => !s.viewers) : checks.some(s => s.viewers > 0)), '渲染检查未通过')
      }
    }
  }
  return files
}

// 验收目录与网页目录分开。只有所有检查完成后才产生本版目录；失败时保留现场至 *.failed 便于排障，不破坏已有旧版。
export async function publish(destination, plan, documents, audit, options = {}) {
  const { force = false } = options
  assert(force || !existsSync(destination), '版本目录已存在，请使用新的版本名（或传入 --force 覆盖）')
  await mkdir(dirname(destination), { recursive: true })
  const stage = await mkdtemp(join(dirname(destination), '.review-'))
  let stageMoved = false
  try {
    await mkdir(join(stage, 'site'))
    const files = { 'prototype.html': documents.fragment, 'site/index.html': documents.html }
    for (const [name, data] of Object.entries(files)) await writeFile(join(stage, name), data)
    const evidence = await audit(stage)
    const hashes = {}
    for (const [name, data] of Object.entries(files)) {
      hashes[name] = hash(await readFile(join(stage, name)))
      assert.equal(hashes[name], hash(data), name + ' 验收期间内容发生变化')
    }
    for (const image of evidenceFiles(plan, evidence)) hashes[image] = hash(await readFile(join(stage, image)))
    const receipt = { result: 'automated-checks-passed', plan, imports: documents.imports, hashes, evidence }
    await writeFile(join(stage, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n')
    if (existsSync(destination)) {
      assert(force, '版本目录已被占用')
      await rm(destination, { recursive: true, force: true })
    }
    await rename(stage, destination)
    stageMoved = true
    return receipt
  } catch (error) {
    const failedDir = destination + '.failed'
    try {
      await rm(failedDir, { recursive: true, force: true })
      await rename(stage, failedDir)
      stageMoved = true
      console.error('[prototype] 失败现场已保留至：' + failedDir)
    } catch { /* ignore cleanup fallback */ }
    throw error
  } finally {
    if (!stageMoved) await rm(stage, { recursive: true, force: true })
  }
}

export async function verify(folder) {
  const receipt = JSON.parse(await readFile(join(folder, 'receipt.json'), 'utf8'))
  assert.equal(receipt.result, 'automated-checks-passed')
  checkPlan(receipt.plan)
  assert.deepEqual(receipt.imports.filter(i => i.bytes > 0).map(i => [i.name, i.source]),
    receipt.plan.layers.filter(l => l.mode === 'reuse').map(l => [l.name, l.source]), '组件依赖证据缺失')
  for (const name of ['prototype.html', 'site/index.html', ...evidenceFiles(receipt.plan, receipt.evidence)]) {
    assert.equal(hash(await readFile(join(folder, name))), receipt.hashes[name], name + ' 已偏离验收版本')
  }
  return receipt
}

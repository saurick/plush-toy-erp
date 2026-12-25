import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  checkImports, checkPlan, compareLayers, compile, publish, verify,
} from '../../.agents/skills/plush-page-design-governance/scripts/prototype.mjs'

function example() {
  return {
    title: '采购入库',
    scope: 'component',
    entry: 'case.jsx',
    reference: { url: 'http://127.0.0.1:15202/__dev/visualization?figure=purchase-inbound', selector: 'figure' },
    intent: '按行查验',
    viewer: 'project',
    layers: [
      { name: 'viewer', mode: 'reuse', source: 'src/common/components/diagram/DiagramViewer.jsx', selector: '.erp-diagram-view-controls' },
      { name: 'canvas', mode: 'reuse', source: 'src/dev-workbench/components/WorkbenchDiagramCanvas.jsx', selector: '.erp-dev-visualization__figure-viewport' },
      { name: 'content', mode: 'reuse', source: 'src/dev-workbench/components/DevDocsDiagram.jsx', selector: '[data-doc-diagram=node]' },
    ],
    steps: [{ click: 'button', expect: '[aria-expanded=true]' }],
    mocked: [],
    issues: [],
    unverified: [],
  }
}

test('控制台默认按整页检查，普通原型和图形原型都需要页面结构', () => {
  const plan = example()
  delete plan.scope
  assert.throws(() => checkPlan(plan), /分层 title/u)
  plan.viewer = 'none'
  assert.throws(() => checkPlan(plan), /分层 title/u)
  plan.layers.push({ name: 'title', selector: 'header', mode: 'independent', reason: '对照', standard: '页头' })
  checkPlan(plan)
  assert.throws(() => checkPlan({ ...plan, scope: 'component', reference: { ...plan.reference, selector: 'body' } }), /局部基准/u)
})

test('viewer and canvas alone cannot prove that the drawing is reused', () => {
  const p = example()
  const inputs = Object.fromEntries(p.layers.map((l) => [l.source, { bytesInOutput: 12 }]))
  const outputs = { bundle: { inputs } }
  checkImports(checkPlan(p), outputs)
  inputs[p.layers[2].source].bytesInOutput = 0
  assert.throws(() => checkImports(p, outputs), /content.*声明复用/u)
  p.layers[2].source = p.layers[1].source
  assert.throws(() => checkPlan(p), /画布代替图形内容/u)
  p.layers.pop()
  assert.throws(() => checkPlan(p), /content/u)
})

test('independent drawings declare their purpose and design basis', () => {
  const p = example()
  p.layers[2] = { name: 'content', mode: 'independent', selector: '.drawing' }
  assert.throws(() => checkPlan(p), /独立实现/u)
  Object.assign(p.layers[2], { reason: '需要点选材料批次', standard: '图形查看与键盘操作' })
  assert.deepEqual(checkPlan(p).widths, [1440, 1024])
  assert.throws(() => checkPlan({ ...p, steps: [] }), /验证步骤/u)
  assert.throws(() => checkPlan({ ...p, reference: { url: 'https://example.org', selector: 'body' } }), /本机/u)
})

test('reuse records style differences by default, blocks in strictLayerStyle mode, and allows optional reference', () => {
  const p = example()
  const original = { viewer: {}, canvas: { width: 720, font: '14px' }, content: {} }
  const next = structuredClone(original)
  next.canvas.width = 600
  assert.deepEqual(compareLayers(p, original, next), { canvas: ['width'] })
  next.canvas.font = '16px'
  // 默认不阻断，仅把差异记入回执供人工核对
  assert.deepEqual(compareLayers(p, original, next), { canvas: ['width', 'font'] })
  // 显式 strictLayerStyle: true 时仍阻断样式漂移
  assert.throws(() => compareLayers({ ...p, strictLayerStyle: true }, original, next), /canvas.*font/u)
  // 无基准实页时允许省略 reference（支持全新页面/大改版）
  const noRef = { ...example(), reference: undefined }
  delete noRef.reference
  checkPlan(noRef)
  assert.deepEqual(compareLayers(noRef, null, next), {})
})

test('the two previews share one source, failed checks preserve .failed without releasing, force overwrites safely, and multi-tool viewer/layout checks behave as contracted', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'erp-prototype-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const p = example()
  p.viewer = 'none'
  p.widths = [1024]
  p.entry = 'case.html'
  p.layers = [{ name: 'list', mode: 'independent', reason: '窄栏', standard: '导航', selector: 'button' }]
  await writeFile(join(dir, p.entry), '<button>查验</button>')
  const documents = await compile(checkPlan(p), dir)
  assert(documents.html.includes(documents.fragment))
  const dest = join(dir, 'version')
  await assert.rejects(publish(dest, p, documents, async () => { throw Error('图形未适配') }), /图形未适配/u)
  assert.deepEqual((await readdir(dir)).sort(), [p.entry, 'version.failed'])
  assert(await readFile(join(dir, 'version.failed/prototype.html'), 'utf8'))
  await assert.rejects(publish(dest, p, documents, async () => ({ comparisons: [] })), /同宽实页对照/u)
  const audit = async (stage) => {
    const targets = ['reference', 'chat', 'web']
    const samples = targets.map((target) => ({
      target, image: `${target}-1024-1.png`, facts: { list: { font: '14px' } }, steps: ['[aria-expanded=true]'],
    }))
    for (const { image } of samples) await writeFile(join(stage, image), 'fixture')
    const screens = targets.slice(1).flatMap((target) => [0, 1].map((step) => ({
      target, width: 1024, step, variant: 1, issues: [], viewers: 0,
    })))
    return { comparisons: [{ width: 1024, samples }], screens }
  }
  const page = { ...p, scope: 'page' }
  page.layers = ['title', 'content'].map((name) => ({ ...p.layers[0], name }))
  const pageAudit = async (stage, layout) => {
    const result = await audit(stage)
    for (const row of result.comparisons[0].samples) {
      row.facts = { title: {}, content: {} }
      row.layout = layout
    }
    return result
  }
  const valid = { step: 0, kinds: ['title', 'operations', 'content'], gaps: [6, 6], errors: [] }
  await assert.rejects(publish(dest, page, documents, (stage) => pageAudit(stage, [valid])), /分区测量/u)
  // 真实分区错误或缺失 title/content 仍阻断
  await assert.rejects(publish(dest, page, documents, (stage) => pageAudit(stage, [valid, { step: 1, kinds: ['title', 'content'], gaps: [6], errors: ['区域重叠'] }])), /分区检查未通过/u)
  await assert.rejects(publish(dest, page, documents, (stage) => pageAudit(stage, [valid, { step: 1, kinds: ['operations'], gaps: [], errors: [] }])), /缺少主标题或正文分区/u)
  // 纯阅读/无操作栏两段（含 title+content 且无 errors）放行
  const pageDest = join(dir, 'page-version')
  await publish(pageDest, page, documents, (stage) => pageAudit(stage, [valid, { step: 1, kinds: ['title', 'content'], gaps: [6], errors: [] }]))
  await verify(pageDest)
  // 多工具带图原型：初始屏含查看器、后续纯表格步骤 viewers=0 时仍放行；全程无图则阻断
  const multiViewerPlan = {
    ...p,
    viewer: 'independent',
    layers: [
      { name: 'viewer', mode: 'independent', reason: '工具', standard: '查看器', selector: '.v' },
      { name: 'canvas', mode: 'independent', reason: '画布', standard: '查看器', selector: '.c' },
      { name: 'content', mode: 'independent', reason: '图', standard: '查看器', selector: '.d' },
    ],
  }
  const viewerAudit = (viewersByStep) => async (stage) => {
    const targets = ['reference', 'chat', 'web']
    const samples = targets.map((target) => ({
      target, image: `${target}-1024-1.png`, facts: { viewer: {}, canvas: {}, content: {} }, steps: ['[aria-expanded=true]'],
    }))
    for (const { image } of samples) await writeFile(join(stage, image), 'fixture')
    const screens = targets.slice(1).flatMap((target) => [0, 1].map((step) => ({
      target, width: 1024, step, variant: 1, issues: [], viewers: viewersByStep[step],
    })))
    return { comparisons: [{ width: 1024, samples }], screens }
  }
  await assert.rejects(publish(join(dir, 'no-viewer'), multiViewerPlan, documents, viewerAudit([0, 0])), /渲染检查未通过/u)
  await publish(join(dir, 'mixed-viewer'), multiViewerPlan, documents, viewerAudit([1, 0]))
  await verify(join(dir, 'mixed-viewer'))
  // 正常发布、重复发布拦截、--force 覆盖与篡改校验
  await publish(dest, p, documents, audit)
  await verify(dest)
  await assert.rejects(publish(dest, p, documents, audit), /目录已存在/u)
  await publish(dest, p, documents, audit, { force: true })
  await verify(dest)
  const site = join(dest, 'site/index.html')
  assert.equal(await readFile(site, 'utf8'), documents.html)
  await writeFile(site, '旧稿')
  await assert.rejects(verify(dest), /已偏离/u)
})

test('原型编译强制执行仓库同源共享控件边界，拦截原生 select、裸 tablist 与绕过 AntD 入口', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'erp-prototype-controls-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const base = {
    ...example(),
    viewer: 'none',
    widths: [1024],
    layers: [{ name: 'title', mode: 'independent', reason: '对照', standard: '页头', selector: 'header' }],
  }

  // 1. HTML 片段中的原生 <select> 被拒绝
  const htmlPlan = { ...base, entry: 'bad.html' }
  await writeFile(join(dir, 'bad.html'), '<header><select><option>A</option></select></header>')
  await assert.rejects(compile(checkPlan(htmlPlan), dir), /共享控件边界.*<select>/us)

  // 2. JSX 入口中的原生 <select>、手写 role="tablist" 与直接导入 antd Select 均被拒绝
  const badJsxPlan = { ...base, entry: 'bad.jsx' }
  await writeFile(join(dir, 'bad.jsx'), `
    import React from 'react'
    import { Select } from 'antd'
    export default function Bad() {
      return <div><select /><div role="tablist" /><Select /></div>
    }
  `)
  await assert.rejects(compile(checkPlan(badJsxPlan), dir), /共享控件边界.*AppSelect.*SlidingTabList/us)

  // 3. 复用共享组件且遵循表格规则的原型通过检查
  const okJsxPlan = { ...base, entry: 'ok.jsx' }
  await writeFile(join(dir, 'ok.jsx'), `
    import React from 'react'
    import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
    export default function Ok() {
      return <header><FixedFilterPicker label="状态" value="" options={[]} onChange={() => {}} /></header>
    }
  `)
  const compiled = await compile(checkPlan(okJsxPlan), dir)
  assert(compiled.fragment.includes('prototype-root'))
})

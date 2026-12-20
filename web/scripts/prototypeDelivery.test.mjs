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

test('reuse allows a new layout but catches a changed visual contract', () => {
  const p = example()
  const original = { viewer: {}, canvas: { width: 720, font: '14px' }, content: {} }
  const next = structuredClone(original)
  next.canvas.width = 600
  assert.deepEqual(compareLayers(p, original, next), { canvas: ['width'] })
  next.canvas.font = '16px'
  assert.throws(() => compareLayers(p, original, next), /canvas.*font/u)
})

test('the two previews share one source, failed checks leave no release and changed output fails verification', async (t) => {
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
  assert.deepEqual(await readdir(dir), [p.entry])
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
  await publish(dest, p, documents, audit)
  await verify(dest)
  await assert.rejects(publish(dest, p, documents, audit), /目录已存在/u)
  const site = join(dest, 'site/index.html')
  assert.equal(await readFile(site, 'utf8'), documents.html)
  await writeFile(site, '旧稿')
  await assert.rejects(verify(dest), /已偏离/u)
})

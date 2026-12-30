import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  DEFAULT_DIAGRAM_ZOOM_MODE,
  DIAGRAM_READING_MODE,
  diagramReadingZoom,
  enlargedReadingZoom,
  fitMermaidZoom,
  fitNativeDiagramZoom,
  getMermaidDirection,
  isMermaidStateDiagram,
  stepDiagramZoom,
  toggleMermaidDirection,
  withMermaidDirection,
} from './mermaidViewport.mjs'

const componentSource = readFileSync(
  new URL('./MermaidRenderer.jsx', import.meta.url),
  'utf8'
)
const css = readFileSync(new URL('./mermaid.css', import.meta.url), 'utf8')
const controlsCss = readFileSync(new URL('./diagramViewControls.css', import.meta.url), 'utf8')

test('frontend diagrams load Mermaid only from the shared renderer', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url))
  const importsMermaid = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"]mermaid(?:\/[^'"]*)?['"]/u
  const renderers = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[cm]?[jt]sx?$/u.test(entry.name) && !/\.(test|spec)\./u.test(entry.name))
    .map((entry) => resolve(entry.parentPath, entry.name))
    .filter((filename) => importsMermaid.test(readFileSync(filename, 'utf8')))
    .map((filename) => relative(root, filename))
  assert.deepEqual(renderers, ['common/components/diagram/MermaidRenderer.jsx'])
})

test('only DiagramViewer selects the backend and controls, generated diagrams retain their layout', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url))
  const consumers = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.jsx$/u.test(entry.name))
    .map((entry) => resolve(entry.parentPath, entry.name))
    .filter((filename) => {
      const source = readFileSync(filename, 'utf8')
      assert.doesNotMatch(source, /<DiagramViewer\b[^>]*\b(?:chart=\{[\w.]+\.chart\}|fanOut=)/u, relative(root, filename))
      return /from ['"][^'"]*(?:MermaidRenderer|DiagramViewControls)\.jsx['"]/u.test(source)
    })
    .map((filename) => relative(root, filename))
  assert.deepEqual(consumers, ['common/components/diagram/DiagramViewer.jsx'])
})

test('共享查看器默认完整显示，字号补偿只能由放大阅读触发', () => {
  assert.equal(DEFAULT_DIAGRAM_ZOOM_MODE, 'fit-all')
  assert.notEqual(DIAGRAM_READING_MODE, DEFAULT_DIAGRAM_ZOOM_MODE)
  assert.equal(fitNativeDiagramZoom({ width: 900, height: 487, viewportWidth: 785, viewportHeight: 520 }), 0.87)
  assert.equal(enlargedReadingZoom(0.75, 16), 0.75)
  assert.equal(enlargedReadingZoom(0.29, 12), 1)
  assert.equal(enlargedReadingZoom(0.29, 11.9999999), 1)
  assert(enlargedReadingZoom(0.29, 11.2) * 11.2 >= 14)
  assert.equal(enlargedReadingZoom(0.29, Infinity), 1)
  // 调用方属性由 shared-controls/syntax 按导入来源检查，独立实现可以使用同名属性。
  assert.doesNotMatch(componentSource, /\bdefaultZoomMode\b/u)
  assert.match(componentSource, /const initialZoomMode = printSize \? 'manual' : DEFAULT_DIAGRAM_ZOOM_MODE/u)
  assert.equal(fitMermaidZoom({ width: 120, height: 80, viewportWidth: 600, viewportHeight: 400 }), 1)
})

test('shared toolbar zoom uses one step for the current canvas scale', () => {
  const limits = { min: 0.05, max: 2 }
  assert.equal(stepDiagramZoom(1, 1, limits), 1.2)
  assert.equal(stepDiagramZoom(1, -1, limits), 0.8)
  assert.equal(stepDiagramZoom(1.95, 1, limits), 2)
  assert.equal(stepDiagramZoom(0.1, -1, limits), 0.05)
  const proportional = { ...limits, proportional: true }
  assert.equal(stepDiagramZoom(0.2, 1, proportional), 0.24)
  assert.equal(stepDiagramZoom(0.24, -1, proportional), 0.2)
})

test('放大阅读按最终字号判断，12px 达标，补偿图内和外部缩放', () => {
  assert.equal(diagramReadingZoom(12, 0.75), null)
  assert.equal(diagramReadingZoom(Infinity, 1), null)
  assert.equal(diagramReadingZoom(5.32, 0.38), 1)
  assert.equal(diagramReadingZoom(7, 1), 2)
  assert(diagramReadingZoom(11.99, 1) * 11.99 >= 14)
})

test('Mermaid viewer reuses shared controls and owns its viewport styles', () => {
  assert.match(componentSource, /import '\.\/mermaid\.css'/u)
  assert.match(css, /^\.erp-markdown-mermaid\s*\{/mu)
  assert.match(css, /\.erp-markdown-mermaid__toolbar[\s\S]*?flex-wrap:\s*wrap/u)
  assert.match(
    controlsCss,
    /\.erp-diagram-view-controls__button[\s\S]*?width:\s*32px[\s\S]*?height:\s*32px/u
  )
  assert.match(css, /\.erp-markdown-mermaid__viewport[\s\S]*?overflow:\s*auto/u)
})

test('Mermaid viewer applies zoom and fullscreen geometry without a page wrapper', () => {
  assert.match(
    css,
    /\.erp-markdown-mermaid__canvas[\s\S]*?width:\s*calc\(\s*var\(--mermaid-zoom, 1\) \* min\(100%, var\(--mermaid-intrinsic-width, 100%\)\)\s*\)/u
  )
  assert.match(
    css,
    /\.erp-markdown-mermaid--fullscreen[\s\S]*?position:\s*fixed[\s\S]*?inset:\s*var\(--app-overlay-top, 0\) auto auto var\(--app-overlay-left, 0\)/u
  )
  assert.match(css, /width:\s*var\(--app-overlay-width, 100vw\)/u)
  assert.match(css, /height:\s*var\(--app-overlay-height, 100dvh\)/u)
  assert.match(
    css,
    /@media \(max-width: 480px\)[\s\S]*?\.erp-markdown-mermaid--fullscreen/u
  )
})

test('Mermaid viewer preserves keyboard focus affordances and theme tokens', () => {
  assert.match(controlsCss, /\.erp-diagram-view-controls__button:focus-visible/u)
  assert.match(css, /--erp-border/u)
  assert.match(css, /--erp-surface-bg/u)
  assert.match(css, /--erp-text/u)
  assert.match(css, /--erp-primary/u)
  assert.match(componentSource, /fullscreenReturnFocusRef/u)
  assert.match(
    componentSource,
    /fullscreenOpenRef\.current \|\| returnFocusElement/u
  )
})

test('layout switching preserves labels, subgraphs, metadata and reverse flow', () => {
  const source =
    '---\ntitle: 示例\n---\n%%{init: {"theme": "base"}}%%\n%% overview\nflowchart RL\nsubgraph group\ndirection TB\nA["flowchart LR<br>说明"] --> B\nend'
  assert.equal(getMermaidDirection(source), 'RL')
  const switched = withMermaidDirection(source, toggleMermaidDirection('RL'))
  assert.equal(getMermaidDirection(switched), 'BT')
  assert.equal(switched.replace('flowchart BT', 'flowchart RL'), source)
  assert.equal(
    withMermaidDirection(switched, toggleMermaidDirection('BT')),
    source
  )
  assert.equal(getMermaidDirection('graph TD; A --> B'), 'TD')
  assert.equal(toggleMermaidDirection('TD'), 'LR')
})

test('unsupported diagrams and quoted diagram keywords are never rewritten', () => {
  for (const source of [
    'sequenceDiagram\nA->>B: flowchart LR',
    'stateDiagram-v2\n direction LR',
    'flowchart\nA --> B',
  ]) {
    assert.equal(getMermaidDirection(source), '')
    assert.equal(withMermaidDirection(source, 'TB'), source)
  }
  assert.equal(
    withMermaidDirection('flowchart LR\nA --> B', 'bogus'),
    'flowchart LR\nA --> B'
  )
})

test('the flow reading style recognizes state diagrams without rewriting their direction', () => {
  const state = '---\ntitle: 生命周期\n---\n%% 状态机\nstateDiagram-v2\n direction LR\nA --> B'
  assert.equal(isMermaidStateDiagram(state), true)
  assert.equal(isMermaidStateDiagram('stateDiagram\nA --> B'), true)
  assert.equal(isMermaidStateDiagram('flowchart LR\nA["stateDiagram-v2"] --> B'), false)
  assert.equal(withMermaidDirection(state, 'TB'), state)
})

test('fit all accounts for tall, wide and naturally small diagrams', () => {
  assert.equal(
    fitMermaidZoom({
      width: 800,
      height: 600,
      viewportWidth: 320,
      viewportHeight: 520,
      nativeSize: true,
    }),
    0.4,
    '原生字号的窄屏图也能按需适应全图'
  )
  assert.equal(
    fitMermaidZoom({
      width: 500,
      height: 2000,
      viewportWidth: 1200,
      viewportHeight: 600,
    }),
    0.3
  )
  assert.equal(
    fitMermaidZoom({
      width: 500,
      height: 10000,
      viewportWidth: 1200,
      viewportHeight: 600,
    }),
    0.06
  )
  assert.equal(
    fitMermaidZoom({
      width: 2000,
      height: 400,
      viewportWidth: 1000,
      viewportHeight: 600,
    }),
    1
  )
  assert.equal(
    fitMermaidZoom({
      width: 200,
      height: 100,
      viewportWidth: 1000,
      viewportHeight: 600,
    }),
    1
  )
  assert.equal(
    fitMermaidZoom({
      width: NaN,
      height: 100,
      viewportWidth: 1000,
      viewportHeight: 600,
    }),
    1
  )
})

test('native diagram fit caps enlargement and rounds down without a zoom floor', () => {
  const shape = { width: 480, height: 640 }
  assert.equal(fitNativeDiagramZoom({ ...shape, viewportWidth: 960, viewportHeight: 960 }), 1)
  assert.equal(fitNativeDiagramZoom({ ...shape, viewportWidth: 300, viewportHeight: 500 }), 0.62)
  assert.equal(fitNativeDiagramZoom({ ...shape, viewportWidth: 300, viewportHeight: 300 }), 0.46)
  assert.equal(fitNativeDiagramZoom({ ...shape, viewportWidth: 300 }), 0.62)
  assert.equal(fitNativeDiagramZoom({ ...shape, viewportWidth: 300, viewportHeight: 4 }), 0.00625)
  assert.equal(fitNativeDiagramZoom({ ...shape, viewportWidth: 300, viewportHeight: -4 }), 1)
})

test('page styles do not impose a minimum canvas size that defeats shared zoom', () => {
  for (const name of [
    'dev-docs',
    'dev-permission-relationships',
    'dev-quality-gates',
    'dev-version-center',
    'dev-flow-state-observatory',
  ]) {
    const pageCSS = readFileSync(
      new URL(`../../../dev-workbench/styles/${name}.css`, import.meta.url),
      'utf8'
    )
    assert.doesNotMatch(
      pageCSS,
      /[^{}]*mermaid__canvas[^{}]*\{[^{}]*min-(?:width|height):\s*[1-9][\d.]*px/u,
      name
    )
  }
})

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Window } from 'happy-dom'
import { connectionIndex } from './diagramConnections.mjs'
import { assertMermaidConnections, mermaidConnections } from './mermaidConnections.mjs'
import { getMermaidDirection, isMermaidStateDiagram } from './mermaidViewport.mjs'

const docs = fileURLToPath(new URL('../../../../../docs/', import.meta.url))

test('文档流程图和状态图的可见连线均有唯一标识与完整端点', async (t) => {
  const window = new Window()
  Object.assign(globalThis, { window, document: window.document, Element: window.Element, SVGElement: window.SVGElement })
  t.after(() => window.happyDOM.close())
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
  const read = async (source, key) => mermaidConnections(await mermaid.mermaidAPI.getDiagramFromText(source), key)
  let figures = 0
  let lines = 0
  for (const path of readdirSync(docs, { recursive: true }).filter((file) => file.endsWith('.md'))) {
    const markdown = readFileSync(join(docs, path), 'utf8')
    for (const [, source] of markdown.matchAll(/^`{3}mermaid\s*\n([\s\S]*?)^`{3}\s*$/gmu)) {
      if (!getMermaidDirection(source) && !isMermaidStateDiagram(source)) continue
      const diagram = await mermaid.mermaidAPI.getDiagramFromText(source)
      const count = diagram.db.getData().edges.filter((edge) => edge.thickness !== 'invisible').length
      const legend = mermaidConnections(diagram, path)
      assert.equal(legend?.edges.length ?? 0, count, path)
      if (legend) assert.equal(connectionIndex(legend).byId.size, count, path)
      figures++
      lines += count
    }
  }
  assert(figures > 0 && lines > 0)
  t.diagnostic(`文档流程图与状态图 ${figures} 张，可见连线 ${lines} 条`)
  const sample = await read('flowchart LR\n a-b["甲"] -->|条件文字| b["乙"]\n a-b guard@-.-> b\n class guard diagramWarningWire\n b --- c\n c <--> a-b\n c ~~~ d', 'example')
  assert.deepEqual(sample.edges.map((edge) => edge.kind), ['main', 'exception', 'association', 'main'])
  assert.equal(sample.labels.main, '有向连接')
  assert.equal(sample.edges[0].accessibleLabel, '甲 到 乙，条件文字')
  assert.equal(sample.edges[3].bidirectional, true)
  assert.equal(connectionIndex(sample).byId.size, 4)
  const parallel = await mermaid.mermaidAPI.getDiagramFromText('flowchart LR\n a one@--> b\n a two@--> b\n a ~~~ c')
  const links = [{ id: 'one', from: 'a', to: 'b' }, { id: 'two', from: 'a', to: 'b' }]
  assert.doesNotThrow(() => assertMermaidConnections(parallel, links))
  for (const wrong of [links.slice(1), [links[0], links[0]], [links[0], { ...links[1], to: 'c' }]]) {
    assert.throws(() => assertMermaidConnections(parallel, wrong), /可见连线/u)
  }
  assert.equal(await read('flowchart TB\n a ~~~ b', 'hidden'), undefined)
  const state = await read('stateDiagram-v2\n [*] --> draft\n draft --> [*]', 'state')
  assert.deepEqual(connectionIndex(state).kinds, ['main'])
  assert.deepEqual(state.edges.map((edge) => edge.accessibleLabel), ['起点 到 draft', 'draft 到 终点'])
})

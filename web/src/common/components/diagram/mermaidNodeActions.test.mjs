import assert from 'node:assert/strict'
import test from 'node:test'
import { Window } from 'happy-dom'
import { bindMermaidNodeActions } from './mermaidNodeActions.mjs'

test('only caller-declared diagram nodes receive click and keyboard actions', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><g class="node" id="diagram-flowchart-N0-0"><rect class="label-container" style="fill: white; stroke: orange; stroke-dasharray: 6 4"/><text>节点</text></g><g class="node" id="diagram-flowchart-N1-1"></g><g class="edgePath" id="diagram-flowchart-N0-2"></g></svg>'
    const selected = []
    const node = canvas.querySelector('g.node')
    node.querySelector('rect').getBBox = () => ({ x: 10, y: 20, width: 80, height: 32 })
    const cleanup = bindMermaidNodeActions(canvas, [{ id: 'N0', label: '查看办理条件' }], (id) => selected.push(id), 'N0')
    assert.equal(node.getAttribute('role'), 'button')
    assert.equal(node.getAttribute('tabindex'), '0')
    assert.equal(node.getAttribute('aria-label'), '查看办理条件')
    assert.equal(node.getAttribute('aria-pressed'), 'true')
    const decorations = node.nextElementSibling
    assert.equal(decorations.getAttribute('aria-hidden'), 'true')
    assert.equal(decorations.querySelector('.erp-mermaid-selection-ring').getAttribute('width'), '90')
    assert.equal(decorations.querySelector('.erp-mermaid-focus-mark').textContent, '焦点')
    assert.equal(node.querySelector('rect').style.outlineStyle, '')
    assert.equal(node.querySelector('rect').style.stroke, 'orange', '选中轮廓保留分支边框')
    assert.equal(node.querySelector('rect').style.strokeDasharray, '6 4')
    assert.equal(node.querySelector('rect').style.fill, 'white')
    node.querySelector('text').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    for (const key of ['Enter', ' ']) {
      const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      node.dispatchEvent(event)
      assert(event.defaultPrevented)
    }
    node.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    canvas.querySelectorAll('g.node')[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    canvas.querySelector('g.edgePath').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    assert.deepEqual(selected, ['N0', 'N0', 'N0'])
    cleanup()
    assert.equal(canvas.querySelector('.erp-mermaid-interaction') === null, true)
    assert.equal(node.hasAttribute('role'), false)
    assert.equal(node.querySelector('rect').getAttribute('style'), 'fill: white; stroke: orange; stroke-dasharray: 6 4')
    node.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    assert.equal(selected.length, 3, '卸载后不能残留节点处理器')
  } finally { await window.happyDOM.close() }
})

test('exception terminal has one capsule ring, independently of the original border', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><g class="node" id="diagram-flowchart-END-0"><g class="label-container"><path style="stroke: orange"/><path style="stroke: orange"/></g></g></svg>'
    const node = canvas.querySelector('g.node')
    node.querySelector('.label-container').getBBox = () => ({ x: -40, y: -20, width: 80, height: 40 })
    const cleanup = bindMermaidNodeActions(canvas, [{ id: 'END', label: '已退回', terminal: true }], () => {}, 'END')
    const rings = canvas.querySelectorAll('.erp-mermaid-selection-ring')
    assert.equal(rings.length, 1)
    assert.equal(rings[0].localName, 'rect')
    assert.equal(rings[0].getAttribute('rx'), '25')
    assert.equal(rings[0].getAttribute('height'), '50')
    assert.equal(node.querySelectorAll('path').length, 2)
    assert.equal(node.querySelector('path').style.stroke, 'orange')
    cleanup()
    assert.equal(canvas.querySelector('.erp-mermaid-focus-mark') === null, true)
  } finally { await window.happyDOM.close() }
})

test('ordinary Mermaid without explicit actions stays noninteractive', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><g class="node" id="diagram-flowchart-N0-0"></g></svg>'
    bindMermaidNodeActions(canvas, undefined, () => { throw new Error('unexpected action') })()
    assert.equal(canvas.querySelector('[role="button"]'), null)
  } finally { await window.happyDOM.close() }
})

test('read-only graph descriptors expose identities without tab stops or screen highlight styles', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><g class="node" id="diagram-flowchart-N0-0"><rect class="label-container"/></g></svg>'
    const cleanup = bindMermaidNodeActions(canvas, [{ id: 'N0', label: '打印对象', data: { 'graph-node': 'source', 'role-match': true } }], undefined, 'N0')
    const node = canvas.querySelector('g')
    assert.equal(node.getAttribute('data-graph-node'), 'source')
    assert.equal(node.hasAttribute('tabindex'), false)
    assert.equal(node.querySelector('rect').hasAttribute('style'), false)
    cleanup()
    assert.equal(node.hasAttribute('data-graph-node'), false)
  } finally { await window.happyDOM.close() }
})

test('rebinding a connected SVG node preserves focus without replaying inspection', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><g class="node" id="diagram-flowchart-N0-0"><rect class="label-container"/></g></svg>'
    window.document.body.append(canvas)
    const nodes = [{ id: 'N0', label: '订单', description: '说明' }]
    let inspected = 0
    let cleanup = bindMermaidNodeActions(canvas, nodes, () => {}, 'N0', { onInspect: () => { inspected += 1 } })
    const node = canvas.querySelector('g')
    node.focus()
    assert.equal(window.document.activeElement === node, true)
    cleanup()
    cleanup = bindMermaidNodeActions(canvas, nodes, () => {}, '', { onInspect: () => { inspected += 1 } })
    assert.equal(window.document.activeElement === node, true)
    assert.equal(inspected, 1)
    assert.equal(node.getAttribute('aria-pressed'), 'false')
    cleanup()
    node.blur()
    assert.equal(node.hasAttribute('tabindex'), false)
  } finally { await window.happyDOM.close() }
})

test('node and edge inspection supports focus, pointer, touch-style click, Escape and cleanup', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><g class="node" id="diagram-flowchart-N0-0"><rect class="label-container"/></g><path id="diagram-E0" data-id="E0"/><g class="edgeLabel" data-id="E0"><text>批准</text></g></svg>'
    const inspected = []
    const selected = []
    const cleanup = bindMermaidNodeActions(canvas, [{ id: 'N0', label: '待审核', description: '同源说明', data: { 'graph-node': 'submitted' }, expanded: true, controls: 'rules' }], (id) => selected.push(id), 'N0', {
      selectableWires: true,
      edges: [{ id: 'E0', label: '查看批准条件', description: '必须具备审核权限', key: 'approve', selectId: 'N0', data: { from: 'submitted', to: 'approved' } }],
      onInspect: (item, _trigger, input) => inspected.push([item?.description ?? null, input]),
    })
    const node = canvas.querySelector('g.node')
    assert.equal(node.getAttribute('data-graph-node'), 'submitted')
    assert.equal(node.getAttribute('aria-controls'), 'rules')
    const edge = canvas.querySelector('.edgeLabel')
    assert.equal(edge.dataset.graphEdge, 'approve')
    edge.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'touch' }))
    edge.dispatchEvent(new window.PointerEvent('pointerenter', { pointerType: 'mouse' }))
    edge.dispatchEvent(new window.FocusEvent('focus'))
    edge.dispatchEvent(new window.PointerEvent('click', { bubbles: true, pointerType: 'touch', detail: 1 }))
    edge.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    assert.deepEqual(inspected, [
      ['必须具备审核权限', 'hover'],
      ['必须具备审核权限', 'focus'],
      ['必须具备审核权限', 'touch'],
      [null, undefined],
    ])
    assert.deepEqual(selected, ['N0'])
    assert.equal(canvas.querySelector('path').getAttribute('data-graph-wire'), 'approve')
    cleanup()
    assert.equal(node.hasAttribute('data-graph-node'), false)
    assert.equal(edge.hasAttribute('role'), false)
    edge.dispatchEvent(new window.Event('click'))
    assert.equal(selected.length, 1)
  } finally { await window.happyDOM.close() }
})

test('恢复已选转换时同步突出原线和标签，只给节点画选框，切换后清理旧标记', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><path data-id="E0" d="M0 0H80"/><g class="edgeLabel" data-id="E0"/></svg>'
    const label = canvas.querySelector('.edgeLabel')
    label.getBBox = () => ({ x: 20, y: 0, width: 40, height: 20 })
    const bind = (id) => bindMermaidNodeActions(canvas, [{ id: 'N0' }], () => {}, id, {
      edges: [{ id: 'E0', key: 'approve', label: '批准', description: '查看条件', selectId: 'E0' }],
    })
    const cleanup = bind('E0')
    assert.equal(label.getAttribute('aria-pressed'), 'true')
    assert.equal(label.dataset.edgeActive, 'true')
    assert.equal(canvas.querySelector('path').dataset.edgeActive, 'true')
    assert.equal(canvas.querySelectorAll('.erp-mermaid-selection-ring').length, 0)
    assert.equal(canvas.querySelector('.erp-mermaid-focus-mark').textContent, '焦点')
    cleanup()
    const reset = bind('N0')
    assert.equal(label.getAttribute('aria-pressed'), 'false')
    assert.equal(canvas.querySelectorAll('[data-edge-active]').length, 0)
    reset()
  } finally { await window.happyDOM.close() }
})

test('独立选路的条件标签只选路线，线条保留图例标识并在解绑时清理', async () => {
  const window = new Window()
  try {
    const canvas = window.document.createElement('div')
    canvas.innerHTML = '<svg><path data-id="E0" d="M0 0H80"/><g class="edgeLabel" data-id="E0"/></svg>'
    const selected = []
    const cleanup = bindMermaidNodeActions(canvas, [{ id: 'N0', label: '核对' }], (id) => selected.push(id), 'N0', {
      selectableWires: true,
      edges: [{ id: 'E0', key: 'choice', label: '通过', description: '继续', selectId: 'choice' }],
    })
    const path = canvas.querySelector('path[data-id="E0"]')
    const hit = canvas.querySelector('.erp-connections__hit')
    assert.equal(hit.dataset.graphEdge, 'choice')
    assert.equal(hit.getAttribute('d'), path.getAttribute('d'))
    assert.equal(hit.getAttribute('aria-hidden'), 'true')
    assert.equal(path.tabIndex, 0)
    const label = canvas.querySelector('.edgeLabel')
    assert.equal(path.dataset.graphEdge, 'choice')
    assert.equal(label.hasAttribute('data-graph-edge'), false)
    assert.equal(label.dataset.connectionLabel, 'choice')
    path.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    assert.deepEqual(selected, [])
    label.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    assert.deepEqual(selected, ['choice'])
    cleanup()
    assert.equal(canvas.querySelector('.erp-connections__hit'), null)
    assert.equal(path.hasAttribute('data-graph-edge'), false)
    assert.equal(label.hasAttribute('data-connection-label'), false)
    const unbind = bindMermaidNodeActions(canvas, [{ id: 'N0', label: '核对' }], null, null, {
      selectableWires: true,
      edges: [{ id: 'E0', key: 'direct', label: '直达' }],
    })
    assert.equal(label.dataset.graphEdge, 'direct')
    assert.equal(path.dataset.graphEdge, 'direct')
    let escaped = false
    canvas.addEventListener('keydown', (event) => { escaped = event.key === 'Escape' })
    path.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    assert.equal(escaped, true, '无独立说明的连线也把 Esc 交给画布恢复多选')
    unbind()
    assert.equal(canvas.querySelector('.erp-connections__hit'), null)
  } finally { await window.happyDOM.close() }
})

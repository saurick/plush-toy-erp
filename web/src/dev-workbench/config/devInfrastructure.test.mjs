import assert from 'node:assert/strict'
import test from 'node:test'
import { impactLabels, infrastructureCases, infrastructureGraphs, infrastructureNodes, resolveInfrastructure } from './devInfrastructure.mjs'

const model = (query) => resolveInfrastructure(new URLSearchParams(query))

test('架构图的端点、默认节点、故障表与节点说明一致', () => {
  for (const [key, graph] of Object.entries(infrastructureGraphs)) {
    assert.equal(new Set(graph.nodes).size, graph.nodes.length)
    assert.ok(graph.nodes.includes(graph.selected))
    for (const id of graph.nodes) assert.ok(infrastructureNodes[id].description)
    for (const entry of infrastructureCases) {
      const result = model({ view: key, case: entry.value })
      assert.equal(result.scenario.effects.length, impactLabels.length)
      for (const { from, to, label } of result.edges) {
        assert.ok(graph.nodes.includes(from) && graph.nodes.includes(to) && from !== to && label)
      }
    }
  }
  for (const search of ['', 'view=network']) assert.equal(model(search).view, 'network')
  for (const search of ['view=backup', 'view=recovery']) assert.equal(model(search).view, 'backup')
  assert.equal(model('view=unknown&node=dump&case=other').selected, 'gateway')
  assert.equal(model('view=storage&node=remote').selected, 'attachments')
})

test('准入拒绝与隧道中断均保留厂内直连和独立运维路径', () => {
  for (const failure of ['gateway', 'tunnel']) {
    const { edges, scenario } = model({ case: failure })
    assert.equal(scenario.effects[0], '可用')
    assert.ok(edges.some(({ from, stopped }) => from === 'tunnel' && stopped))
    assert.deepEqual(edges.filter(({ from }) => ['lan', 'vpn'].includes(from)).map(({ label }) => label), ['直连', '管理'])
    assert.equal(model({ case: failure, view: 'overview' }).edges[0].label, '仅厂内')
  }
  assert.equal(model('case=sms').edges.filter(({ failed }) => failed).length, 1)
})

test('缺少任一存储时都不能沿配套备份继续演练恢复', () => {
  for (const failure of ['postgres', 'attachments']) {
    const { edges } = model({ case: failure, view: 'storage' })
    assert.ok(edges.find(({ to }) => to === failure).failed)
    assert.ok(edges.find(({ to }) => to === 'restore').stopped)
    assert.equal(edges.filter(({ to, stopped }) => to === 'backup' && stopped).length, 1)
  }
})

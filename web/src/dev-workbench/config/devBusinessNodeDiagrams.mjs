import { businessNodeRelations } from './devBusinessChainDesignView.mjs'
import { connectionCaption } from './devBusinessComposition.mjs'

function diagramNode(node, current, caption) {
  const owner = ['task', 'business_action'].includes(node.type) ? node.roleLabels.join('、') : ''
  return {
    key: node.id,
    label: node.label,
    diagramType: node.type,
    diagramCaption: [node === current && '本步', owner, caption].filter(Boolean).join(' · '),
    domain: node.domain,
    summary: node.definition,
    terminal: node.terminal,
    risk: node.exception,
  }
}

function wire(edge, label, condition, reference = false) {
  const kind = edge.kind === 'exception' || edge.kind === 'correction'
    ? edge.kind : reference || edge.dependency ? 'reference' : edge.kind
  return { from: edge.from, to: edge.to, kind, label, condition, branch: Boolean(edge.branchLabel) }
}

export function nodePathDiagram(library, entry, facts) {
  const { node, incoming, outgoing } = entry
  const nodes = new Map([[node.id, diagramNode(node, node)]])
  const ports = new Set()
  const edges = [...incoming, ...outgoing].map((link) => {
    const upstream = link.to === node.id
    const peer = library.byId.get(upstream ? link.from : link.to)
    nodes.set(peer.id, diagramNode(peer, node, peer.variantLabel))
    const side = upstream ? 'input' : 'output'
    const fact = facts?.[side]
    const registered = library.byPair.get(JSON.stringify([link.from, link.to]))
    let label = connectionCaption(link)
    if (fact && peer.source.key === node.source.ports[side].objectKey && peer.label === fact.value) {
      ports.add(side)
      label = [link.branch, fact.label].filter(Boolean).join(' · ')
    } else if (node.source.layer && link.kind === 'reference') {
      label = upstream ? '形成此对象' : '使用或引用此对象'
    } else if (node.source.layer && upstream && link.kind === 'dependency') {
      label = '引用此对象'
    } else if (link.kind === 'group') {
      label = '分组关联'
    }
    const guard = registered?.evidence?.condition
    if (link.matched && !link.branch && guard && guard.length <= 12) label = guard
    const condition = [link.via && `经${link.via}`, guard, !link.matched && link.reason]
      .filter(Boolean).join(' · ')
    return wire(registered || link, label, condition, !link.matched)
  })
  // 分组只展示实际登记的成员与顺序。并列分支不按数组顺序连线。
  if (node.splitInto?.length) {
    const members = new Set(node.splitInto)
    for (const id of members) {
      const child = library.byId.get(id)
      nodes.set(id, diagramNode(child, node, child.variantLabel))
    }
    for (const edge of library.explorationRelations) {
      if (members.has(edge.from) && members.has(edge.to)) {
        edges.push(wire(edge, edge.branchLabel || '', edge.evidence?.condition))
      }
    }
  }
  const flow = {
    direction: 'TB',
    nodes: [...nodes.values()],
    edges,
    groups: node.splitInto?.length ? [{ nodeKeys: node.splitInto, label: node.splitMode === 'sequence' ? '办理步骤' : '分组中的独立节点' }] : [],
  }
  return { flow, ports }
}

export function nodeRelationDiagram(library, node, context) {
  const { before, above, current, below, after, related } = businessNodeRelations(library, node, context)
  const core = [...before, ...above, current, ...below, ...after,
    ...below.flatMap((item) => item.next || (item.end ? [item.end] : []))]
  const items = [...core, ...related.flatMap((group) => group.items)]
  const nodes = items.map(({ node: other, aliases }) => {
    const variant = items.some((item) => item.node !== other && item.node.label === other.label)
      ? other.variantLabel || other.chainLabel : ''
    const names = aliases.map((alias) => alias.label !== other.label ? alias.label :
      library.byId.get(alias.parentId)?.label || alias.input)
    return diagramNode(other, node, [variant, ...names].filter(Boolean).join(' · '))
  })
  // 上下文只说明有关联。不能从同组或同名推断办理先后。
  const edges = core.flatMap(({ edge }) => {
    if (!edge) return []
    const label = edge.branchLabel || (edge.dependency ? '前置依赖' : edge.kind === 'correction' ? '过账后纠正'
      : library.byId.get(edge.to).terminal ? '终止' : edge.kind === 'exception' ? '异常与回接' : '')
    return [wire(edge, label, edge.evidence?.condition)]
  })
  const groups = related.map(({ label, items: group }) => ({
    label, nodeKeys: group.map((item) => item.node.id), direction: 'LR',
  }))
  return { direction: 'TB', nodes, edges, groups }
}

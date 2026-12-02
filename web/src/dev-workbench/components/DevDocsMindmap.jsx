import { useMemo, useRef } from 'react'
import { Button } from 'antd'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { getDevDocsDisplayTitle } from '../config/devDocs.mjs'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

function visibleDirectory(tree, folderKeys) {
  let nodes = tree
  let folder = null
  for (const key of folderKeys) {
    const selected = nodes.find((node) => node.type === 'directory' && node.key === key)
    if (!selected) break
    folder = selected
    nodes = selected.children
  }
  return { folder, nodes }
}

function documentFolders(nodes, selectedKey) {
  for (const node of nodes) {
    if (node.type === 'directory') {
      const children = documentFolders(node.children, selectedKey)
      if (children) return [node.key, ...children]
    } else if (node.item.key === selectedKey) return []
  }
  return null
}

export default function DevDocsMindmap({ tree, directory, selectDirectory, onDocSelect, selectedKey, restoreKey }) {
  const surface = useRef(null)
  const scope = useMemo(() => directory ?? documentFolders(tree, selectedKey) ?? [], [directory, selectedKey, tree])
  const { folder, nodes } = useMemo(() => visibleDirectory(tree, scope), [tree, scope])
  const graph = useMemo(() => buildBusinessFlowMermaid({
    direction: 'LR',
    nodes: [
      { key: 'root', label: folder?.label || '项目文档' },
      ...nodes.map((node) => ({
        key: node.key,
        label: node.type === 'directory' ? node.label : getDevDocsDisplayTitle(node.item.title),
        summary: node.type === 'directory' ? `${node.docCount} 篇 · ${node.path}` : node.item.path,
      })),
    ],
    edges: nodes.map(({ key }) => ({ from: 'root', to: key })),
  }), [folder, nodes])
  const inspect = (id) => {
    const node = nodes.find(({ key }) => graph.ids.get(key) === id)
    if (node?.type === 'directory') selectDirectory([...scope, node.key])
    else if (node) onDocSelect(node.item.key)
  }
  const restoreDocumentNode = (status) => {
    const id = graph.ids.get(restoreKey)
    if (status !== 'rendered' || !id) return
    requestAnimationFrame(() => surface.current?.querySelector(`[data-mermaid-node-id="${id}"]`)?.focus({ preventScroll: true }))
  }
  return (
    <WorkbenchSection
      flat
      title="项目文档脑图"
      description={folder?.path || undefined}
      tools={scope.length ? <Button onClick={() => selectDirectory(scope.slice(0, -1))}>上级目录</Button> : null}
    >
      <div ref={surface}>
        <DevVisualizationMermaid
          chart={graph.chart}
          label="项目文档目录关系"
          interactiveNodes={graph.nodes}
          interactiveEdges={graph.edges}
          selectedNodeId={graph.ids.get(selectedKey)}
          onNodeSelect={inspect}
          onStatusChange={restoreKey ? restoreDocumentNode : undefined}
        />
      </div>
    </WorkbenchSection>
  )
}

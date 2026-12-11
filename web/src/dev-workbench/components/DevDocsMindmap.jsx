import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, theme } from 'antd'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { buildDevDocsDirectoryGraph, getDevDocsDisplayTitle } from '../config/devDocs.mjs'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'

export default function DevDocsMindmap({
  entryKey, documents, group, tree, directory, navigation, viewControls,
  onOpenFolder, onGroupSelect, onReturnOverview, onDocSelect, selectedKey,
  restoreKey, restorePageTop, initialViewport, viewportRef, search,
}) {
  const { token } = theme.useToken()
  const surface = useRef(null)
  const heading = useRef(null)
  const focusGroupHeading = useRef(false)
  const restoreAfterRender = useRef(null)
  const detailsId = useId()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const structure = group === null
  const allGroups = group === 'all'
  const title = structure || allGroups ? '项目文档目录图' : group
  const description = `${search ? `“${search.keyword}” · ` : ''}${documents.length} 篇`
  const folder = directory.path
  const projection = useMemo(() => {
    if (structure) {
      const matchingKeys = search ? new Set(documents.map(({ key }) => key)) : null
      return buildDevDocsDirectoryGraph(tree, folder, matchingKeys)
    }

    const root = { key: 'root', label: allGroups ? '项目文档' : group, shape: 'terminal' }
    const counts = new Map()
    if (allGroups) {
      for (const item of documents) counts.set(item.group, (counts.get(item.group) ?? 0) + 1)
    }
    const children = allGroups
      ? [...counts].sort(([left], [right]) => left.localeCompare(right, 'zh-Hans-CN')).map(([label, count]) => ({
        key: `group:${label}`,
        label,
        type: 'group',
        accessibleLabel: `查看 ${label} 分类`,
        summary: `${count} 篇`,
      }))
      : documents.map((item) => ({
        key: item.key,
        label: getDevDocsDisplayTitle(item.title),
        accessibleLabel: `打开文档 ${item.title}`,
        type: 'document',
        summary: item.path,
      }))
    return { nodes: [root, ...children], edges: children.map(({ key }) => ({ from: root.key, to: key })) }
  }, [allGroups, documents, folder, group, search, structure, tree])
  const hasGraph = projection.edges.length > 0
  const missingNode = Boolean(restoreKey && !search?.pending && !projection.nodes.some(({ key }) => key === restoreKey))
  const { colorBgContainer, colorPrimary, colorPrimaryBg, colorPrimaryBorder } = token
  const graph = useMemo(() => {
    const diagram = buildBusinessFlowMermaid({
      direction: 'LR',
      nodeSpacing: 18,
      nodes: projection.nodes.map((node) => ({ ...node, selectionStyle: 'fill' })),
      edges: projection.edges,
    }, { nodeLabelWidth: 32 })
    const [root, ...children] = projection.nodes
    const groupIds = children.filter(({ type }) => type !== 'document').map(({ key }) => diagram.ids.get(key))
    const styles = [
      `  style ${diagram.ids.get(root.key)} fill:${colorPrimaryBg},stroke:${colorPrimary},stroke-width:1.5px`,
      ...(groupIds.length ? [
        `  classDef docCategory fill:${colorBgContainer},stroke:${colorPrimaryBorder},stroke-width:1.5px`,
        `  class ${groupIds.join(',')} docCategory`,
      ] : []),
    ]
    return { chart: [diagram.chart, ...styles].join('\n'), nodes: structure ? diagram.nodes : diagram.nodes.slice(1), ids: diagram.ids }
  }, [colorBgContainer, colorPrimary, colorPrimaryBg, colorPrimaryBorder, projection, structure])
  const selectedNodeId = graph.ids.get(selectedKey) ?? (structure ? graph.ids.get(`dir:${folder}`) : undefined)
  const nodesByKey = useMemo(() => new Map(projection.nodes.map((node) => [node.key, node])), [projection.nodes])

  useLayoutEffect(() => {
    if (!focusGroupHeading.current) return
    focusGroupHeading.current = false
    if (!viewportRef.current?.focusFullscreenControl()) heading.current?.focus({ preventScroll: true })
  }, [group, viewportRef])

  useLayoutEffect(() => {
    restoreAfterRender.current = restoreKey || restorePageTop !== undefined
      ? { entryKey, nodeKey: restoreKey, top: restorePageTop }
      : null
  }, [entryKey, restoreKey, restorePageTop])

  useLayoutEffect(() => {
    if (missingNode && !viewportRef.current?.focusFullscreenControl()) heading.current?.focus({ preventScroll: true })
  }, [missingNode, viewportRef])

  const inspect = (id) => {
    const node = graph.nodes.find((item) => item.id === id)
    if (!node) return
    if (node.type === 'directory') {
      onOpenFolder(node.path, node.key)
    } else if (node.type === 'group') {
      focusGroupHeading.current = true
      onGroupSelect(nodesByKey.get(node.key).label)
    } else onDocSelect(node.key)
  }
  const getFullscreenNodeAction = (id) => {
    const node = graph.nodes.find((item) => item.id === id)
    if (node?.type === 'document') return { label: '打开正文', onClick: () => onDocSelect(node.key) }
    return null
  }
  const focusRestoredNode = useCallback((status) => {
    const saved = restoreAfterRender.current
    if (status !== 'rendered' || !saved) return
    window.requestAnimationFrame(() => {
      if (restoreAfterRender.current !== saved) return
      restoreAfterRender.current = null
      if (saved.top !== undefined) {
        window.scrollTo({ top: saved.top, behavior: 'instant' })
      }
      const node = surface.current?.querySelector(`[data-mermaid-node-id="${graph.ids.get(saved.nodeKey)}"]`)
      if (node && node.getAttribute('data-graph-node') === saved.nodeKey) node.focus({ preventScroll: true })
      else if (saved.nodeKey && !viewportRef.current?.focusFullscreenControl()) heading.current?.focus({ preventScroll: true })
    })
  }, [graph.ids, viewportRef])

  return (
    <WorkbenchSection
      flat
      className="erp-dev-docs-map"
      title={<span ref={heading} tabIndex={-1}>{title}</span>}
      description={description}
      tools={(
        <>
          {viewControls}
          {!structure && !allGroups && <Button onClick={onReturnOverview}>返回目录总览</Button>}
          {hasGraph && (
            <Button aria-expanded={detailsOpen} aria-controls={detailsId} onClick={() => setDetailsOpen((open) => !open)}>
              节点与关系
            </Button>
          )}
        </>
      )}
    >
      {structure ? navigation : null}
      {(missingNode || (structure && directory.unavailable)) && (
        <WorkbenchNotice tone="warning" title="原目录节点已不可用" description="请在当前目录继续查找。" />
      )}
      {search?.pending ? <p className="erp-dev-docs-map__status" role="status">正在检索完整正文</p> : null}
      {structure && hasGraph && search && !search.pending && documents.length === 0 ? (
        <p className="erp-dev-docs-map__status" role="status">{search.emptyDescription}</p>
      ) : null}
      {hasGraph ? (
        <div ref={surface} className="erp-dev-docs-map__surface">
          <MermaidDiagram
            readingEntryKey={entryKey}
            chart={graph.chart}
            label="项目文档目录关系"
            showSourceOnError={false}
            nativeSize
            preserveReadingZoom
            initialReadingViewport={initialViewport}
            readingViewportRef={viewportRef}
            interactiveNodes={graph.nodes}
            selectedNodeId={selectedNodeId}
            onNodeSelect={inspect}
            getFullscreenNodeAction={getFullscreenNodeAction}
            onStatusChange={focusRestoredNode}
          />
        </div>
      ) : !search?.pending ? <Empty description={search?.emptyDescription || '暂无文档'} /> : null}
      <div className="erp-dev-docs-map__relations erp-dev-tool-table-wrap" id={detailsId} hidden={!detailsOpen || !hasGraph}>
        <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="目录图节点与关系">
          <thead>
            <tr><th scope="col">上级</th><th scope="col">所属内容</th><th scope="col">{structure ? '路径或篇数' : allGroups ? '文档数' : '文档路径'}</th></tr>
          </thead>
          <tbody>
            {projection.edges.map(({ from, to }) => {
              const parent = nodesByKey.get(from)
              const node = nodesByKey.get(to)
              return (
                <tr key={to}>
                  <td>{parent.path ? `${parent.path}/` : parent.label}</td>
                  <th scope="row">{node.label.split('\n')[0]}</th>
                  <td>{node.summary}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </WorkbenchSection>
  )
}

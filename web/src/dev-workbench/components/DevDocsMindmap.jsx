import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { theme } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import {
  buildDevDocsDirectoryGraph,
  documentSyncSummary,
  getDevDocsDisplayTitle,
} from '../config/devDocs.mjs'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'
import { ReadingSwitch } from './WorkbenchReadingViews.jsx'

const DISPLAY_MODE_OPTIONS = Object.freeze([
  { value: 'graph', label: '关系图谱' },
  { value: 'table', label: '归属明细表' },
])

function summarizeDocumentContract(item) {
  const parts = [item.roleLabel, item.ssotHost?.label ? `真源：${item.ssotHost.label}` : ''].filter(Boolean)
  return parts.join(' · ') || item.group || '—'
}

function summarizeProbeRegistration(node) {
  if (node.type !== 'document') return node.probeSummary || '—'
  if (node.probeCount > 0) return `已登记 ${node.probeCount} 项`
  return '未登记'
}

function summarizeSyncStatus(node) {
  if (node.type !== 'document') return '—'
  const summary = documentSyncSummary(node.sync, node.docPath)
  return summary?.label || '—'
}

export default function DevDocsMindmap({
  entryKey, documents, group, host, tree, directory, navigation, viewControls,
  onOpenFolder, onGroupSelect, onHostSelect, onDocSelect, selectedKey,
  restoreKey, restorePageTop, initialViewport, viewportRef, search,
}) {
  const { token } = theme.useToken()
  const [displayMode, setDisplayMode] = useState('graph')
  const surface = useRef(null)
  const heading = useRef(null)
  const focusGroupHeading = useRef(false)
  const restoreAfterRender = useRef(null)
  const detailsId = useId()
  const ssotMode = host !== null && host !== undefined
  const allHosts = host === 'all'
  const structure = !ssotMode && group === null
  const allGroups = !ssotMode && group === 'all'
  const title = structure || allGroups ? '项目文档目录图' : ssotMode ? (allHosts ? '真源宿主归属图' : `真源宿主 · ${host}`) : group
  const probeDocsCount = useMemo(() => documents.filter((item) => (item.probeCount ?? 0) > 0).length, [documents])
  const description = `${search ? `“${search.keyword}” · ` : ''}${documents.length} 篇${probeDocsCount > 0 ? ` · ${probeDocsCount} 篇已登记源码探针` : ''}`
  const folder = directory.path
  const projection = useMemo(() => {
    if (structure) {
      const matchingKeys = search ? new Set(documents.map(({ key }) => key)) : null
      return buildDevDocsDirectoryGraph(tree, folder, matchingKeys)
    }

    if (ssotMode) {
      const root = { key: 'root', label: allHosts ? '控制台真源宿主' : host, shape: 'terminal' }
      if (allHosts) {
        const hostStats = new Map()
        for (const item of documents) {
          const hostLabel = item.ssotHost?.label || '未指定宿主'
          const current = hostStats.get(hostLabel) || { docs: 0, probes: 0 }
          current.docs += 1
          current.probes += item.probeCount ?? 0
          hostStats.set(hostLabel, current)
        }
        const children = [...hostStats.entries()]
          .sort(([left], [right]) => left.localeCompare(right, 'zh-Hans-CN'))
          .map(([label, stats]) => ({
            key: `host:${label}`,
            label: `${label}\n${stats.docs} 篇${stats.probes > 0 ? ` · ${stats.probes} 探针` : ''}`,
            hostLabel: label,
            type: 'host',
            accessibleLabel: `查看 ${label} 真源归属文档`,
            summary: `${stats.docs} 篇`,
            probeSummary: stats.probes > 0 ? `共登记 ${stats.probes} 项` : '未登记',
          }))
        return { nodes: [root, ...children], edges: children.map(({ key }) => ({ from: root.key, to: key })) }
      }
      const children = documents.map((item) => ({
        key: item.key,
        docPath: item.path,
        label: getDevDocsDisplayTitle(item.title),
        accessibleLabel: `打开文档 ${item.title}`,
        type: 'document',
        summary: item.group,
        contractRole: item.contractRole,
        roleLabel: item.roleLabel,
        ssotHostLabel: item.ssotHost?.label,
        probeCount: item.probeCount ?? 0,
        sync: item.sync,
      }))
      return { nodes: [root, ...children], edges: children.map(({ key }) => ({ from: root.key, to: key })) }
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
        docPath: item.path,
        label: getDevDocsDisplayTitle(item.title),
        accessibleLabel: `打开文档 ${item.title}`,
        type: 'document',
        summary: item.group,
        contractRole: item.contractRole,
        roleLabel: item.roleLabel,
        ssotHostLabel: item.ssotHost?.label,
        probeCount: item.probeCount ?? 0,
        sync: item.sync,
      }))
    return { nodes: [root, ...children], edges: children.map(({ key }) => ({ from: root.key, to: key })) }
  }, [allGroups, allHosts, documents, folder, group, host, search, ssotMode, structure, tree])

  const hasGraph = projection.edges.length > 0
  const missingNode = Boolean(restoreKey && !search?.pending && !projection.nodes.some(({ key }) => key === restoreKey))
  const {
    colorBgContainer,
    colorPrimary,
    colorPrimaryBg,
    colorPrimaryBorder,
    colorInfoBg,
    colorInfoBorder,
    colorWarningBg,
    colorWarningBorder,
  } = token
  const graph = useMemo(() => {
    const diagram = buildBusinessFlowMermaid({
      mainLabel: ssotMode ? '真源归属' : '目录归属',
      direction: 'LR',
      nodeSpacing: 18,
      nodes: projection.nodes.map((node) => ({ ...node, selectionStyle: 'fill' })),
      edges: projection.edges,
    }, { nodeLabelWidth: 32 })
    const [root, ...children] = projection.nodes
    const groupIds = children.filter(({ type }) => type !== 'document').map(({ key }) => diagram.ids.get(key))
    const contractIds = children
      .filter(({ type, contractRole, sync }) => type === 'document' && contractRole === 'boundary-contract' && sync?.state !== 'review' && sync?.state !== 'blocked')
      .map(({ key }) => diagram.ids.get(key))
    const generatedIds = children
      .filter(({ type, contractRole, sync }) => type === 'document' && contractRole === 'generated-reference' && sync?.state !== 'review' && sync?.state !== 'blocked')
      .map(({ key }) => diagram.ids.get(key))
    const issueIds = children
      .filter(({ type, sync }) => type === 'document' && (sync?.state === 'review' || sync?.state === 'blocked'))
      .map(({ key }) => diagram.ids.get(key))
    const styles = [
      `  style ${diagram.ids.get(root.key)} fill:${colorPrimaryBg},stroke:${colorPrimary},stroke-width:1.5px`,
      ...(groupIds.length ? [
        `  classDef docCategory fill:${colorBgContainer},stroke:${colorPrimaryBorder},stroke-width:1.5px`,
        `  class ${groupIds.join(',')} docCategory`,
      ] : []),
      ...(contractIds.length ? [
        `  classDef docContract fill:${colorPrimaryBg},stroke:${colorPrimaryBorder},stroke-width:1.2px`,
        `  class ${contractIds.join(',')} docContract`,
      ] : []),
      ...(generatedIds.length ? [
        `  classDef docGenerated fill:${colorInfoBg},stroke:${colorInfoBorder},stroke-width:1.2px`,
        `  class ${generatedIds.join(',')} docGenerated`,
      ] : []),
      ...(issueIds.length ? [
        `  classDef docIssue fill:${colorWarningBg},stroke:${colorWarningBorder},stroke-width:1.5px`,
        `  class ${issueIds.join(',')} docIssue`,
      ] : []),
    ]
    return { ...diagram, chart: [diagram.chart, ...styles].join('\n'), nodes: structure ? diagram.nodes : diagram.nodes.slice(1) }
  }, [colorBgContainer, colorInfoBg, colorInfoBorder, colorPrimary, colorPrimaryBg, colorPrimaryBorder, colorWarningBg, colorWarningBorder, projection, ssotMode, structure])
  const selectedNodeId = graph.ids.get(selectedKey) ?? (structure ? graph.ids.get(`dir:${folder}`) : undefined)
  const nodesByKey = useMemo(() => new Map(projection.nodes.map((node) => [node.key, node])), [projection.nodes])

  useLayoutEffect(() => {
    if (!focusGroupHeading.current) return
    focusGroupHeading.current = false
    if (!viewportRef.current?.focusFullscreenControl()) heading.current?.focus({ preventScroll: true })
  }, [group, host, viewportRef])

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
    } else if (node.type === 'host') {
      focusGroupHeading.current = true
      onHostSelect?.(nodesByKey.get(node.key).hostLabel)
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

  const hasDocumentRows = projection.nodes.some(({ type }) => type === 'document')

  return (
    <WorkbenchSection
      flat
      className="erp-dev-docs-map"
      title={<span ref={heading} tabIndex={-1}>{title}</span>}
      description={description}
      tools={(
        <div className="erp-dev-docs-map__tools">
          {viewControls}
          {hasGraph ? (
            <ReadingSwitch
              label="目录图呈现方式"
              options={DISPLAY_MODE_OPTIONS}
              value={displayMode}
              onChange={setDisplayMode}
            />
          ) : null}
        </div>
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
        displayMode === 'graph' ? (
          <div ref={surface} className="erp-dev-docs-map__surface" data-filtered={search ? true : undefined}>
            <DiagramViewer
              readingEntryKey={entryKey}
              notation="structure"
              graph={graph}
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
        ) : (
          <div className="erp-dev-docs-map__relations erp-dev-tool-table-wrap" id={detailsId}>
            <AppReadTable className="erp-dev-tool-table" aria-label="目录图节点与关系">
              <thead>
                <tr>
                  <th scope="col">上级</th>
                  <th scope="col">所属内容</th>
                  {structure || allGroups || allHosts ? <th scope="col">资料范围</th> : null}
                  {hasDocumentRows ? <th scope="col">契约归属</th> : null}
                  {hasDocumentRows || allHosts ? <th scope="col">源码探针登记</th> : null}
                  {hasDocumentRows ? <th scope="col">文档同步状态</th> : null}
                </tr>
              </thead>
              <tbody>
                {projection.edges.map(({ from, to }) => {
                  const parent = nodesByKey.get(from)
                  const node = nodesByKey.get(to)
                  return (
                    <tr key={to}>
                      <td>{parent.path ? `${parent.path}/` : parent.label}</td>
                      <th scope="row">{node.label.split('\n')[0]}</th>
                      {structure || allGroups || allHosts ? <td>{node.summary || '—'}</td> : null}
                      {hasDocumentRows ? (
                        <td>
                          {node.type === 'document'
                            ? summarizeDocumentContract({
                              roleLabel: node.roleLabel,
                              ssotHost: node.ssotHostLabel ? { label: node.ssotHostLabel } : null,
                              group: node.summary,
                            })
                            : '—'}
                        </td>
                      ) : null}
                      {hasDocumentRows || allHosts ? <td>{summarizeProbeRegistration(node)}</td> : null}
                      {hasDocumentRows ? <td>{summarizeSyncStatus(node)}</td> : null}
                    </tr>
                  )
                })}
              </tbody>
            </AppReadTable>
          </div>
        )
      ) : !search?.pending ? <Empty description={search?.emptyDescription || '暂无文档'} /> : null}
    </WorkbenchSection>
  )
}

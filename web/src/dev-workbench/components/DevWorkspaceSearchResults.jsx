import React, { useMemo } from 'react'
import { Button, Space, Typography } from 'antd'
import { Link } from 'react-router-dom'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { CHAIN_DESIGN_TYPES, buildBusinessChainDesignLibrary } from '../config/devBusinessChainDesign.mjs'
import { filterBusinessChainEntries } from '../config/devBusinessChainNodeCatalog.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { DEV_PRODUCT_CORE_ROUTE, DEV_VISUALIZATION_ROUTE, devFlowExplorerChainURL, devFlowExplorerLibraryURL } from '../config/devRoutes.mjs'
import { DEV_WORKSPACE_TOOLS } from '../config/devWorkspaceTools.mjs'
import { readDevWorkbenchRecent } from '../config/devWorkbenchRecent.mjs'
import { filterVisualizationEntries, readVisualizationEntries } from '../config/devVisualization.mjs'
import { filterProductChangeRecords, PRODUCT_CHANGE_API, PRODUCT_CHANGE_AREAS } from '../config/devProductCoreChangeRecords.mjs'
import { readChangeList } from '../config/devProductCoreChangeApi.mjs'
import { useWorkbenchRead } from '../hooks/useDevTestingProjectRead.mjs'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
const diagrams = readVisualizationEntries(source)
const RESULT_LIMIT = 12

function SearchGroup({ title, items, onOpen }) {
  if (!items.length) return null
  return (
    <WorkbenchSection flat title={title}>
      <ul className="erp-dev-workspace-search__results">
        {items.map(({ key, label, detail, to, state }) => (
          <li key={key}>
            <Link to={to} state={state} onClick={onOpen}>{label}</Link>
            {detail ? <span className="erp-dev-workspace-search__detail">{detail}</span> : null}
          </li>
        ))}
      </ul>
    </WorkbenchSection>
  )
}

export default function DevWorkspaceSearchResults({ query, close }) {
  const term = query.trim().toLocaleLowerCase()
  const changes = useWorkbenchRead(readChangeList, PRODUCT_CHANGE_API, '', Boolean(term))
  const words = term.split(/\s+/u)
  const matches = (...values) => words.every((word) => values.join(' ').toLocaleLowerCase().includes(word))
  const records = useMemo(() => filterProductChangeRecords(changes.data || []), [changes.data])
    .filter((row) => matches(row.title, row.feature, PRODUCT_CHANGE_AREAS[row.area], `#${row.id}`))
    .slice(0, RESULT_LIMIT).map((row) => ({
      key: row.id,
      label: row.title,
      detail: `${PRODUCT_CHANGE_AREAS[row.area]} · #${row.id}`,
      to: DEV_PRODUCT_CORE_ROUTE,
      state: { productChangeId: row.id },
    }))
  const lookup = (
    <Space wrap className="erp-dev-search-lookup">
      <Link to={DEV_VISUALIZATION_ROUTE} onClick={close}>图形目录</Link>
    </Space>
  )
  if (!term) {
    const recent = readDevWorkbenchRecent()
    return (
      <>
        {lookup}
        <SearchGroup
          title="最近查看"
          items={recent.map(({ tool, view, destination }) => ({
          key: destination, label: view.label, detail: tool.label, to: destination,
        }))}
          onOpen={close}
        />
      </>
    )
  }
  const figures = filterVisualizationEntries(diagrams, '', term).slice(0, RESULT_LIMIT).map((entry) => ({
    key: entry.label, label: entry.label, detail: entry.question, to: entry.links[0].to,
  }))
  const tools = DEV_WORKSPACE_TOOLS.flatMap((tool) => {
    const primary = matches(tool.label, tool.description) ? [{ key: tool.key, label: tool.label, detail: tool.description, to: tool.route + tool.search }] : []
    return [...primary, ...[...tool.views, ...tool.subviews].filter((view) => matches(view.label, view.entryLabel, ...(view.keywords || [])) && !primary.some(({ to }) => to === view.route + view.search))
      .map((view) => ({ key: view.route + view.search, label: view.entryLabel ? `${view.label} · ${view.entryLabel}` : view.label, detail: tool.label, to: view.route + view.search }))]
  }).slice(0, RESULT_LIMIT)
  const chains = library.chains.filter(({ label }) => matches(label)).map(({ value, label }) => ({
    key: value, label, to: devFlowExplorerChainURL(value),
  }))
  const nodes = filterBusinessChainEntries(library, { search: term, view: 'directory' })
    .flatMap(({ nodes }) => nodes)
    .slice(0, RESULT_LIMIT)
    .map((node) => ({
      key: node.id,
      label: node.label,
      detail: [node.chainLabel, CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · '),
      to: devFlowExplorerLibraryURL({ node: node.id }),
    }))
  const empty = ![records, tools, figures, chains, nodes].some((items) => items.length)
  return (
    <>
      {lookup}
      {changes.loading ? <p role="status">正在查找需求…</p> : null}
      {changes.error ? (
        <Space wrap><Typography.Text type="warning">需求暂时无法读取，其他目录仍可查找。</Typography.Text><Button onClick={changes.reload}>重读需求</Button></Space>
      ) : null}
      {empty && !changes.loading ? <Empty variant="inline" description={changes.error ? '没有匹配的工具或正式定义' : '没有匹配的事项、工具或正式定义'} /> : null}
      <SearchGroup title="需求事项" items={records} onOpen={close} />
      <SearchGroup title="工具与视图" items={tools} onOpen={close} />
      <SearchGroup title="图形与依据" items={figures} onOpen={close} />
      <SearchGroup title="业务链路" items={chains} onOpen={close} />
      <SearchGroup title="节点与单据定义" items={nodes} onOpen={close} />
    </>
  )
}

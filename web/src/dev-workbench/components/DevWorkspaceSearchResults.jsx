import React from 'react'
import { Link } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { CHAIN_DESIGN_TYPES, buildBusinessChainDesignLibrary } from '../config/devBusinessChainDesign.mjs'
import { filterBusinessChainEntries } from '../config/devBusinessChainNodeCatalog.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { DEV_PRODUCT_CORE_ROUTE, devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import { DEV_WORKSPACE_TOOLS } from '../config/devWorkspaceTools.mjs'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
const RESULT_LIMIT = 12

function SearchGroup({ title, items, onOpen }) {
  if (!items.length) return null
  return (
    <WorkbenchSection flat title={title}>
      <ul className="erp-dev-workspace-search__results">
        {items.map(({ key, label, detail, to }) => (
          <li key={key}>
            <Link to={to} onClick={onOpen}>{label}</Link>
            {detail ? <span className="erp-dev-workspace-search__detail">{detail}</span> : null}
          </li>
        ))}
      </ul>
    </WorkbenchSection>
  )
}

export default function DevWorkspaceSearchResults({ query, close }) {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return <p>搜索工具、链路、节点、单据定义或岗位。</p>
  const words = term.split(/\s+/u)
  const matches = (...values) => words.every((word) => values.join(' ').toLocaleLowerCase().includes(word))
  const tools = DEV_WORKSPACE_TOOLS.flatMap((tool) => {
    const primary = matches(tool.label, tool.description) ? [{ key: tool.key, label: tool.label, detail: tool.description, to: tool.route + tool.search }] : []
    return [...primary, ...tool.views.filter((view) => matches(view.label) && !primary.some(({ to }) => to === view.route + view.search))
      .map((view) => ({ key: view.route + view.search, label: view.label, detail: tool.label, to: view.route + view.search }))]
  }).slice(0, RESULT_LIMIT)
  const chains = library.chains.filter(({ label }) => matches(label)).map(({ value, label }) => ({
    key: value, label, to: devFlowExplorerChainURL(value),
  }))
  const nodes = filterBusinessChainEntries(library, { search: term, view: 'all' })
    .flatMap(({ nodes }) => nodes)
    .slice(0, RESULT_LIMIT)
    .map((node) => ({
      key: node.id,
      label: node.label,
      detail: [node.chainLabel, CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · '),
      to: `${DEV_PRODUCT_CORE_ROUTE}?${new URLSearchParams({ catalog: 'nodes', node: node.id })}`,
    }))
  if (!tools.length && !chains.length && !nodes.length) return <Empty variant="inline" description="没有匹配的工具或正式定义" />
  return (
    <>
      <SearchGroup title="工具与视图" items={tools} onOpen={close} />
      <SearchGroup title="业务链路" items={chains} onOpen={close} />
      <SearchGroup title="节点与单据定义" items={nodes} onOpen={close} />
    </>
  )
}

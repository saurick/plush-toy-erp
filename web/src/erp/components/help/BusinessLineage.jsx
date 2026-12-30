import React from 'react'
import { Button, Space } from 'antd'
import { ArrowRightOutlined, ExportOutlined } from '@ant-design/icons'
import { getBusinessUsabilityEntry } from '../../config/businessUsabilityCatalog.mjs'
import useDesktopDocumentAccess from '../../hooks/useDesktopDocumentAccess.js'
import BusinessLink from '../business-list/BusinessLink.jsx'

function lineageNodes(entry, keys, canOpen, onParent) {
  return (keys || []).map((key) => {
    const page = getBusinessUsabilityEntry(key)
    const local = key === entry.key && Boolean(entry.parentLabel)
    return {
      key,
      title: local ? entry.parentLabel : page.title,
      path: !local && canOpen(page.path) ? page.path : '',
      activate: local && canOpen(page.path) ? onParent : null,
    }
  })
}

function Node({ node, onNavigate, compact = false }) {
  if (node.path) {
    return (
      <BusinessLink className="erp-source-document-link" to={node.path} onClick={onNavigate}>
        {node.title}{compact && <ExportOutlined aria-hidden="true" />}
      </BusinessLink>
    )
  }
  if (node.activate) {
    return (
      <Button
        type="link"
        size="small"
        onClick={() => {
          onNavigate?.()
          node.activate()
        }}
      >
        {node.title}
      </Button>
    )
  }
  return <span>{node.title}</span>
}

export function BusinessLineageBar({ pageKey, viewKey, onParent }) {
  const canOpen = useDesktopDocumentAccess()
  const entry = getBusinessUsabilityEntry(pageKey, viewKey)
  if (!entry?.upstreamPageKeys?.length || !entry.sourceHint) return null
  const sources = lineageNodes(entry, entry.upstreamPageKeys, canOpen, onParent)
  return (
    <div className="erp-lineage-bar" role="group" aria-label="数据来源">
      <strong>数据来源</strong>
      {sources.map((node) => <Node key={node.key} node={node} compact />)}
      <ArrowRightOutlined aria-hidden="true" />
      <span>{entry.barHint || entry.sourceHint}</span>
    </div>
  )
}

export function BusinessLineageFlow({ entry, onNavigate, onParent }) {
  const canOpen = useDesktopDocumentAccess()
  const upstream = lineageNodes(entry, entry.upstreamPageKeys, canOpen, onParent)
  const downstream = lineageNodes(entry, entry.downstreamPageKeys, canOpen)
  if (!upstream.length && !downstream.length) return null
  const group = (label, nodes, fallback) => (
    <div className="erp-lineage__group">
      <strong>{label}</strong>
      {nodes.length ? nodes.map((node) => <Node key={node.key} node={node} onNavigate={onNavigate} />) : fallback}
    </div>
  )
  return (
    <section className="erp-lineage" aria-label="上下游来源">
      {group('上游来源', upstream, '本页维护')}
      <ArrowRightOutlined aria-hidden="true" />
      <div className="erp-lineage__group" aria-current="step">
        <strong>当前视图</strong><b>{entry.viewTitle || entry.title}</b>
      </div>
      <ArrowRightOutlined aria-hidden="true" />
      {group('下游去向', downstream, '本页核对')}
    </section>
  )
}

export function BusinessLineageEmptyState({ pageKey, viewKey, filtered, onClear, onParent, children }) {
  const canOpen = useDesktopDocumentAccess()
  const entry = getBusinessUsabilityEntry(pageKey, viewKey)
  if (filtered) { return (
    <div>
      <div>当前筛选条件下无匹配记录</div>
      {onClear && <Button type="link" size="small" onClick={onClear}>清空筛选</Button>}
    </div>
  ) }
  if (!entry?.sourceHint) return children || '暂无业务记录'
  const links = lineageNodes(entry, entry.upstreamPageKeys, canOpen, onParent)
    .filter((node) => node.path || node.activate).slice(0, 2)
  return (
    <div>
      {children || <div>暂无记录</div>}
      <div>数据来源：{entry.sourceHint}</div>
      {links.length > 0 && <Space wrap>{links.map((node) => <Node key={node.key} node={node} />)}</Space>}
    </div>
  )
}

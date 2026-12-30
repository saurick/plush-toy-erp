import React, { useEffect, useId, useRef, useState } from 'react'
import { Button, Space } from 'antd'
import { ApartmentOutlined, ArrowRightOutlined, CloseOutlined, ExportOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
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

function Node({ node, onNavigate, onKeyDown, compact = false }) {
  if (node.path) {
    return (
      <BusinessLink className="erp-source-document-link" to={node.path} onClick={onNavigate} onKeyDown={onKeyDown}>
        {node.title}{compact && <ExportOutlined aria-hidden="true" />}
      </BusinessLink>
    )
  }
  if (node.activate) {
    return (
      <Button
        type="link"
        size="small"
        onKeyDown={onKeyDown}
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

function BusinessLineageFlow({ entry, onParent, onNavigate, onKeyDown }) {
  const canOpen = useDesktopDocumentAccess()
  const upstream = lineageNodes(entry, entry.upstreamPageKeys, canOpen, onParent)
  const downstream = lineageNodes(entry, entry.downstreamPageKeys, canOpen)
  const links = (nodes) => nodes.map((node) => (
    <Node key={node.key} node={node} compact onNavigate={onNavigate} onKeyDown={onKeyDown} />
  ))
  const title = entry.viewTitle || entry.title
  if (upstream.length === 1 && !downstream.length) {
    return (
      <div className="erp-lineage-short">
        {links(upstream)}
        <ArrowRightOutlined aria-hidden="true" />
        <span>{entry.barHint || entry.sourceHint}</span>
      </div>
    )
  }
  return (
    <div className="erp-lineage">
      <div className="erp-lineage__group">
        <strong>来源</strong>
        <div className="erp-lineage__links">{links(upstream)}</div>
      </div>
      <ArrowRightOutlined aria-hidden="true" />
      <div className="erp-lineage__group" aria-current="step">
        <strong>{title}</strong>
        <span>{entry.barHint || entry.sourceHint}</span>
      </div>
      {downstream.length > 0 && (
        <div className="erp-lineage__group">
          <strong>相关业务</strong>
          <div className="erp-lineage__links">{links(downstream)}</div>
        </div>
      )}
    </div>
  )
}

// 搜索和选中记录区可能分别挂在工作区的两个插槽中，开关只属于当前列表。
export function useBusinessLineage(lineage) {
  const { pageKey, viewKey, onParent } = lineage || {}
  const entry = pageKey && getBusinessUsabilityEntry(pageKey, viewKey)
  const id = useId()
  const trigger = useRef(null)
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [pageKey, viewKey])
  if (!entry?.upstreamPageKeys?.length || !entry.sourceHint) return {}
  const close = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  const onKeyDown = (event) => {
    if (open && event.key === 'Escape') {
      event.stopPropagation()
      close()
    }
  }
  return {
    button: (
      <ToolbarButton
        ref={trigger}
        icon={<ApartmentOutlined aria-hidden="true" />}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onKeyDown={onKeyDown}
        onClick={() => setOpen((value) => !value)}
      >
        数据来源
      </ToolbarButton>
    ),
    panel: open && (
      <section id={id} className="erp-lineage-panel" aria-label="数据来源">
        <BusinessLineageFlow entry={entry} onParent={onParent} onKeyDown={onKeyDown} onNavigate={() => setOpen(false)} />
        <ToolbarButton type="text" size="small" aria-label="关闭数据来源" icon={<CloseOutlined />} onKeyDown={onKeyDown} onClick={close} />
      </section>
    ),
  }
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

import React, { useEffect, useMemo, useState } from 'react'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import { DevPageRefresh } from '../DevPageHeader.jsx'
import { DEV_CHAIN_AUDIT_API } from '../../config/devBusinessChainAudit.mjs'
import { requestWorkbenchJson } from '../../config/devWorkbenchRequest.mjs'
import { composition } from '../../config/devModelIndex.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import { resolveNodeErpBinding } from '../../config/devModelErpBindings.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { evidenceLabels, lensSignal } from '../../config/devNodeTaskPackage.mjs'
import './businessMapLenses.css'

const lenses = [
  { value: 'station', label: '标准工位', brief: '工位' },
  { value: 'config', label: '配置影响', brief: '配置' },
  { value: 'diff', label: '版本 Diff', brief: '版本' },
  { value: 'freshness', label: '测试新鲜度', brief: '新鲜度' },
]
// 收窄画布时只缩短可见文字，读屏名称和键盘入口保持不变。
function compactOption({ value, label, brief }) {
  return {
    value,
    title: label,
    label: (
      <>
        <span className="erp-sr-only">{label}</span>
        <span aria-hidden="true" className="erp-map-brief">{brief}</span>
        <span aria-hidden="true" className="erp-map-full">{label}</span>
      </>
    ),
  }
}
const lensOptions = lenses.map(compactOption)
const captions = { ...evidenceLabels, station: '', config: '配置变化', partial: '部分未映射', definition: '定义变化', implementation: '实现变化', same: '无差异' }
const alerts = new Set(['config', 'partial', 'definition', 'implementation', 'missing', 'stale', 'failed', 'blocked'])

// The route owns selection. Lenses, zoom and search never rewrite its query or its reading history.
export function useBusinessMap(groups, enabled, { labels, matchingNodes }) {
  const [lens, setLens] = useState('station')
  const [query, setQuery] = useState('')
  const [revision, refresh] = useState(0)
  const [loaded, setLoaded] = useState(null)
  useEffect(() => {
    if (!enabled) {
      setLoaded(null)
      return undefined
    }
    const controller = new AbortController()
    const { signal } = controller
    requestWorkbenchJson(globalThis.fetch, `${DEV_CHAIN_AUDIT_API}/node-evidence`, {
      method: 'GET',
      signal,
      headers: revision ? { 'X-Refresh-Evidence': '1' } : undefined,
    })
      .then((data) => {
        if (!Array.isArray(data.chains) || typeof data.sourceDiffAvailable !== 'boolean' ||
          data.chains.some((chain) => !Array.isArray(chain?.steps) || chain.steps.some((step) => !step?.key)) ||
          (data.nodes && (!Array.isArray(data.nodes) || data.nodes.some((row) =>
            !composition.has(row.id) || !row.levels || !Array.isArray(row.directImplementationRefs) ||
            !Array.isArray(row.changes) || !Array.isArray(row.config?.differences))))) {
          throw new Error('节点证据不完整')
        }
        if (!signal.aborted) setLoaded({ revision, data })
      })
      .catch(() => {
        if (!signal.aborted) setLoaded({ revision, data: { message: '证据读取失败，请刷新核对' } })
      })
    return () => controller.abort()
  }, [enabled, revision])
  const evidence = enabled && loaded?.revision === revision ? loaded.data : null
  const models = useMemo(() => {
    const rows = new Map(evidence?.nodes?.map((item) => [item.id, item]))
    const steps = new Map(evidence?.chains?.flatMap((chain) => chain.steps.map((step) => [`${chain.key}/${step.key}`, step])))
    const result = new Map()
    for (const [key, ids] of groups) {
      result.set(key, [...new Set(ids)].flatMap((id) => {
        const entry = composition.get(id)
        if (!entry) return []
        const { node } = entry
        const binding = resolveNodeErpBinding(entry, catalog, modelLibrary)
        const recorded = id.startsWith('step:') && steps.get(`${node.chainKey}/${id.slice(5)}`)
        const original = recorded?.status
        const status = ['failed', 'blocked'].includes(original) ? original : evidence?.batch === null ? 'not_read' : 'unverified'
        const row = rows.get(id)
        return [{
          node,
          binding,
          tuple: (entry.actionSource || entry).contract.fiveTuple,
          row: row ? { ...row, compared: evidence.sourceDiffAvailable && row.directImplementationRefs.length > 0 } : {
            levels: { L4: status },
            executionStatus: original,
            changes: [],
            config: { differences: [] },
          },
        }]
      }))
    }
    return result
  }, [groups, evidence])
  const term = query.trim().toLowerCase()
  const cards = new Map()
  for (const [key, items] of models) {
    const signal = lensSignal(lens, items.map(({ row }) => row))
    const match = matchingNodes
      ? matchingNodes.has(key) || groups.get(key).some((id) => matchingNodes.has(id))
      : !term || String(labels?.get(key) || '').toLowerCase().includes(term) || items.some(({ node, binding }) => [
        node.label, ...binding.rbac.map((p) => p.code), ...binding.storage.schemas.map((s) => s.table),
      ].some((value) => value.toLowerCase().includes(term)))
    cards.set(key, { signal, match, items })
  }
  const values = [...cards.values()]
  const count = values.filter(({ signal }) => alerts.has(signal)).length
  const lensControls = (
    <>
      <SlidingSegmented aria-label="同图染色透镜" options={lensOptions} value={lens} onChange={setLens} />
      <DevPageRefresh label="重读节点证据" loading={!evidence && (lens !== 'station' || revision > 0)} onClick={() => refresh((previous) => previous + 1)} />
    </>
  )
  const search = <SearchInput className="erp-map-search" value={query} onFilter={setQuery} allowClear placeholder="工位 / 权限 / 表名" aria-label="查找工位、权限或表名" />
  const summary = (
    <span className="erp-map-summary" role="status">
      {lenses.find((item) => item.value === lens).label} · {values.length} 个工位
      {(term || matchingNodes) && ` · 匹配 ${values.filter((item) => item.match).length}`}
      {lens !== 'station' && (
        !evidence ? (loaded ? ' · 更新中' : ' · 读取中') : (
          <>
            {evidence.nodes && ` · 关注 ${count}`}
            {lens === 'config' && evidence.customerKey && ` · ${evidence.customerKey} 配置预览`}
            {evidence.message && ` · ${evidence.message}`}
            {evidence.baselineDirtyWarning ? ' · 受测基线含未提交改动' : evidence.commit && ` · ${evidence.commit.slice(0, 12)}`}
          </>
        )
      )}
    </span>
  )
  return { cards, lensControls, search, summary, evidence }
}

export function MapSignal({ card }) {
  if (!card || card.signal === 'station') return null
  return (
    <small className="erp-map-signal" data-signal={card.signal}>
      {card.signal === 'passed' ? <span aria-label="通过">·</span> : captions[card.signal]}
    </small>
  )
}

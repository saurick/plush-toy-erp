import { useLayoutEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { Tag } from 'antd'
import { AppAdjacentPagination } from '@/common/components/pagination/AppPagination.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { standardActionKey } from '../config/devBusinessComposition.mjs'
import { directoryKinds, directorySelection, firstReceiptAction } from '../config/devModelWorkspace.mjs'
import { BusinessMapToolbar } from '../components/flow-state/BusinessMapViewSwitch.jsx'
import { Split } from './modeling/ModelParts.jsx'
import { archiveDetail } from '../config/devNodeArchive.mjs'
import NodeReader from './modeling/NodeReader.jsx'
import { ownerText } from '../components/flow-state/BusinessNodeFlow.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import {
  WorkbenchEmpty,
  WorkbenchSection,
  WorkbenchSurface,
} from '../components/WorkbenchPattern.jsx'
import { CHAIN_DESIGN_TYPES, CHAIN_DESIGN_DOMAINS } from '../config/devBusinessChainDesign.mjs'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import './modeling/nodeArchive.css'
import {
  DEFAULT_BUSINESS_PAGE_SIZE,
  formatPaginationTotal,
  BUSINESS_PAGE_SIZE_OPTIONS,
} from '@/common/utils/pagination.mjs'

const sourceLabel = (node) => [node.chainLabel, node.variantLabel].filter(Boolean).join(' · ')
const locateLabel = (node) =>
  [node.label, sourceLabel(node), CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · ')

export default function DevFlowNodeDirectory({
  composition,
  catalog,
  library,
  params,
  onChange,
}) {
  const { key: locationKey } = useLocation()
  const selectedId = params.get('node') || ''
  const pane = params.get('pane') || 'impact'
  const setPane = (value) => onChange({ pane: value === 'impact' ? '' : value })
  const area = useRef(null)
  const domain = params.get('domain') || ''
  const requestedScope = params.get('chain')
  const scope = requestedScope && requestedScope !== 'all' ? requestedScope : ''
  const search = params.get('q') || ''
  const type = params.get('type') || ''
  const role = params.get('role') || ''
  const kind = params.get('kind') || ''
  const pageSize = Number(params.get('pageSize') ?? DEFAULT_BUSINESS_PAGE_SIZE)
  const requestedPage = params.get('page') || ''
  const page = /^[1-9]\d{0,5}$/u.test(requestedPage) ? Number(requestedPage) : 1
  const registered = library.nodes.length
  const definitions = library.entries.reduce((total, entry) => total + entry.nodes.length, 0)
  const scopeOptions = library.chains.filter(({ value }) => value !== 'all')
  const { rows, counts, variants, types } = useMemo(
    () => directorySelection(library, { chain: scope, search, type, role, kind, domain, selectedId }),
    [library, scope, search, type, role, kind, domain, selectedId]
  )
  const preferred =
    selectedId ||
    (!scope && !search && !type && !role && !kind && !domain && !params.has('page') ? firstReceiptAction : '')
  const index = rows.findIndex((n) => n.id === preferred)
  const visiblePage = Math.min(
    index >= 0 ? Math.floor(index / pageSize) + 1 : page,
    Math.max(1, Math.ceil(rows.length / pageSize))
  )
  const start = (visiblePage - 1) * pageSize
  const position = index >= start && index < start + pageSize ? index : start
  const active = rows[position]
  // 路由切换到下一项前仍可能收到第二次翻页。累加未渲染的点选，地址生效后按实际位置同步。
  const requestedPosition = useRef(position)
  useLayoutEffect(() => {
    requestedPosition.current = position
  }, [position, rows, pageSize, selectedId])
  const outside = Boolean(selectedId && (index < 0 || position !== index))
  useLayoutEffect(() => {
    const root = area.current
    const item = root?.querySelector('tr[aria-selected="true"]')
    if (!item) return
    const frame = window.requestAnimationFrame(() => {
      const rect = root.getBoundingClientRect()
      const selected = item.getBoundingClientRect()
      const header = root.querySelector('thead')?.offsetHeight || 0
      if (selected.top < rect.top + header || selected.bottom > rect.bottom) {
        root.scrollTop +=
          selected.bottom > rect.bottom ? selected.bottom - rect.bottom : selected.top - rect.top - header
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [active, selectedId])
  useLayoutEffect(() => {
    const detail = area.current?.closest('.erp-model-split')?.querySelector('.erp-model-detail')
    if (!detail) return
    detail.scrollTo(0, 0)
  }, [active, pane, locationKey])
  const select = (i) => {
    const node = rows[i]
    if (!node) return
    requestedPosition.current = i
    onChange({ node: node.id, page: Math.floor(i / pageSize) + 1 })
  }
  const turnPage = (offset) => select((Math.floor(requestedPosition.current / pageSize) + offset) * pageSize)
  const filter = (patch) => onChange({ ...patch, page: 1, node: '' })
  const reset = () =>
    filter({ chain: '', q: '', type: '', role: '', kind: '', ...(domain ? { domain: '' } : {}) })
  const entry = active && !outside ? composition.get(active.id) : null
  const detail = useMemo(
    () => entry && archiveDetail(catalog, library, composition, entry),
    [catalog, library, composition, entry]
  )
  const filters = (
    <BusinessMapToolbar
      className="erp-archive-filters"
      role="group"
      aria-label="建模目录筛选"
      actions={(scope || role || type || domain || kind || search) && (
        <ToolbarButton onClick={reset}>清除筛选</ToolbarButton>
      )}
    >
      <div className="erp-archive-kinds">
        <FixedFilterPicker
          label="建模分类"
          value={kind || 'all'}
          options={Object.entries(directoryKinds).map(([value, label]) => ({
            value,
            label: `${label} (${counts[value]})`,
          }))}
          onChange={(value) => filter({ kind: value === 'all' ? '' : value, type: '', pane: '' })}
        />
      </div>
      <div className="erp-archive-search">
        <SearchInput
          value={search}
          allowClear
          aria-label="搜索建模目录"
          placeholder="名称、岗位或 ID"
          onFilter={(q) => filter({ q })}
        />
      </div>
      <FixedFilterPicker
        label="领域"
        value={domain}
        emptyLabel="全部领域"
        options={Object.entries(CHAIN_DESIGN_DOMAINS).map(([value, label]) => ({ value, label }))}
        onChange={(domain) => filter({ domain })}
      />
      <FixedFilterPicker
        label="类型"
        value={type}
        emptyLabel="全部类型"
        placeholder={CHAIN_DESIGN_TYPES[type]}
        options={Object.entries(CHAIN_DESIGN_TYPES)
          .filter(([value]) => types.has(value))
          .map(([value, label]) => ({ value, label }))}
        onChange={(type) => filter({ type })}
      />
      <FixedFilterPicker
        label="岗位"
        value={role}
        emptyLabel="全部岗位"
        options={library.roles}
        onChange={(role) => filter({ role })}
      />
      <FixedFilterPicker
        label="业务范围"
        value={scope}
        emptyLabel="全部业务范围"
        options={scopeOptions}
        onChange={(chain) => filter({ chain })}
      />
    </BusinessMapToolbar>
  )
  const names = useMemo(() => Object.groupBy(library.nodes, (node) => node.label), [library])
  const pageRows = rows.slice(start, start + pageSize)
  return (
    <WorkbenchSection flat aria-label="建模目录" className="erp-dev-flow-node-catalog">
      <WorkbenchSurface kind="operations">{filters}</WorkbenchSurface>
      {!rows.length ? (
        <WorkbenchSurface>
          <WorkbenchEmpty title="没有匹配的登记项" />
        </WorkbenchSurface>
      ) : (
        <Split
          archive
          left={
            <>
              <div className="erp-archive-heading erp-model-row erp-model-apart">
                <div>
                  <h2>
                    {directoryKinds[kind] || '建模清单'}（{rows.length}）
                  </h2>
                  <div>全库登记 {registered} · 排除 {registered - definitions} 个引用后 {definitions} · 标准概念 {library.entries.length}（合并变体）</div>
                  <span>{kind === 'standard' ? '同一动作归并展示，按适用流程查阅交接' : '按登记位置列出，引用次数按业务场景统计'}</span>
                </div>
              </div>
              <div ref={area} className="erp-archive-scroll">
                <AppReadTable
                  className="erp-archive-catalog"
                  aria-label="建模清单"
                >
                  <colgroup>
                    <col />
                    <col />
                    <col />
                    <col />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      {['名称', '领域', '类型', '关联岗位', '引用'].map((label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((node, i) => {
                      const roles = ownerText(node)
                      const alternatives = variants.get(standardActionKey(node, library.byId))
                      return (
                        <tr
                          key={node.id}
                          data-archive-id={node.id}
                          aria-selected={!outside && active === node}
                          {...recordRowAction(() => select(start + i), {
                            popup: false,
                            title: locateLabel(node),
                          })}
                        >
                          <th scope="row" title={locateLabel(node)}>
                            <span>{node.label}{node.representedBy && ' · 引用'}</span>
                            {alternatives?.length > 1 ? <small>{alternatives.length} 个适用位置</small>
                              : names[node.label].length > 1 && <small>{sourceLabel(node)}</small>}
                          </th>
                          <td>{CHAIN_DESIGN_DOMAINS[node.domain]}</td>
                          <td>
                            <Tag
                              color={
                                node.type === 'business_action'
                                  ? 'blue'
                                  : node.type === 'system'
                                    ? 'green'
                                    : undefined
                              }
                            >
                              {CHAIN_DESIGN_TYPES[node.type]}
                            </Tag>
                          </td>
                          <td title={roles}>{roles}</td>
                          <td>{composition.get(node.id).uses.length}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </AppReadTable>
              </div>
              <div className="erp-model-row erp-model-apart erp-model-pager" aria-label="建模目录分页">
                <AppAdjacentPagination
                  label="建模目录翻页"
                  statusText={formatPaginationTotal(rows.length, [start + 1, start + pageRows.length])}
                  previous={{ disabled: !start, onClick: () => turnPage(-1) }}
                  next={{ disabled: start + pageSize >= rows.length, onClick: () => turnPage(1) }}
                />
                <FixedFilterPicker
                  label="每页"
                  value={pageSize}
                  options={BUSINESS_PAGE_SIZE_OPTIONS.map((size) => ({
                    value: Number(size),
                    label: `${size} 条`,
                  }))}
                  onChange={(size) =>
                    onChange({
                      pageSize: size === DEFAULT_BUSINESS_PAGE_SIZE ? '' : size,
                      page: Math.floor(position / size) + 1,
                      node: active.id,
                    })
                  }
                />
              </div>
            </>
          }
        >
          {outside ? (
            <div className="erp-model-stack">
              <WorkbenchEmpty
                title={library.byId.has(selectedId) ? '选中项不在当前范围' : '未读到这个登记项'}
              />
            </div>
          ) : (
            <NodeReader
              key={active.id}
              entry={entry}
              detail={detail}
              variants={variants.get(standardActionKey(active, library.byId))}
              onVariant={(node) => onChange({ node, page: visiblePage })}
              library={library}
              catalog={catalog}
              position={position}
              total={rows.length}
              move={(offset) => select(requestedPosition.current + offset)}
              pane={pane}
              onPane={setPane}
            />
          )}
        </Split>
      )}
    </WorkbenchSection>
  )
}

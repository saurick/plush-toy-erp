import { useMemo, useRef } from 'react'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import AppPagination from '@/common/components/pagination/AppPagination.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { NodeCard, ownerText } from '../components/flow-state/BusinessNodeFlow.jsx'
import WorkbenchRecordList from '../components/WorkbenchRecordList.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import { WorkbenchEmpty, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import BusinessChainDesignDetails from '../components/flow-state/BusinessChainDesignDetails.jsx'
import { isBusinessChainStep } from '../config/devBusinessChainDesignView.mjs'
import { CHAIN_DESIGN_TYPES } from '../config/devBusinessChainDesign.mjs'
import { filterBusinessChainEntries } from '../config/devBusinessChainNodeCatalog.mjs'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '@/common/utils/pagination.mjs'

const nodeButtonId = (id) => `dev-flow-directory-node-${id}`
const sourceLabel = (node) => [node.chainLabel, node.variantLabel].filter(Boolean).join(' · ')
const locateLabel = (node) => [node.label, sourceLabel(node), CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · ')

export default function DevFlowNodeDirectory({ composition, catalog, library, params, onChange }) {
  const input = useRef(null)
  const opener = useRef(null)
  const selectedId = params.get('node') || ''
  const selected = library.byId.get(selectedId)
  const openerId = useRef(selectedId && nodeButtonId(selectedId))
  const requestedScope = params.get('chain')
  const scope = requestedScope && requestedScope !== 'all' ? requestedScope : ''
  const search = params.get('q') || ''
  const type = params.get('type') || ''
  const role = params.get('role') || ''
  const table = params.get('list') === 'table'
  const pageSize = Number(params.get('pageSize') ?? DEFAULT_BUSINESS_PAGE_SIZE)
  const requestedPage = params.get('page') || ''
  const page = /^[1-9]\d{0,5}$/u.test(requestedPage) ? Number(requestedPage) : 1
  const scopeOptions = library.chains.filter(({ value }) => value !== 'all')
  const rows = useMemo(() => {
    const hits = filterBusinessChainEntries(library, { view: 'all', chain: scope, search, type, role }).flatMap(({ nodes }) => nodes)
    // Open on reusable operations across chains. Keep exact matches and scoped lookups in catalog order.
    if (!scope && !search && !type && !role) {
      const weight = (item) => isBusinessChainStep(item) ? 1 + composition.get(item.id).uses.length : 0
      hits.sort((a, b) => weight(b) - weight(a))
    }
    return hits
  }, [library, scope, search, type, role, composition])
  const selectedIndex = rows.findIndex(({ id }) => id === selectedId)
  const visiblePage = Math.min(
    !params.has('page') && selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) + 1 : page,
    Math.max(1, Math.ceil(rows.length / pageSize)),
  )
  const filter = (patch) => onChange({ ...patch, page: 1, node: '' })
  const openNode = (id, trigger) => {
    opener.current = trigger
    openerId.current = nodeButtonId(id)
    onChange({ node: id, page: visiblePage })
  }
  const pagination = {
    'aria-label': '标准节点库分页',
    ...createBusinessTablePagination({
      pagination: { current: visiblePage, pageSize },
      total: rows.length,
      onChange: (nextPage, nextSize) => onChange({
        page: nextPage,
        pageSize: nextSize === DEFAULT_BUSINESS_PAGE_SIZE ? '' : nextSize,
      }),
    }),
    showSizeChanger: { 'aria-label': '每页节点数', showSearch: false },
  }
  const columns = [
    {
      title: '节点',
      dataIndex: 'label',
    },
    { title: '业务链', key: 'chain', width: '29%', render: (_, node) => sourceLabel(node) || '—' },
    { title: '类型', dataIndex: 'type', width: 106, render: (value) => CHAIN_DESIGN_TYPES[value] || '待核对' },
    { title: '岗位', dataIndex: 'roleLabels', width: '20%', render: (_, node) => ownerText(node) },
  ]

  const filters = (
    <WorkbenchToolbar
      role="group"
      aria-label="标准节点库筛选"
      view={(
        <>
          <span role="heading" aria-level={2}><strong>标准节点库</strong></span>
          <SlidingSegmented
            aria-label="节点库展示方式"
            value={table ? 'table' : 'cards'}
            options={[{ value: 'cards', label: '节点卡片' }, { value: 'table', label: '对照清单' }]}
            onChange={(value) => onChange({ list: value === 'table' ? 'table' : '' })}
          />
        </>
      )}
    >
      <FixedFilterPicker label="业务范围" value={scope} emptyLabel="全部业务范围" options={scopeOptions} onChange={(chain) => filter({ chain })} />
      <FixedFilterPicker label="节点类型" value={type} emptyLabel="全部类型" options={Object.entries(CHAIN_DESIGN_TYPES).map(([value, label]) => ({ value, label }))} onChange={(value) => filter({ type: value })} />
      <FixedFilterPicker label="办理岗位" value={role} emptyLabel="全部岗位" options={library.roles} onChange={(value) => filter({ role: value })} />
      <SearchInput
        ref={input}
        aria-label="搜索标准节点"
        placeholder="搜索名称、俗称或编号"
        value={search}
        allowClear
        submitOnClear
        onSearch={(q) => filter({ q: q.trim() })}
      />
      <span role="status">{rows.length} 项节点</span>
      {(scope || search || type || role) ? <ToolbarButton onClick={() => filter({ chain: '', q: '', type: '', role: '' })}>清除筛选</ToolbarButton> : null}
    </WorkbenchToolbar>
  )
  return (
    <WorkbenchSection flat aria-label="标准节点库" className="erp-dev-flow-node-catalog">
      {(!table || !rows.length) ? (
        <>
          <WorkbenchSurface kind="operations">{filters}</WorkbenchSurface>
          <WorkbenchSurface className="erp-workbench-stack">
            {!rows.length ? <WorkbenchEmpty title="没有匹配的标准节点" /> : (
              <>
                <div className="erp-node-shelf">
                  {rows.slice((visiblePage - 1) * pageSize, visiblePage * pageSize).map((node) => (
                    <NodeCard
                      key={node.id}
                      entry={composition.get(node.id)}
                      buttonId={nodeButtonId(node.id)}
                      label={`查看 ${locateLabel(node)}`}
                      open={(event) => openNode(node.id, event.currentTarget)}
                    />
                  ))}
                </div>
                <AppPagination {...pagination} />
              </>
          )}
          </WorkbenchSurface>
        </>
      ) : (
        <WorkbenchRecordList
          filters={filters}
          onOpen={(node, trigger) => openNode(node.id, trigger)}
          selectedKey={selectedId}
          actionLabel="查看节点"
          className="erp-dev-flow-node-catalog__table"
          rowKey="id"
          columns={columns}
          dataSource={rows}
          onRow={(node) => ({ id: nodeButtonId(node.id), 'data-node-directory-row': node.id })}
          scroll={{ x: 720 }}
          pagination={pagination}
        />
      )}
      <AppPanel
        title={selected?.label || '标准节点'}
        open={Boolean(selectedId)}
        width="min(660px, 100vw)"
        destroyOnHidden
        onClose={() => onChange({ node: '', page: visiblePage })}
        afterOpenChange={(open) => {
          if (!open) {
            const target = opener.current?.isConnected ? opener.current : document.getElementById(openerId.current)
            if (target) target.focus({ preventScroll: true })
            else input.current?.focus({ preventScroll: true })
            opener.current = null
          }
        }}
      >
        {selected ? (
          <BusinessChainDesignDetails key={selected.id} catalog={catalog} library={library} entry={composition.get(selected.id)} />
        ) : <WorkbenchEmpty title="未读到这个标准节点" />}
      </AppPanel>
    </WorkbenchSection>
  )
}

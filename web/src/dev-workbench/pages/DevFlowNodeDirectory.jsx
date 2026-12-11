import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import { DevReadingLink } from '../components/DevReadingNavigation.jsx'
import { WorkbenchEmpty, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import BusinessChainDesignDetails from '../components/flow-state/BusinessChainDesignDetails.jsx'
import { ChainHandoffDetails } from '../components/flow-state/BusinessChainReadingDetails.jsx'
import { CHAIN_DESIGN_TYPES, emptyBusinessChainDraft } from '../config/devBusinessChainDesign.mjs'
import { filterBusinessChainEntries } from '../config/devBusinessChainNodeCatalog.mjs'
import { devFlowExplorerFocusURL } from '../config/devRoutes.mjs'

const PAGE_SIZE = 12
const READ_ONLY_DRAFT = emptyBusinessChainDraft()
const nodeButtonId = (id) => `dev-flow-directory-node-${id}`
const sourceLabel = (node) => [node.chainLabel, node.variantLabel].filter(Boolean).join(' · ')
const locateLabel = (node) => [node.label, sourceLabel(node), CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · ')

function LocateNode({ node, fromDetail }) {
  const to = devFlowExplorerFocusURL(node.id)
  const label = `在图中定位 ${locateLabel(node)}`
  return (
    <DevReadingLink
      to={to}
      fromLabel="标准节点库"
      aria-label={fromDetail ? `${label}（节点详情）` : label}
      directoryDestination={(href) => href === to}
      buttonType={fromDetail ? 'default' : 'link'}
      size="small"
    >在图中定位
    </DevReadingLink>
  )
}

export default function DevFlowNodeDirectory({ catalog, library, params, onChange, onOpenChain, onOpenPurchaseReadback }) {
  const input = useRef(null)
  const opener = useRef(null)
  const [relation, setRelation] = useState(null)
  const selectedId = params.get('node') || ''
  const selected = library.byId.get(selectedId)
  const requestedScope = params.get('chain')
  const scope = requestedScope && requestedScope !== 'all' ? requestedScope : ''
  const search = params.get('q') || ''
  const requestedPage = params.get('page') || ''
  const page = /^[1-9]\d{0,5}$/u.test(requestedPage) ? Number(requestedPage) : 1
  const scopeOptions = [{ value: '', label: '全部业务范围' }, ...library.chains.filter(({ value }) => value !== 'all')]
  const rows = useMemo(() => filterBusinessChainEntries(library, { view: 'all', chain: scope, search }).flatMap(({ nodes }) => nodes), [library, scope, search])
  const selectedIndex = rows.findIndex(({ id }) => id === selectedId)
  const visiblePage = Math.min(
    !params.has('page') && selectedIndex >= 0 ? Math.floor(selectedIndex / PAGE_SIZE) + 1 : page,
    Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
  )
  const filter = (patch) => onChange({ ...patch, page: 1, node: '' })
  const openNode = (id, trigger, fromDrawer = false) => {
    if (!fromDrawer) opener.current = trigger
    setRelation(null)
    onChange({ node: id, page: visiblePage })
  }
  useEffect(() => {
    if (!selectedId) setRelation(null)
  }, [selectedId])
  const columns = [
    {
      title: '节点',
      dataIndex: 'label',
      render: (label, node) => (
        <Button
          id={nodeButtonId(node.id)}
          className="erp-dev-flow-node-catalog__link"
          type="link"
          size="small"
          aria-label={`查看 ${locateLabel(node)}`}
          onClick={(event) => openNode(node.id, event.currentTarget)}
        >{label}
        </Button>
      ),
    },
    { title: '业务链', key: 'chain', width: '29%', render: (_, node) => sourceLabel(node) || '—' },
    { title: '类型', dataIndex: 'type', width: 106, render: (value) => CHAIN_DESIGN_TYPES[value] || '待核对' },
    { title: '岗位', dataIndex: 'roleLabels', width: '20%', render: (labels) => labels?.join('、') || '—' },
    { title: '链路', key: 'location', width: 116, render: (_, node) => <LocateNode node={node} /> },
  ]

  return (
    <WorkbenchSection flat title="标准节点库" className="erp-dev-flow-node-catalog">
      <WorkbenchToolbar role="group" aria-label="标准节点库筛选">
        <AppSelect
          aria-label="筛选节点业务范围"
          value={scope}
          options={scopeOptions}
          onChange={(chain) => filter({ chain })}
        />
        <SearchInput
          ref={input}
          aria-label="搜索标准节点"
          placeholder="搜索节点、单据或链路"
          value={search}
          allowClear
          submitOnClear
          onSearch={(q) => filter({ q: q.trim() })}
        />
        <span role="status">{rows.length} 项节点</span>
        {!rows.length && (scope || search) ? <Button onClick={() => filter({ chain: '', q: '' })}>清除筛选</Button> : null}
      </WorkbenchToolbar>
      <AppTable
        className="erp-dev-flow-node-catalog__table"
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={rows}
        onRow={(node) => ({ 'data-node-directory-row': node.id })}
        scroll={{ x: 720 }}
        locale={{ emptyText: '没有匹配的标准节点' }}
        pagination={{
          current: visiblePage,
pageSize: PAGE_SIZE,
showSizeChanger: false,
hideOnSinglePage: true,
          onChange: (nextPage) => onChange({ page: nextPage }),
        }}
      />
      <AppDrawer
        title={selected?.label || '标准节点'}
        open={Boolean(selectedId)}
        width="min(660px, 100vw)"
        destroyOnHidden
        onClose={() => {
          if (!opener.current?.isConnected) opener.current = document.getElementById(nodeButtonId(selectedId))
          onChange({ node: '', page: visiblePage })
        }}
        afterOpenChange={(open) => {
          if (!open) {
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
            else input.current?.focus({ preventScroll: true })
            opener.current = null
          }
        }}
      >
        {selected ? (
          relation ? (
            <>
              <Button type="link" onClick={() => setRelation(null)}>返回节点详情</Button>
              <ChainHandoffDetails catalog={catalog} relation={relation} originChainKey={selected.chainKey} onNavigate={onOpenChain} />
            </>
          ) : (
            <>
              <LocateNode node={selected} fromDetail />
              <BusinessChainDesignDetails
                key={selected.id}
                catalog={catalog}
                library={library}
                node={selected}
                draft={READ_ONLY_DRAFT}
                onInspect={(id) => openNode(id, null, true)}
                onRelation={setRelation}
                onOpenPurchaseReadback={onOpenPurchaseReadback}
              />
            </>
          )
        ) : <WorkbenchEmpty title="未读到这个标准节点" />}
      </AppDrawer>
    </WorkbenchSection>
  )
}

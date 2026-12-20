import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { Button, Space } from 'antd'
import { useDevReadingHistory } from '../components/useDevReadingHistory.js'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import AppPagination from '@/common/components/pagination/AppPagination.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import BusinessPathCheck from '../components/flow-state/BusinessPathCheck.jsx'
import { FlowLink, NodeCard, ownerText } from '../components/flow-state/BusinessNodeFlow.jsx'
import WorkbenchRecordList from '../components/WorkbenchRecordList.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import { DevReadingLink } from '../components/DevReadingNavigation.jsx'
import { WorkbenchEmpty, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { NodeCheckLink } from '../components/flow-state/FlowCheckLink.jsx'
import BusinessChainDesignDetails from '../components/flow-state/BusinessChainDesignDetails.jsx'
import { ChainHandoffDetails } from '../components/flow-state/BusinessChainReadingDetails.jsx'
import { isBusinessChainStep } from '../config/devBusinessChainDesignView.mjs'
import { CHAIN_DESIGN_TYPES } from '../config/devBusinessChainDesign.mjs'
import { filterBusinessChainEntries } from '../config/devBusinessChainNodeCatalog.mjs'
import { isModelAction } from '../config/devBusinessModeling.mjs'
import { devFlowExplorerFocusURL, devFlowModelURL } from '../config/devRoutes.mjs'
import { NODE_DIRECTORY_PAGE_SIZES } from './devFlowExplorerNavigation.mjs'

const [DEFAULT_PAGE_SIZE] = NODE_DIRECTORY_PAGE_SIZES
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

export default function DevFlowNodeDirectory({ composition, catalog, library, params, onChange, onOpenChain, onOpenPurchaseReadback }) {
  const input = useRef(null)
  const opener = useRef(null)
  const openerId = useRef('')
  const peerFocus = useRef(null)
  const [relation, setRelation] = useState(null)
  const rememberNode = useDevReadingHistory(() => ({ relation }), (frame) => setRelation(frame.relation))
  const { state } = useLocation()
  const navigationType = useNavigationType()
  const selectedId = params.get('node') || ''
  const selected = library.byId.get(selectedId)
  const requestedScope = params.get('chain')
  const scope = requestedScope && requestedScope !== 'all' ? requestedScope : ''
  const search = params.get('q') || ''
  const type = params.get('type') || ''
  const role = params.get('role') || ''
  const table = params.get('list') === 'table'
  const pageSize = Number(params.get('pageSize') ?? DEFAULT_PAGE_SIZE)
  const requestedPage = params.get('page') || ''
  const page = /^[1-9]\d{0,5}$/u.test(requestedPage) ? Number(requestedPage) : 1
  const scopeOptions = [{ value: '', label: '全部业务范围' }, ...library.chains.filter(({ value }) => value !== 'all')]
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
  const openNode = (id, trigger, fromDrawer = false) => {
    if (!fromDrawer) {
      opener.current = trigger
      openerId.current = nodeButtonId(id)
    }
    peerFocus.current = fromDrawer ? { origin: selectedId, target: id } : null
    setRelation(null)
    onChange({ node: id, page: visiblePage })
  }
  useEffect(() => {
    if (!selectedId) setRelation(null)
    // Returning from a rule or scene remounts the directory before the next drill-down.
    else if (!openerId.current) openerId.current = nodeButtonId(selectedId)
  }, [selectedId])
  useEffect(() => {
    const peer = peerFocus.current
    if (!peer || navigationType !== 'POP' || peer.origin !== selectedId) return
    peerFocus.current = null
    document.querySelector(`button[data-related-node="${CSS.escape(peer.target)}"]`)?.focus()
  }, [navigationType, selectedId])
  const pagination = {
    'aria-label': '标准节点库分页',
    current: visiblePage,
    pageSize,
    pageSizeOptions: NODE_DIRECTORY_PAGE_SIZES,
    showSizeChanger: { 'aria-label': '每页节点数', showSearch: false },
    hideOnSinglePage: pageSize === DEFAULT_PAGE_SIZE,
    onChange: (nextPage, nextSize) => onChange({
      page: nextSize === pageSize ? nextPage : 1,
      pageSize: nextSize === DEFAULT_PAGE_SIZE ? '' : nextSize,
    }),
  }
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
    { title: '岗位', dataIndex: 'roleLabels', width: '20%', render: (_, node) => ownerText(node) },
    { title: '链路', key: 'location', width: 116, render: (_, node) => <LocateNode node={node} /> },
  ]

  return (
    <WorkbenchSection flat aria-label="标准节点库" className="erp-dev-flow-node-catalog">
      <WorkbenchToolbar surface role="group" aria-label="标准节点库筛选">
        <span role="heading" aria-level={2}><strong>标准节点库</strong></span>
        <SlidingSegmented
          aria-label="节点库展示方式"
          value={table ? 'table' : 'cards'}
          options={[{ value: 'cards', label: '节点卡片' }, { value: 'table', label: '对照清单' }]}
          onChange={(value) => onChange({ list: value === 'table' ? 'table' : '' })}
        />
        <AppSelect
          aria-label="筛选节点业务范围"
          value={scope}
          options={scopeOptions}
          onChange={(chain) => filter({ chain })}
        />
        <AppSelect aria-label="筛选节点类型" value={type} options={[{ value: '', label: '全部类型' }, ...Object.entries(CHAIN_DESIGN_TYPES).map(([value, label]) => ({ value, label }))]} onChange={(value) => filter({ type: value })} />
        <AppSelect aria-label="筛选办理岗位" value={role} options={[{ value: '', label: '全部岗位' }, ...library.roles]} onChange={(value) => filter({ role: value })} />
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
        {(scope || search || type || role) ? <Button onClick={() => filter({ chain: '', q: '', type: '', role: '' })}>清除筛选</Button> : null}
      </WorkbenchToolbar>
      {!rows.length ? <WorkbenchEmpty title="没有匹配的标准节点" /> : !table ? (
        <>
          <BusinessPathCheck
            key={JSON.stringify([scope, search, type, role])}
            composition={composition}
            rows={rows}
            library={library}
            open={openNode}
          />
          <div className="erp-node-shelf">
            {rows.slice((visiblePage - 1) * pageSize, visiblePage * pageSize).map((node) => (
              <NodeCard
                key={node.id}
                entry={composition.get(node.id)}
                buttonId={nodeButtonId(node.id)}
                label={`查看 ${locateLabel(node)}`}
                open={(event) => openNode(node.id, event.currentTarget)}
                locate={<LocateNode node={node} />}
              />
            ))}
          </div>
          <AppPagination {...pagination} total={rows.length} />
        </>
      ) : (
        <WorkbenchRecordList
          onOpen={(node, trigger) => openNode(node.id, trigger)}
          recordLabel={(node) => node.label}
          actionLabel="查看节点"
          scope={JSON.stringify([scope, search, type, role, visiblePage])}
          className="erp-dev-flow-node-catalog__table"
          rowKey="id"
          columns={columns}
          dataSource={rows}
          onRow={(node) => ({ 'data-node-directory-row': node.id })}
          scroll={{ x: 720 }}
          pagination={pagination}
        />
      )}
      <AppDrawer
        title={selected?.label || '标准节点'}
        extra={selected && !relation ? (
          <Space size="middle" wrap>
            {isModelAction(selected) && (
              <FlowLink to={devFlowModelURL(selected.chainKey, selected.id)}>带入组合</FlowLink>
            )}
            <NodeCheckLink node={selected} />
            <LocateNode node={selected} fromDetail />
          </Space>
        ) : null}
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
            openerId.current = ''
          }
        }}
      >
        {selected ? (
          relation ? (
            <ChainHandoffDetails catalog={catalog} library={library} relation={relation} originChainKey={selected.chainKey} onNavigate={onOpenChain} />
          ) : (
            <BusinessChainDesignDetails
              key={selected.id}
              catalog={catalog}
              library={library}
              entry={composition.get(selected.id)}
              initialTab={state?.flowRestoreFrame?.sourceContext?.rulesFor === selected.id ? 'rules' : state?.nodeTab}
              initialRule={state?.flowRestoreFrame?.sourceContext?.ruleStep}
              onTabChange={(tab) => onChange({}, tab)}
              onInspect={(id) => openNode(id, null, true)}
              onRelation={(next) => {
                rememberNode()
                setRelation(next)
              }}
              onOpenPurchaseReadback={onOpenPurchaseReadback}
            />
          )
        ) : <WorkbenchEmpty title="未读到这个标准节点" />}
      </AppDrawer>
    </WorkbenchSection>
  )
}

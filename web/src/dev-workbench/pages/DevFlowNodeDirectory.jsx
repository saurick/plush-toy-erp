import { useLayoutEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { Tag } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import { AppAdjacentPagination } from '@/common/components/pagination/AppPagination.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { modelCanvasRole, modelDirectoryCounts, standardActionKey } from '../config/devBusinessComposition.mjs'
import {
  directoryKinds,
  directorySelection,
  directoryTargetPatch,
  firstReceiptAction,
  groupMemberLabel,
} from '../config/devModelWorkspace.mjs'
import { BusinessMapToolbar } from '../components/flow-state/BusinessMapViewSwitch.jsx'
import { Split } from './modeling/ModelParts.jsx'
import { archiveDetail, archiveLabel, archiveSubtitle } from '../config/devNodeArchive.mjs'
import NodeReader from './modeling/NodeReader.jsx'
import { ownerText } from '../components/flow-state/BusinessNodeFlow.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import {
  WorkbenchEmpty,
  WorkbenchGroups,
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

const sourceLabel = (node) => archiveSubtitle(node.label, node.chainLabel, node.variantLabel)
const locateLabel = (node) =>
  archiveLabel(node.label, sourceLabel(node), CHAIN_DESIGN_TYPES[node.type])

const typeColors = { business_action: 'blue', system: 'green', group: 'purple' }
function presenceLabel(node, role, library) {
  if (role === 'references') return '引用'
  if (role === 'variants') return '流程变体'
  if (role === 'splitGroups') {
    const members = groupMemberLabel(node, library)
    return members ? `聚合分组（含 ${members} · 画布已拆解）` : '聚合分组'
  }
}

function DirectoryStatistics({ directory, concepts }) {
  const { registered, canvasNodes, splitGroups, references, variants } = directory
  return (
    <SupplementalHelp
      label="统计口径"
      placement="bottom"
      width={420}
      title={`全库登记 ${registered} 项（不随筛选变化）`}
      content={
        <div className="erp-model-stack">
          <AppReadTable aria-label="全库登记项的画布归属">
            <thead>
              <tr>
                <th scope="col">画布归属</th>
                <th scope="col">项数</th>
                <th scope="col">L1 节点拓扑「节点明细」</th>
              </tr>
            </thead>
            <tbody>
              <tr><th scope="row">上画布节点</th><td>{canvasNodes}</td><td>单独显示节点</td></tr>
              <tr><th scope="row">聚合分组</th><td>{splitGroups}</td><td>展开子节点，不重复画父框</td></tr>
              <tr><th scope="row">引用</th><td>{references}</td><td>复用标准定义的节点</td></tr>
              <tr><th scope="row">流程变体</th><td>{variants}</td><td>与代表节点合并显示</td></tr>
            </tbody>
          </AppReadTable>
          <div>
            按登记位置统计，排除 {references} 个引用后剩 {registered - references} 项。
            按概念去重，共 {concepts} 个标准概念。
          </div>
          <div>清单标题显示当前筛选结果数。「标准动作」合并同一动作，可按适用流程查阅交接。</div>
        </div>
      }
    />
  )
}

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
  const presence = params.get('presence') || ''
  const pageSize = Number(params.get('pageSize') ?? DEFAULT_BUSINESS_PAGE_SIZE)
  const requestedPage = params.get('page') || ''
  const page = /^[1-9]\d{0,5}$/u.test(requestedPage) ? Number(requestedPage) : 1
  const directory = useMemo(() => modelDirectoryCounts(library), [library])
  const { registered, canvasNodes, splitGroups, references, variants: folded, canvasNodeIds } = directory
  const scopeOptions = library.chains.filter(({ value }) => value !== 'all')
  const { rows, counts, variants, types } = useMemo(
    () => directorySelection(library, { chain: scope, search, type, role, kind, domain, presence, selectedId }, directory),
    [library, scope, search, type, role, kind, domain, presence, selectedId, directory]
  )
  const preferred =
    selectedId ||
    (!scope && !search && !type && !role && !kind && !domain && !presence && !params.has('page') ? firstReceiptAction : '')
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
    filter({ chain: '', q: '', type: '', role: '', kind: '', ...(domain && { domain: '' }), ...(presence && { presence: '' }) })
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
      actions={(scope || role || type || domain || kind || search || presence) && (
        <ToolbarButton onClick={reset}>清除筛选</ToolbarButton>
      )}
    >
      <WorkbenchGroups className="erp-archive-query">
        <div className="erp-archive-options" role="group" aria-label="目录范围">
          <div className="erp-archive-kinds">
            <FixedFilterPicker
              label="建模分类"
              value={kind || 'all'}
              options={Object.entries(directoryKinds).map(([value, label]) => ({
                value,
                label: `${label} (${counts[value]})`,
                selectedLabel: label,
              }))}
              onChange={(value) => filter({ kind: value === 'all' ? '' : value, type: '', pane: '' })}
            />
          </div>
          <div className="erp-archive-presence">
            <FixedFilterPicker
              label="画布归属"
              value={presence}
              options={[
                { value: '', label: `全部登记 (${registered})`, selectedLabel: '全部登记' },
                { value: 'canvas', label: `上画布节点 (${canvasNodes})`, selectedLabel: '上画布节点' },
                { value: 'groups', label: `父级聚合分组 (${splitGroups})`, selectedLabel: '聚合分组' },
                { value: 'related', label: `引用与变体 (${references + folded})`, selectedLabel: '引用与变体' },
              ]}
              onChange={(value) => filter({ presence: value, pane: '' })}
            />
            <DirectoryStatistics directory={directory} concepts={library.entries.length} />
          </div>
        </div>
        <div className="erp-archive-search">
          <SearchInput
            value={search}
            allowClear
            aria-label="搜索建模目录"
            placeholder="名称/岗位/ID"
            onFilter={(q) => filter({ q })}
          />
        </div>
        <div className="erp-archive-options" role="group" aria-label="节点条件">
          <FixedFilterPicker
            label="领域"
            value={domain}
            emptyLabel="全部"
            options={Object.entries(CHAIN_DESIGN_DOMAINS).map(([value, label]) => ({ value, label }))}
            onChange={(domain) => filter({ domain })}
          />
          <FixedFilterPicker
            label="类型"
            value={type}
            emptyLabel="全部"
            placeholder={CHAIN_DESIGN_TYPES[type]}
            options={Object.entries(CHAIN_DESIGN_TYPES)
              .filter(([value]) => types.has(value))
              .map(([value, label]) => ({ value, label }))}
            onChange={(type) => filter({ type })}
          />
          <FixedFilterPicker
            label="岗位"
            value={role}
            emptyLabel="全部"
            options={library.roles}
            onChange={(role) => filter({ role })}
          />
          <FixedFilterPicker
            label="业务范围"
            value={scope}
            emptyLabel="全部"
            options={scopeOptions}
            onChange={(chain) => filter({ chain })}
          />
        </div>
      </WorkbenchGroups>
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
              <div className="erp-archive-heading">
                <h2>{directoryKinds[kind] || '建模清单'}（{rows.length}）</h2>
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
                      {['名称', '领域', '类型', '关联岗位'].map((label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ))}
                      <th scope="col">
                        引用<SupplementalHelp
                          label="引用次数"
                          placement="right"
                          content="按节点在 L1 阶段路线和 L0 订单履约环节中出现的位置计次。同一步骤在不同阶段出现，分别计次。"
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((node, i) => {
                      const roles = ownerText(node)
                      const canvasRole = modelCanvasRole(node, canvasNodeIds)
                      const subtitle = presenceLabel(node, canvasRole, library)
                      const source = names[node.label].length > 1 && sourceLabel(node)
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
                            <span>{node.label}</span>
                            {subtitle && <small data-canvas-role={canvasRole}>· {subtitle}</small>}
                            {alternatives?.length > 1 ? <small>{alternatives.length} 个适用位置</small>
                              : source && <small>{source}</small>}
                          </th>
                          <td>{CHAIN_DESIGN_DOMAINS[node.domain]}</td>
                          <td>
                            <Tag color={node.representedBy ? undefined : typeColors[node.type]}>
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
              directory={directory}
              entry={entry}
              detail={detail}
              variants={variants.get(standardActionKey(active, library.byId))}
              onVariant={(node) => onChange({ node, page: visiblePage })}
              onSelectNode={(node) => onChange(directoryTargetPatch(library, params, node, pageSize, directory))}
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

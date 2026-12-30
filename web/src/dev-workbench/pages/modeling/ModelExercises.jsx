import React, { useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { InputNumber, Tag } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import Seg from '@/common/components/navigation/SlidingSegmented.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import FormulaRefBadge from '../../components/FormulaRefBadge.jsx'
import { WorkbenchDiagramCanvas } from '../../components/WorkbenchDiagramCanvas.jsx'
import { buildDecisionCatalog } from '../../config/devDecisionCatalog.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'
import { WorkbenchSurface as Surface } from '../../components/WorkbenchPattern.jsx'
import { BusinessMapToolbar as Toolbar } from '../../components/flow-state/BusinessMapViewSwitch.jsx'
import BusinessChainHandoffMap from '../../components/flow-state/BusinessChainHandoffMap.jsx'
import {
  businessChainHandoffs,
  businessHandoffLegend,
  businessChainHandoffPeer,
  CHAIN_READING_LAYERS,
} from '../../config/devBusinessChainReading.mjs'
import { workspaceURL } from '../../config/devModelWorkspace.mjs'
import { TextRow, opts } from './ModelParts.jsx'
import receiptGuide from '../../../../../docs/business/warehouse/仓库与品质业务.md?raw'
import receiptVectors from '../../../../../server/internal/data/testdata/receipt-gates.json' with { type: 'json' }
import { readReceiptCases, receiptComparison } from '../../config/devReceiptConsistency.mjs'
import '../../styles/dev-business-handoffs.css'

const rowAction = (fn, active) => ({ ...recordRowAction(fn, { popup: false }), 'aria-selected': active })
export function Chains({ chain, selected, catalog, library, composition: entries }) {
  const { state } = useLocation()
  const navigate = useNavigate()
  const [view, setView] = React.useState('map')
  const openMap = (key, edge) => {
    setView('map')
    navigate(workspaceURL('handoffs', key, edge), { state, replace: true, preventScrollReset: true })
  }
  const chainName = React.useCallback((key) => library.chainDefinitions.get(key)?.label, [library])
  const direction = (e) => `${chainName(e.fromChainKey)} → ${chainName(e.toChainKey)}`
  const name = (k) => CHAIN_READING_LAYERS.find((l) => l.kinds.includes(k))?.label

  const edges = useMemo(() => businessChainHandoffs(catalog, chain), [catalog, chain])
  const connections = useMemo(() => businessHandoffLegend(chain, edges, chainName), [chain, edges, chainName])
  const pick = (key) => openMap(chain, key)
  const active = edges.find((e) => e.key === selected)
  const rows = view === 'all' ? library.overview.relations : edges
  const inspect = (edge) => openMap(view === 'all' ? edge.fromChainKey : chain, edge.key)
  return (
    <>
      <Toolbar
        surface
        tools={<FormulaRefBadge modelTopic="atlas" label="公式依据" extraTopics={['levels']} context={{ chainCount: library.chainDefinitions.size }} />}
      >
        <Picker
          label="业务链"
          value={chain}
          options={library.chains.filter((c) => c.value !== 'all')}
          onChange={(key) => navigate(workspaceURL('handoffs', key, null), { state, replace: true, preventScrollReset: true })}
        />
        <Seg
          aria-label="交接范围"
          value={view}
          options={opts([
            ['map', '交接图'],
            ['chain', `直接关系清单 ${edges.length}`],
            ['all', `全部关系清单 ${library.overview.relations.length}`],
          ])}
          onChange={setView}
        />
      </Toolbar>
      <Surface className="erp-model-stack">
        {view === 'map' ? (
          <div className="erp-dev-handoffs erp-chain-design">
            <DiagramViewer
              key={chain}
              renderer={WorkbenchDiagramCanvas}
              notation="dependency"
              title="业务交接图"
              layout="fluid"
              directionBreakpoint={608}
              connectionLegend={connections}
            >
              <div className="erp-dev-handoffs__map">
                <BusinessChainHandoffMap
                  id="erp-model-map"
                  label={chainName}
                  chainKey={chain}
                  relations={edges}
                  directionText={direction}
                  onRelation={pick}
                  relationKey={active?.key}
                />
              </div>
            </DiagramViewer>
            {active && (
              <div className="erp-model-guard">
                <div className="erp-model-row erp-model-apart">
                  <strong>{direction(active)}</strong>
                  <Tag>{name(active.kind)}</Tag>
                </div>
                {active.label}
                <div className="erp-model-row">
                  {[active.fromNodeKey, active.toNodeKey].map((key, i) => {
                    const id = `node:${key}`
                    return key && entries.has(id) ? (
                      <TextRow key={id} title={i ? '接收' : '来源'}>{entries.get(id).node.label} · {entries.get(id).node.definition}</TextRow>
                    ) : null
                  })}
                  {businessChainHandoffs(catalog, businessChainHandoffPeer(active, chain)).filter((edge) => edge.key !== active.key).map((edge) =>
                    <TextRow key={edge.key} title={direction(edge)}>{edge.label}</TextRow>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="erp-dev-tool-table-wrap">
            <AppReadTable className="erp-dev-tool-table" aria-label="跨链交接清单">
              <thead>
                <tr>
                  <th>来源链路</th>
                  <th>交接条件</th>
                  <th>接收链路</th>
                  <th>关系</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.key} {...rowAction(() => inspect(e), active?.key === e.key)}>
                    <td>{chainName(e.fromChainKey)}</td>
                    <td>{e.label}</td>
                    <td>{chainName(e.toChainKey)}</td>
                    <td>{name(e.kind)}</td>
                  </tr>
                ))}
              </tbody>
            </AppReadTable>
          </div>
        )}
      </Surface>
    </>
  )
}
const decisions = buildDecisionCatalog(DEV_FLOW_STATE_CATALOG)
export function InboundExample() {
  const [r, set] = React.useState({})
  const update = (patch) => set((prev) => ({ ...prev, ...patch }))
  const { a = 4, b = 6, method = 'manual', order = 'post' } = r
  const comparison = useMemo(() => receiptComparison(readReceiptCases(receiptGuide), receiptVectors), [])
  const rejected = comparison.rows?.find((row) => row.key === 'reject')
  if (comparison.blocked || !rejected || comparison.error) {
    return <p role="alert">{comparison.error || '收货行依据有缺项或差异，请先核对登记规则和回归用例。'}</p>
  }
  const manual = method === 'manual'
  const decision = decisions.find((item) => item.key === (manual ? 'fact.purchase_receipt' : 'purchase.complete'))
  if (!decision?.check.valid) {
    return <p role="alert">收货决策依据缺失或校验未通过，暂时无法推演。</p>
  }
  const first = order === 'post'
  const blocked = first && !manual && rejected.command === '暂缓交接'
  const valid = [a, b].every((v) => Number.isInteger(v) && v > 0 && v <= 99999)
  const outcome = blocked
    ? '整单受阻，未写库存'
    : first
      ? '先入合格行，拒收行仍待处置'
      : '拒收处置完成后可入库'
  return (
    <section className="erp-model-example erp-model-stack" aria-label="同单推演">
      <div className="erp-model-row erp-model-apart">
        <h3>同单推演</h3>
        <span>一行合格、一行拒收时，可确认{rejected.available}，整单命令{rejected.command}。</span>
        <Tag color="gold">模拟 · 不写库存</Tag>
      </div>
      <div className="erp-model-row">
        <label>
          合格行{' '}
          <InputNumber
            value={a}
            min={1}
            max={99999}
            step={1}
            aria-label="合格数量"
            onChange={(a) => update({ a })}
          />
        </label>
        <label>
          拒收行{' '}
          <InputNumber
            value={b}
            min={1}
            max={99999}
            step={1}
            aria-label="拒收数量"
            onChange={(b) => update({ b })}
          />
        </label>
        <strong>{valid ? `到货 ${a + b} 件` : ''}</strong>
      </div>
      <div className="erp-model-row">
        <Seg
          aria-label="办理入口"
          value={method}
          options={opts([
            ['manual', '人工部分入库'],
            ['command', '整单命令'],
          ])}
          onChange={(method) => update({ method })}
        />
        <Seg
          aria-label="办理顺序"
          value={order}
          options={opts([
            ['post', '先入库'],
            ['return', '先退厂'],
          ])}
          onChange={(order) => update({ order })}
        />
      </div>
      {valid ? (
        <div className="erp-model-stack" role="status">
          <div className="erp-model-meter">
            <i style={{ width: `${(100 * a) / (a + b)}%` }} />
          </div>
          <div className="erp-model-row erp-model-apart">
            <span>合格 {a} 件</span>
            <span>拒收 {b} 件 · 退厂不扣库存</span>
          </div>
          <strong>{outcome}</strong>
          <AppReadTable className="erp-dev-tool-table">
            <thead>
              <tr>
                <th>办理顺序</th>
                <th>累计入库</th>
                <th>待处置</th>
                <th>入库流水</th>
              </tr>
            </thead>
            <tbody>
              {(first
                ? [
                    [blocked ? '整单命令受阻' : '确认合格行', blocked ? 0 : a, b],
                    ['退供应商', blocked ? 0 : a, 0],
                    ...(blocked ? [['重试整单命令', a, 0]] : []),
                  ]
                : [
                    ['退供应商', 0, 0],
                    [manual ? '确认合格行' : '执行整单命令', a, 0],
                  ]
              )
                .concat([['同次重放', a, 0]])
                .map(([step, posted, left]) => (
                  <tr key={step}>
                    <td>{step}</td>
                    <td>{posted} 件</td>
                    <td>{left} 件</td>
                    <td>{posted ? 1 : 0} 笔</td>
                  </tr>
                ))}
            </tbody>
          </AppReadTable>
          <div className="erp-model-row">
            <small>两行均未入库，其他校验满足。整单命令须已绑定来源。</small>
            <TextRow title={manual ? '逐行入库条件' : '整单交接条件'}>{decision.scope}</TextRow>

          </div>
        </div>
      ) : (
        <p role="alert">两行各填写 1 至 99999 件的整数。</p>
      )}
    </section>
  )
}

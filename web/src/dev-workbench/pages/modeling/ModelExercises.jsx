import React, { useMemo } from 'react'
import { useNavigate, useLocation, useOutletContext } from 'react-router-dom'
import { Input, InputNumber, Tag } from 'antd'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import Seg from '@/common/components/navigation/SlidingSegmented.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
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
import { assembleProposal, MODEL_KINDS } from '../../config/devFlowProposal.mjs'
import {
  DEV_FLOW_DEFAULT_SCENE as production,
} from '../../config/devRoutes.mjs'
import { workspaceURL } from '../../config/devModelWorkspace.mjs'
import { ModelTopicDirectory, Split, TextRow, LinkRow, Slice, opts, options } from './ModelParts.jsx'
import receiptGuide from '../../../../../docs/business/warehouse/仓库与品质业务.md?raw'
import receiptVectors from '../../../../../server/internal/data/testdata/receipt-gates.json' with { type: 'json' }
import { readReceiptCases, receiptComparison } from '../../config/devReceiptConsistency.mjs'
import { download } from './Composition.jsx'
import '../../styles/dev-business-handoffs.css'

const rowAction = (fn, active) => ({ ...recordRowAction(fn, { popup: false }), 'aria-selected': active })
export function Chains({ chain, selected, catalog, library, composition: entries }) {
  const { state } = useLocation()
  const navigate = useNavigate()
  const [all, showAll] = React.useState(false)
  const r = { chain, edge: selected, all }
  const update = (patch) => {
    if (patch.all !== undefined) showAll(patch.all)
    if (patch.chain || Object.hasOwn(patch, 'edge')) {
      const target = { ...r, ...patch }
      navigate(workspaceURL('handoffs', target.chain, target.edge), { state, replace: true, preventScrollReset: true })
    }
  }
  const chainName = React.useCallback((key) => library.chainDefinitions.get(key)?.label, [library])
  const direction = (e) => `${chainName(e.fromChainKey)} → ${chainName(e.toChainKey)}`
  const name = (k) => CHAIN_READING_LAYERS.find((l) => l.kinds.includes(k))?.label

  const edges = useMemo(() => businessChainHandoffs(catalog, r.chain), [catalog, r.chain])
  const connections = useMemo(() => businessHandoffLegend(chain, edges, chainName), [chain, edges, chainName])
  const pick = (key) => update({ edge: key })
  const active = edges.find((e) => e.key === r.edge)
  const rows = r.all ? library.overview.relations : edges
  const inspect = (e) => update({ all: false, chain: e.fromChainKey, edge: e.key })
  return (
    <>
      <Toolbar surface>
        <Picker
          label="业务链"
          value={r.chain}
          options={library.chains.filter((c) => c.value !== 'all')}
          onChange={(chain) => update({ chain, all: false, edge: null })}
        />
        <Seg
          aria-label="交接范围"
          value={r.all ? 'all' : 'chain'}
          options={opts([
            ['chain', `直接关系 ${edges.length}`],
            ['all', `全部关系 ${library.overview.relations.length}`],
          ])}
          onChange={(v) => update({ all: v === 'all' })}
        />
      </Toolbar>
      <Surface className="erp-model-stack">
        {!r.all && (
          <div className="erp-dev-handoffs erp-chain-design">
            <DiagramViewer
              key={r.chain}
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
                  chainKey={r.chain}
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
                  {businessChainHandoffs(catalog, businessChainHandoffPeer(active, r.chain)).filter((edge) => edge.key !== active.key).map((edge) =>
                    <TextRow key={edge.key} title={direction(edge)}>{edge.label}</TextRow>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="erp-dev-tool-table-wrap">
          <table data-table-lines="appearance" className="erp-dev-tool-table">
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
                <tr key={e.key} {...rowAction(() => (r.all ? inspect(e) : pick(e.key)), active?.key === e.key)}>
                  <td>{chainName(e.fromChainKey)}</td>
                  <td>{e.label}</td>
                  <td>{chainName(e.toChainKey)}</td>
                  <td>{name(e.kind)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
          <table data-table-lines="appearance" className="erp-dev-tool-table">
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
          </table>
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
const quantities = [
  { label: '计划生产', value: '100', unit: '只' },
  { label: '余料退布', value: '10', unit: '米' },
  { label: '返工', value: '3', unit: '只' },
]
const exercise = [
  ['release', '生产 100 只熊'],
  ['prepare', '查料'],
  ['make', '领料加工'],
  ['hand', '完工'],
  ['receive', '成品入库'],
  ['return', '退料 10 米'],
  ['rework', '3 只返工复检'],
]
const sample = (scene) =>
  scene.key === production
    ? exercise.map(([section, quote]) => ({ section, quote, ref: '', kind: 'group' }))
    : scene.sections
        .slice(0, 7)
        .map((s) => ({ section: s.key, quote: s.rows[0].label, kind: 'action', ref: s.rows[0].id }))
export function Drawing({ chain, scenes }) {
  const { drawings, setDrawings } = useOutletContext()
  const r = drawings[chain] || { chain }
  const set = (next) => setDrawings((all) => ({ ...all, [chain]: typeof next === 'function' ? next(all[chain] || { chain }) : next }))
  const update = (patch) => set((prev) => ({ ...prev, ...patch }))
  const navigate = useNavigate()
  const { state } = useLocation()
  const scene = scenes.find((x) => x.key === r.chain)
  const rows = r.lines || sample(scene)
  const index = Math.min(r.index || 0, rows.length - 1)
  const items = rows.map((item, i) => ({
    ...item,
key: i + 1,
from: i,
    ...(!item.quote.trim() ? { invalid: true, section: '', ref: '' } : {}),
  }))
  const model = {
    scene: r.chain,
    items,
    quantities: r.chain === production && !r.custom ? quantities : [],
    title: `${scene.label} · 原图对照`,
  }
  const { matches, groups, pending, cycle } = assembleProposal(scene, model)
  const item = matches[index]
  const target = scene.sections.find((s) => s.key === item?.section)
  const edit = (patch) =>
    update({ lines: rows.map((x, i) => (i === index ? { ...x, ...('quote' in patch && patch.quote !== x.quote ? { section: '', ref: '' } : {}), ...patch } : x)), custom: true })
  const append = () =>
    update({
      lines: [...rows, { kind: 'action', quote: '', section: '', ref: '' }],
      index: rows.length,
      custom: true,
    })
  const load = r.text
    ?.split(/\r?\n/u)
    .map((x) => x.trim())
    .filter(Boolean)
  return (
    <>
      <Toolbar surface>
        <Picker
          label="业务链"
          value={chain}
          options={options(scenes)}
          onChange={(next) => navigate(workspaceURL('drawing', next), { state, replace: true })}
        />
        <Seg
          aria-label="原图工作区"
          value={r.view || 'match'}
          options={opts([
            ['match', '逐条对应'],
            ['text', '录入步骤'],
            ['result', '对照结果'],
          ])}
          onChange={(view) => update({ view })}
        />
        <Button onClick={() => set({ chain })}>重载示例</Button>
        <Button
          disabled={!rows.length || r.view === 'text'}
          title="导出包含已应用的原文与引用"
          onClick={() =>
            download(`步骤对应-${r.chain}`, {
              ...model,
              matches: matches.map(({ key, status }) => ({ key, status })),
              preview: true,
            })
          }
        >
          导出对照
        </Button>
      </Toolbar>
      {r.view === 'text' ? (
        <Surface className="erp-model-stack">
          <h2>按原图顺序录入</h2>
          <p>每行一项，可多次引用同一动作。请仅使用脱敏内容，文字留在本页内存中。</p>
          <Input.TextArea
            rows={9}
            aria-label="原图步骤文字"
            value={r.text || ''}
            placeholder={'登记实收数量\n来料逐行检验\n确认合格行入库'}
            onChange={(e) => update({ text: e.target.value })}
          />
          <div className="erp-model-row">
            <Button
              type="primary"
              disabled={!load?.length}
              onClick={() =>
                update({
                  text: '',
                  lines: load.map((quote) => ({ quote, section: '', ref: '', kind: 'action' })),
                  custom: true,
                  index: 0,
                  view: 'match',
                })
              }
            >
              用这 {load?.length || 0} 项替换并开始对应
            </Button>
            <Button onClick={() => update({ view: 'match' })}>取消</Button>
          </div>
        </Surface>
      ) : r.view === 'result' ? (
        <Surface className="erp-model-stack">
          <div className="erp-model-row erp-model-apart">
            <h2>
              来源 {matches.length} 项 · 对应 {groups.length} 个业务环节
            </h2>
            <Tag color={pending.length ? 'orange' : 'blue'}>{pending.length} 项待确认</Tag>
          </div>
          {cycle && (
            <div className="erp-model-row">
              <small>已识别登记的 100 只熊练习。示例只作预期核对。</small>
            </div>
          )}
          {pending.map((x) => (
            <LinkRow key={x.key} onClick={() => update({ index: x.key - 1, view: 'match' })} sub={x.status}>
              第 {x.key} 项 {x.quote || '未填写'}
            </LinkRow>
          ))}
          {groups.map((s) => (
            <Slice
              key={s.key}
              title={
                `${s.title
                } · ${
                s.sources.length
                  ? `来源第 ${s.sources.map((x) => x.key).join('、')} 项`
                  : '登记练习补充步骤'}`
              }
            >
              {s.rows.map((x) => (
                <div key={x.id} className="erp-model-note">
                  <strong>{x.label}</strong>
                  <TextRow title="办理条件">{x.condition}</TextRow>
                  <TextRow title="办理结果">{x.result}</TextRow>
                </div>
              ))}
            </Slice>
          ))}
        </Surface>
      ) : (
        <Split
          left={
            <>
              <ModelTopicDirectory
                title="原图顺序"
                value={index}
                onPick={(index) => update({ index })}
                items={matches.map((x, i) => ({
                  key: i,
                  label: `${i + 1} ${x.quote || '未填写'}`,
                  sub: x.status + (x.target ? ` · ${x.target.title}` : ''),
                }))}
              />
              <div className="erp-model-compose-foot">
                <Button onClick={append}>添加一项</Button>
              </div>
            </>
          }
        >
          <div className="erp-model-stack">
            <div className="erp-model-row erp-model-apart">
              <h2>
                第 {index + 1} 项 · {item.status}
              </h2>
              <small>
                {r.custom ? '本页草案' : '示例文字'} · {pending.length} 项待确认
              </small>
            </div>
            <TextRow title="原文">
              <Input
                aria-label="原图文字"
                value={item.quote}
                onChange={(e) => edit({ quote: e.target.value })}
              />
            </TextRow>
            <div className="erp-model-row">
              <Picker
                label="内容类型"
                value={item.kind}
                options={opts(Object.entries(MODEL_KINDS))}
                onChange={(kind) => edit({ kind })}
              />
              <Picker
                label="业务环节"
                options={opts([['unbound', '待确认'], ...scene.sections.map((s) => [s.key, s.title])])}
                value={item.section || 'unbound'}
                onChange={(section) => edit({ section: section === 'unbound' ? '' : section, ref: '' })}
              />
              {target && (
                <Picker
                  label="引用"
                  value={item.ref || 'group'}
                  options={opts([['group', '整个环节'], ...target.rows.map((x) => [x.id, x.label])])}
                  onChange={(ref) => edit({ ref: ref === 'group' ? '' : ref })}
                />
              )}
            </div>
            {item.target ? (
              <Slice title={`对应 ${item.target.title}`}>
                {(item.action ? [item.action] : item.target.rows).map((x) => (
                  <div key={x.id} className="erp-model-note">
                    <strong>{x.label}</strong>
                    <TextRow title="办理条件">{x.condition}</TextRow>
                    <TextRow title="办理结果">{x.result}</TextRow>
                  </div>
                ))}
              </Slice>
            ) : (
              <p className="erp-model-note">
                请保留原图原意。没有合适的动作时可留待确认，或按数据、条件记录。
              </p>
            )}
            <div className="erp-model-row">
              <Button disabled={!index} onClick={() => update({ index: index - 1 })}>
                上一项
              </Button>
              <Button disabled={index === rows.length - 1} onClick={() => update({ index: index + 1 })}>
                下一项
              </Button>
              <Button
                disabled={rows.length < 2}
                onClick={() =>
                  update({
                    lines: rows.filter((_, i) => i !== index),
                    custom: true,
                    index: Math.max(0, index - 1),
                  })
                }
              >
                移出本项
              </Button>
              <Button type="primary" onClick={() => update({ view: 'result' })}>
                查看对照结果
              </Button>
            </div>
            <small>原图顺序保留在左侧，结果按登记环节展示。对照只引用现有定义，修改不会发布流程。</small>
          </div>
        </Split>
      )}
    </>
  )
}

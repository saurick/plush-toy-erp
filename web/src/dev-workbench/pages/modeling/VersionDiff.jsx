import { useId, useMemo, useRef, useState } from 'react'
import { Tag } from 'antd'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import BusinessMapVersions from '../../components/flow-state/BusinessMapVersions.jsx'
import { ProcessDefinitionCard } from '../../components/flow-state/RuntimeView.jsx'
import { approvalGraph } from '../../config/devBpmn.mjs'
import {
  WorkbenchToolbar as Toolbar,
  WorkbenchSurface as Surface,
  useWorkbenchPanelFocus,
} from '../../components/WorkbenchPattern.jsx'
import FormulaRefBadge from '../../components/FormulaRefBadge.jsx'
import { ModelChart } from './ModelChart.jsx'
import { opts, TextRow } from './ModelParts.jsx'

const processOptions = (items) => items.map(({ key, label, readingLabel }) => ({
  value: key, label, selectedLabel: readingLabel,
}))

const comparisonKey = (d, key) => d.nodes.find((n) => n.key === key)
// 仅从已登记边中识别由直接交接改为经另一节点交接的区段。其它分支保留在完整审批图。
function insertedStep(a, b) {
  for (const edge of a.edges) {
    if (b.edges.some((e) => e.from === edge.from && e.to === edge.to)) continue
    const first = b.edges.find(
      (e) =>
        e.from === edge.from &&
        !comparisonKey(a, e.to) &&
        b.edges.some((x) => x.from === e.to && x.to === edge.to)
    )
    if (!first) continue
    const before = a.edges.find((e) => e.to === edge.from)
    const after = a.edges.find((e) => e.from === edge.to)
    if (before && after) return [before.from, edge.from, first.to, edge.to, after.to]
  }
  return null
}
export function compareDefinitions(base, current) {
  if (
    !base ||
    !current ||
    base.key === current.key ||
    base.processKey !== current.processKey ||
    base.businessRefType !== current.businessRefType
  )
    { return null }
  const forward = insertedStep(base, current)
  const keys = forward || insertedStep(current, base)
  if (!keys) return null
  const [prev, from, middle, to, last] = keys
  const left = approvalGraph(base)
  const right = approvalGraph(current)
  const facts = (graph, id) => {
    const node = graph.nodes.find((n) => n.key === id)
    if (!node) return '不经过该节点'
    const outlets = graph.edges
      .filter((e) => e.from === id)
      .map((e) => [e.label, graph.nodes.find((n) => n.key === e.to)?.label].filter(Boolean).join(' → '))
    return [node.label, node.role, outlets.length ? `交接给 ${outlets.join('、')}` : '本分支结束']
      .filter(Boolean)
      .join(' · ')
  }
  const make = (key, label, sub, tone, id = key) => ({
    key,
    label,
    sub,
    tone,
    before: facts(left, id),
    after: facts(right, id),
  })
  const caption = (id) => comparisonKey(current, id)?.label || comparisonKey(base, id)?.label
  const nodes = [
    make(prev, caption(prev), '共同步骤', 'blue'),
    make(from, caption(from), '交接路径变化', 'orange'),
    make('before', forward ? '直接交接' : caption(middle), '基准方案', 'red', forward ? from : middle),
    make('after', forward ? caption(middle) : '直接交接', '对比方案', 'green', forward ? middle : from),
    make(to, caption(to), '共同接收', 'blue'),
    make(last, caption(last), '共同步骤', 'blue'),
  ]
  const links = [
    [prev, from],
    [from, 'before'],
    ['before', to],
    [from, 'after'],
    ['after', to],
    [to, last],
  ]
  const edges = links.map(([a, b]) => ({
    key: `${a}→${b}`,
    from: a,
    to: b,
    kind: [a, b].includes('before') ? 'reference' : 'main',
    label: `${nodes.find((n) => n.key === a).label} → ${nodes.find((n) => n.key === b).label}`,
    item: a === 'before' || a === 'after' ? a : b,
  }))
  const LR = {
    width: 1110,
    height: 276,
    boxes: [
      [10, 108, 174, 60],
      [230, 108, 174, 60],
      [462, 34, 180, 60],
      [462, 182, 180, 60],
      [703, 108, 174, 60],
      [923, 108, 174, 60],
    ],
    paths: [
      'M184 138H230',
      'M404 128H430V64H462',
      'M642 64H675V128H703',
      'M404 148H430V212H462',
      'M642 212H675V148H703',
      'M877 138H923',
    ],
  }
  const TB = {
    width: 516,
    height: 462,
    boxes: [
      [162, 4, 192, 60],
      [162, 99, 192, 60],
      [28, 196, 192, 60],
      [296, 196, 192, 60],
      [162, 296, 192, 60],
      [162, 396, 192, 60],
    ],
    paths: [
      'M258 64V99',
      'M210 159V178H124V196',
      'M124 256V276H210V296',
      'M306 159V178H392V196',
      'M392 256V276H306V296',
      'M258 356V396',
    ],
  }
  return {
    id: `versions:${base.key}:${current.key}`,
    title: `${current.label} · 交接差异`,
    nodes,
    edges,
    layouts: { LR, TB },
    labels: { reference: '基准路径', main: '共同与对比路径' },
  }
}

const views = [
  { value: 'diff', label: '交接差异' },
  { value: 'process', label: '完整流程' },
  { value: 'versions', label: '登记版本' },
  { value: 'settings', label: '候选配置' },
]

export default function VersionDiff({ definition, scopePicker, peers, scoped, choose, chain, view, setView }) {
  const panel = useId()
  const [step, setStep] = useState(null)
  const viewport = useRef(null)
  const compare = view === 'diff'
  const byProcess = compare || view === 'process'
  const [current, setCurrent] = useState(null)
  const [inspecting, inspect] = useState(false)
  const focus = useWorkbenchPanelFocus()
  const chart = useRef(null)
  const [mode, setMode] = useState('variants')
  const [target, setTarget] = useState(null)
  const choices = peers.filter((p) => p.key !== definition?.key)
  const base = choices.find((p) => p.key === target) || choices[0]
  const graph = useMemo(() => compareDefinitions(base, definition), [definition, base])
  const item = graph?.nodes.find((x) => x.key === current)
  const closeDetail = () => {
    inspect(false)
    focus.close()
  }
  const selectNode = (id) => {
    if (inspecting && id === current) {
      closeDetail()
      return
    }
    const trigger = chart.current?.querySelector(`[data-graph-node="${CSS.escape(id)}"]`)
    if (trigger) focus.remember(trigger)
    setCurrent(id)
    inspect(true)
  }
  const tabs = (
    <SlidingTabList
      boxed
      horizontalScroll
      aria-label="版本查阅方式"
      options={views.map((option) => ({ ...option, tabId: panel + option.value, panelId: panel }))}
      value={view}
      onChange={(next) => {
        inspect(false)
        setView(next)
      }}
    />
  )
  return (
    <>
      <Toolbar
        surface
        view={tabs}
        className="erp-model-versions__toolbar"
        tools={<FormulaRefBadge modelTopic="versions" label="版本规则" />}
      >
        {byProcess && definition && (
          <Picker label="流程方案" options={processOptions(scoped)} value={definition.key} onChange={choose} />
        )}
        {scopePicker}
        {compare && definition && (
          <Picker
            label="对照范围"
            value={mode}
            options={opts([
              ['variants', '同版变体'],
              ['previous', '对比上一版'],
              ['active', '对比启用版'],
              ['choose', '自选对比'],
            ])}
            onChange={(next) => {
              inspect(false)
              setMode(next)
              setCurrent(null)
            }}
          />
        )}
        {compare && mode === 'choose' && base && (
          <>
            <Picker
              label="对比基准"
              options={processOptions(choices)}
              value={base.key}
              onChange={(key) => {
                inspect(false)
                setTarget(key)
                setCurrent(null)
              }}
            />
            <Button onClick={() => choose(base.key)}>交换方案</Button>
          </>
        )}
      </Toolbar>
      <Surface
        id={panel}
        role="tabpanel"
        aria-labelledby={panel + view}
        className="erp-model-stack"
        data-version-comparison={compare ? '' : undefined}
      >
        <div className="erp-model-row">
          <Tag color="gold">登记定义 · 未核对线上启用版本</Tag>
          {compare && base && (mode === 'variants' || mode === 'choose') && (
            <>
              <Tag>{definition.processVersion}</Tag>
              <span>基准 · {base.label}</span>
              <span>对比 · {definition.label}</span>
            </>
          )}
        </div>
        {!byProcess ? (
          <BusinessMapVersions chainKey={chain} view={view} />
        ) : !definition ? (
          <p role="status">这条链路没有单独登记的子流程版本。</p>
        ) : view === 'process' ? (
          <ProcessDefinitionCard
            definition={definition}
            selectedNodeKey={step}
            onSelectNode={setStep}
            initialGraphViewport={viewport.current}
            graphViewportRef={viewport}
          />
        ) : mode === 'active' || mode === 'previous' ? (
          <div className="erp-archive-note">
            <strong>{mode === 'active' ? '尚未读取启用版本' : '当前目录没有可比的上一版本'}</strong>
            <p>
              {mode === 'active'
                ? '请按客户配置、激活修订及部署回执核对。在途实例沿用启动时冻结的版本。'
                : '同版本的不同变体没有新旧先后关系。切换同版变体可核对办理路径。'}
            </p>
            <div className="erp-model-row">
              <Button onClick={() => setMode('variants')}>查看登记变体</Button>
            </div>
          </div>
        ) : graph ? (
          <>
            <div ref={chart}>
              <ModelChart graph={graph} active={current} select={selectNode} kind="comparison" />
            </div>
            <AppPanel
              open={inspecting && Boolean(item)}
              title="交接差异详情"
              width={420}
              destroyOnHidden
              afterOpenChange={focus.afterOpenChange}
              onClose={closeDetail}
            >
              {item && (
                <div className="erp-model-stack" aria-live="polite">
                  <strong>{item.label} · {item.sub}</strong>
                  <TextRow title="基准方案">{item.before}</TextRow>
                  <TextRow title="对比方案">{item.after}</TextRow>
                </div>
              )}
            </AppPanel>
          </>
        ) : (
          <p>
            {base ? '当前没有可单独绘制的交接分叉。' : '此流程没有其他同版变体。'}
            切换到「完整流程」核对登记流程与节点权限。
          </p>
        )}
      </Surface>
    </>
  )
}

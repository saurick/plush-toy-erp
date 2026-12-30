import { lazy, Suspense, useMemo, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Tag } from 'antd'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import Tabs from '@/common/components/navigation/SlidingTabList.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { PURCHASE_RECEIPT_STEPS } from '@/common/consts/purchaseReceiptSteps.mjs'
import { BusinessMapToolbar as Toolbar } from '../../components/flow-state/BusinessMapViewSwitch.jsx'
import { BpmnFlow } from '../../components/flow-state/TaskSwimlanes.jsx'
import { DEV_FLOW_DEFAULT_SCENE } from '../../config/devRoutes.mjs'
import { useDevWorkspaceNavigation } from '../../components/DevPageNav.jsx'
import { reviewModes } from '../../config/devModelReview.mjs'
import { PURCHASE_CHAIN_KEY } from '../../config/devPurchaseChainContracts.mjs'
import { workspaceURL } from '../../config/devModelWorkspace.mjs'
import { archiveDetail } from '../../config/devNodeArchive.mjs'
import { productionCycleExamples } from '../../config/devProductionCycleEvidence.mjs'
import { CHAIN_DESIGN_TYPES } from '../../config/devBusinessChainDesign.mjs'
import { fulfillmentStageRuleIds } from '../../config/devFulfillmentRelations.mjs'
import { BUSINESS_RULES, businessTestKey } from '../../config/devBusinessRules.mjs'
import { stageErpBinding } from '../../config/devModelErpBindings.mjs'
import { sceneActionMapping } from '../../config/devSceneActionMapping.mjs'
import ErpBindingTable from './ErpBindingTable.jsx'
import { Evidence } from './NodeReader.jsx'
import { InboundExample } from './ModelExercises.jsx'
import { TextRow, Slice, opts } from './ModelParts.jsx'
import { scenePair, topologyPair } from '../../config/devModelFormulas.mjs'
import FormulaRefBadge from '../../components/FormulaRefBadge.jsx'

const ModelContext = lazy(() => import('./ModelContext.jsx'))
const buy = PURCHASE_CHAIN_KEY
const make = DEV_FLOW_DEFAULT_SCENE
const choices = opts([
  [buy, '采购到货 · 质检分流与入库闭环'],
  [make, '生产执行与返工复检'],
])

function WorkingSplit({ children, title, chart, ratio, readingKey }) {
  return (
    <SplitLayout
      resizable
      resizeRight
      initialRatio={ratio}
      min={306}
      max={620}
      minOther={465}
      stackAt={805}
      label="调整流程资料宽度"
      controls="flow-review-panel"
      data-workbench-area="content"
      className="erp-model-split erp-process-review"
    >
      <section className="erp-model-detail erp-process-chart">{chart}</section>
      <section key={readingKey} id="flow-review-panel" className="erp-model-detail" aria-label={title}>
        <div className="erp-model-stack">{children}</div>
      </section>
    </SplitLayout>
  )
}

// 以每一行的检验结论分流。同一张收货单可有多行，不把确认退厂当成入库前置。
export function purchaseReviewModel(library) {
  const { receive, inspect, post, reject } = PURCHASE_RECEIPT_STEPS
  const nodes = [
    ['receive', receive.key, '登记到货实点', '仓库 / 收货'],
    ['inspect', inspect.key, '逐行建立待检', '品质 IQC'],
    ['passed', 'purchase_quality:posts_fact:purchase_accepted', 'IQC 判定通过', '品质 IQC'],
    ['inbound', post.key, '合格行入库', '仓库 / 收货'],
    ['reject', reject.key, '创建拒收处置', '采购 / 财务'],
    ['return', 'purchase_disposition:returns:vendor_return_result', '确认退供应商', '采购 / 财务'],
    ['payable', 'purchase_lot:creates_fact_draft:purchase_payable_draft', '生成应付草稿', '采购 / 财务'],
    [
      'correction',
      'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
      '入库调整草稿',
      '仓库 / 收货',
    ],
  ].map(([key, step, label, role]) => {
    const node = library.byId.get(`step:${step}`)
    if (!node) throw new Error('采购分支引用的登记步骤不存在')
    return { key, nodeId: node.id, label, role, kind: node.type === 'system' ? 'service' : 'user' }
  })
  const edges = [
    ['receive', 'inspect', '按行建检'],
    ['inspect', 'passed', '合格'],
    ['inspect', 'reject', '拒收', true],
    ['passed', 'inbound', '质量放行'],
    ['reject', 'return', '退厂', true],
    ['inbound', 'payable', '收口且净额有效'],
    ['inbound', 'correction', '事后纠正', true],
  ].map(([from, to, label, warning]) => ({
    from,
    to,
    label,
    warning,
    condition: library.byId.get(nodes.find((n) => n.key === to).nodeId).definition,
  }))
  return { key: 'purchase-receipt-lines', initial: 'receive', nodes, edges }
}

function productionModel(scene) {
  const nodes = productionCycleExamples(scene).map(({ row, section }, i) => ({
    key: `event-${i}`,
    nodeId: row.nodeID,
    label: row.label,
    role: row.roles[0] || '系统处理',
    kind: row.roles.length ? 'user' : 'service',
    row,
    section,
    expected: row.result,
  }))
  return {
    key: scene.key,
    initial: nodes[0].key,
    nodes,
    edges: nodes.slice(1).map((node, i) => ({ from: nodes[i].key, to: node.key, condition: node.expected })),
  }
}

export function ProcessReview({ library, catalog, composition, scenes, chain }) {
  const production = chain === make
  const scene = scenes.find((s) => s.key === chain)
  const model = useMemo(
    () => (production ? productionModel(scene) : purchaseReviewModel(library)),
    [library, production, scene]
  )
  const { reviewMode, setReviewMode } = useDevWorkspaceNavigation()
  const { state } = useLocation()
  const previous = state?.flowRestoreFrame?.sourceContext?.flowSelection
  const pickForMode = (value) =>
    ['reject', 'missingBranch'].includes(value) ? 'reject' : value === 'qms' ? 'inspect' : 'inbound'
  const [key, choose] = useState(
    model.nodes.find((item) => item.key === previous)?.key ||
      (production ? model.initial : pickForMode(reviewMode))
  )
  const [tab, setTab] = useState('contract')
  const selected = model.nodes.find((n) => n.key === key)
  const entry = composition.get(selected.nodeId)
  const archive = useMemo(() => entry && archiveDetail(catalog, library, composition, entry), [entry, library, catalog, composition])
  const detail = archive?.model
  const binding = useMemo(() => detail
    ? detail.binding
    : stageErpBinding(sceneActionMapping(scene, composition, catalog).get(selected.row), catalog, selected.row),
  [detail, catalog, scene, composition, selected])
  const stageEvidence = useMemo(() => {
    if (entry || !selected.row) return null
    const ids = fulfillmentStageRuleIds(selected.row)
    const rules = BUSINESS_RULES.filter((rule) => ids.includes(rule.id))
    const tests = [...new Map(rules.flatMap((rule) => rule.tests.map((test) => [businessTestKey(test), test]))).values()]
    return { ids, rules, tests, scenarios: [], facts: [] }
  }, [entry, selected])
  const navigate = useNavigate()
  const select = (value) => {
    const normalized = value.replace(/^@(split|join)\//u, '')
    if (model.nodes.some((n) => n.key === normalized)) {
      choose(normalized)
    }
  }
  const changeReview = (value) => {
    setReviewMode(value)
    if (!production) choose(pickForMode(value))
  }
  const title = choices.find((x) => x.value === chain).label
  const pair = selected.row
    ? scenePair(composition, scene, selected.section, selected.row)
    : topologyPair(composition, library.chainDefinitions.get(chain), { nodeId: selected.nodeId })
  return (
    <>
      <Toolbar
        surface
        tools={<FormulaRefBadge modelTopic="handoff" label="衔接公式" extraTopics={['split']} context={{ chain: title, pair }} />}
        actions={
          <>
            {!production && <Button onClick={() => navigate(workspaceURL('batch'), { state })}>采购分支核对</Button>}
            <Picker label="联动推演" value={reviewMode} options={reviewModes} onChange={changeReview} />
          </>
        }
      >
        <Picker
          label="业务闭环"
          value={chain}
          options={choices}
          onChange={(v) => navigate(workspaceURL('process', v), { state, replace: true })}
        />
      </Toolbar>
      <WorkingSplit
        ratio={0.4}
        title="流程节点核对"
        chart={
          <div className="erp-model-stack">
            <BpmnFlow
              model={model}
              label={`${title}（BPMN 2.0）`}
              selectedKey={key}
              onSelect={select}
              onSelectEdge={select}
            />
            <small>
              {production
                ? '按登记动作查看生产执行与返工复检。实际结果查试跑回执。'
                : '按收货行核对质量去向。整单无未决行且满足来源条件后才能生成应付草稿。事后调整只适用于已过账记录。'}
            </small>
          </div>
        }
      >
        <div className="erp-model-row erp-model-apart">
          <h2>{entry?.node.label || selected.label}</h2>
          <Tag color="blue">登记目录同源</Tag>
        </div>
        <span className="erp-model-muted">
          {entry ? CHAIN_DESIGN_TYPES[entry.node.type] : '履约工序'} · {entry?.node.chainLabel || scene.label}
        </span>
        <Tabs
          boxed
          aria-label="流程节点资料"
          horizontalScroll
          options={opts([
            ['contract', '节点契约'],
            ['example', production ? '生产执行' : '双入口反例'],
            ['evidence', '测试依据'],
            ['cases', '联动用例'],
            ['impact', '配置影响'],
          ])}
          value={tab}
          onChange={setTab}
        />
        {reviewMode !== 'baseline' && (
          <div role="status" className="erp-archive-note">
            <strong>联动推演 · {reviewModes.find((m) => m.value === reviewMode).label}</strong>
            {
              {
                reject: '拒收行不能直连合格入库，必须回到独立处置。',
                missingBranch: '去掉拒收处置后，不能完整解释待处理的拒收行。',
                readonly: '仓库失去确认权限，入库动作受阻。',
                qms: '外部质检执行方尚未接入，结果需要独立核验。',
              }[reviewMode]
            }
            <Button onClick={() => changeReview('baseline')}>恢复基线</Button>
          </div>
        )}
        {tab === 'contract' && (
          <>
            <p>{detail?.overview || selected.row?.condition}</p>
            <TextRow title="输入端口">{detail?.ports[0] || selected.row?.input}</TextRow>
            <TextRow title="负责岗位">{detail?.role || selected.role}</TextRow>
            {entry && (
              <TextRow title="事实边界">
                {detail.purchase?.result ||
                  detail.facts.map((f) => f.label).join('、') ||
                  selected.expected ||
                  detail.overview}
              </TextRow>
            )}
            <ErpBindingTable
              binding={binding}
              members={archive?.members}
              node={entry?.node || { id: binding.id, label: selected.label }}
              contract={entry?.contract}
            />
            <TextRow title="输出端口">{detail?.ports[1] || selected.row?.result}</TextRow>
            {entry && (
              <>
                <TextRow title="登记编号">
                  <code>{entry.node.id}</code>
                </TextRow>
                <Slice title={`局部状态跃迁（${detail.states.changes.length} 条）`}>
                  {detail.states.changes.map((t) => (
                    <div key={t.uid} className="erp-model-note">
                      <strong>
                        {t.start} → {t.end}
                      </strong>
                      <span>{t.guard}</span>
                      {t.permission.map((p) => (
                        <code key={p}>{p}</code>
                      ))}
                    </div>
                  ))}
                </Slice>
              </>
            )}
          </>
        )}
        {tab === 'example' &&
          (production ? (
            <>
              <p>{selected.row.action}</p>
              <TextRow title="交接环节">{selected.section.title}</TextRow>
              <TextRow title="办理条件">{selected.row.condition}</TextRow>
              <TextRow title="办理结果">{selected.row.result}</TextRow>
            </>
          ) : (
            <>
              <p>部分合格时，只入库合格行。拒收行留在原收货单，确认退厂或补换，不能按合格行增加库存。</p>
              <InboundExample />
            </>
          ))}
        {tab === 'evidence' && <Evidence key={selected.key} model={detail || stageEvidence} />}
        {['cases', 'impact'].includes(tab) && (
          <Suspense fallback={<p role="status">正在读取关联依据…</p>}>
            <ModelContext nodeId={selected.nodeId} ruleIds={stageEvidence?.ids} tab={tab} reviewMode={reviewMode} />
          </Suspense>
        )}
      </WorkingSplit>
    </>
  )
}

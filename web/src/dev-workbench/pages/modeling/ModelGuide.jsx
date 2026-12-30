import { useState } from 'react'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FormulaRefBadge from '../../components/FormulaRefBadge.jsx'
import { DevReferenceLink } from '../../components/DevReadingNavigation.jsx'
import {
  codeDimensions,
  contractTerms,
  mergeResult,
  modelFormulas,
  splitGates,
  splitQuestions,
  splitResult,
  splitVerdict,
} from '../../config/devModelFormulas.mjs'
import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_DELIVERY_ROUTE,
  DEV_FLOW_DEFAULT_SCENE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_QUALITY_ROUTE,
  devFlowExplorerLibraryURL,
} from '../../config/devRoutes.mjs'
import { modelDirectoryCounts } from '../../config/devBusinessComposition.mjs'
import { businessFormulas } from '../../config/devBusinessFormulas.mjs'
import { buildFulfillmentChain } from '../../config/devFulfillmentChain.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import { sceneURL, workspaceURL } from '../../config/devModelWorkspace.mjs'
import { ModelChart, sequenceGraph } from './ModelChart.jsx'
import './modelWorkspace.css'
import './nodeArchive.css'

export const modelTopics = [
  { value: 'loop', label: '控制台闭环' },
  { value: 'levels', label: modelFormulas.levels.title },
  { value: 'contract', label: '节点契约' },
  { value: 'split', label: modelFormulas.split.title },
]
const { roles, standard } = modelDirectoryCounts(modelLibrary.nodes, modelLibrary.byId)
const stages = buildFulfillmentChain().phases.flatMap((phase) => phase.entries)
const chain = sceneURL(DEV_FLOW_DEFAULT_SCENE)
const dictionary = devFlowExplorerLibraryURL()
const loop = [
  ['ΔReq', '需求变更', '核对需求来源、决定版本和影响范围，找出受影响的动作。', DEV_PRODUCT_CORE_ROUTE],
  ['Node', '节点契约字典', '按登记位置查角色、准入条件、写入边界和验证依据。', dictionary],
  ['Chain', '业务链与推演', '把动作放回当前场景，沿成功、阻断和恢复路径检查上下游交接。', chain],
  ['Verify', '改动核对', '对照改动范围查已执行检查、失败原因与证据缺口。', DEV_QUALITY_ROUTE],
  ['Deliver', '交付核对', '按目标环境核对版本、发布与恢复回执。新反馈回到需求变更。', DEV_DELIVERY_ROUTE],
]
const levels = [
  ['L0', `${stages.length} 环节履约全景`, '沿订单履约顺序找阶段和岗位。一个环节可涉及多条链，环节数不等于链数。', workspaceURL('atlas')],
  ['L1', `${modelLibrary.chainDefinitions.size} 条业务链`, '场景是单条业务链按阶段折叠的读法。算例在链内，切到节点拓扑可核对真实分支与接续。', chain],
  ['L2', `${roles.all} 项节点字典`, '按登记位置核对单个动作或只读载体。引用复用原定义，保留当地的来源和事实边界。', dictionary],
]
const rules = ['rules', '规则与事实', '跨链横查完整状态机、审批、决策、事实及计算口径。各层只展示当前对象的切片。', DEV_BUSINESS_RULES_ROUTE]

function navigationGraph(id, title, rows, relation) {
  const graph = sequenceGraph(id, title, rows.map(([key, sub]) => ({ key, label: key, sub })), 160)
  return { ...graph, labels: { main: relation } }
}
const loopGraph = navigationGraph('guide-loop', 'ΔReq → Node → Chain → Verify → Deliver', loop, '查证顺序')
const levelGraph = navigationGraph('guide-levels', `${modelFormulas.levels.expression} · 从全景定位到节点`, levels, '逐层定位')

const relatedFormula = {
  L0: 'atlas',
  L1: 'handoff',
  L2: 'tuple',
  Deliver: 'versions',
}

function GuideMap({ layers }) {
  const rows = layers ? levels : loop
  const [active, select] = useState(rows[0][0])
  const [, name, explanation, destination] = active === rules[0] ? rules : rows.find(([key]) => key === active)
  return (
    <>
      <ModelChart graph={layers ? levelGraph : loopGraph} active={active} select={select} kind="guide" />
      {layers && (
        <button className="erp-model-term" type="button" aria-pressed={active === rules[0]} onClick={() => select(rules[0])}>
          横向全表 · 规则与事实（覆盖 L0、L1、L2）
        </button>
      )}
      <div className="erp-model-note" aria-live="polite">
        <h2>{name}</h2>
        <p>{explanation} {relatedFormula[active] && <FormulaRefBadge modelTopic={relatedFormula[active]} />}</p>
        <DevReferenceLink to={destination}>前往{name} ↗</DevReferenceLink>
      </div>
    </>
  )
}

const classification = [
  { key: 'directory', label: `${roles.all} 项登记`, sub: 'V = V_action ⊔ V_carrier' },
  { key: 'actions', label: `${roles.action} 项动作登记`, sub: `归并为 ${standard} 个标准动作` },
  { key: 'carrier', label: `${roles.carrier} 项只读载体`, sub: modelFormulas.carrier.expression },
]
const fieldCount = contractTerms.flatMap(({ fields }) => fields).length
const slots = contractTerms.map(({ key, name, symbol, fields }) => ({
  key,
  label: symbol,
  sub: `${name} · ${fields.length} 维`,
}))
const slotFlow = sequenceGraph('guide-contract', '名动分离与动作五元组', slots)
const contractGraph = {
  ...slotFlow,
  notation: 'flowchart',
  nodes: [...classification, ...slots],
  labels: { main: '分类与核对顺序' },
  edges: [
    { key: 'actions', from: 'directory', to: 'actions', kind: 'main', label: '动作登记' },
    { key: 'carrier', from: 'directory', to: 'carrier', kind: 'main', label: '只读载体' },
    { key: 'input', from: 'actions', to: 'input', kind: 'main', label: '仅动作核对五元组' },
    ...slotFlow.edges,
  ],
  layouts: {
    LR: {
      width: 840,
      height: 288,
      boxes: [
        [300, 8, 240, 60], [90, 112, 240, 60], [510, 112, 240, 60],
        ...slots.map((_, i) => [12 + i * 168, 220, 144, 60]),
      ],
      paths: [
        'M360 68V90H210V112', 'M480 68V90H630V112', 'M210 172V196H84V220',
        ...slotFlow.edges.map((_, i) => `M${156 + i * 168} 250h24`),
      ],
    },
    TB: {
      width: 536,
      height: 628,
      boxes: [
        [142, 8, 252, 60], [8, 108, 252, 60], [276, 108, 252, 60],
        ...slots.map((_, i) => [142, 208 + i * 88, 252, 60]),
      ],
      paths: [
        'M205 68V88H134V108', 'M331 68V88H402V108', 'M134 168V188H268V208',
        ...slotFlow.edges.map((_, i) => `M268 ${268 + i * 88}v28`),
      ],
    },
  },
}

function TupleTerms({ focus, select }) {
  const [plain, setPlain] = useState(false)
  return (
    <>
      <strong>{plain ? '动作契约' : 'Node = ⟨'}</strong>
      {contractTerms.map(({ key, symbol, name }, index) => (
        <span key={key}>
          {index > 0 && (plain ? '、' : ', ')}
          <button type="button" className="erp-model-term" data-part={key} aria-pressed={focus === key} onClick={() => select(key)}>
            {plain ? name : symbol}
          </button>
        </span>
      ))}
      {!plain && '⟩'}
      <ToolbarButton size="small" onClick={() => setPlain(!plain)}>{plain ? '符号记法' : '纯中文'}</ToolbarButton>
    </>
  )
}

function ContractGuide({ showBusiness }) {
  const [focus, select] = useState('input')
  const term = contractTerms.find((item) => item.key === focus)
  const group = classification.find((item) => item.key === focus)
  return (
    <>
      <div className="erp-model-guide__terms"><TupleTerms focus={focus} select={select} /></div>
      <ModelChart graph={contractGraph} active={focus} select={select} kind="guide-contract" />
      <div className="erp-model-note" aria-live="polite" data-contract-detail={focus}>
        {term ? (
          <>
            <strong>{term.name} · {term.fields.length} 维（五元组合计 {fieldCount} 维）</strong>
            <div>{term.fields.join(' · ')}</div>
            <div>字典页签 {term.tabs.join(' / ')}</div>
            <div>
              代码映射 {term.bindings.join(' / ')}
              {focus === 'guard' && <FormulaRefBadge modelTopic="effective-capability" />}
            </div>
          </>
        ) : (
          <>
            <strong>{group.label} · {group.sub}</strong>
            <div>{focus === 'carrier' ? modelFormulas.carrier.summary : modelFormulas.tuple.summary}</div>
          </>
        )}
        <div>Φ(N) = ⟨{codeDimensions.join(', ')}⟩</div>
        <div>{modelFormulas.tuple.boundary} {modelFormulas.carrier.boundary}</div>
        <div><ToolbarButton onClick={showBusiness}>{businessFormulas.length} 条计算公式总表</ToolbarButton></div>
      </div>
    </>
  )
}

// 各关口的“是”分别接入同一终点，避免多选时几条路径共用一段线。
function decisionLayout(vertical) {
  const step = vertical ? 100 : 164
  const span = splitGates.length * step
  const boxes = splitGates.map((_, i) => (
    vertical ? [10, 10 + i * step, 186, 58] : [10 + i * step, 10, 120, 62]
  ))
  const paths = []
  const captions = []
  for (const [x, y, width, height] of boxes) {
    const cx = x + width / 2
    const cy = y + height / 2
    paths.push(vertical ? `M${cx} ${y + height}v42` : `M${x + width} ${cy}h44`)
    captions.push(vertical ? [cx + 16, y + height + 25] : [x + width + 22, cy - 8])
    paths.push(vertical ? `M196 ${cy}h60` : `M${cx} 72v62`)
    captions.push(vertical ? [226, cy - 8] : [cx + 16, 107])
  }
  if (vertical) {
    boxes.push([10, span + 10, 186, 58], [256, 10, 186, span - 42])
    return { width: 452, height: span + 78, boxes, paths, captions }
  }
  boxes.push([span + 10, 10, 186, 62], [10, 134, span - 44, 62])
  return { width: span + 206, height: 206, boxes, paths, captions }
}

const decisionLayouts = { LR: decisionLayout(false), TB: decisionLayout(true) }

function decisionGraph(answers) {
  const gates = splitGates.map(([label, question], i) => ({
    key: `q${i + 1}`,
    label: `${i + 1}. ${label}`,
    question,
    sub: answers[i] ? '是 · 拆分' : '否',
    pressed: answers[i],
  }))
  const split = answers.some(Boolean)
  return {
    id: 'guide-split',
    title: '五问切分律 · 点选关口切换是或否',
    notation: 'flowchart',
    labels: { main: '否 · 继续核对，全否合并', condition: '是 · 独立拆分' },
    nodes: [
      ...gates,
      { key: 'merge', label: mergeResult, result: true, pressed: !split },
      { key: 'split', label: splitResult, result: true, pressed: split },
    ],
    edges: gates.flatMap(({ key, label }, i) => [
      {
        key: `${key}-no`,
        from: key,
        to: gates[i + 1]?.key ?? 'merge',
        kind: 'main',
        caption: '否',
        label: `${label}：否 → ${gates[i + 1]?.label ?? mergeResult}`,
        item: { index: i, answer: false },
        lit: !answers.slice(0, i + 1).some(Boolean),
      },
      {
        key: `${key}-yes`,
        from: key,
        to: 'split',
        kind: 'condition',
        caption: '是',
        label: `${label}：是 → ${splitResult}`,
        item: { index: i, answer: true },
        lit: answers[i],
      },
    ]),
    layouts: decisionLayouts,
  }
}

function SplitCheck({ answers, update }) {
  const select = (target) => {
    const { index, answer } = typeof target === 'string' ? { index: Number(target.slice(1)) - 1 } : target
    update((current) => current.map((value, i) => i === index ? (answer ?? !value) : value))
  }
  return (
    <>
      <div className="erp-model-note" role="status">
        <strong>{splitVerdict(answers)}</strong>
        <div>{modelFormulas.split.expression} · 未勾选按否计算。{modelFormulas.split.boundary}</div>
      </div>
      <div className="erp-model-guide__decision">
        <div className="erp-model-stack">
          {splitQuestions.map((question, i) => (
            <label key={question}>
              <input type="checkbox" checked={answers[i]} onChange={() => select(`q${i + 1}`)} />
              {' '}{i + 1}. {question}
            </label>
          ))}
        </div>
        <ModelChart graph={decisionGraph(answers)} select={select} kind="guide-split" />
      </div>
    </>
  )
}

export default function ModelGuide({ topic, answers, update, showBusiness }) {
  return (
    <div className="erp-model-stack" aria-label="建模与架构公式">
      {topic === 'contract' ? <ContractGuide showBusiness={showBusiness} /> : topic === 'split'
        ? <SplitCheck answers={answers} update={update} />
        : <GuideMap key={topic} layers={topic === 'levels'} />}
    </div>
  )
}

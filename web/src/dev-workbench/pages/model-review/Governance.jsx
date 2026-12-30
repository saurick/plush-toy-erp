import { useMemo, useState } from 'react'
import { Tag } from 'antd'
import { ReadingSwitch } from '../../components/WorkbenchReadingViews.jsx'
import { WorkbenchToolbar as Toolbar } from '../../components/WorkbenchPattern.jsx'
import { BpmnFlow } from '../../components/flow-state/TaskSwimlanes.jsx'
import { QUALITY_GATE_FLOWS } from '../../config/devQualityGateGuide.mjs'
import { inventoryCheck } from '../../config/devModelReview.mjs'
import formulaDoc from '../../../../../docs/business/业务公式与计算口径.md?raw'
import { auditBusinessFormulasAgainstDoc } from '../../config/devBusinessFormulas.mjs'
import { summarizeModelErpParity } from '../../config/devModelErpBindings.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'
import { composition, scenes } from '../../config/devModelIndex.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import { directorySelection } from '../../config/devModelWorkspace.mjs'
import { TextRow } from '../modeling/ModelParts.jsx'
import { ModelChart } from '../modeling/ModelChart.jsx'
import { sourceGraph } from './ReviewGraph.mjs'
import { ClearFilter, NodeNames, ReviewTable } from './ReviewParts.jsx'

const checks = [
  [
    'sources',
    '同源合同',
    '节点目录、步骤引用及关系端点应能按登记身份查回。',
    '调整业务链、节点或验证关联时',
    '场景引用了已删除的步骤。',
    '回到登记目录核对节点编号、所属链与关系两端，修正失效引用。',
  ],
  [
    'controls',
    '共享控件',
    '核对共享控件、样式归属、交互回归与原型交付依据。',
    '改动页面、图形或共享控件时',
    '原型可点击，正式页只保留了静态图。',
    '在正式入口复核键盘、点选、筛选、返回与不同视口，检查原型和实页各自的回执。',
  ],
  [
    'isolated',
    '后端隔离',
    '按影响范围选择领域单测和隔离数据库验证。',
    '动作、权限或事实写入发生变化时',
    '把任务完成视作库存已入账。',
    '核对原单与业务流水，覆盖重放、回滚、越权和异常恢复。',
  ],
  [
    'migration',
    '迁移守卫',
    '核对模型、迁移目录及存量结构。',
    '模型、精度、状态或存量转换发生变化时',
    '只在空库验证通过，未验证历史记录。',
    '检查迁移合同和漂移，再用隔离副本验证存量升级。',
  ],
  [
    'chain',
    '整链复验',
    '用同版检查点、执行记录和事实凭据核对整链。',
    '跨岗条件、流程或配置改动后',
    '引用旧版本的成功报告作为本次结果。',
    '按候选版本重新核对变更范围，未执行、历史记录和当前通过分开列示。',
  ],
].map(([key, label, rule, when, example, fix]) => ({
  key,
  label,
  rule,
  when,
  example,
  fix,
  role: '核对顺序',
  kind: 'user',
}))
const guide = {
  key: 'review-gate-guide',
  initial: checks[0].key,
  nodes: checks,
  edges: checks.slice(1).map((item, i) => ({ from: checks[i].key, to: item.key })),
}

function GateGuide({ params, update }) {
  const [view, setView] = useState('guide')
  const key = params.get('item') || checks[0].key
  const active = checks.find((item) => item.key === key)
  if (!active) {
    return <ClearFilter onClear={() => update({ item: null })}>所选检查已变化。</ClearFilter>
  }
  const choose = (id) => {
    if (checks.some((x) => x.key === id)) {
      update({ item: id })
    }
  }
  return (
    <>
      <Toolbar surface>
        <ReadingSwitch
          label="门禁查阅方式"
          value={view}
          onChange={setView}
          options={[
            { value: 'guide', label: '检查指引' },
            { value: 'policy', label: '正式 CI 门禁依据' },
          ]}
        />
        <span>按改动选择适用项，实际作业和结论以同一提交的流水线为准。</span>
      </Toolbar>
      <section data-workbench-area="content" className="erp-review-sheet erp-model-stack erp-review-ci">
        {view === 'guide' ? (
          <>
            <BpmnFlow
              label="同源契约、共享控件与隔离验证的核对顺序"
              model={guide}
              selectedKey={key}
              onSelect={choose}
              onSelectEdge={choose}
            />
            <div className="erp-archive-note" aria-live="polite">
              <div className="erp-model-row erp-model-apart">
                <h2>{active.label}</h2>
                <Tag color="blue">检查指引</Tag>
              </div>
              <TextRow title="校验规则">{active.rule}</TextRow>
              <TextRow title="触发时机">{active.when}</TextRow>
              <TextRow title="拦截反例">{active.example}</TextRow>
              <TextRow title="修复指引">{active.fix}</TextRow>
            </div>
          </>
        ) : (
          <>
            <strong>{QUALITY_GATE_FLOWS.ci.title}</strong>
            <p>{QUALITY_GATE_FLOWS.ci.description}</p>
            <ReviewTable
              label="正式 CI 门禁依据"
              columns={[['环节', '18%'], ['触发条件', '22%'], ['核对内容', '30%'], ['失败处理']]}
              rows={Object.entries(QUALITY_GATE_FLOWS.ci.nodes).map(([id, item]) => ({ ...item, key: id }))}
              render={(item) => [item.label, item.trigger, item.checks.join('、'), item.failure]}
            />
          </>
        )}
      </section>
    </>
  )
}
const tones = [
  '#165db3',
  '#347daf',
  '#16766a',
  '#b06b29',
  '#6044a4',
  '#476489',
  '#19784e',
  '#884071',
  '#725245',
]
const formulas = auditBusinessFormulasAgainstDoc(formulaDoc)

function Sources({ params, update }) {
  const [type, chooseType] = useState(null)
  const parity = useMemo(() => summarizeModelErpParity(DEV_FLOW_STATE_CATALOG, modelLibrary, composition, scenes), [])
  const inventory = useMemo(() => inventoryCheck(), [])
  const graph = useMemo(() => sourceGraph(inventory), [inventory])
  const key = params.get('item')
  const select = (item) => update({ item })
  if (key && !graph.nodes.some((n) => n.key === key))
    { return <ClearFilter onClear={() => select(null)}>所选来源已变化。</ClearFilter> }
  const descriptions = {
    go: '办理权限、事务与业务事实由服务端校验。此处只核对已登记的引用。',
    catalog: `${inventory.chains} 条业务链，${inventory.relations} 条关系，${inventory.unresolved.length} 条缺少端点。`,
    library: `目录共 ${inventory.total} 个登记项，含各条业务链中的引用身份。`,
    config: '配置只能在已登记的边界内收窄。候选包、实例冻结版本和实际生效版本分别核验。',
    coverage: '检查点能够定位只说明引用完整。测试结果还须对应当前版本和实际执行记录。',
  }
  const parts = inventory.counts.map((item, index) => ({
    ...item,
    color: tones[index % tones.length],
    nodes: directorySelection(modelLibrary, { type: item.key }).rows,
  }))
  const count = inventory.points.length - inventory.missing.length
  const group = parts.map((x) => ({
    ...x,
    detail: `${x.label} · ${x.count} 个登记项，含原位置引用`,
  }))
  const selected = group.find((item) => item.key === type)
  return (
    <>
      <Toolbar surface>
        <strong>真源与登记引用核对</strong>
        <span>按当前登记目录计算，引用命中与实际测试结果分别核对。</span>
      </Toolbar>
      <div data-workbench-area="content" className="erp-review-sheet erp-model-stack erp-review-overview">
        <section className="erp-model-stack">
          <h2>建模 ↔ ERP 系统 1:1 双向核对</h2>
          <div className="erp-model-row" aria-label="建模与 ERP 登记核对">
            <strong>业务链 {parity.chainsMapped} / {parity.chainsTotal}</strong>
            <span>标准动作 {parity.standardActionsMapped} / {parity.standardActionsTotal}</span>
            <span>业务对象 {parity.objectsMapped} / {parity.objectsTotal}</span>
            <span>RPC {parity.rpcVerified} / {parity.rpcTotal}</span>
            <span>权限码 {parity.permissionsVerified} / {parity.permissionsTotal}</span>
          </div>
          <p>{parity.nodes} 项登记 · {parity.actions} 个动作契约 · {parity.problems.length} 项登记异常。路由挂载、Go 声明和 Ent 实表另查同版 --erp-parity 回执。</p>
          {parity.problems.map((problem) => <p role="alert" key={problem}>{problem}</p>)}
          <h3>业务计算与守恒公式同源核对</h3>
          <p>正式公式 {formulas.formal} / 25 · 预览与草稿 {formulas.preview} / 6 · 任务守恒 {formulas.task} / 4 · 禁止推导边界 {formulas.forbiddenDerivations} 项 · {formulas.drift} 项编号漂移</p>
          <p>核对同版文档的编号与名称。F 系列含政策待确认项，计算结果另查业务回执。</p>
          {formulas.problems.map((problem) => <p role="alert" key={problem}>{problem}</p>)}
          <ModelChart graph={graph} kind="truth" active={key} select={select} />
          {key && (
            <div aria-live="polite" className="erp-model-row">
              <span>{descriptions[key]}</span>
            </div>
          )}
        </section>
        <section className="erp-model-stack">
          <h2>{inventory.total} 项登记对象构成</h2>
          <div className="erp-model-row" role="group" aria-label="建模目录登记位置">
            <strong>按登记位置</strong>
            <span>业务对象 {inventory.directory.entries.object}</span>
            <span>业务动作 {inventory.directory.entries.action}</span>
            <span>流程环节 {inventory.directory.entries.flow}</span>
          </div>
          <div className="erp-check-summary">
            <section>
              <strong>标准动作 {inventory.directory.standard}</strong>
              <small>同一动作的多个引用合并计数</small>
            </section>
            <section>
              <strong>可执行动作契约 {inventory.roles.action}</strong>
              <small>只读对象与环节 {inventory.roles.carrier}</small>
              <small>按位置计数，含协同任务 {inventory.taskActions}</small>
            </section>
            <section data-tone={inventory.missing.length || inventory.unresolved.length ? 'red' : 'green'}>
              <span>检查点引用</span>
              <strong>
                {count} / {inventory.points.length}
              </strong>
              <small>缺失端点 {inventory.unresolved.length} 条</small>
            </section>
            <section data-tone="gold">
              <span>正式测试覆盖</span>
              <strong>需核对同版回执</strong>
              <small>不以登记数量推断通过率</small>
            </section>
          </div>
          <div className="erp-model-row erp-model-apart">
            <strong>按原始节点类型细分，流程中的动作引用保留原类型</strong>
            <span>选择图例在下方核对节点，再次选择可取消。</span>
          </div>
          <div className="erp-review-stackbar" aria-hidden="true">
            {group.map((x) => (
              <span
                key={x.key}
                title={x.detail}
                style={{ background: x.color, flexGrow: x.count }}
              >
                {x.count / inventory.total > 0.09 ? `${x.label} ` : ''}
                {x.count / inventory.total > 0.045 ? x.count : ''}
              </span>
            ))}
          </div>
          <div className="erp-model-row erp-check-key" role="group" aria-label="按类型核对标准节点">
            {group.map((x) => (
              <button
                key={x.key}
                type="button"
                title={x.detail}
                aria-pressed={x.key === type}
                onClick={() => chooseType(type === x.key ? null : x.key)}
              >
                <i style={{ background: x.color }} />
                {x.label} {x.count}
              </button>
            ))}
          </div>
          {selected && (
            <div className="erp-archive-note" aria-live="polite">
              <strong>{selected.detail}</strong>
              <p><NodeNames ids={selected.nodes.map((node) => node.id)} /></p>
            </div>
          )}
        </section>
      </div>
    </>
  )
}
export default function Governance(props) {
  const { view } = props
  return view === 'truth' ? <Sources {...props} /> : <GateGuide {...props} />
}

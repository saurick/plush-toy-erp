import React, { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CheckCircleFilled, CloseCircleFilled, ReloadOutlined } from '@ant-design/icons'
import DiagramNotationHelp from '@/common/components/diagram/DiagramNotationHelp.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import source from '../../../../docs/business/warehouse/仓库与品质业务.md?raw'
import vectors from '../../../../server/internal/data/testdata/receipt-gates.json'
import { receiptDecisionURL, receiptStateURL } from '../config/devModeling.mjs'
import { readReceiptCases, receiptComparison, receiptFlow } from '../config/devReceiptConsistency.mjs'
import { receiptLaneDiagram } from '../config/devTaskSwimlanes.mjs'
import { DEV_QUALITY_GATES_ROUTE, DEV_TESTING_ROUTE, DEV_INTEGRATION_ROUTE } from '../config/devRoutes.mjs'
import { TaskLaneViewer } from './flow-state/TaskSwimlanes.jsx'
import { WorkbenchNotice, WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import { DevDocumentReferenceLink, DevReferenceLink } from './DevReadingNavigation.jsx'
import '../styles/dev-modeling.css'
import '../styles/dev-receipt-consistency.css'

const cases = readReceiptCases(source)
const live = receiptComparison(cases, vectors)
const start = { mode: 'drift', before: false, fixed: false }
const choices = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const panels = choices({ review: '逐行对照', tests: '用例覆盖', evidence: '核对依据' })
const modes = choices({ pass: '规则同步', drift: '控制台漏改', gap: '测试漏测' })
const versions = choices({ before: '变更前 · 仅合格', after: '变更后 · 含获准让步' })
const sides = choices({ erp: 'ERP 应走路径', ui: '控制台当前路径' })
const summary = (item) => item ? `${item.result} · ${item.owner}` : '缺少预期'

function Verdict({ issue, children }) {
  const Icon = issue ? CloseCircleFilled : CheckCircleFilled
  return <span className="erp-receipt-check__verdict" data-issue={issue}><Icon aria-hidden /> {children}</span>
}

function Matrix({ current, rows, select, tests, simulated }) {
  return (
    <div className="erp-receipt-check__matrix">
      <div className="erp-receipt-check__caption">
        <strong>{tests ? '收货行回归用例' : '收货行决策 · 唯一命中'}</strong>
        {!tests && <DiagramNotationHelp notation="decision" />}
        <span>选行核对</span>
      </div>
      <table className="erp-receipt-decision" data-table-lines="appearance" aria-label={tests ? '回归用例' : '收货行规则对照'}>
        <thead>
          <tr>
            <th scope="col">B 行有效结果</th><th scope="col">ERP 预期</th>
            <th scope="col">{tests ? simulated ? '模拟实测' : '用例预期' : '控制台显示'}</th>
            <th scope="col">核对结果</th>
          </tr>
        </thead>
        <tbody>{rows.map((row) => {
          const issue = row.missed || (!tests && row.drift)
          const selected = current.key === row.key
          return (
            <tr key={row.key} aria-current={selected || undefined} onClick={() => select(row.key)}>
              <th scope="row">
                <button type="button" aria-pressed={selected} className="erp-receipt-check__choice">{row.label}</button>
              </th>
              <td>{summary(row.expected)}</td>
              <td>{tests ? row.missed ? '缺少断言' : simulated ? summary(row.expected) : row.gate : summary(row.ui)}</td>
              <td><Verdict issue={issue}>{row.missed ? '缺用例' : tests ? simulated ? '模拟通过' : '已登记' : row.drift ? '不一致' : '一致'}</Verdict></td>
            </tr>
          )
        })}
        </tbody>
      </table>
    </div>
  )
}

function Detail({ current, tests, simulated }) {
  const { expected, ui, differences, missed } = current
  return (
    <section className="erp-receipt-check__detail">
      <div className="erp-receipt-check__caption"><strong>B 行 · {current.label}</strong><span>同单 A 行已合格</span></div>
      {tests ? (
        <>
          <p><strong>应验证的结果</strong> {expected ? `${expected.available}可确认，整单命令${expected.command}。` : '缺少 ERP 预期。'}</p>
          <p><strong>过账后另核对</strong> 每笔入库只记一次库存流水。</p>
          <p>{missed ? '缺少本行回归用例。' : simulated ? '模拟结果仅用于演示。' : `后端用例 TestPurchaseReceiptDecisionConsistency / ${current.key}`}</p>
        </>
      ) : (
        <>
          <dl className="erp-receipt-check__pair">
            {[['ERP 预期', expected], ['控制台', ui]].map(([title, item]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd data-issue={title === '控制台' && current.drift}>{item ? `${item.owner} · ${item.result}` : '缺少预期'}</dd>
                {item && <dd>{item.available}可确认</dd>}
              </div>
            ))}
          </dl>
          {expected && <p><strong>ERP 整单交接</strong> {expected.command}。{expected.focus === 'inbound' ? '仍需显式执行并核对回执。' : '其余行办结后再核对整单。'}</p>}
          {differences.length > 0 && <p data-issue="true">差异涉及{differences.join('、')}。</p>}
        </>
      )}
    </section>
  )
}

function Handoff({ focus, legacy, toolbar, selected, onPick }) {
  const layouts = useMemo(() => {
    const label = legacy ? '仅合格' : undefined
    return { LR: receiptLaneDiagram(receiptFlow, focus, false, label), TB: receiptLaneDiagram(receiptFlow, focus, true, label) }
  }, [focus, legacy])
  const detail = receiptFlow.nodes.find((node) => node.key === selected)
  return (
    <>
      <TaskLaneViewer toolbar={toolbar} title="采购收货行岗位交接" layouts={layouts} scope={focus} selected={selected} onPick={onPick} />
      <p aria-live="polite"><strong>{detail.label}</strong> {detail.details[0]?.text}</p>
    </>
  )
}

function Evidence({ result, simulated, capture, saved }) {
  const { mismatch, missing, rows } = result
  const [selected, select] = useState(saved ?? (mismatch ? 1 : missing ? 4 : 0))
  const captureSourceContext = () => capture(selected)
  const entries = [
    ['规则定义', 'ERP 放行条件', '检查有效检验、收货行与批次。页面假定入口权限、仓库、数量和单据状态均已核对。',
      <DevDocumentReferenceLink captureSourceContext={captureSourceContext} key="source" path="docs/business/warehouse/仓库与品质业务.md" headingId="purchase-receipt-node">查阅入库依据</DevDocumentReferenceLink>],
    ['决策与路径', mismatch ? `${mismatch.label}不一致` : '决策与岗位一致', '逐行对照决策结果、可确认行、整单交接和任务泳道。',
      <DevReferenceLink captureSourceContext={captureSourceContext} key="decision" to={receiptDecisionURL}>查看决策规则</DevReferenceLink>],
    ['状态与权限', '需另验', '核对单据状态、仓库范围和无权办理的反例。任务办结不能代替库存过账。',
      <DevReferenceLink captureSourceContext={captureSourceContext} key="state" to={receiptStateURL}>查看收货状态</DevReferenceLink>],
    ['数据与接口', '需另验', '按来源行追溯检验、库存流水和命令回执，重试不得重复入账。',
      <DevReferenceLink captureSourceContext={captureSourceContext} key="lineage" to={`${DEV_INTEGRATION_ROUTE}?view=architecture&architecture=lineage&chain=purchase_to_inventory`}>查看数据血缘</DevReferenceLink>],
    ['回归测试', missing ? `${missing.label}缺用例` : `${rows.length} 个用例已登记`, '核对后端放行结果和控制台决策与路径测试，执行结果以同一版本的实际回执为准。',
      <DevReferenceLink captureSourceContext={captureSourceContext} key="tests" to={`${DEV_TESTING_ROUTE}?view=coverage&coverage=rules&rule=purchase-inbound`}>查看采购入库用例</DevReferenceLink>],
  ]
  return (
    <div className="erp-receipt-check__split">
      <div className="erp-receipt-check__list">
        {entries.map(([name, status], i) => (
          <button key={name} type="button" aria-pressed={selected === i} onClick={() => select(i)}>
            <strong>{name}</strong><span>{status}</span>
          </button>
        ))}
      </div>
      <section className="erp-receipt-check__detail">
        <strong>{entries[selected][0]}</strong>
        <p>{entries[selected][2]}</p>
        {simulated ? <p>模拟只改变本页显示。切回当前对照查看实际依据。</p> : entries[selected][3]}
      </section>
    </div>
  )
}

function Summary({ result, simulation, change, capture }) {
  const { blocked, mismatch, missing } = result
  const message = mismatch && simulation?.mode === 'drift' && !simulation.fixed
    ? '获准让步后应交仓库，控制台仍显示暂缓入库。'
    : mismatch ? `${mismatch.label}的${mismatch.differences.join('、')}与预期不一致。`
    : missing ? `缺少「${missing.label}」回归用例。`
      : simulation ? `${simulation.before ? '仅合格行可入库。' : '合格和获准让步行可入库。'}四种结果均已核对。`
        : '四种结果与后端用例预期一致。实际执行和 CI 结果需另查回执。'
  const title = simulation ? blocked ? '模拟 CI 阻断' : '模拟 CI 通过' : blocked ? '对照未通过' : '当前定义一致'
  const action = simulation ? (simulation.fixed || blocked) && (
    <ToolbarButton type={blocked ? 'primary' : 'default'} onClick={() => change({ ...simulation, fixed: !simulation.fixed })}>
      {simulation.fixed ? '撤销模拟修复' : missing ? '模拟补测并复验' : '模拟同步并复验'}
    </ToolbarButton>
  ) : <DevReferenceLink captureSourceContext={() => capture()} buttonType="default" to={`${DEV_QUALITY_GATES_ROUTE}?view=checks`}>查看门禁证据</DevReferenceLink>
  return <WorkbenchNotice tone={blocked ? 'error' : 'success'} title={title} description={message} action={action} />
}

export default function DevReceiptConsistency() {
  const saved = useLocation().state?.flowRestoreFrame?.sourceContext?.receiptReview
  const [simulation, setSimulation] = useState(null)
  const [panel, setPanel] = useState(saved?.panel ?? 'review')
  const [key, setKey] = useState(saved?.key ?? live.mismatch?.key ?? live.missing?.key ?? 'waiver')
  const [side, setPath] = useState(saved?.side ?? 'erp')
  const [node, pick] = useState(null)
  const result = simulation ? receiptComparison(cases, vectors, simulation) : live
  const capture = (evidence) => ({ receiptReview: { panel, key, side, evidence } })
  const select = (value) => { setKey(value); pick(null) }
  const setSide = (value) => { setPath(value); pick(null) }
  const change = (next) => {
    setSimulation(next)
    select(next ? 'waiver' : live.mismatch?.key ?? live.missing?.key ?? 'waiver')
    setSide('erp')
  }
  const reset = () => { change(null); setPanel('review') }
  const simulated = Boolean(simulation)
  const tests = panel === 'tests'
  if (result.error) return <WorkbenchSurface><WorkbenchNotice tone="error" title="无法核对采购入库" description={result.error} /></WorkbenchSurface>
  const current = result.rows.find((row) => row.key === key) ?? result.rows[0]
  const path = side === 'erp' ? current.expected : current.ui
  const legacy = simulation?.before || (side === 'ui' && result.legacy)
  const toolbar = (
    <WorkbenchToolbar>
      <Segmented aria-label="对照交接路径" options={sides} value={side} onChange={setSide} />
      {path && <span>当前去向 · {path.owner}</span>}
    </WorkbenchToolbar>
  )
  return (
    <>
      <WorkbenchToolbar surface view={<strong>采购入库</strong>} actions={<ToolbarButton icon={<ReloadOutlined />} onClick={reset}>重置</ToolbarButton>}>
        <Segmented disabled={live.blocked} aria-label="核对模式" options={choices({ live: '当前对照', demo: '模拟变更' })} value={simulated ? 'demo' : 'live'} onChange={(value) => change(value === 'demo' ? start : null)} />
        {simulated && (
          <>
            <Segmented aria-label="模拟 ERP 放行条件" options={versions} value={simulation.before ? 'before' : 'after'} onChange={(v) => change({ ...simulation, before: v === 'before', fixed: false })} />
            <Segmented aria-label="模拟差异" options={modes} value={simulation.mode} onChange={(mode) => change({ ...start, mode })} />
          </>
        )}
      </WorkbenchToolbar>
      <WorkbenchSurface className="erp-receipt-check">
        <WorkbenchToolbar view={<Segmented aria-label="规则核对内容" options={panels} value={panel} onChange={setPanel} />}>
          {simulated ? '仅模拟，不写入 ERP 或 CI' : '采购收货 · 同单两行，均未入库'}
        </WorkbenchToolbar>
        <Summary result={result} simulation={simulation} change={change} capture={capture} />
        {panel === 'evidence' ? <Evidence key={JSON.stringify(simulation)} capture={capture} saved={simulated ? undefined : saved?.evidence} result={result} simulated={simulated} /> : (
          <>
            <div className="erp-receipt-check__split">
              <Matrix current={current} rows={result.rows} select={select} tests={tests} simulated={simulated} />
              <Detail current={current} tests={tests} simulated={simulated} />
            </div>
            {path ? <Handoff selected={node ?? path.focus} onPick={pick} focus={path.focus} legacy={legacy} toolbar={toolbar} /> : (
              <div>{toolbar}<p>缺少本行预期，无法绘制 ERP 路径。</p></div>
            )}
          </>
        )}
      </WorkbenchSurface>
    </>
  )
}

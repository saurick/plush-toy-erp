import React, { useState } from 'react'
import { Button } from 'antd'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { WorkbenchNotice } from '../WorkbenchPattern.jsx'
import { bindCycleStep, compareDrawing, cycleQuantitySteps, shortageDetail } from '../../config/devProductionCycleEvidence.mjs'
import { cycleEvidence } from '../../config/devFlowProposal.mjs'
import PurchaseFlowReceipt, { purchaseScenes } from './PurchaseFlowReceipt.jsx'
import SceneVerification from './SceneVerification.jsx'
import FlowQuantitySteps from './FlowQuantitySteps.jsx'

const roles = {
  pmc: 'PMC',
  production: '生产',
  quality: '质检',
  warehouse: '仓库',
  sales: '业务',
  boss: '老板',
  purchase: '采购',
}
const fields = {
  factID: '生产记录',
  sourceReceiptID: '原收仓记录',
  sourceIssue: '原领料记录',
  originReworkID: '原返工记录',
  returned: '实退条数',
  version: '单据版本',
  plan: '计划数量',
  need: '需求条数',
  available: '可领条数',
  batchID: '在制批',
  inspectionID: '检验',
  decisionID: '处置',
  newBatchID: '新批',
  reworkID: '按量返工',
  reviewVersion: '申请版本',
  ordered: '关联已购条数',
  issued: '已领条数',
  remaining: '待领条数',
  handoverBy: '仓库核对人编号',
  warehouseID: '原仓编号',
  taskID: '任务',
  lotID: '库存批',
  draftID: '草稿',
  receiptID: '收货',
}
function Evidence({ receipt, data, path, current, onOpenVerification }) {
  const [selected, setSelected] = useState(null)
  const [scope, setScope] = useState('')
  const [role, setRole] = useState('')
  const group = data.groups.find((item) => item.key === scope)
  const [drawing, setDrawing] = useState(null)
  const observed = receipt.steps.map((step) => {
    const linked = data.groups.find((item) => cycleEvidence([step], item.key).length)
    return { step, linked, ...bindCycleStep(linked, step) }
  })
  const focus = drawing && compareDrawing(drawing, observed)
  const result = focus ? focus.entries : observed.filter(({ linked, step }) =>
    (!scope || linked?.key === scope) && (!role || step.role === role))
  const last = receipt.steps.at(-1)
  const { shortages, balances } = cycleQuantitySteps(receipt.steps)
  const quantity = (step, value, detail) => ({
    id: step.sequence,
    label: `第 ${step.sequence} 步 · ${roles[step.role]}`,
    value,
    detail,
    target: step,
  })
  return (
    <>
      <div className="erp-scene__bar">
        <div className="erp-scene__summary">
          <h2>
            {current ? '隔离试跑通过' : '历史试跑 · 当前版本待复验'} {receipt.order}
          </h2>
          {receipt.queuedChange && <span>排队期间工作区版本已变化，以下只显示实际受测版本的结果。 </span>}
          <span>
            模拟数据 · {new Set(receipt.steps.map((s) => s.role)).size} 个岗位 · {receipt.steps.length} 个检查点 ·
            已清理隔离库
          </span>
        </div>
        <strong>
          待发 {receipt.lots.map((l) => l.ready).join(' + ')} 只 · 余料 {last.aux} 条
        </strong>
      </div>
      <div className="erp-scene__evidence">
        <FlowQuantitySteps
          heading="整单辅布缺口"
          note="点数量查看齐套检查"
          items={shortages.map((step) => quantity(
            step,
            `${step.gap} 条`,
            shortageDetail(receipt.steps, step)
          ))}
          onSelect={setSelected}
        />
        <FlowQuantitySteps
          heading="整单成品结存"
          note="点数量查看过账依据"
          items={balances.map((step) => quantity(step, `${step.fg} 只`, step.label))}
          onSelect={setSelected}
        />
      </div>
      <div className="erp-proposal__tools">
        <AppSelect
          aria-label="按原图核对"
          label="原图"
          value={drawing?.key || ''}
          options={[{ value: '', label: '全部原文' }, ...data.matches.map((entry) => ({ value: entry.key, label: `${entry.key} · ${entry.quote}` }))]}
          onChange={(value) => {
            setScope('')
            setRole('')
            setDrawing(data.matches.find((entry) => entry.key === value) || null)
          }}
        />
        <AppSelect
          aria-label="按环节核对"
          value={scope}
          options={[
            { value: '', label: '全部环节' },
            ...data.groups.map((s) => ({ value: s.key, label: s.title })),
          ]}
          onChange={(value) => { setDrawing(null); setScope(value || '') }}
        />
        <AppSelect
          aria-label="按办理岗位核对"
          value={role}
          options={[
            { value: '', label: '全部岗位' },
            ...Object.entries(roles).map(([value, label]) => ({ value, label })),
          ]}
          onChange={(value) => { setDrawing(null); setRole(value || '') }}
        />
        <span role="status">
          {result.length} 项 {focus?.label}
          {group &&
            (group.sources.length
              ? `原图 ${group.sources.map((s) => `${s.key} ${s.quote}`).join('、')}`
              : 'ERP 验收补充')}
        </span>
      </div>
      <div className="erp-scene__scroll erp-proposal__table" role="region" aria-label="同单岗位实测">
        <table className="erp-scene__grid" data-table-lines="appearance">
          <thead>
            <tr>
              {['顺序', '岗位', '实际页面操作', '业务地图与结果', '成品（只）', '辅布（条）', '实测依据'].map(
                (v) => (
                  <th scope="col" key={v}>
                    {v}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {result.map(({ step: item, linked, row, status }) => (
              <tr key={item.sequence}>
                <td>{item.sequence}</td>
                <td>{roles[item.role]}</td>
                <th scope="row">
                  {item.label}
                  {!item.orderID && <small>建单前备料 · 同一来源</small>}
                </th>
                <td data-pending={['地图未关联', '待核对'].includes(status)}>
                  {row?.label || linked?.title}
                  <small>{status}</small>
                  {row && <SceneVerification row={row} from="整单回执" onOpenVerification={onOpenVerification} />}
                </td>
                <td>{item.fg}</td>
                <td>{item.aux}</td>
                <td>
                  <Button
                    type="link"
                    size="small"
                    aria-label={`查看第 ${item.sequence} 步实测`}
                    onClick={() => setSelected(item)}
                  >
                    查看实测
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!result.length && <p>{drawing ? '没有匹配的同单实测，请核对原图与正式办理依据。' : '所选岗位在这一环节没有检查点。'}</p>}
      </div>
      <details>
        <summary>核对版本与来源</summary>
        <p>
          运行编号 {receipt.runID} 代码指纹 {receipt.fingerprint?.slice(0, 12)} 核对请求 {receipt.requests} 条
          · 数据库验证 {receipt.postgres} 项。
        </p>
        <p>
          本次从模拟销售、工程、采购及合同前置资料开始。岗位登录电脑端办理。库存以流水和结存交叉核对，终点是待发货。
        </p>
      </details>
      <AppDrawer
        title={selected ? `${selected.sequence} ${roles[selected.role]} · ${selected.label}` : '实测依据'}
        open={!!selected}
        width="min(1140px,96vw)"
        destroyOnHidden
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            <p>
              {selected.orderID ? receipt.order : '建单前备料'}
              {Object.entries(fields)
                .filter(([key]) => selected[key] != null)
                .map(([key, label]) => `${label} ${selected[key]}`)
                .join(' ')}
            </p>
            <img
              className="erp-proposal__image"
              src={`${path}/image/${selected.sequence}`}
              alt={`${selected.label}的隔离 ERP 页面`}
            />
            <details>
              <summary>相关请求与追踪编号 · {selected.operations.length}</summary>
              {selected.operations.map((call) => (
                <p key={call.requestID}>
                  {call.method} · {call.code === 0 ? '请求成功' : '请求被拒绝'} {call.requestID}
                </p>
              ))}
            </details>
          </>
        )}
      </AppDrawer>
    </>
  )
}

export default function BusinessFlowReceipt({ source, data, loading, path, onOpenVerification }) {
  const { operation, receipt, current } = source
  if (purchaseScenes.includes(source.model.scene)) return <PurchaseFlowReceipt chainKey={source.model.scene} onOpenVerification={onOpenVerification} />
  if (!data.cycle) {
    return (
      <WorkbenchNotice
        tone="info"
        title="这份方案还没有匹配的整单试跑用例"
        description="已保留原图匹配和编排。可在业务地图打开各动作的「规则与验证」。"
      />
    )
  }
  return (
    <>
      {receipt ? (
        <Evidence
          key={path}
          onOpenVerification={onOpenVerification}
          receipt={receipt}
          data={data}
          path={path}
          current={current && receipt.current && operation.status === 'completed'}
        />
      ) : (
        <>
          <div className="erp-scene__bar">
            <div className="erp-scene__summary">
              <h2>100 只毛绒熊 · 同一张生产单</h2>
              <span>在临时环境按岗位运行已登记的用例，结束后清理模拟数据。</span>
            </div>
            {!operation && <span>尚无本方案的试跑回执</span>}
          </div>
          {operation && (
            <WorkbenchNotice
              tone={loading ? 'info' : 'error'}
              title={loading ? '正在隔离环境按岗办理' : '本轮未取得完整通过证据'}
              description={operation.message}
            />
          )}
          <div className="erp-proposal__check">
            <h3>按原图核对</h3>
            <p>发布 100 只 → 核对缺料和交期 → 补料复查 → 领料、加工、完工 → 余料退仓和成品收仓 → 3 只按量返工、复检、补收。</p>
            <h3>本次模拟设置</h3>
            <p>
              辅布按每条 1 米预裁，10 米对应 10 条。领料前将 100 改为 90，领料后经生产经理审批恢复到 100。主布走委外合同，辅布走普通领料。销售、工程和采购来源由接口准备。
            </p>
            <h3>额外验证</h3>
            <p>
              检查库存权限、裁片少收、余量审批与直接改量拦截、仓库实点、复检失败后另批补制和按批包装。待发货即结束，不产生实际出货和财务结果。
            </p>
          </div>
        </>
      )}
      <div className="erp-proposal__exceptions">
        <strong>范围差异</strong>
        已领料后由 PMC 提交，生产经理审批，仓库按生效版本复查。返工先实点再扣回。整单不覆盖换料、客户验货和余料冲正。
        {data.pending.length > 0 && <div>原图待核对 {data.pending.map((item) => item.quote).join('、')}</div>}
      </div>
      {receipt && !receipt.current && current && (
        <WorkbenchNotice tone="warning" title="历史试跑" description="这份回执未覆盖当前代码。" />
      )}
    </>
  )
}

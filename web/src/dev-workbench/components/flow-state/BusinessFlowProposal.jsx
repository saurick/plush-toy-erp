import React, { useEffect, useState } from 'react'
import { Button } from 'antd'
import { ArrowRightOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { WorkbenchNotice } from '../WorkbenchPattern.jsx'
import { requestWorkbenchJson } from '../../config/devWorkbenchRequest.mjs'
import {
  assembleProposal,
  MODEL_KINDS,
  FLOW_API,
} from '../../config/devFlowProposal.mjs'
import BpmnLegend from './BpmnLegend.jsx'
import BusinessFlowReceipt from './BusinessFlowReceipt.jsx'
import './businessFlowProposal.css'

const tabs = [
  { label: '原图对照', value: 'model' },
  { label: '流程编排', value: 'route' },
  { label: '整单试跑', value: 'proof' },
]
const active = (op) => ['queued', 'running'].includes(op?.status)
const read = (url, signal) =>
  requestWorkbenchJson(fetch, url, { method: 'GET', signal, exposeResponseMessage: true })

export function ReadingHelp() {
  const [visible, setVisible] = useState(false)
  return (
    <>
      <ToolbarButton icon={<QuestionCircleOutlined aria-hidden="true" />} onClick={() => setVisible(true)}>
        读图说明
      </ToolbarButton>
      <AppPanel
        title="如何读懂业务地图"
        open={visible}
        width="min(540px, 100vw)"
        onClose={() => setVisible(false)}
      >
        <div className="erp-proposal__help">
          <section>
            <strong>BPMN 生产流程 · 环节与分支</strong>
            <p>方框加号表示子流程，点选可查看具体步骤。顺序流用实线箭头。起点带空心菱形的线按条件进入，带斜线的是默认路径。余料退仓可单独办理。</p>
            <p>逐步试走只演示办理顺序，实际进度请在 ERP 中查看。</p>
          </section>
          <section>
            <strong>按岗位看交接</strong>
            <p>打开「岗位分工」逐岗查找动作，或用「全部步骤」对照输入、结果和来源。选中表内动作后回到对应环节。</p>
            <p>有登记流程的动作可切换到「岗位交接」。在制变更与整批异常的审批图在环节详情下方。沿实线箭头看下一步，按网关出口文字区分通过、驳回和撤回。</p>
          </section>
          <section>
            <strong>例 · 收仓后发现 3 只需返工</strong>
            <p>
              生产登记返工，仓库核对原收仓单、原批和实物 3 只，库存仍为 100 只。
              生产再确认，原批扣回 3 只并建立补制批，不再另办出库。
            </p>
            <p>
              补制批还没收仓时复检失败，保留不合格记录。业务提方案，老板审批，生产另行执行。只有新批合格并补收 3
              只后，库存才从 97 恢复到 100。
            </p>
          </section>
          <BpmnLegend />
        </div>
      </AppPanel>
    </>
  )
}

function Matching({ data, model, go }) {
  const [filter, setFilter] = useState(false)
  const display = filter ? data.pending : data.matches
  return (
    <>
      <div className="erp-scene__bar">
        <div className="erp-scene__summary">
          <h2>{model.title}</h2>
          <span>
            {data.matches.length} 处原文 · {data.matches.filter((item) => item.target).length} 处复用 ·{' '}
            {data.matches.filter((item) => item.kind === 'condition').length} 个条件
          </span>
        </div>
        {data.pending.length > 0 && (
          <ToolbarButton onClick={() => setFilter(!filter)}>
            {filter ? '看全部原文' : `只看差异 · ${data.pending.length}`}
          </ToolbarButton>
        )}
        <ToolbarButton type="primary" onClick={() => go('route')}>
          按建议编排 <ArrowRightOutlined aria-hidden="true" />
        </ToolbarButton>
      </div>
      <div className="erp-proposal__facts">
        {model.quantities.map((q, i) => (
          <span key={i}>
            {q.label}{' '}
            <strong>
              {q.value} {q.unit}
            </strong>
          </span>
        ))}
      </div>
      <div className="erp-scene__scroll erp-proposal__table" role="region" aria-label="原图与业务步骤对照">
        <table data-table-lines="appearance" className="erp-scene__grid">
          <thead>
            <tr>
              {['序号', '图中原话', '判断', '匹配到 ERP', '匹配理由与差异'].map((v) => (
                <th scope="col" key={v}>
                  {v}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {display.map((item) => (
              <tr key={item.key}>
                <td>{item.key}</td>
                <th scope="row">{item.quote}</th>
                <td>{MODEL_KINDS[item.kind]}</td>
                <td data-pending={data.pending.includes(item)}>
                  {item.action?.label || item.target?.title || item.status}
                  {item.target && (
                    <small>
                      {item.status} · {item.action?.roles.join('、') || `${item.target.rows.length} 项办理`}
                    </small>
                  )}
                </td>
                <td>{item.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {model.questions.length > 0 && (
        <section data-reading-group>
          <h3>待核对问题 · {model.questions.length}</h3>
          <ul>
            {model.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function Assembly({ data, go }) {
  const [selected, setSelected] = useState(data.groups[0]?.key)
  const group = data.groups.find((s) => s.key === selected)
  return (
    <>
      <div className="erp-scene__bar">
        <div className="erp-scene__summary">
          <h2>主线与条件分支</h2>
          <span>
            {data.cycle
              ? '试跑使用已登记的 100 只毛绒熊用例。“验收补充”标明用例中原图未提到的部分。'
              : '当前没有匹配的整单用例，可逐项核对原图与已登记动作。'}
          </span>
        </div>
        <ToolbarButton type="primary" onClick={() => go('proof')}>
          核对试跑范围 <ArrowRightOutlined aria-hidden="true" />
        </ToolbarButton>
      </div>
      {group && (
        <div className="erp-proposal__route">
          <div>
            {[false, true].map((branch) => {
              const items = data.groups.filter((section) => !!section.branch === branch)
              return (
                items.length > 0 && (
                  <section key={String(branch)}>
                    <h3>{branch ? '有条件时处理' : data.cycle ? '生产主线' : '关联环节'}</h3>
                    {items.map((section, index) => (
                      <button
                        className="erp-scene__stage"
                        type="button"
                        key={section.key}
                        aria-pressed={selected === section.key}
                        onClick={() => setSelected(section.key)}
                      >
                        <strong>
                          {!branch && data.cycle ? `${index + 1} ` : ''}
                          {section.title}
                        </strong>
                        <span>
                          {section.branch ? `${section.hint} → ${section.branch.outcome}` : section.hint}
                        </span>
                        {!section.sources.length && <small>验收补充</small>}
                      </button>
                    ))}
                  </section>
                )
              )
            })}
          </div>
          <section className="erp-proposal__detail">
            <h3>
              {group.title} · {group.rows.length} 项
            </h3>
            <p>
              {group.sources.length
                ? `对照原图第 ${group.sources.map((item) => item.key).join('、')} 项`
                : '为核对交接与异常恢复补充的 ERP 步骤'}
            </p>
            <ol>
              {group.rows.map((item) => (
                <li key={item.id}>
                  <strong>{item.label}</strong> {item.roles.join('、')}
                  <small>
                    {item.input} → {item.result}
                  </small>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      {!!data.pending.length && (
        <div className="erp-proposal__exceptions">
          <strong>需单独核对</strong> {data.pending.map((item) => item.quote).join('、')}
          。未确认的做法不自动连接。
        </div>
      )}
      <section data-reading-group>
        <h3>逐条核对原图的前后关系与回接</h3>
        <ol>
          {data.matches.map((item) => (
            <li key={item.key}>
              {item.invalid ? '待核实' : item.from ? `第 ${item.from} 项` : '起点'} → {item.quote}
              {item.when ? `（${item.when}）` : ''}
              {item.resume ? ` → 回到第 ${item.resume} 项` : ''}
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}

const issueText = (error) =>
  error?.status === 409
    ? '有操作正在处理，请稍后核对。'
    : error?.status === 403
      ? '请从本机独立控制台打开，刷新会话后重试。'
      : error?.status === 404
        ? '未找到匹配的本机方案或完整回执。'
        : '操作未完成，请核对本机控制台服务及已启动的试跑。'

export default function BusinessFlowProposal({ scene, plan, run }) {
  const [tab, go] = useState(run ? 'proof' : 'model')
  const [issue, setIssue] = useState('')
  const [saved, setSaved] = useState(null)
  const [refresh, reload] = useState(0)
  const path = `${FLOW_API}/${plan}${run ? `/${run}` : ''}`
  const source = saved?.id === plan && (saved.operation?.id || null) === (run || null) ? saved : null
  const loading = active(source?.operation)
  useEffect(() => {
    const controller = new AbortController()
    let timer
    const load = async () => {
      try {
        const result = await read(path, controller.signal)
        if (result.model.scene !== scene.key) throw new Error('scene')
        if (controller.signal.aborted) return
        setSaved(result)
        setIssue('')
        if (active(result.operation)) timer = setTimeout(load, 4000)
      } catch (error) {
        if (!controller.signal.aborted) setIssue(issueText(error))
      }
    }
    load()
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [path, scene.key, refresh])
  const data = source && assembleProposal(scene, source.model)
  return (
    <>
      <div className="erp-scene__bar">
        <SlidingSegmented aria-label="方案核对" options={tabs} value={tab} onChange={go} />
        <ReadingHelp />
      </div>
      {issue && (
        <WorkbenchNotice
          tone="error"
          title={issue}
          action={<Button onClick={() => reload((v) => v + 1)}>重新读取</Button>}
        />
      )}
      {!source && !issue && <p role="status">正在核对本机记录…</p>}
      {source && !source.current && (
        <WorkbenchNotice tone="error" title="目录已调整，请在桌面端会话重新核对方案。历史记录仅供回查。" />
      )}
      {data && tab === 'model' && <Matching data={data} model={source.model} go={go} />}
      {data && tab === 'route' && <Assembly data={data} go={go} />}
      {data && tab === 'proof' && <BusinessFlowReceipt {...{ source, data, path, loading }} />}
    </>
  )
}

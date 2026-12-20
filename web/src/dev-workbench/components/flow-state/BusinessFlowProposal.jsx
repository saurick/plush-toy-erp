import React, { useEffect, useState } from 'react'
import { Button } from 'antd'
import { ArrowRightOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { WorkbenchNotice } from '../WorkbenchPattern.jsx'
import { requestWorkbenchJson } from '../../config/devWorkbenchRequest.mjs'
import {
  assembleProposal,
  MODEL_RULES,
  MODEL_KINDS,
  FLOW_API,
} from '../../config/devFlowProposal.mjs'
import FlowCheckLink from './FlowCheckLink.jsx'
import BusinessFlowReceipt from './BusinessFlowReceipt.jsx'
import { BusinessConnectionRuleList } from './BusinessConnectionRules.jsx'
import './businessFlowProposal.css'

const tabs = [
  { label: '原图对照', value: 'model' },
  { label: '流程编排', value: 'route' },
  { label: '试跑与验证', value: 'proof' },
]
const active = (op) => ['queued', 'running'].includes(op?.status)
const read = (url, signal) =>
  requestWorkbenchJson(fetch, url, { method: 'GET', signal, exposeResponseMessage: true })

export function ReadingHelp() {
  const [visible, setVisible] = useState(false)
  return (
    <>
      <Button type="text" icon={<QuestionCircleOutlined aria-hidden="true" />} onClick={() => setVisible(true)}>
        读图说明
      </Button>
      <AppDrawer
        title="如何读懂业务地图"
        open={visible}
        width="min(540px, 100vw)"
        onClose={() => setVisible(false)}
      >
        <div className="erp-proposal__rules">
          <section>
            <strong>先看流程，再查单据</strong>
            <p>沿主线看办理顺序。虚线指向满足条件才办理的分支，回接箭头指向处理后继续办理的环节。点环节查看谁来办、需要什么、办完交给谁。</p>
            <p>逐步试走只演示办理顺序。要核对一张单的实际进度，点「按单核对」，输入单号或任务。</p>
          </section>
          <section>
            <strong>按岗位看交接</strong>
            <p>「岗位泳道」按行看分工，沿箭头看交接和自动触发。虚线标出异常、驳回或撤回。编号用于定位，未连线的动作可分别核对。点动作查看下方的输入、条件和结果。多岗位共同办理的动作可在「全链岗位分工」逐岗查找。</p>
          </section>
          <BusinessConnectionRuleList />
          {MODEL_RULES.map(([name, rule]) => (
            <section key={name}>
              <strong>{name}</strong>
              <p>{rule}</p>
            </section>
          ))}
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
        </div>
      </AppDrawer>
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
          <Button onClick={() => setFilter(!filter)}>
            {filter ? '看全部原文' : `只看差异 · ${data.pending.length}`}
          </Button>
        )}
        <Button type="primary" onClick={() => go('route')}>
          按建议编排 <ArrowRightOutlined aria-hidden="true" />
        </Button>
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
        <details>
          <summary>待核对问题 · {model.questions.length}</summary>
          <ul>
            {model.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </details>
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
        <Button type="primary" onClick={() => go('proof')}>
          核对试跑范围 <ArrowRightOutlined aria-hidden="true" />
        </Button>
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
      <details>
        <summary>逐条核对原图的前后关系与回接</summary>
        <ol>
          {data.matches.map((item) => (
            <li key={item.key}>
              {item.invalid ? '待核实' : item.from ? `第 ${item.from} 项` : '起点'} → {item.quote}
              {item.when ? `（${item.when}）` : ''}
              {item.resume ? ` → 回到第 ${item.resume} 项` : ''}
            </li>
          ))}
        </ol>
      </details>
    </>
  )
}

const issueText = (error) =>
  error?.status === 409
    ? '有操作正在处理，请稍后核对。'
    : error?.status === 403
      ? '请从本机独立工作台打开，刷新会话后重试。'
      : error?.status === 404
        ? '未找到匹配的本机方案或完整回执。'
        : '操作未完成，请核对本机工作台服务及已启动的验证。'

export default function BusinessFlowProposal({ scene, plan, run, onOpenVerification }) {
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
        <FlowCheckLink chainKey={scene.key} />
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
      {data && tab === 'proof' && <BusinessFlowReceipt {...{ source, data, path, loading, onOpenVerification }} />}
    </>
  )
}

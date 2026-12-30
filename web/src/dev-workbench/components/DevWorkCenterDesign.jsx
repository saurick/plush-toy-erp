import React, { useEffect, useRef, useState } from 'react'
import { ApartmentOutlined, ArrowLeftOutlined, FileDoneOutlined, ForkOutlined, FormOutlined, HistoryOutlined, ProfileOutlined, ReloadOutlined } from '@ant-design/icons'
import { Button, Tag } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import WorkSectionHeading from '../../erp/components/WorkSectionHeading.jsx'
import { designSourceSearch } from '../config/devUIDesignReading.mjs'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { ProgressIdentity, ProgressDocumentStatus, ProgressDue, ProgressOrderDelivery, ProgressDelivery, ProgressMetrics, ProgressAttention, ProgressMaterials } from '../../erp/components/business-visualizations/ProgressCompactContent.jsx'
import '../../erp/styles/app/progress-board.css'
import '../../erp/mobile/mobileProgress.css'
import { WorkflowTaskAssociation } from '../../erp/components/workflow/WorkflowTaskIdentity.jsx'
import WorkflowTaskTiming from '../../erp/components/workflow/WorkflowTaskTiming.jsx'
import { taskBoardStatusTags } from '../../erp/utils/workflowTaskStatusTags.mjs'
import { getWorkflowTaskEventStatusLabel } from '../../erp/utils/workflowTaskEventPresentation.mjs'
import { DESIGN_TASKS, DESIGN_TASK_GROUPS, DESIGN_TASK_NOW, DESIGN_PROGRESS, DESIGN_PROGRESS_MATERIALS, designTaskPresentation, getWorkCenterDesignTopic } from '../config/devWorkCenterDesign.mjs'
import '../styles/dev-work-center-design.css'

function Point({ id, marked = false, children, topic, selected, select, className = '' }) {
  const index = topic.points.findIndex((item) => item.key === id)
  return (
    <div className={`erp-wc-point ${selected === id ? 'is-selected' : ''} ${className}`} data-design-point={id}>
      {marked ? <button type="button" className="erp-wc-marker" aria-label={`${index + 1} ${topic.points[index].title}`} aria-pressed={selected === id} onClick={() => select(id)}>{index + 1}</button> : null}
      {children}
    </div>
  )
}

function TaskCards({ point, mobile }) {
  const [group, setGroup] = useState('common')
  const cards = DESIGN_TASKS.filter((task) => task.group === group).map((task, index) => {
    const item = designTaskPresentation(task)
    const blocked = task.task_status_key === WorkflowTaskStatus.BLOCKED
    const status = <Tag color={blocked ? 'error' : undefined}>{blocked ? '受阻' : getWorkflowTaskEventStatusLabel(task.task_status_key)}</Tag>
    const heading = point('identity', <span className="erp-wc-task-badges"><strong className="erp-wc-task-title">{item.title}</strong></span>, index === 0)
    const association = point('references', <span className={`erp-task-identity erp-task-identity--compact${mobile ? '' : ' erp-task-identity--card erp-task-identity--table'}`}><WorkflowTaskAssociation task={task} heading={mobile ? null : heading} /></span>, index === 0)
    const responsibility = <span>{item.responsibility}</span>
    const reason = blocked ? <p className="erp-wc-danger">受阻原因：{task.reason}</p> : null
    const deadline = <WorkflowTaskTiming task={task} includeKeys={['due', 'ended']} nowMs={DESIGN_TASK_NOW} />
    const source = item.available ? item.source : '生产工序批次'
    if (mobile) {
      return (
        <BusinessCard mobile compact as="article" className="erp-wc-task-card" key={task.id} data-design-task-case={task.id}>
          {point('identity', <BusinessCard.Heading className="erp-task-identity__card-heading"><strong className="erp-wc-task-title">{item.title}</strong><span className="erp-wc-task-badges">{status}</span></BusinessCard.Heading>, index === 0)}
          {association}
          {point('responsibility', <span className="erp-wc-secondary erp-wc-source">{source}</span>)}
          {reason ? point('attention', reason) : null}
          <BusinessCard.Footer className="erp-wc-card-footer">
            {point('responsibility', responsibility, index === 0)}
            {point('attention', deadline, index === 0)}
          </BusinessCard.Footer>
        </BusinessCard>
      )
    }
    return (
      <tr key={task.id} className="erp-task-table-row" data-design-task-case={task.id}>
        <td>{association}{point('responsibility', <span>{source}</span>)}</td>
        <td>{point('attention', deadline)}</td>
        <td>{point('attention', <span className="erp-wc-task-badges">{taskBoardStatusTags(task, DESIGN_TASK_NOW, false).map((tag) => <Tag key={tag.key} color={tag.color}>{tag.label}</Tag>)}</span>, index === 0)}</td>
        <td>{reason ? point('attention', reason) : '—'}</td>
        <td>{point('responsibility', responsibility, index === 0)}</td>
      </tr>
    )
  })
  return <div className="erp-wc-task-examples"><FilterChipGroup aria-label="任务样例分组" value={group} options={DESIGN_TASK_GROUPS} onChange={setGroup} />{mobile ? <div className="erp-wc-card-list">{cards}</div> : <div className="erp-wc-table-wrap"><table className="erp-wc-task-table" data-table-lines="fixed" aria-label="电脑版任务列表样例"><thead><tr><th>任务与关联内容</th><th>任务时间</th><th>状态</th><th>说明</th><th>岗位与办理人</th></tr></thead><tbody>{cards}</tbody></table></div>}</div>
}

function ProgressCards({ point, mobile }) {
  const snapshotAt = '2026-10-21'
  const renderRow = (item) => {
    const marked = item === DESIGN_PROGRESS[0]
    const attention = point('details', <ProgressAttention row={item} access={{ tasks: true }} compact={mobile} showOwnerWithoutTasks={mobile} />, marked)
    if (mobile) {
      return (
        <BusinessCard
          mobile
          as="article"
          key={item.key}
          className="mobile-progress-card erp-wc-progress-card"
          contentClassName="mobile-progress-card-main"
          actions={<div className="mobile-progress-task-entry mobile-progress-task-entry--empty">{attention}</div>}
        >
          {point('identity', <span className="mobile-progress-card-identity"><ProgressIdentity row={item} /></span>, marked)}
          {point('quantity', <ProgressMetrics row={item} snapshotAt={snapshotAt} />, marked)}
        </BusinessCard>
      )
    }
    const order = item.view === 'orders'
    return (
      <article key={item.key} className="erp-wc-progress-fields">
        {point('identity', <ProgressIdentity row={item} showStatus={false} />, marked)}
        <div className="erp-wc-progress-date">
          <ProgressDocumentStatus status={item.status} />
          <ProgressDue row={item} snapshotAt={snapshotAt} showLabel />
        </div>
        {point('quantity', order ? <ProgressOrderDelivery row={item} /> : (
          <>
            <span>当前工序 · {item.current_operation}</span>
            <ProgressDelivery row={item} showProgress />
          </>
        ), marked)}
        {attention}
      </article>
    )
  }
  return (
    <div className="erp-wc-progress-examples">
      {mobile ? <div className="erp-wc-card-list">{DESIGN_PROGRESS.map(renderRow)}</div> :
        ['orders', 'production'].map((view) => (
          <section key={view}>
            <h3>{view === 'orders' ? '订单交付' : '生产执行'}</h3>
            {DESIGN_PROGRESS.filter((item) => item.view === view).map(renderRow)}
          </section>
        ))}
      <section className="erp-wc-card-list">
        <h3>领料核对</h3>
        {point('materials', <ProgressMaterials data={DESIGN_PROGRESS_MATERIALS} />, true)}
      </section>
    </div>
  )
}

function TaskContext() {
  return <><strong>准备并办理发货</strong><span className="erp-wc-secondary">示例毛绒狐狸 · DEMO-CP-001</span><span>出货单 · DEMO-CK-001</span><span>示例员工（业务） · 截止 10 月 22 日 17:00</span></>
}

const TRACKING_CASES = [
  { id: '001', name: '出货财务审批', state: '已完成', completed: true },
  { id: '002', name: '出货资料核对与发货安排', state: '待处理' },
]

function TrackingExample({ mobile, point, selectedPoint }) {
  const [source, setSource] = useState('list')
  const [record, setRecord] = useState(() => TRACKING_CASES[selectedPoint === 'footer' ? 1 : 0])
  const [access, setAccess] = useState('可办理')
  const [screen, setScreen] = useState('flow')
  const [refreshes, setRefreshes] = useState(0)
  const split = !mobile && source === 'list'
  const { completed } = record
  const action = completed || access === '仅摘要' ? null : access === '仅查看' ? '查看任务' : `去处理${record.name}`
  const onTask = screen === 'task'
  const showSource = screen === 'source'
  const trigger = useRef(null)
  const returnFocus = useRef(null)
  const enter = (next, event) => {
    trigger.current = event.currentTarget
    setScreen(next)
  }
  useEffect(() => {
    if (screen === 'flow') {
      trigger.current?.focus({ preventScroll: true })
      trigger.current = null
    } else returnFocus.current?.focus({ preventScroll: true })
  }, [screen])
  useEffect(() => {
    setScreen('flow')
  }, [mobile, selectedPoint])
  const choose = (next) => {
    if (record !== next) setAccess('可办理')
    setRecord(next)
    setRefreshes(0)
    setScreen('flow')
  }
  const list = (
    <Directory title={<strong>流程清单</strong>} aria-label="示例流程清单">
      {TRACKING_CASES.map((item) => (
        <DirectoryItem key={item.id} aria-current={item === record ? 'true' : undefined} onClick={() => choose(item)}>
          <span>{item.name}<small className="erp-wc-secondary">{item.state} · {item.id}</small></span>
        </DirectoryItem>
      ))}
    </Directory>
  )
  return (
    <div className="erp-wc-sample-stack">
      <Segmented
        aria-label="流程详情来源"
        value={source}
        options={[{ value: 'list', label: mobile ? '从列表进入' : '列表分栏' }, { value: 'task', label: '从任务进入' }]}
        onChange={(value) => { setSource(value); setScreen('flow') }}
      />
      {!completed && !showSource && (
        <Segmented
          aria-label="当前任务权限"
          value={access}
          options={['可办理', '仅查看', '仅摘要']}
          onChange={(value) => { setAccess(value); setScreen('flow') }}
        />
      )}
      <div className="erp-wc-tracking" data-split={split}>
        {split && list}
        <div className="erp-wc-track-detail" hidden={showSource || onTask}>
          {!split && (
            <div className="erp-wc-track-title">
              <ToolbarButton icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={(event) => enter('source', event)}>
                {source === 'task' ? '返回任务' : '返回列表'}
              </ToolbarButton>
              <strong>流程详情</strong>
            </div>
          )}
          <div className="erp-wc-track-scroll" key={record.id} role="region" aria-label="流程进度与记录">
            {point(
              'summary',
              <>
                <div className="erp-wc-card-head"><strong>{record.name} · DEMO-LC-{record.id}</strong><Tag>{record.state}</Tag></div>
                <span>出货单 · DEMO-CK-{record.id}</span><span>{completed ? '财务 · 示例员工' : '业务 · 未指派'}</span>
                <span className="erp-wc-secondary">由示例发起人于 10 月 20 日发起</span>
              </>,
              true
            )}
            {point(
              'flow',
              <>
                <WorkSectionHeading flat icon={ForkOutlined} title="任务进度" />
                <span>本次流程 · {completed ? '出货财务放行 · 正常结束' : `${record.name} · 进行中`}</span>
                <ol className="erp-wc-chain"><li>出货财务审批 · 已完成</li><li>{completed ? '财务放行 · 已完成' : `${record.name} · ${record.state}`}</li></ol>
                <WorkSectionHeading flat icon={ApartmentOutlined} title="相关工作" />
                <strong>待办 1 · 受阻 0 · 已处理 0</strong>
                <span className="erp-wc-secondary">当前账号可见</span><span>发货办理 · 业务 · 未指派</span>
              </>,
              true
            )}
            {!mobile && point('footer', (
              <div className="erp-wc-track-actions">
                {action ? <Button type={access === '可办理' ? 'primary' : 'default'} onClick={(event) => enter('task', event)}>{action}</Button>
                  : <span>{completed ? '本次流转已结束' : '仅可查看事项摘要'}</span>}
              </div>
            ), true)}
            {point('history', <><WorkSectionHeading flat icon={HistoryOutlined} title="本任务处理记录">2 条</WorkSectionHeading><span>{completed ? '10:26 · 示例员工 · 审批通过' : '10:26 · 业务 · 等待接手'}</span><span>09:00 · 任务进入{completed ? '财务' : '业务'}岗位</span><WorkSectionHeading flat icon={FileDoneOutlined} title="单据状态记录">1 条</WorkSectionHeading><span>09:00 · 出货单已提交</span></>, true)}
          </div>
          {mobile && point(
            'footer',
            <>
              {refreshes > 0 && <small role="status">示例进度已刷新 {refreshes} 次</small>}
              <div className="erp-wc-track-actions">
                <Button icon={<ReloadOutlined />} onClick={() => setRefreshes((count) => count + 1)}>刷新进度</Button>
                {action && <Button type={access === '可办理' ? 'primary' : 'default'} onClick={(event) => enter('task', event)}>{action}</Button>}
              </div>
            </>,
            true
          )}
        </div>
        {screen !== 'flow' && (
          <div className="erp-wc-sample-panel">
            <Button ref={returnFocus} icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={() => setScreen('flow')}>
              {onTask ? '返回流程' : '查看流程详情'}
            </Button>
            {showSource && source === 'list' ? list : (
              <>
                <strong>{record.name} · DEMO-LC-{record.id}</strong>
                <span>{onTask ? access : '来源任务'} · {record.state}</span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Scene({ topic, mobile, point, selectedPoint }) {
  switch (topic.key) {
    case 'task-cards': return <TaskCards point={point} mobile={mobile} />
    case 'task-handling': return <div className="erp-wc-sample-panel"><div className="erp-wc-sample-tabs"><strong>任务详情</strong><span>同单关联</span><span>处理记录</span>{!mobile && <span>展开宽屏</span>}</div>{point('context', <><WorkSectionHeading flat icon={ProfileOutlined} title="任务概况" /><TaskContext /></>, true)}{point('action', <><WorkSectionHeading flat icon={FormOutlined} title="任务处理" /><span className="erp-wc-input">转交任务</span><span>转交原因 <span className="erp-wc-required">必填</span></span><p className="erp-wc-input">发货资料已核对，请业务同事继续办理。</p><span>接收人</span><span className="erp-wc-input">示例接收员工</span></>, true)}{point('submit', <><strong>确认转交前</strong><span>核对接收人、转交原因和附件</span></>, true)}</div>
    case 'work-progress': return <ProgressCards point={point} mobile={mobile} />
    case 'work-tracking': return <TrackingExample mobile={mobile} point={point} selectedPoint={selectedPoint} />
    case 'work-exceptions': return <div className="erp-wc-sample-panel">{point('reason', <><div className="erp-wc-card-head"><strong>发货资料待补齐</strong><Tag color="error">尚未解除</Tag></div><p className="erp-wc-danger">收货信息未确认，当前发货办理受阻。</p></>, true)}{point('owner', <><span>出货单 · DEMO-CK-001</span><span>业务 · 示例员工</span></>, true)}{point('recovery', <><strong>处理记录</strong><span>10:26 · 已联系业务核对收货信息</span><span className="erp-wc-secondary">补齐资料，由有权限的责任人核对解除条件。</span></>, true)}</div>
    case 'work-results': return <div className="erp-wc-sample-panel">{point('result', <><strong>暂时无法确认是否处理成功</strong><span>请先核对本次结果。</span></>, true)}{point('effect', <><TaskContext /><div className="erp-wc-divider" /><span>本次申请：转交任务</span><span className="erp-wc-secondary">当前回执不能证明业务结果已生效。</span></>, true)}{point('next', <><strong>下一步 · 核对结果</strong><span>先查任务状态和处理记录，避免重复提交。</span></>, true)}</div>
    case 'work-overview': return (
      <div className="erp-wc-sample-panel">
        {point(
          'mobile-risk',
          <>
            <strong>{mobile ? '手机任务管理' : '任务管理'} · 风险</strong>
            <span>风险事项 14 · 含已超时和受阻任务</span>
            <span className="erp-wc-secondary">单项任务的「相关工作」只统计其他可见任务。</span>
          </>,
          true
        )}
        {mobile && <span>点销售订单或材料卡片核对明细。收付款先选期间，再点币种下的已入账收款或付款。</span>}
        {point('counts', <><div className="erp-wc-metrics"><span><strong>19</strong>待我处理</span><span><strong>3</strong>待我审批</span><span><strong>14</strong>风险事项</span></div><span className="erp-wc-secondary">待我处理可能同时属于审批与风险范围</span></>, true)}
        {point('calendar', <><strong>2026 年 10 月</strong><div className="erp-wc-calendar"><span>19</span><strong>20</strong><span>21</span></div><strong>10 月 20 日 · 3 项任务</strong><span>1 项受阻 · 2 项待处理</span><span className="erp-wc-secondary">按任务截止日期组织</span></>, true)}
      </div>
    )
    case 'mobile-entry': return (
      <div className="erp-wc-sample-panel">
        {point('account', <><strong>示例管理员</strong><span>所属岗位 · 业务</span></>, true)}
        {point('entry', (
          <>
            <div className="erp-wc-profile-row"><span>任务查看范围</span><span>仓库 ›</span></div>
            <div className="erp-wc-profile-row"><span>登录手机号</span><span>138 **** 2680 ›</span></div>
            <div className="erp-wc-profile-row"><span>修改密码</span><span>›</span></div>
            <div className="erp-wc-profile-row"><span>登录设备</span><span>2 个登录 ›</span></div>
            <div className="erp-wc-profile-row"><span>显示设置</span><span>浅色 · 藕紫 ›</span></div>
            {['隐私与使用规则', '关于系统', '切换至电脑版'].map((label) => (
              <div key={label} className="erp-wc-profile-row"><span>{label}</span><span>›</span></div>
            ))}
            <div className="erp-wc-profile-row">退出登录</div>
          </>
        ), true)}
      </div>
    )
    default: return null
  }
}

export default function DevWorkCenterDesign({ topic: entry, active = true, initialPoint, rationale }) {
  const [params, setParams] = useSearchParams()
  const topic = getWorkCenterDesignTopic(entry.key, params.get('page') === 'mobile-tasks')
  const location = useLocation()
  const { state } = location
  const root = useRef(null)
  const mobile = topic.devices.length === 1 || params.get('page') === 'mobile-tasks'
  const selected = topic.points.find((item) => item.key === (params.get('point') || initialPoint)) || topic.points[0]
  const index = topic.points.indexOf(selected)
  const origin = useRef(null)
  const update = (patch) => {
    const next = new URLSearchParams(designSourceSearch(location))
    Object.entries(patch).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key))
    setParams(next, { state, preventScrollReset: true })
  }
  useEffect(() => {
    if (active && params.has('point') && !topic.points.some((item) => item.key === params.get('point'))) {
      const next = new URLSearchParams(params)
      next.delete('point')
      setParams(next, { replace: true, state })
    }
  }, [active, params, setParams, state, topic])
  const select = (key, from = 'sample') => {
    origin.current = from
    if (key === selected.key) {
      root.current?.querySelector(from === 'sample' ? '.erp-wc-explanation' : `[data-design-point="${key}"]:has(> .erp-wc-marker)`)?.scrollIntoView({ block: 'nearest' })
    }
    update({ point: key === topic.points[0].key && !initialPoint ? '' : key })
  }
  useEffect(() => {
    if (!origin.current) return
    root.current?.querySelector(origin.current === 'sample' ? '.erp-wc-explanation' : `[data-design-point="${selected.key}"]:has(> .erp-wc-marker)`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    origin.current = null
  }, [selected.key])
  const point = (id, children, marked = false) => <Point key={id} id={id} marked={marked} topic={topic} selected={selected.key} select={select}>{children}</Point>
  return (
    <section ref={root} className="erp-design-work-center" aria-label="工作中心界面说明" data-design-topic={topic.key} data-design-device={mobile ? 'mobile' : 'desktop'}>
      <div className="erp-wc-heading">
        <header>
          <h2>{initialPoint === 'footer' ? '流程详情的返回与操作' : topic.title}</h2>
          {!initialPoint && <p>{topic.description}</p>}
        </header>
        {topic.devices.length > 1 && (
          <Segmented
            aria-label="说明设备"
            value={mobile ? 'mobile' : 'desktop'}
            options={[{ value: 'desktop', label: '电脑版' }, { value: 'mobile', label: '手机版' }]}
            onChange={(value) => update({ page: value === 'mobile' ? 'mobile-tasks' : '' })}
          />
        )}
      </div>
      <div className="erp-wc-layout">
        <figure className={`erp-wc-figure ${mobile ? 'is-mobile' : ''}`} aria-label="界面信息示意">
          <Scene topic={topic} mobile={mobile} point={point} selectedPoint={selected.key} />
          <figcaption>示例数据 · 点击编号看含义与布局原因</figcaption>
        </figure>
        <aside className="erp-wc-explanation" aria-label="当前界面解释">
          <nav className="erp-wc-point-nav" aria-label="查看说明位置">
            {topic.points.map((item, number) => (
              <button key={item.key} type="button" aria-label={`${number + 1} ${item.title}`} aria-pressed={selected.key === item.key} onClick={() => select(item.key, 'explanation')}>{number + 1}</button>
            ))}
          </nav>
          <div aria-live="polite">
            <h3>{index + 1} {selected.title}</h3>
            {rationale ? <p>{selected.why}</p> : (
              <>
                <p>{selected.shows}</p>
                <h4>什么时候变化</h4>
                <p>{selected.when}</p>
              </>
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}

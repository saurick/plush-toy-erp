import React, { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Calendar, Steps, Tag, Timeline, Typography } from 'antd'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import OverlayScopeProvider from '@/common/components/overlay/OverlayScopeProvider.jsx'
import AppTable from '@/common/components/table/AppTable'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_VISUALIZATION_ROUTE, DEV_WORKBENCH_AREA_KEYS, DEV_WORKSPACE_NAV_ITEMS } from '../config/devRoutes.mjs'
import { resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import useDevVisualizationInspection from '../hooks/useDevVisualizationInspection.js'
import GraphExample from './DevVisualizationGraphExample.jsx'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'

const { Text } = Typography
const DocumentExample = lazy(() => import('./DevVisualizationDocumentExample.jsx'))
const SourcePickerExample = lazy(() => import('./DevUISourceExamples.jsx'))
const ReplaySequenceExample = lazy(() => import('./DevVisualizationSequenceExample.jsx'))
const ProductionStateExample = lazy(() => import('./DevVisualizationDiagramExamples.jsx').then((module) => ({ default: module.ProductionStateExample })))
const ArchitectureDependencyExample = lazy(() => import('./DevVisualizationDiagramExamples.jsx').then((module) => ({ default: module.ArchitectureDependencyExample })))
const PurchaseEntityExample = lazy(() => import('./DevVisualizationDiagramExamples.jsx').then((module) => ({ default: module.PurchaseEntityExample })))

const RECEIPT_RULE = {
  direction: 'LR',
  nodes: [
    { key: 'receipt', diagramType: 'business_action', domain: 'inventory', label: '仓库登记到货', description: '按实际到货登记采购行。' },
    { key: 'quality', diagramType: 'rule', domain: 'quality', label: '核对本行质检', description: '按收货行核对质量结论。' },
    { key: 'inbound', diagramType: 'business_action', domain: 'inventory', label: '仓库确认入库', description: '通过本行质量门禁并确认后，才形成实际入库。' },
    { key: 'waiting', diagramType: 'rule', risk: true, label: '本行暂不入库', description: '品质完成本行检验后，再按正式结论判断。本行待检期间，已通过的其他行可以先办入库。' },
    { key: 'rejected', diagramType: 'business_action', domain: 'purchase', risk: true, label: '采购办理处置', description: '采购联系供应商退厂或补换。原收货行继续保留拒收结论。' },
    { key: 'replacement', diagramType: 'business_action', domain: 'quality', label: '补换到货重新检验', description: '仓库按原处置引用登记一条新收货行，品质对新到货重新检验。' },
  ],
  edges: [
    { from: 'receipt', to: 'quality', description: '登记实际到货后，品质按收货行完成来料检验。' },
    { from: 'quality', to: 'inbound', label: '合格或允许让步', condition: '本行通过质量门禁后，由仓库确认入库。' },
    { from: 'quality', to: 'waiting', label: '待检', condition: '本行尚无正式检验结论，继续等待品质办理。', branch: true },
    { from: 'waiting', to: 'quality', label: '品质登记检验结论', condition: '按品质记录的本行结论重新判断是否可以入库。', branch: true },
    { from: 'quality', to: 'rejected', label: '拒收', condition: '本行不合格，交采购按原收货行办理退厂或补换。', branch: true },
    { from: 'rejected', to: 'replacement', label: '补换材料再次到货', condition: '仓库登记新到货，由品质重新检验。原拒收结论继续保留。', branch: true },
  ],
}
const areas = DEV_WORKSPACE_NAV_ITEMS.filter((item) => item.key !== DEV_WORKBENCH_AREA_KEYS.overview)
const visualizationEntry = resolveDevWorkspaceTool(DEV_VISUALIZATION_ROUTE).tool
const WORKBENCH_TREE = {
  direction: 'TB',
  nodes: [
    { key: 'root', label: '研发效能工作台', description: '按各责任区的主要任务分类。' },
    ...areas.map(({ key, label, description }) => ({ key, label, description })),
    { key: visualizationEntry.key, label: visualizationEntry.label, description: visualizationEntry.description },
  ],
  edges: [
    ...areas.map(({ key }) => ({ from: 'root', to: key })),
    { from: visualizationEntry.areaKey, to: visualizationEntry.key },
  ],
}

function ReceiptRuleExample({ title, onNavigate }) {
  return (
    <GraphExample
      flow={RECEIPT_RULE}
      initial="inbound"
      title={title}
      description="规则示例"
      legend="实线表示正常办理，虚线表示待检、拒收和后续恢复。点连线标签可查看对应条件。"
      actions={<Button type="link" size="small" data-visualization-focus="receipt-progress" onClick={(event) => onNavigate('progress', 'events', event)}>看这笔进度</Button>}
      footer={<Link to={DEV_FLOW_EXPLORER_ROUTE}>在流程探索查看泳道</Link>}
    />
  )
}

function WorkbenchTreeExample({ title }) {
  return <GraphExample flow={WORKBENCH_TREE} initial={visualizationEntry.key} title={title} legend="连线表示归属。研发资源中的文档与规范可查项目图例。" relationships />
}

const TRACE_ITEMS = [
  { color: 'var(--erp-visual-success-text)', children: <Text strong>09:10 · 仓库登记到货</Text> },
  { color: 'var(--erp-visual-success-text)', children: <><Text strong>10:25 · 来料质检</Text><p>该行合格。</p></> },
  { color: 'gray', children: <><Text strong>当前 · 仓库确认入库</Text><p>待办理 · 尚无入库结果。</p></> },
]

function ReceiptProgressExample({ onNavigate }) {
  return (
    <WorkbenchSection
      flat
      description="模拟记录"
      actions={<Button type="link" size="small" data-visualization-focus="receipt-rule" onClick={(event) => onNavigate('flow', 'branch', event)}>看收货规则</Button>}
    >
      <Timeline className="erp-dev-visualization__trace" items={TRACE_ITEMS} />
    </WorkbenchSection>
  )
}

function useExampleInspection(initial) {
  const { current, selected, select, preview, readout } = useDevVisualizationInspection(initial)
  return {
    current,
    readout,
    mark: (item) => ({
      ...preview(item),
      'aria-pressed': selected === item,
      onClick: () => select(item),
    }),
  }
}

const ORDER_STAGES = [
  { label: '订单受理', state: '已完成', status: 'finish', detail: '受理已完成，可根据正式订单安排后续工作。' },
  { label: '工程资料', state: '已完成', status: 'finish', detail: '本例已备齐产品与用料资料。' },
  { label: '采购与收货', state: '待确认入库', status: 'process', detail: '该行质检已通过，下一步由仓库确认入库。' },
  { label: '生产与成品质检', state: '待推进', status: 'wait', detail: '等待本例的备料条件满足。' },
  { label: '出货', state: '待推进', status: 'wait', detail: '按出货条件和单据结果核对。' },
]
const ORDER_CURRENT = ORDER_STAGES.findIndex(({ status }) => status === 'process')

function StagesExample() {
  const { current, mark, readout } = useExampleInspection(ORDER_STAGES[ORDER_CURRENT])
  return (
    <WorkbenchSection flat description="模拟记录">
      <Steps
        current={ORDER_CURRENT}
        direction="vertical"
        size="small"
        items={ORDER_STAGES.map((stage) => ({
        title: <Button type="text" size="small" {...mark(stage)}>{stage.label}</Button>,
        description: stage.state,
        status: stage.status,
      }))}
      />
      <p className="erp-dev-visualization__readout" role="status" {...readout}>{current.label} · {current.state}：{current.detail}</p>
    </WorkbenchSection>
  )
}

const CI_JOBS = [
  { key: 'prepare', label: '准备', ready: 0, start: 0, end: 2 },
  { key: 'frontend', label: '前端检查', ready: 2, start: 2, end: 6 },
  { key: 'backend', label: '服务端检查', ready: 2, start: 3, end: 5 },
  { key: 'summary', label: '汇总', ready: 6, start: 6, end: 8 },
]
const CI_TOTAL = Math.max(...CI_JOBS.map((item) => item.end))
const CI_TICKS = Array.from({ length: 5 }, (_, index) => CI_TOTAL * index / 4)

function TimingSegment({ from, to, total, waiting = false }) {
  return (
    <span
      data-waiting={waiting || undefined}
      style={{
        '--dev-example-offset': `${100 * from / total}%`,
        '--dev-example-duration': `${100 * (to - from) / total}%`,
      }}
    />
  )
}

function TimeTracks({ rows, ticks, total, initial, axisLabel, describe, schedule = false }) {
  const { current, mark, readout } = useExampleInspection(initial)
  return (
    <div className="erp-dev-visualization__lanes">
      <div className="erp-dev-visualization__lane-axis" data-schedule={schedule || undefined}>
        <span>任务</span>
        <div aria-label={axisLabel}>{ticks.map((tick) => <span key={tick}>{tick}</span>)}</div>
      </div>
      {rows.map((item) => (
        <button
          key={item.key}
          type="button"
          className="erp-dev-visualization__lane"
          {...mark(item)}
        >
          <span>{item.label}</span>
          <span className="erp-dev-visualization__track" aria-hidden="true">
            {item.ready < item.start ? <TimingSegment from={item.ready} to={item.start} total={total} waiting /> : null}
            <TimingSegment from={item.start} to={item.end} total={total} />
          </span>
        </button>
      ))}
      <p className="erp-dev-visualization__readout" role="status" {...readout}>{current.label}：{describe(current)}</p>
    </div>
  )
}

function describeTiming({ ready, start, end }) {
  const wait = start - ready
  return `等待 ${wait} 分钟，执行 ${end - start} 分钟（第 ${start}–${end} 分钟）。`
}

function TimingLanesExample() {
  return (
    <WorkbenchSection flat description={`模拟记录 · 自准备开始到汇总结束共 ${CI_TOTAL} 分钟`}>
      <div className="erp-dev-visualization__lane-legend"><span data-waiting>等待</span><span>执行</span></div>
      <TimeTracks
        rows={CI_JOBS}
        total={CI_TOTAL}
        initial={CI_JOBS[1]}
        axisLabel="开始后的分钟数"
        ticks={CI_TICKS.map((tick) => tick === CI_TOTAL ? `${tick} 分` : tick)}
        describe={describeTiming}
      />
      <p>前端与服务端检查并行。总耗时从同一时间轴读取。</p>
    </WorkbenchSection>
  )
}

const SCHEDULE_DAYS = [12, 13, 14, 15, 16]
const SCHEDULE = [
  { key: 'cut-main', label: '主单裁剪', start: 0, end: 3, resource: '裁床 A' },
  { key: 'cut-extra', label: '补单裁剪', start: 2, end: 4, resource: '裁床 A' },
  { key: 'sew', label: '缝制排班', start: 3, end: 5, resource: '缝制线 B' },
]

function describeSchedule({ start, end, resource }) {
  return `${resource}，计划 11 月 ${SCHEDULE_DAYS[start]}–${SCHEDULE_DAYS[end - 1]} 日。`
}

function ScheduleExample() {
  return (
    <WorkbenchSection flat description="11 月 12–16 日 · 模拟计划">
      <TimeTracks
        rows={SCHEDULE}
        total={SCHEDULE_DAYS.length}
        initial={SCHEDULE[0]}
        axisLabel="11 月日期"
        ticks={SCHEDULE_DAYS}
        describe={describeSchedule}
        schedule
      />
      <p>主单和补单在 14 日都使用裁床 A。是否冲突还需核对当天可用产能。</p>
    </WorkbenchSection>
  )
}

const SAMPLE_DAY = dayjs('2026-11-13')
const SAMPLE_TODAY = dayjs('2026-11-12')
const SAMPLE_TODAY_KEY = SAMPLE_TODAY.format('YYYY-MM-DD')
const TASKS = [
  { key: 'count', date: '2026-11-11', title: '登记到货点数', role: '仓库' },
  { key: 'production', date: '2026-11-13', title: '确认生产任务', role: '生产' },
  { key: 'inbound', date: '2026-11-13', title: '复核入库单', role: '仓库' },
  { key: 'due', date: '2026-11-16', title: '核对订单交期', role: '跟单' },
  { key: 'receipt', date: '2026-11-19', title: '确认收货明细', role: '采购' },
  { key: 'material', date: null, title: '补齐用料资料', role: '工程' },
]
const UNDATED = TASKS.filter((item) => !item.date)
const OVERDUE = TASKS.filter((item) => item.date && item.date < SAMPLE_TODAY_KEY)

function renderCalendarHeader({ value, onChange }) {
  return (
    <div className="erp-dev-visualization__calendar-header">
      <strong aria-live="polite">{value.format('YYYY 年 M 月')}</strong>
      <div>
        <Button size="small" aria-label="上个月" icon={<LeftOutlined />} onClick={() => onChange(value.subtract(1, 'month').startOf('month'))} />
        <Button size="small" aria-label="下个月" icon={<RightOutlined />} onClick={() => onChange(value.add(1, 'month').startOf('month'))} />
        <Button size="small" onClick={() => onChange(SAMPLE_DAY)}>回到示例月</Button>
      </div>
    </div>
  )
}

const TASK_COLUMNS = [
  { title: '待办事项', dataIndex: 'title', rowScope: 'row' },
  { title: '负责岗位', dataIndex: 'role' },
  { title: '截止日期', dataIndex: 'date', render: (value) => value ?? '未设日期' },
]

function TaskDetailsExample({ onNavigate }) {
  return (
    <WorkbenchSection
      flat
      description="模拟待办 · 每行一项，含未设截止日期的待办"
      actions={<Button type="link" size="small" data-visualization-focus="show-calendar" onClick={(event) => onNavigate('planning', 'calendar', event)}>看待办日历</Button>}
    >
      <AppTable size="small" pagination={false} columns={TASK_COLUMNS} dataSource={TASKS} />
    </WorkbenchSection>
  )
}

function CalendarExample({ onNavigate }) {
  const [date, setDate] = useState(SAMPLE_DAY)
  const [scope, setScope] = useState('date')
  const dateKey = date.format('YYYY-MM-DD')
  const month = date.format('YYYY-MM')
  const current = scope === 'overdue' ? OVERDUE : scope === 'undated' ? UNDATED :
    TASKS.filter((item) => item.date === dateKey)
  const heading = scope === 'overdue' ? '已逾期待办（所有月份）' : scope === 'undated' ? '未设置截止日期' : `${date.format('M 月 D 日')}到期`
  const renderDay = useCallback((value) => {
    const key = value.format('YYYY-MM-DD')
    const count = TASKS.filter((item) => item.date === key).length
    return (
      <button
        type="button"
        className="erp-dev-visualization__calendar-day"
        aria-label={`${value.format('M 月 D 日')}，${count} 项待办`}
        aria-pressed={scope === 'date' && key === dateKey}
        data-reference={key === SAMPLE_TODAY_KEY || undefined}
        data-outside={!key.startsWith(month) || undefined}
      >
        <span className="erp-dev-visualization__calendar-number">{value.date()}</span>
        {count ? <small>{count} 项</small> : null}
      </button>
    )
  }, [dateKey, month, scope])
  const select = (value) => {
    setDate(value)
    setScope('date')
  }
  return (
    <WorkbenchSection
      flat
      description={`模拟待办 · 逾期以 ${SAMPLE_TODAY.format('YYYY 年 M 月 D 日')}为基准`}
      actions={<Button type="link" size="small" data-visualization-focus="show-task-details" onClick={(event) => onNavigate('tables', 'details', event)}>看待办明细</Button>}
    >
      <div className="erp-dev-visualization__calendar">
        <section aria-label="待办日历">
          <Calendar
            fullscreen={false}
            value={date}
            mode="month"
            onSelect={select}
            headerRender={renderCalendarHeader}
            fullCellRender={renderDay}
          />
        </section>
        <WorkbenchSection flat title={heading} headingLevel={3} tools={<Text type="secondary" role="status">{current.length} 项待办</Text>}>
          <div className="erp-dev-visualization__calendar-actions">
            <Button size="small" aria-pressed={scope === 'overdue'} onClick={() => setScope('overdue')}>已逾期 {OVERDUE.length}</Button>
            <Button size="small" aria-pressed={scope === 'undated'} onClick={() => setScope('undated')}>未设日期 {UNDATED.length}</Button>
          </div>
          {current.length ? (
            <ul className="erp-dev-visualization__tasks">
              {current.map((item) => (
                <li key={item.key}>
                  <strong>{item.title}</strong>
                  <Text type="secondary">{item.role}{scope === 'overdue' ? ` · ${item.date} 截止` : ''}</Text>
                </li>
              ))}
            </ul>
          ) : <AppEmpty description="所选范围没有示例待办" />}
        </WorkbenchSection>
      </div>
    </WorkbenchSection>
  )
}

const PRINT_STEPS = [
  { title: '选择采购合同模板', description: '右侧切到所选模板。' },
  { title: '查看分区编号', description: '核对各处填什么。' },
  { title: '打开编辑与打印', description: '进入所选模板工作区。' },
]

function StepsExample() {
  return (
    <WorkbenchSection flat description="操作示例">
      <Steps current={-1} direction="vertical" size="small" items={PRINT_STEPS} />
    </WorkbenchSection>
  )
}

function InteractionExample() {
  return (
    <WorkbenchSection flat description="共享控件 · 本地虚构清单">
      <SourcePickerExample appendSelection />
    </WorkbenchSection>
  )
}

const DELIVERIES = [
  { key: 'on-time', label: '按期', quantity: 8 },
  { key: 'late', label: '延迟', quantity: 2 },
]
const DELAY_DISTRIBUTION = [
  { key: 'one-two', label: '1–2 天', quantity: 5 },
  { key: 'three-five', label: '3–5 天', quantity: 3 },
  { key: 'six-plus', label: '6 天及以上', quantity: 2 },
]

const DELIVERY_BASIS = '每单只有一个约定交期，按实际交齐日归入统计期。实际交齐日未超过约定交期算按期。'

function CategoryChart({ rows, period, groupLabel, basis }) {
  const [view, setView] = useState('chart')
  const { current, mark, readout } = useExampleInspection(rows[0])
  const total = rows.reduce((sum, item) => sum + item.quantity, 0)
  const share = (item) => item.quantity * 100 / total
  const columns = [
    { title: groupLabel, dataIndex: 'label' },
    { title: '订单数', dataIndex: 'quantity', align: 'right', render: (value) => `${value} 单` },
    { title: '占比', key: 'share', align: 'right', render: (_, item) => `${share(item)}%` },
  ]
  return (
    <WorkbenchSection
      flat
      description={`${period} ${total} 单 · 模拟数据`}
      actions={<SlidingSegmented aria-label={`${groupLabel}查看方式`} value={view} onChange={setView} options={[{ value: 'chart', label: '图表' }, { value: 'table', label: '表格' }]} />}
    >
      {view === 'table' ? <AppTable size="small" pagination={false} columns={columns} dataSource={rows} /> : (
        <>
          {rows.map((item) => (
            <button
              key={item.key}
              type="button"
              className="erp-dev-visualization__bar"
              {...mark(item)}
            >
              <span>{item.label}</span>
              <span className="erp-dev-visualization__track" aria-hidden="true">
                <span style={{ '--dev-example-offset': '0%', '--dev-example-duration': `${share(item)}%` }} />
              </span>
              <strong>{item.quantity} 单</strong>
            </button>
          ))}
          <p className="erp-dev-visualization__readout" role="status" {...readout}>{current.label} {current.quantity} / {total} 单，占 {share(current)}%。</p>
        </>
      )}
      <p>{basis}</p>
    </WorkbenchSection>
  )
}

function ChartExample() {
  return <CategoryChart rows={DELIVERIES} period="2026 年 11 月 1–7 日 · 已交齐" groupLabel="交付结果" basis={DELIVERY_BASIS} />
}

function DistributionExample() {
  return (
    <CategoryChart
      rows={DELAY_DISTRIBUTION}
      period="2026 年 11 月 · 延迟交齐"
      groupLabel="延迟天数"
      basis="统计 11 月交齐的延迟订单，以实际交齐日晚于约定交期的天数分组。各区间占比按这批延迟订单计算。"
    />
  )
}

const WEEKLY_DELIVERIES = [
  { week: '11/2', passed: 8, total: 10 },
  { week: '11/9', passed: 9, total: 10 },
  { week: '11/16', passed: 7, total: 10 },
  { week: '11/23', passed: 10, total: 10 },
].map((item, index, rows) => ({
  ...item,
  rate: item.passed * 100 / item.total,
  x: (index + 0.5) * 100 / rows.length,
}))
const RATE_TICKS = [100, 80, 60, 40, 20, 0]
const WEEKLY_COLUMNS = [
  { title: '周起始日', dataIndex: 'week', rowScope: 'row' },
  { title: '按期交齐', dataIndex: 'passed', align: 'right', render: (n) => `${n} 单` },
  { title: '已交齐', dataIndex: 'total', align: 'right', render: (n) => `${n} 单` },
  { title: '准时率', dataIndex: 'rate', align: 'right', render: (n) => `${n}%` },
]

function TrendExample() {
  const { current, mark, readout } = useExampleInspection(WEEKLY_DELIVERIES[0])
  return (
    <WorkbenchSection flat description="2026 年 11 月 2–29 日 · 周一开始 · 模拟数据">
      <div className="erp-dev-visualization__trend" role="group" aria-label="四周准时交付率">
        <div className="erp-dev-visualization__trend-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {RATE_TICKS.map((rate) => <line key={rate} x1="0" x2="100" y1={100 - rate} y2={100 - rate} vectorEffect="non-scaling-stroke" />)}
            <polyline points={WEEKLY_DELIVERIES.map(({ x, rate }) => `${x},${100 - rate}`).join(' ')} vectorEffect="non-scaling-stroke" />
          </svg>
          {RATE_TICKS.map((rate) => (
            <span key={rate} className="erp-dev-visualization__trend-tick" style={{ '--dev-example-y': `${100 - rate}%` }}>{rate}%</span>
          ))}
          {WEEKLY_DELIVERIES.map((item) => (
            <button
              key={item.week}
              type="button"
              className="erp-dev-visualization__trend-point"
              aria-label={`${item.week} 起始周，${item.rate}%`}
              style={{ '--dev-example-x': `${item.x}%`, '--dev-example-y': `${100 - item.rate}%` }}
              {...mark(item)}
            />
          ))}
        </div>
        <div className="erp-dev-visualization__trend-weeks">
          {WEEKLY_DELIVERIES.map(({ week }) => <span key={week}>{week}</span>)}
        </div>
      </div>
      <p className="erp-dev-visualization__readout" role="status" {...readout}>{current.week} 起始周：{current.rate}%，按期 {current.passed} 单，共交齐 {current.total} 单。</p>
      <p>{DELIVERY_BASIS}</p>
      <AppTable size="small" pagination={false} rowKey="week" columns={WEEKLY_COLUMNS} dataSource={WEEKLY_DELIVERIES} />
    </WorkbenchSection>
  )
}

const DIFF_ROWS = [
  { key: 'inventory', label: '库存查询', base: '停用', candidate: '启用' },
  { key: 'notes', label: '列表备注', base: '显示', candidate: '隐藏' },
  { key: 'purchase', label: '采购管理', base: '启用', candidate: '启用' },
]
const changed = (row) => row.base !== row.candidate
const DIFF_COLUMNS = [
  { title: '对照项', dataIndex: 'label' },
  { title: '示例基线', dataIndex: 'base' },
  { title: '示例候选', dataIndex: 'candidate', render: (value, row) => changed(row) ? <Tag color="blue">{value}</Tag> : value },
  { title: '差异', key: 'difference', render: (_, row) => changed(row) ? '改值' : '无变化' },
]

function DifferenceExample() {
  const [onlyChanges, setOnlyChanges] = useState(false)
  const rows = onlyChanges ? DIFF_ROWS.filter(changed) : DIFF_ROWS
  return (
    <WorkbenchSection
      flat
      description="虚构配置值"
      actions={<Button size="small" aria-pressed={onlyChanges} onClick={() => setOnlyChanges((previous) => !previous)}>只看改动</Button>}
    >
      <AppTable size="small" pagination={false} columns={DIFF_COLUMNS} dataSource={rows} />
      <p role="status">显示 {rows.length} 项，其中 {rows.filter(changed).length} 项有变更。</p>
    </WorkbenchSection>
  )
}

const VERIFICATION_COLUMNS = [['rules', '规则检查'], ['browser', '浏览器'], ['print', '打印核对']]
const VERIFICATION_ROWS = [
  { key: 'receipt', label: '收货分支', rules: ['已通过', '样例覆盖合格、待检、拒收三个去向。'], browser: ['未验证', '还没有本轮点击各分支的记录。'], print: ['不适用', '本例没有修改打印版式。'] },
  { key: 'print', label: '打印版式', rules: ['已通过', '讲解标注不进入正式打印。'], browser: ['已通过', '点击编号联动对应区域。'], print: ['失败', '样例签字区被截断，需要重新核对。'] },
]
const RESULT_COLORS = { 已通过: 'success', 未验证: 'warning', 失败: 'error', 不适用: 'default' }

function VerificationMatrixExample() {
  const initial = VERIFICATION_ROWS[0].browser
  const { current, mark, readout } = useExampleInspection(initial)
  const columns = [
    { title: '改动项', dataIndex: 'label', rowScope: 'row' },
    ...VERIFICATION_COLUMNS.map((column) => {
      const [key, title] = column
      return {
        title,
        dataIndex: key,
        render: (cell, row) => (
          <Button type="text" size="small" aria-label={[row.label, title, cell[0]].join('，')} {...mark(cell)}>
            <Tag color={RESULT_COLORS[cell[0]]}>{cell[0]}</Tag>
          </Button>
        ),
      }
    }),
  ]
  const row = VERIFICATION_ROWS.find((item) => VERIFICATION_COLUMNS.some(([key]) => item[key] === current))
  const [, column] = VERIFICATION_COLUMNS.find(([key]) => row[key] === current)
  const [result, detail] = current
  return (
    <WorkbenchSection flat description="验证覆盖矩阵 · 模拟结果">
      <AppTable size="small" pagination={false} columns={columns} dataSource={VERIFICATION_ROWS} />
      <p className="erp-dev-visualization__readout" role="status" {...readout}>{row.label} · {column} · {result}：{detail}</p>
    </WorkbenchSection>
  )
}

function example(value, label, title, purpose, keywords, Component) {
  return { value, label, title, purpose, keywords, Component }
}

export const VISUALIZATION_EXAMPLES = Object.freeze({
  flow: [
    example('branch', '分支流程图', '采购收货：规则允许怎么走？', '判分支条件', '采购 到货 收货 质检 待检 拒收 让步', ReceiptRuleExample),
    example('state', '状态图', '生产订单允许怎样变更？', '看状态变化', '生产订单 生产工单 状态流转 关闭 取消', ProductionStateExample),
    example('sequence', '时序图', '重复确认入库的执行时序', '查请求先后', '确认入库 重试 幂等 重复确认 回执 读回 返回', ReplaySequenceExample),
  ],
  relations: [
    example('tree', '分类树', '工作台：模块归哪一类？', '分上下级', '工作台 模块 归属 树形 层级 责任区 目录', WorkbenchTreeExample),
    example('dependency', '依赖图', '业务页面依赖哪些服务？', '查服务依赖', '业务页面 架构 系统 附件 数据库 调用', ArchitectureDependencyExample),
    example('entities', '实体关系图', '采购单与入库明细怎样关联？', '看单据关联', '采购 入库明细 ER ERD 一对多 可选来源 数据关系', PurchaseEntityExample),
  ],
  progress: [
    example('events', '事件时间线', '这笔收货走到哪？', '查已发生的事', '采购 到货 质检 入库 收货进度', ReceiptProgressExample),
    example('stages', '阶段节点', '订单当前在哪一段？', '定位当前阶段', '订单阶段 生产 采购 任务 出货', StagesExample),
    example('timing', '运行耗时轨道', 'CI：哪些任务同时在跑？', '分等待与执行', 'CI 并行 持续时间 运行 耗时', TimingLanesExample),
  ],
  planning: [
    example('calendar', '待办日历', '哪天有哪些待办到期？', '查看到期日', '日程 截止 逾期 日期', CalendarExample),
    example('schedule', '排程图（甘特图）', '哪些生产安排同时占用裁床？', '对照时段重叠', 'Gantt 生产计划 冲突 裁剪 裁床 占用 资源', ScheduleExample),
  ],
  steps: [example('steps', '编号步骤', '采购合同：按什么顺序查看？', '核对操作顺序', '采购合同 打印 清单 反馈', StepsExample)],
  annotations: [example('annotations', '纸面分区', '采购合同：哪一块填什么？', '定位填写区域', '采购合同 打印 区域标注 编号 标记 模板', DocumentExample)],
  interaction: [example('picker', '来源选择', '来源选择：怎样操作和恢复？', '试选与恢复', '材料 失败 原型 弹窗 选择控件 重试 搜索', InteractionExample)],
  charts: [
    example('bars', '柱形图', '交付结果：数量差多少？', '比较数量', '柱状图 类别 交付结果 对比 按期 延迟', ChartExample),
    example('trend', '折线图', '四周的准时交付率怎么变？', '看趋势', '准时交付率 走势 按期 周变化 时间序列 准时率', TrendExample),
    example('distribution', '分布图', '延迟集中在哪个区间？', '看区间占比', '延迟天数 比例 直方 频数 分布', DistributionExample),
  ],
  tables: [
    example('diff', '配置差异', '候选配置改了什么？', '核对改动项', '对比 基线 候选 差异标注 准确值', DifferenceExample),
    example('matrix', '验证覆盖矩阵', '这轮还有什么没验证？', '查验证缺口', '测试 覆盖 已通过 未验证 失败 不适用', VerificationMatrixExample),
    example('details', '明细表', '每项待办的截止日期是哪天？', '查逐项准确值', '表格 待办 任务 岗位 截止日期 未设日期', TaskDetailsExample),
  ],
})

export function VisualizationExample({ example: { value, label, title, Component }, active, mounted, tabbed, onNavigate, rememberReadingPosition }) {
  const containerRef = useRef(null)
  return (
    <OverlayScopeProvider enabled={false} visible={active} portalScoped containerRef={containerRef} scopeKey={value}>
      <div
        ref={containerRef}
        id={`visualization-example-${value}`}
        role={tabbed ? 'tabpanel' : undefined}
        aria-labelledby={tabbed ? `visualization-tab-${value}` : undefined}
        hidden={!active}
        inert={!active ? '' : undefined}
      >
        {mounted ? (
          <Suspense fallback={<WorkbenchNotice tone="loading" title={`正在载入${label}`} />}>
            <Component title={title} onNavigate={onNavigate} rememberReadingPosition={rememberReadingPosition} />
          </Suspense>
        ) : null}
      </div>
    </OverlayScopeProvider>
  )
}

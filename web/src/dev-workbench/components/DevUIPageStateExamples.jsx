import React, { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Progress, Tag } from 'antd'
import { DownOutlined, PaperClipOutlined, ReloadOutlined, UpOutlined } from '@ant-design/icons'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll.jsx'
import craftImage from '../../../../scripts/qa/fixtures/plush-products/views/cloud_bear-detail.jpg?inline'
import { businessCardStates } from '../config/devControlSimulation.mjs'
import DevSimulationControls from './DevSimulationControls.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { Loading } from '@/common/components/loading'
import DevUIEmptyExamples from './DevUIEmptyExamples.jsx'
import AppSelect from '@/common/components/select/AppSelect'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import SlidingTabs from '@/common/components/navigation/SlidingTabs'
import FilterChip from '@/common/components/navigation/FilterChip'
import MobileTaskListContent from '../../erp/mobile/components/MobileTaskListContent.jsx'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import WorkflowTaskIdentity from '../../erp/components/workflow/WorkflowTaskIdentity.jsx'
import '../../erp/mobile/mobileRoleTasks.css'
import '../styles/dev-ui-controls.css'
import '../styles/dev-ui-page-states.css'

const TASKS = [
  '核对样品资料',
  '确认包装图稿',
  '完善工程用料',
  '核对产品尺寸',
].map((name, index) => ({
  id: index + 1,
  task_name: name,
  source_no: 'SO-DEMO-01',
  display_context: {
    available: true,
    source_no: 'SO-DEMO-01',
    items: [{ kind: 'product', name: '浅棕小熊', code: 'BEAR-DEMO-01' }],
  },
}))

const cardTask = {
  task_name: '核对辅料到货差异',
  source_type: 'purchase_order',
  display_context: {
    available: true,
    source_no: 'PO-DEMO-02',
    items: [
      { kind: 'material', name: '黑色塑料眼', supplier_item_no: 'EY-08' },
      { kind: 'material', name: '米白织带', supplier_item_no: 'RB-12' },
    ],
  },
}

function BusinessCardStates() {
  const [scene, setScene] = useState('普通卡片')
  const [preview, setPreview] = useState(false)
  const expanded = scene === '展开有附件' || scene === '展开无操作'
  const choose = (next) => {
    setPreview(false)
    setScene(next)
  }
  const summary = (
    <>
      <span><strong>云朵小熊</strong><small>SO-DEMO-01 · 演示客户</small></span>
      <span>12 个<small>已生效</small></span>
    </>
  )
  return (
    <>
      <DevSimulationControls options={Object.keys(businessCardStates)} value={scene} onChange={choose} />
      <section className="erp-control-card-examples mobile-task-workbench__summary" aria-label="手机卡片状态">
        <BusinessCard mobile compact={scene === '紧凑卡片'} className={expanded ? 'mobile-task-workbench__card' : ''}>
          {expanded || scene === '普通卡片' || scene === '紧凑卡片' ? (
            <BusinessCard.Row
              className="mobile-task-workbench__row"
              current={expanded}
              onSelect={() => choose(expanded ? '普通卡片' : '展开有附件')}
            >
              {summary}
              {expanded ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
            </BusinessCard.Row>
          ) : <div className="mobile-task-workbench__row">{summary}</div>}
          {expanded && (
            <div className="mobile-task-workbench__detail">
              <dl className="mobile-task-workbench__fields">
                <div><dt>客户款号</dt><dd>BEAR-01</dd></div>
                <div><dt>订单数量</dt><dd>12 个</dd></div>
                <div><dt>备注</dt><dd>按规格分开装箱</dd></div>
              </dl>
              {scene === '展开有附件' && (
                <Button size="small" icon={<PaperClipOutlined />} aria-expanded={preview} onClick={() => setPreview(!preview)}>
                  {preview ? '收起订单附件' : '查看订单附件'}
                </Button>
              )}
              {preview && <img className="erp-card-example-photo" src={craftImage} alt="云朵小熊工艺参考图" />}
            </div>
          )}
          {scene === '图片铺满' && (
            <>
              <div data-card-bleed><img className="erp-card-example-photo" src={craftImage} alt="云朵小熊工艺参考图" /></div>
              <span>工艺参考图</span>
            </>
          )}
          {scene === '分隔线铺满' && (
            <>
              <hr data-card-bleed />
              <span>按规格分开装箱</span>
            </>
          )}
          {scene === '表格铺满' && (
            <HorizontalScroll data-card-bleed tabIndex={0} role="region" aria-label="订单用料">
              <AppReadTable aria-label="用料明细">
                <thead><tr><th>材料编号</th><th>材料名称</th><th>规格</th><th>申请数量</th></tr></thead>
                <tbody>
                  <tr><td>MAT-01</td><td>米白短毛绒</td><td>门幅 150 cm</td><td>6 米</td></tr>
                  <tr><td>MAT-02</td><td>浅棕织带</td><td>宽 12 mm</td><td>3 米</td></tr>
                </tbody>
              </AppReadTable>
            </HorizontalScroll>
          )}
        </BusinessCard>
        <p className="erp-page-state-hint" role="status">{businessCardStates[scene]}</p>
      </section>
    </>
  )
}

export function BusinessCardExample({ simulating }) {
  const [selected, setSelected] = useState('')
  if (simulating) return <BusinessCardStates />
  const selection = (name) => ({
    label: `选择${name}`,
    selected: selected === name,
    onOpen: () => setSelected(name),
  })
  return (
    <section className="erp-control-card-examples" aria-label="业务卡片样例">
      <BusinessCard mobile compact {...selection('任务卡片')} data-sample-part="card-task">
        <WorkflowTaskIdentity
          task={cardTask}
          layout="card"
          compact
          copyable={false}
          showTaskName
          status={<Tag color="processing">待处理</Tag>}
          source={cardTask.display_context.source_no}
        />
        <BusinessCard.Footer data-sample-part="card-footer">
          <span>仓库 · 小林</span><span>截止 今天 16:00</span>
        </BusinessCard.Footer>
      </BusinessCard>
      <BusinessCard mobile {...selection('订单进度卡片')} data-sample-part="card-order">
        <BusinessCard.Heading><strong>订单进度 · SO-DEMO-01</strong><Tag>交付中</Tag></BusinessCard.Heading>
        <Progress percent={60} />
        <BusinessCard.Footer><span>已交 600 件</span><span>待交 400 件</span></BusinessCard.Footer>
      </BusinessCard>
      <BusinessCard mobile {...selection('流程跟踪卡片')}>
        <BusinessCard.Heading><strong>流程跟踪 · SO-DEMO-01</strong><Tag color="warning">受阻</Tag></BusinessCard.Heading>
        <span>包装图稿待客户确认</span>
        <BusinessCard.Footer><span>业务 · 小陈</span><span>确认包装图稿</span></BusinessCard.Footer>
      </BusinessCard>
      <span role="status">{selected ? `当前选择：${selected}` : '尚未选择卡片'}</span>
    </section>
  )
}

const DESKTOP_STATES = [
  { key: 'route-loading', label: '切页等待' },
  { key: 'data', label: '正常' },
  { key: 'error', label: '读取失败' },
]

const MOBILE_STATES = [
  { key: 'loading', label: '首次加载' },
  { key: 'switching', label: '切换栏目' },
  { key: 'refreshing', label: '刷新已有内容' },
  { key: 'data', label: '正常' },
  { key: 'empty', label: '尚无记录' },
  { key: 'filtered', label: '筛选无结果' },
  { key: 'error', label: '首次读取失败' },
  { key: 'refresh-error', label: '刷新失败' },
]

const STATE_HELP = {
  loading: '首次读取用四张卡片占位；页签与筛选始终保留。',
  switching: '新栏目尚未读回时，只在列表区等待，不显示其他栏目的记录。',
  refreshing: '同一查询刷新时保留卡片、选择与滚动位置。',
  data: '内容就绪后移除等待反馈，卡片可以选择。',
  empty: '确认没有记录后才显示空状态。',
  filtered: '没有匹配结果时保留条件，并提供清除入口。',
  error: '失败单独说明原因，重试保留当前查询。',
  'refresh-error': '刷新失败保留上次成功内容，并明确提示尚未更新。',
  'route-loading': '只替换内容区；等待期间仍可选择其他导航。',
}

function EmptyOrError({ state, onRetry, onClear }) {
  if (state === 'error') {
    return <Empty state="error" description="本次读取失败，条件已保留"><Button onClick={onRetry}>重试读取</Button></Empty>
  }
  if (state === 'refresh-error') {
    return (
      <Alert
        type="error"
        showIcon
        message="刷新失败，仍显示上次结果"
        action={<Button onClick={onRetry}>重试读取</Button>}
      />
    )
  }
  return (
    <Empty
      description={
        state === 'filtered' ? '没有符合条件的记录' : '当前范围暂无记录'
      }
    >
      {state === 'filtered' && <Button onClick={onClear}>清除条件</Button>}
    </Empty>
  )
}

function MobileExample({
  state,
  setState,
  width,
  attentionOnly,
  setAttentionOnly,
}) {
  const [tab, setTab] = useState('todo')
  const [selected, setSelected] = useState(null)
  const pending = ['loading', 'switching'].includes(state)
  const loading = pending || state === 'refreshing'
  const refresh = state === 'refreshing' || state === 'refresh-error'
  const [lastResult, setLastResult] = useState(null)
  const scope = `${tab}:${attentionOnly}`
  const result = refresh && lastResult?.scope === scope ? lastResult.state
    : attentionOnly && (refresh || state === 'data') ? 'filtered' : refresh ? 'data' : state
  const hasRows = result === 'data'
  useLayoutEffect(() => {
    if (['data', 'empty', 'filtered'].includes(state)) setLastResult({ state: result, scope })
    if (!hasRows) setSelected(null)
  }, [scope, state, hasRows, result])
  const retry = () => setState(state === 'refresh-error' ? result : 'data')
  const changeAttention = (next) => {
    setSelected(null)
    setAttentionOnly(next)
    setState(next ? 'filtered' : 'data')
  }
  return (
    <section
      className="erp-page-state-phone"
      style={{ width }}
      aria-label="手机页面状态样例"
    >
      <div className="erp-page-state-phone__toolbar">
        <SlidingTabs
          aria-label="样例任务栏目"
          activeKey={tab}
          onChange={(value) => {
            setTab(value)
            setState('switching')
            setSelected(null)
          }}
          items={[
            { key: 'todo', label: '待办' },
            { key: 'done', label: '已办' },
          ]}
        />
        <div className="erp-control-example-row" aria-label="样例查询条件" data-sample-part="page-conditions">
          <FilterChip
            selected={attentionOnly}
            onClick={() => changeAttention(!attentionOnly)}
          >
            需要关注
          </FilterChip>
          <Button
            aria-label="刷新"
            icon={<ReloadOutlined aria-hidden="true" />}
            loading={state === 'refreshing'}
            disabled={pending}
            onClick={() => setState('refreshing')}
          >
            刷新
          </Button>
        </div>
      </div>
      <div className="erp-page-state-phone__scroll" data-sample-part={pending ? 'page-loading' : undefined}>
        <div className="erp-page-state-phone__feedback" role="status">
          {state === 'refreshing'
            ? '正在刷新，保留当前内容'
            : selected && hasRows
              ? `当前选择：${TASKS.find((task) => task.id === selected).task_name}`
              : ''}
        </div>
        <MobileTaskListContent
          loading={loading}
          pending={pending}
          initialLoading={state === 'loading'}
          label={`正在加载${tab === 'done' ? '已办' : '待办'}任务`}
        >
          {state === 'refresh-error' && (
            <div data-sample-part="page-refresh"><EmptyOrError state={state} onRetry={retry} /></div>
          )}
          {['empty', 'filtered', 'error'].includes(result) && (
            <EmptyOrError state={result} onRetry={retry} onClear={() => changeAttention(false)} />
          )}
          {hasRows && (
            <div className="mobile-task-card-list" data-sample-part="page-visible-record">
              {TASKS.map((task) => (
                <BusinessCard
                  key={task.id}
                  mobile
                  compact
                  label={`选择${task.task_name}`}
                  className="erp-mobile-list-item mobile-task-list-row"
                  selected={selected === task.id}
                  onOpen={() => setSelected(task.id)}
                >
                  <WorkflowTaskIdentity
                    task={task}
                    compact
                    layout="card"
                    copyable={false}
                    showTaskName
                    status={
                      <Tag className="mobile-task-list-status">
                        {tab === 'done' ? '已处理' : '待处理'}
                      </Tag>
                    }
                    source={task.source_no}
                  />
                  <BusinessCard.Footer className="mobile-task-list-row__footer">
                    <span>工程 · 小林</span>
                    <span>今天 09:20</span>
                  </BusinessCard.Footer>
                </BusinessCard>
              ))}
            </div>
          )}
        </MobileTaskListContent>
      </div>
    </section>
  )
}

function DesktopExample({ state, setState }) {
  const [destination, setDestination] = useState('销售订单')
  return (
    <section className="erp-page-state-desktop" aria-label="电脑切页样例">
      <nav aria-label="样例主导航">
        {['任务管理', '交付进度', '业务汇总', '销售订单'].map((label) => (
          <Button
            key={label}
            type={destination === label ? 'primary' : 'default'}
            onClick={() => {
              setDestination(label)
              setState('data')
            }}
          >
            {label}
          </Button>
        ))}
      </nav>
      <div
        className="erp-page-state-desktop__content"
        aria-busy={state === 'route-loading'}
      >
        {state === 'route-loading' ? (
          <Loading
            title={`正在打开${destination}`}
            description="页面内容准备中，您仍可使用左侧导航。"
          />
        ) : state === 'error' ? (
          <EmptyOrError state={state} onRetry={() => setState('data')} />
        ) : (
          <>
            <h3>{destination}</h3>
            <Alert type="success" showIcon message={`${destination}已就绪`} />
            <p>当前查询与可用操作在此处继续。</p>
          </>
        )}
      </div>
    </section>
  )
}

const receiptRows = Array.from({ length: 24 }, (_, index) => ({
  line: index + 1,
  number: `PR-${String(101 + index).padStart(4, '0')}`,
  material: ['短毛绒', '吊牌', '填充棉', '绣花线'][index % 4],
  missing: index === 7 || index === 20,
}))
const missingReceipts = receiptRows.filter((row) => row.missing)

function ReceiptReviewExample({ trigger, onReturn }) {
  const [tab, setTab] = useState('lines')
  const [index, setIndex] = useState(-1)
  const list = useRef(null)
  useLayoutEffect(() => {
    if (index < 0 || tab !== 'lines') return
    const body = list.current
    const target = body.querySelector('[aria-current="true"]')
    const { bottom } = body.querySelector('th').getBoundingClientRect()
    body.scrollTop += target.getBoundingClientRect().top - bottom
    target.focus({ preventScroll: true })
  }, [index, tab])
  const returnToRule = () => {
    onReturn()
    if (trigger?.isConnected) {
      trigger.scrollIntoView({ block: 'nearest' })
      trigger.focus({ preventScroll: true })
    }
  }
  const nextMissing = (index + 1) % missingReceipts.length
  const locateNext = () => {
    setTab('lines')
    setIndex(nextMissing)
  }
  return (
    <section aria-label="入库核对示例" className="erp-control-example-stack" data-sample-part="receipt-review">
      <div className="erp-control-example-row">
        <strong>入库核对 · 模拟批次</strong>
        <Button onClick={returnToRule}>返回检查项</Button>
      </div>
      <Alert
        type="warning"
        showIcon
        message={`入库明细共 ${receiptRows.length} 行，${missingReceipts.length} 行缺少发票号码`}
        action={<Button onClick={locateNext}>定位第 {nextMissing + 1} 处</Button>}
      />
      <SlidingTabs
        aria-label="入库核对内容"
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'lines', label: `入库明细 ${receiptRows.length}` },
          { key: 'invoice', label: '供应商发票' },
          { key: 'result', label: '核对结果' },
        ]}
      />
      {tab === 'lines' ? (
        <div className="erp-receipt-sample-lines" ref={list}>
          <AppReadTable className="erp-control-table">
            <thead><tr><th>行号</th><th>入库单</th><th>材料</th><th>发票号码</th></tr></thead>
            <tbody>
              {receiptRows.map((row) => (
                <tr key={row.line} tabIndex={-1} aria-current={row === missingReceipts[index]}>
                  <td>{row.line}</td><td>{row.number}</td><td>{row.material}</td>
                  <td>{row.missing ? <strong>缺少发票号码</strong> : '已填写'}</td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        </div>
      ) : tab === 'invoice' ? (
        <p>已填写 {receiptRows.length - missingReceipts.length} 行，另有 {missingReceipts.length} 行待补号码。</p>
      ) : (
        <p>请补齐第 {missingReceipts.map((row) => row.line).join('、')} 行的发票号码。</p>
      )}
    </section>
  )
}

export default function DevUIPageStateExamples({ annotate, usageExample, usageTrigger, onDialogClose, sampleDevice, simulating } = {}) {
  const desktop = sampleDevice === 'desktop'
  const [device, setDevice] = useState(desktop ? 'desktop' : 'mobile')
  const [state, setState] = useState(desktop ? 'route-loading' : 'loading')
  const [width, setWidth] = useState(390)
  const [attentionOnly, setAttentionOnly] = useState(false)
  useLayoutEffect(() => {
    if (!usageExample || usageExample === 'first-screen') return
    setDevice(usageExample === 'page-specs' ? 'specifications' : 'mobile')
    setState({
      'page-refresh': 'refresh-error',
      'page-empty': 'filtered',
      'page-error': 'error',
    }[usageExample] || 'loading')
    setAttentionOnly(usageExample === 'page-empty')
  }, [usageExample])
  if (usageExample === 'first-screen') {
    return <ReceiptReviewExample trigger={usageTrigger} onReturn={onDialogClose} />
  }
  const states = device === 'mobile' ? MOBILE_STATES : DESKTOP_STATES
  const options = [
    { value: 'mobile', label: '手机任务' },
    { value: 'desktop', label: '电脑切页' },
    ...(!annotate && !simulating ? [{ value: 'specifications', label: '空提示规格' }] : []),
  ]
  const showExample = device !== 'specifications'
  const sceneOptions = states.map(({ key, label }) => ({ value: key, label }))
  const chooseState = (value) => {
    setState(value)
    if (value === 'filtered') setAttentionOnly(true)
    else if (value === 'data' || value === 'empty') setAttentionOnly(false)
  }
  const controls = (
    <>
      <SlidingSegmented
        aria-label="页面状态设备"
        value={device}
        onChange={(value) => {
          setDevice(value)
          setState(value === 'mobile' ? 'loading' : 'route-loading')
        }}
        options={options}
      />
      {showExample && !simulating ? (
        <AppSelect
          label="页面状态"
          placeholder="页面状态"
          aria-label="页面状态"
          value={state}
          onChange={chooseState}
          options={sceneOptions}
        />
      ) : null}
      {device === 'mobile' ? (
        <SlidingSegmented
          aria-label="手机样例宽度"
          value={width}
          onChange={setWidth}
          options={[
            { value: 390, label: '390px' },
            { value: 320, label: '320px' },
          ]}
        />
      ) : null}
    </>
  )
  const finish = showExample && ['loading', 'switching', 'refreshing', 'route-loading'].includes(state) ? (
    <Button onClick={() => setState(device === 'mobile' && attentionOnly ? 'filtered' : 'data')}>完成读取</Button>
  ) : null
  const hint = showExample && state ? (
    <p className="erp-page-state-hint">{STATE_HELP[state]}</p>
  ) : null
  const sample = !showExample ? null : !state ? (
    <Empty description="请选择页面状态" />
  ) : device === 'mobile' ? (
    <MobileExample
      state={state}
      setState={setState}
      width={width}
      attentionOnly={attentionOnly}
      setAttentionOnly={setAttentionOnly}
    />
  ) : (
    <DesktopExample state={state} setState={setState} />
  )

  if (annotate) {
    return (
      <>
        {annotate('state', <div className="erp-design-state-tools">{controls}</div>)}
        {annotate('result', <div className="erp-page-state-guide-sample">{sample}</div>)}
        {annotate('recovery', <div className="erp-design-state-tools">{hint}{finish}</div>)}
      </>
    )
  }

  return (
    <>
      {simulating && <DevSimulationControls value={state} options={sceneOptions} onChange={chooseState} />}
      <div className="erp-control-example-stack erp-page-state-examples">
        <div className="erp-control-example-row">
          {controls}
          {finish}
        </div>
        {hint}
        {sample}
      </div>
      <div hidden={showExample}><DevUIEmptyExamples usageExample={usageExample === 'page-specs' ? 'empty-list' : undefined} /></div>
    </>
  )
}

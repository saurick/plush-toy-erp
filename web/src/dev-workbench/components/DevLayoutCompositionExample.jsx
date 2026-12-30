import { useId, useState } from 'react'
import { Alert, Button, Space } from 'antd'
import { AuditOutlined, InboxOutlined, ShoppingOutlined } from '@ant-design/icons'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import AppPagination from '@/common/components/pagination/AppPagination'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { createExamplePagination } from '../config/devPagination.mjs'
import DevEvidenceRing from './DevEvidenceRing.jsx'
import { RecordPreviewExample, WorkspaceExample } from './DevUIFeedbackGuide.jsx'
import WorkbenchTopology from './WorkbenchTopology.jsx'

const modes = [
  ['chart', '图表联动', '按到货状态查明细，翻页只影响明细。'],
  ['flow', '流程查证', '点选步骤查看对应记录。空间不足时切换视图，保留步骤。'],
  ['records', '列表与详情', '先选一条记录，再连续查阅。关闭后回到原行。'],
  ['compare', '双表对照', '两边按采购单号对齐，共用分页。窄栏合并为一张表。'],
  ['workspace', '独立双栏', '主动打开收货记录。两个页面各自搜索、选单。'],
  ['tabs', '独立清单', '采购与收货各自翻页，切换后回到原页。'],
  ['group', '同类分组', '用同一组列查三类记录，分组标题随当前页显示。'],
  ['figures', '独立图形', '一次查看一张图，切回来保留原来的选择。'],
  ['summary', '固定摘要', '四笔固定样本直接列出，汇总与明细同屏。'],
].map(([value, label, note]) => ({ value, label, note }))

const steps = {
  order: { label: '采购下单', Icon: ShoppingOutlined },
  receive: { label: '到货签收', Icon: InboxOutlined },
  verify: { label: '数量核对', Icon: AuditOutlined },
}
const edges = [
  { from: 'order', to: 'receive', label: '发货' },
  { from: 'receive', to: 'verify', label: '签收' },
]
const states = ['待到货', '数量相符', '数量不符']
const colors = ['var(--erp-text-muted)', 'var(--erp-primary)', '#c97914']
const samples = Array.from({ length: 80 }, (_, i) => {
  const ordered = 120 + 10 * (i % 5)
  const received = i % 4 === 0 ? 0 : i % 4 === 2 ? ordered - 8 : ordered
  return {
    id: i + 101,
    name: ['短毛绒', '网眼布', '里布'][i % 3],
    ordered,
    received,
    status: !received ? 0 : ordered === received ? 1 : 2,
  }
})
const columnsByKey = {
  ordered: { title: '采购量（米）', value: (row) => row.ordered },
  received: { title: '实收量（米）', value: (row) => row.received || '待到货' },
  status: { title: '状态', value: (row) => states[row.status] },
}

function SampleTable({ rows, columns, grouped, receipts }) {
  const groups = grouped ? [0, 1, 2] : [null]
  return (
    <div className="erp-dev-tool-table-wrap">
      <AppReadTable aria-label={receipts ? '收货清单' : columns.map((key) => columnsByKey[key].title).join('、')}>
        <thead>
          <tr>
            <th scope="col">{receipts ? '收货单号' : '采购单号'}</th>
            <th scope="col">材料</th>
            {columns.map((key) => <th key={key} scope="col">{columnsByKey[key].title}</th>)}
          </tr>
        </thead>
        {groups.map((group) => {
          const items = group === null ? rows : rows.filter((row) => row.status === group)
          return items.length > 0 && (
            <tbody key={group ?? 'all'}>
              {group !== null && <tr><th scope="rowgroup" colSpan={columns.length + 2}>{states[group]}</th></tr>}
              {items.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{receipts ? 'SH' : 'CG'}-{row.id}</th>
                  <td>{row.name}</td>
                  {columns.map((key) => <td key={key}>{columnsByKey[key].value(row)}</td>)}
                </tr>
              ))}
            </tbody>
          )
        })}
      </AppReadTable>
    </div>
  )
}

function SampleData({ mode, rows }) {
  const id = useId()
  const [wide, setWide] = useState(false)
  const [side, setSide] = useState('图形')
  const [section, setSection] = useState('采购')
  const [figure, setFigure] = useState('到货分布')
  const [step, setStep] = useState('order')
  const [status, setStatus] = useState(null)
  const [diff, setDiff] = useState(false)
  const [reverse, setReverse] = useState(false)
  const [pages, setPages] = useState({})
  const compare = mode === 'compare'
  const receipts = mode === 'tabs' && section === '收货'
  const arrived = rows.filter((row) => row.received)
  const flowRows = { order: rows, receive: arrived, verify: arrived }
  const filtered = receipts ? arrived
    : compare && diff ? arrived.filter((row) => row.status === 2)
      : mode === 'flow' ? flowRows[step]
        : mode === 'chart' && status !== null ? rows.filter((row) => row.status === status) : rows
  const scope = [section, step, status, diff].join('/')
  const pagination = createExamplePagination({
    ...pages[scope],
    initialSize: 6,
    total: filtered.length,
    onChange: (page, pageSize) => setPages({ ...pages, [scope]: { page, pageSize } }),
  })
  const { current, pageSize } = pagination
  const pageRows = filtered.slice((current - 1) * pageSize, current * pageSize)
  const pager = mode !== 'summary' && filtered.length > 0 && <AppPagination {...pagination} />
  const quantities = ['ordered', 'received']
  if (reverse) quantities.reverse()
  const table = (
    <SampleTable
      rows={pageRows}
      receipts={receipts}
      grouped={mode === 'group'}
      columns={compare ? quantities : [receipts || (mode === 'flow' && step !== 'order') ? 'received' : 'ordered', 'status']}
    />
  )
  const graph = mode === 'flow' || (mode === 'figures' && figure === '收货流程') ? (
    <div className="erp-workbench-check-graph">
      <WorkbenchTopology
        compact
        title="收货流程示例"
        notation="flowchart"
        columns={3}
        nodes={Object.fromEntries(Object.entries(steps).map(([key, node]) => [
          key, { ...node, tone: 'external', detail: `${flowRows[key].length} 笔` },
        ]))}
        edges={edges}
        selected={step}
        onSelect={setStep}
      />
    </div>
  ) : (
    <DevEvidenceRing
      unit="笔采购"
      label="到货状态"
      selected={status}
      items={states.map((label, key) => ({
        label, key, color: colors[key], count: rows.filter((row) => row.status === key).length,
      }))}
      note={status === null ? '全部采购' : `${states[status]} · 再点一次查看全部`}
      onSelect={(key) => setStatus(status === key ? null : key)}
    />
  )
  if (mode === 'figures') {
    return (
      <>
        <Segmented aria-label="图形选择" options={['到货分布', '收货流程']} value={figure} onChange={setFigure} />
        {graph}
      </>
    )
  }
  if (mode === 'chart' || mode === 'flow') {
    return (
      <>
        <Space wrap>
          {!wide && <Segmented aria-label="查阅方式" options={['图形', '明细']} value={side} onChange={setSide} />}
          <strong>{mode === 'flow' ? steps[step].label : states[status] ?? '全部采购'} · {filtered.length} 笔</strong>
        </Space>
        <SplitLayout
          resizable
          active={wide}
          onCapacityChange={setWide}
          label="调整图形宽度"
          controls={id}
          initialRatio={mode === 'flow' ? 0.6 : 0.38}
          min={mode === 'flow' ? 700 : 300}
          minOther={395}
        >
          <div id={id} hidden={!wide && side === '明细'}>{graph}</div>
          <div hidden={!wide && side === '图形'}>{table}{pager}</div>
        </SplitLayout>
      </>
    )
  }
  if (compare) {
    return (
      <>
        <Space wrap>
          <Button onClick={() => setDiff(!diff)} aria-pressed={diff}>{diff ? '查看全部' : '只看实收差异'}</Button>
          <Button onClick={() => setReverse(!reverse)}>交换顺序</Button>
          <strong>{filtered.length} 笔</strong>
        </Space>
        <SplitLayout
          resizable
          active={wide}
          onCapacityChange={setWide}
          label="调整对照宽度"
          controls={id}
          initialRatio={0.5}
          min={320}
          minOther={320}
        >
          <div id={id}>{wide ? <SampleTable rows={pageRows} columns={[quantities[0]]} /> : table}</div>
          <div hidden={!wide}>{wide && <SampleTable rows={pageRows} columns={[quantities[1]]} />}</div>
        </SplitLayout>
        {pager}
      </>
    )
  }
  return (
    <>
      {mode === 'tabs' && <Segmented aria-label="清单选择" options={['采购', '收货']} value={section} onChange={setSection} />}
      {mode === 'summary' && <strong>采购 {rows.length} 笔 · 已到货 {arrived.length} 笔 · 待到货 {rows.length - arrived.length} 笔</strong>}
      {table}
      {pager}
    </>
  )
}

export default function DevLayoutCompositionExample({ active }) {
  const [mode, choose] = useState('chart')
  const [count, setCount] = useState('4 笔')
  const [error, setError] = useState(false)
  const adjustable = !['workspace', 'records', 'summary'].includes(mode)
  return (
    <section className="erp-workbench-stack" aria-label="内容组合样例">
      <Space wrap data-sample-part="composition-mode">
        <FixedFilterPicker label="内容组合" value={mode} options={modes} onChange={(value) => { choose(value); setError(false) }} />
        {adjustable && (
          <>
            <Segmented aria-label="模拟数据量" options={['4 笔', '80 笔']} value={count} onChange={setCount} />
            <Button disabled={error} onClick={() => setError(true)}>模拟读取失败</Button>
          </>
        )}
      </Space>
      <span data-sample-part="composition-note">{modes.find((item) => item.value === mode).note}</span>
      {error && <Alert type="error" showIcon message="示例读取失败" action={<Button onClick={() => setError(false)}>重试</Button>} />}
      <div hidden={error} data-sample-part="composition-result">
        <div className="erp-workbench-stack">
          {mode === 'records' ? <RecordPreviewExample active={active} />
            : mode === 'workspace' ? <WorkspaceExample initiallyOpen={false} />
              : <SampleData key={mode + count} mode={mode} rows={samples.slice(0, adjustable && count === '80 笔' ? 80 : 4)} />}
        </div>
      </div>
    </section>
  )
}

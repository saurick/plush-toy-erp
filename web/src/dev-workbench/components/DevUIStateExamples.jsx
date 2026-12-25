import React, { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { Alert, Button, Input, InputNumber, Tag } from 'antd'
import {
  AuditOutlined,
  CheckOutlined,
  DeleteOutlined,
  FormOutlined,
  InboxOutlined,
  PlusOutlined,
  ReloadOutlined,
  TableOutlined,
} from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppTable from '@/common/components/table/AppTable'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import { AppAdjacentPagination } from '@/common/components/pagination/AppPagination'
import SearchInput from '@/common/components/SearchInput'
import DevSimulationControls from './DevSimulationControls.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { DateInput } from '@/erp/components/business-list/BusinessDateInputs.jsx'
import BusinessTextArea from '@/erp/components/business-list/BusinessTextArea.jsx'
import WorkflowTaskStepNavigation, {
  workflowTaskStepPanelId,
} from '@/erp/components/workflow/WorkflowTaskStepNavigation.jsx'
import { getWorkflowTaskActionStepAvailability } from '@/erp/utils/workflowTaskActionFlow.mjs'
import {
  cannotEdit,
  filterMaterials,
  initialSamples,
  invalidQuantity,
  materials,
  pickerSize,
  reduceSamples,
  requestItems,
  simulationTopics,
  validDraft,
} from '../config/devControlSimulation.mjs'

const icons = {
  'business-form': FormOutlined,
  'source-picker': InboxOutlined,
  table: TableOutlined,
  'task-steps': AuditOutlined,
}
const byCode = new Map(materials.map((row) => [row.code, row]))
const columns = {
  code: { title: '编码', dataIndex: 'code', key: 'code' },
  material: {
    title: '材料名称',
    key: 'material',
    render: (_, row) => (
      <div className="erp-sim-material">
        <span className="erp-sim-swatch" aria-hidden="true" style={{ '--cloth': row.color }} />
        <div>
          <strong>{row.name}</strong>
          <small>{row.spec}</small>
        </div>
      </div>
    ),
  },
}

function SampleHeading({ title, detail }) {
  return (
    <div className="erp-sim-heading">
      <h3>{title}</h3>
      <span>{detail}</span>
    </div>
  )
}

function Feedback({ type = 'warning', title, text, action }) {
  return (
    <Alert
      showIcon
      type={type}
      message={
        <div className="erp-sim-feedback">
          <div>
            <strong>{title}</strong>
            <div>{text}</div>
          </div>
          {action}
        </div>
      }
    />
  )
}

function Draft({ sample, change, open, narrow, compact }) {
  const { state, items, qty, name, date, note, added } = sample
  const locked = cannotEdit(sample)
  const invalid = state === '校验错误'
  const readonly = state === '只读'
  const edit = (changes) =>
    change({
      ...changes,
      state: invalid && !validDraft({ ...sample, ...changes }) ? '校验错误' : '编辑中',
      added: 0,
    })
  const save = () =>
    change(
      validDraft(sample) ? { state: '保存中', added: 0, pending: { state: '已保存' } } : { state: '校验错误', added: 0 }
    )
  const notices = {
    保存失败: (
      <Feedback
        type="error"
        title="保存失败，已保留本次修改"
        text="服务暂时不可用，请重试。"
        action={
          <Button danger icon={<ReloadOutlined aria-hidden />} onClick={save}>
            重试保存
          </Button>
        }
      />
    ),
    保存中: <Feedback type="info" title="正在保存草稿…" text="请等待保存结果。" />,
    待确认: (
      <Feedback
        title="未收到保存回执"
        text="请先查询本次结果，避免重复提交。"
        action={<Button onClick={() => change({ state: '已保存' })}>查询结果</Button>}
      />
    ),
    已保存: <Feedback type="success" title="草稿已保存" text="可继续编辑，尚未提交审批。" />,
    只读: <Feedback type="info" title="仅可查看" text="当前账号没有编辑权限。" />,
  }
  const fields = [
    {
      ...columns.material,
      render: (_, row) => (
        <>
          {columns.material.render(null, row)}
          {compact && !readonly && (
            <ToolbarButton
              disabled={locked}
              aria-label={`移除${row.name}`}
              onClick={() => edit({ items: items.filter((code) => code !== row.code) })}
            >
              移除
            </ToolbarButton>
          )}
        </>
      ),
    },
    ...(!narrow ? [columns.code] : []),
    {
      title: '采购数量',
      key: 'quantity',
      render: (_, row) => {
        const showError = invalid && invalidQuantity(qty[row.code])
        return (
          <>
            <div className="erp-sim-quantity">
              <InputNumber
                aria-label={`${row.name}采购数量`}
                status={showError ? 'error' : undefined}
                disabled={locked}
                controls={false}
                value={qty[row.code]}
                onChange={(value) => edit({ qty: { ...qty, [row.code]: value } })}
              />
              {row.unit}
            </div>
            {showError && (
              <span role="alert" className="erp-control-example-validation">
                请填写正数
              </span>
            )}
          </>
        )
      },
    },
  ]
  if (!compact && !readonly) {
    fields.push({
      title: '操作',
      key: 'remove',
      align: 'right',
      width: narrow ? 60 : 100,
      render: (_, row) => (
        <Button
          type="text"
          aria-label={`移除${row.name}`}
          icon={<DeleteOutlined aria-hidden />}
          disabled={locked}
          onClick={() => edit({ items: items.filter((code) => code !== row.code) })}
        >
          {!narrow && '移除'}
        </Button>
      ),
    })
  }
  return (
    <>
      <SampleHeading title="采购草稿" detail="采购部 · PO-1221-06" />
      {notices[state]}
      {added > 0 && <Feedback type="success" title={`已带入 ${added} 种材料`} />}
      <div className="erp-sim-fields">
        <label>
          <span>
            <b>*</b> 草稿名称
          </span>
          <Input
            aria-label="草稿名称"
            disabled={locked}
            value={name}
            onChange={(event) => edit({ name: event.target.value })}
          />
          {invalid && !name.trim() && (
            <span role="alert" className="erp-control-example-validation">
              请填写草稿名称
            </span>
          )}
        </label>
        <label>
          <span>
            <b>*</b> 下单日期
          </span>
          <DateInput aria-label="下单日期" disabled={locked} value={date} onChange={(value) => edit({ date: value })} />
          {invalid && !date && (
            <span role="alert" className="erp-control-example-validation">
              请选择下单日期
            </span>
          )}
        </label>
      </div>
      <div className="erp-sim-heading">
        <strong>材料明细（{items.length}）</strong>
        {!readonly && (
          <Button icon={<PlusOutlined aria-hidden />} disabled={locked} onClick={open}>
            从材料库添加
          </Button>
        )}
      </div>
      {items.length ? (
        <AppTable
          size="small"
          rowKey="code"
          columns={fields}
          dataSource={items.map((code) => byCode.get(code))}
          pagination={false}
        />
      ) : (
        <AppEmpty description="尚无材料" detail="请至少添加一行材料后再保存。" />
      )}
      <label className="erp-sim-field">
        备注
        <BusinessTextArea
          aria-label="备注"
          disabled={locked}
          value={note}
          onChange={(event) => edit({ note: event.target.value })}
        />
      </label>
      <footer className="erp-sim-footer">
        <span>
          {invalid && !validDraft(sample) ? '请检查标红的字段' : locked || state === '已保存' ? state : '有未保存修改'}
        </span>
        {!readonly && state !== '待确认' && (
          <Button type="primary" disabled={locked || state === '已保存'} onClick={save}>
            保存草稿
          </Button>
        )}
      </footer>
    </>
  )
}

function MaterialList({ sample, change, narrow, existing, locked, confirm, cancel }) {
  const picker = Boolean(existing)
  const { query, state, page, sort } = sample
  const chosen = picker ? sample.chosen : sample.selected
  const matches = filterMaterials(query)
  const loading = state === '加载中'
  const denied = state === '无权限'
  const readError = state === '读取失败'
  const empty = state === '暂无数据'
  const resultState = (rows) => {
    if (!rows.length) return '无匹配'
    return picker && chosen.length ? '已选中' : '正常'
  }
  const search = (value) =>
    change({
      query: value,
      page: 1,
      state: resultState(filterMaterials(value)),
    })
  const retry = () =>
    change({
      state: '加载中',
      pending: { state: resultState(matches) },
    })
  const unavailable = (row) => picker && (row.inactive || existing.includes(row.code))
  const select = (keys) =>
    change(picker ? { chosen: keys, state: keys.length ? '已选中' : '正常' } : { selected: keys })
  const fields = [
    ...(!picker && !narrow
      ? [
          {
            ...columns.code,
            sorter: (a, b) => a.code.localeCompare(b.code),
            sortOrder: sort,
          },
        ]
      : []),
    {
      ...columns.material,
      title: picker ? '材料名称' : narrow ? '材料 / 编码' : '材料',
      ...(!picker && narrow ? { sorter: (a, b) => a.code.localeCompare(b.code), sortOrder: sort } : {}),
      render: (_, row) => (
        <>
          {columns.material.render(null, row)}
          {narrow && <small>{row.code}</small>}
        </>
      ),
    },
    ...(!narrow ? [picker ? columns.code : { title: '单位', dataIndex: 'unit', key: 'unit' }] : []),
    {
      title: '状态',
      key: 'status',
      align: 'right',
      render: (_, row) => {
        if (row.inactive) return <Tag>{picker ? '已停用' : '停用'}</Tag>
        if (picker && existing.includes(row.code)) return <Tag>已在明细</Tag>
        if (picker && chosen.includes(row.code)) {
          return <Tag color="blue">已选择</Tag>
        }
        return <Tag color="success">{picker ? '可选择' : '启用'}</Tag>
      },
    },
  ]
  const rows = picker ? matches.slice((page - 1) * pickerSize, page * pickerSize) : matches
  const clear = () => search('')
  const table = (
    <AppTable
      size="small"
      rowKey="code"
      dataSource={rows}
      columns={fields}
      pagination={false}
      onChange={(_, __, sorter) => change({ sort: sorter.order || null })}
      onRow={(row) =>
        unavailable(row)
          ? {}
          : {
              onClick: (event) => {
                if (event.target.closest('label, input, button, .ant-table-selection-column')) {
                  return
                }
                select(chosen.includes(row.code) ? chosen.filter((code) => code !== row.code) : [...chosen, row.code])
              },
            }
      }
      rowSelection={{
        selectedRowKeys: chosen,
        hideSelectAll: picker,
        preserveSelectedRowKeys: true,
        getCheckboxProps: (row) => ({
          disabled: unavailable(row),
          'aria-label': `${picker ? '选择' : '选中'}${row.code}`,
        }),
        onChange: select,
      }}
    />
  )
  let body = table
  if (denied) {
    body = <AppEmpty state="denied" description="没有查看材料的权限" detail="请联系管理员开通材料档案查看权限。" />
  } else if (loading) {
    body = <AppEmpty state="loading" description="正在读取材料…" />
  } else if (empty) {
    body = <AppEmpty description="材料库暂无记录" detail="添加材料后，可在这里查看和筛选。" />
  } else if (readError) {
    body = (
      <AppEmpty state="error" description="材料清单读取失败" detail="连接中断，查询条件已保留。">
        <Button onClick={retry}>重新加载</Button>
      </AppEmpty>
    )
  } else if (!matches.length) {
    body = (
      <AppEmpty description="没有匹配的材料" detail="请更换关键词。">
        <Button onClick={clear}>{picker ? '查看全部材料' : '清空筛选'}</Button>
      </AppEmpty>
    )
  }
  return (
    <>
      <SampleHeading
        title={picker ? '从材料库添加' : '材料档案'}
        detail={picker ? '带入采购草稿 · PO-1221-06' : '材料库 · 排序与选行'}
      />
      {!denied && !empty && (
        <div className="erp-sim-tools">
          <SearchInput
            value={query}
            disabled={loading}
            onFilter={search}
            aria-label="搜索材料"
            placeholder="材料名称、编码或规格"
            allowClear
          />
          {picker ? (
            <Button disabled={loading} onClick={clear}>
              清空搜索
            </Button>
          ) : (
            <Button icon={<ReloadOutlined aria-hidden />} disabled={loading} onClick={retry}>
              刷新
            </Button>
          )}
        </div>
      )}
      {state === '刷新失败' && (
        <Feedback
          title="刷新失败，仍显示上次结果"
          text="已保留当前选择与排序。"
          action={<Button onClick={retry}>重试</Button>}
        />
      )}
      {body}
      {picker && !loading && !readError && matches.length > 0 && (
        <div className="erp-sim-heading">
          <AppAdjacentPagination
            label="材料翻页"
            statusText={`共 ${matches.length} 条 · 第 ${page} / ${Math.ceil(matches.length / pickerSize)} 页`}
            previous={{
              disabled: page === 1,
              onClick: () => change({ page: page - 1 }),
            }}
            next={{
              disabled: page * pickerSize >= matches.length,
              onClick: () => change({ page: page + 1 }),
            }}
          />
        </div>
      )}
      {state === '已停用' && <Feedback title="已停用的材料不能添加" text="清空搜索后可以选择其他规格。" />}
      {locked && <Feedback type="info" title="草稿目前不可编辑" text="返回业务表单，切换到可编辑状态后再带入。" />}
      {picker ? (
        <footer className="erp-sim-footer">
          <span>已选 {chosen.length} 种</span>
          <Button onClick={cancel}>取消</Button>
          <Button type="primary" disabled={locked || readError || loading || !chosen.length} onClick={confirm}>
            确认带入（{chosen.length}）
          </Button>
        </footer>
      ) : (
        !denied &&
        !empty &&
        !loading && (
          <footer className="erp-sim-footer">
            <span>
              共 {matches.length} 条 已选 {chosen.length} 条
            </span>
            <ToolbarButton disabled={!chosen.length} onClick={() => select([])}>
              取消选择
            </ToolbarButton>
          </footer>
        )
      )}
    </>
  )
}

function Approval({ sample, change }) {
  const prefix = useId()
  const { state, step, note, warn, decision, review } = sample
  const finished = state === '已通过' || state === '已退回'
  const readonly = state === '只读'
  const busy = state === '提交中'
  const unknown = state === '待确认'
  const failed = state === '提交失败'
  const returning = decision === '退回'
  const availability = getWorkflowTaskActionStepAvailability({
    receiptOutcome: finished ? state : null,
  })
  const go = (value) => change({ step: value })
  const handle = (value) => change({ decision: value, review: true, warn: false })
  const receipt = {
    state: returning ? '已退回' : '已通过',
    step: 'confirm',
    review: false,
  }
  const submit = () => {
    if (returning && !note.trim()) change({ warn: true })
    else change({ state: '提交中', pending: receipt, review: false })
  }
  const panel = (value) => {
    const id = workflowTaskStepPanelId(prefix, value)
    return {
      id,
      role: 'tabpanel',
      'aria-labelledby': `${id}-tab`,
      hidden: step !== value,
    }
  }
  return (
    <>
      <SampleHeading title="工程材料申请审批" detail="SQ-1221-06 · 采购主管" />
      <WorkflowTaskStepNavigation
        value={step}
        panelPrefix={prefix}
        availability={{ ...availability, action: !readonly }}
        busy={busy}
        onChange={go}
      />
      <section {...panel('context')}>
        <SampleHeading title="坐姿小熊 · 首批用料" detail="工程部申请" />
        <AppTable
          rowKey="code"
          dataSource={requestItems}
          size="small"
          pagination={false}
          columns={[
            { ...columns.material, title: '申请材料' },
            {
              title: '需求数量',
              key: 'qty',
              align: 'right',
              render: (_, row) => `${row.qty} ${row.unit}`,
            },
          ]}
        />
        {readonly ? (
          <Feedback type="info" title="仅可查阅申请资料" text="当前账号没有审批权限。" />
        ) : (
          <footer className="erp-sim-footer">
            <span>交期要求 12 月 24 日</span>
            <Button type="primary" onClick={() => go(finished ? 'confirm' : 'action')}>
              {finished ? '查看结果回执' : '前往办理'}
            </Button>
          </footer>
        )}
      </section>
      <section {...panel('action')}>
        <SampleHeading title="坐姿小熊 · 首批用料" detail={`共 ${requestItems.length} 种材料`} />
        <div className="erp-sim-quantities">
          {requestItems.map((row) => (
            <span key={row.code}>
              {row.name}{' '}
              <strong>
                {row.qty} {row.unit}
              </strong>
            </span>
          ))}
        </div>
        {finished && <Feedback type="info" title={`本次审批${state}`} text="请到结果回执查看处理记录。" />}
        {busy && <Feedback type="info" title="正在提交审批意见…" text="请等待回执，勿重复提交。" />}
        {unknown && (
          <Feedback
            title="提交结果待确认"
            text="暂未收到回执，请先核对本次结果。"
            action={<Button onClick={() => change(receipt)}>查询结果</Button>}
          />
        )}
        {failed && <Feedback type="error" title="提交失败，审批意见已保留" text="未提交成功，可以重试。" />}
        {review && (
          <Feedback
            title={`确认${decision}这份材料申请？`}
            text={returning ? '退回后由申请人补充资料。' : '确认后记录审批意见，后续采购单独办理。'}
          />
        )}
        <label className="erp-sim-field">
          {returning ? '退回原因（必填）' : '审批意见'}
          <BusinessTextArea
            aria-label="处理意见"
            disabled={busy || unknown || finished || (review && !returning)}
            minRows={2}
            placeholder={returning ? '请填写需要补充的内容' : '填写审批意见（选填）'}
            value={note}
            status={warn ? 'error' : undefined}
            onChange={(event) => change({ note: event.target.value, warn: false })}
          />
          {warn && (
            <span role="alert" className="erp-control-example-validation">
              请填写退回原因
            </span>
          )}
        </label>
        <footer className="erp-sim-footer">
          <span>{review ? '核对后再提交' : state}</span>
          {finished && <Button onClick={() => go('confirm')}>查看回执</Button>}
          {review && (
            <>
              <Button onClick={() => change({ review: false, decision: '通过', warn: false })}>返回修改</Button>
              <Button type="primary" onClick={submit}>
                确认{decision}
              </Button>
            </>
          )}
          {failed && (
            <Button type="primary" onClick={submit}>
              重试提交
            </Button>
          )}
          {state === '待审批' && !review && (
            <>
              <Button onClick={() => handle('退回')}>退回</Button>
              <Button type="primary" icon={<CheckOutlined aria-hidden />} onClick={() => handle('通过')}>
                通过
              </Button>
            </>
          )}
        </footer>
      </section>
      <section {...panel('confirm')}>
        {finished && (
          <>
            <Feedback
              type={returning ? 'warning' : 'success'}
              title={`材料申请${state}`}
              text={returning ? '已交回工程部补充资料。' : '审批已完成，尚未生成采购或入库记录。'}
            />
            <dl className="erp-sim-receipt">
              <dt>申请单</dt>
              <dd>SQ-1221-06</dd>
              <dt>处理人</dt>
              <dd>采购主管（演示）</dd>
              <dt>{returning ? '退回原因' : '审批意见'}</dt>
              <dd>{note || '未填写'}</dd>
            </dl>
            <Button onClick={() => go('context')}>返回任务信息</Button>
          </>
        )}
      </section>
    </>
  )
}

// 每个请求独立结算。切换组件不取消已提交的动作，切换模拟状态后旧回执失效。
function useCompletion(key, request, dispatch) {
  useEffect(() => {
    if (!request) return undefined
    const timer = setTimeout(() => dispatch({ key, type: 'complete', request }), 1100)
    return () => clearTimeout(timer)
  }, [key, request, dispatch])
}

export default function DevUIStateExamples({ topic, onTopic, active }) {
  const [samples, dispatch] = useReducer(reduceSamples, null, initialSamples)
  const [playback, setPlayback] = useState(null)
  const [width, setWidth] = useState(0)
  const narrow = width < 610
  const host = useRef(null)
  const prefix = useId()
  const { states, flow } = simulationTopics[topic]
  const sample = samples[topic]
  const draft = samples['business-form']
  const change = (changes) => {
    setPlayback(null)
    dispatch({ type: 'change', key: topic, changes })
  }
  const simulate = (state) => {
    setPlayback(null)
    dispatch({ type: 'scene', key: topic, state })
  }
  const switchTo = (key) => {
    setPlayback(null)
    onTopic(key)
  }
  useCompletion('business-form', draft.pending, dispatch)
  useCompletion('task-steps', samples['task-steps'].pending, dispatch)
  useCompletion('source-picker', samples['source-picker'].pending, dispatch)
  useCompletion('table', samples.table.pending, dispatch)

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])
  const playing = playback?.topic === topic && active
  useEffect(() => {
    if (!playing || playback.paused) return undefined
    const timer = setTimeout(() => {
      const index = playback.index + 1
      dispatch({ type: 'scene', key: topic, state: flow[index] })
      setPlayback(index === flow.length - 1 ? null : { topic, index })
    }, 1450)
    return () => clearTimeout(timer)
  }, [flow, playback, playing, topic])
  const play = () => {
    if (playing) setPlayback({ ...playback, paused: !playback.paused })
    else {
      dispatch({ type: 'scene', key: topic, state: flow[0] })
      setPlayback({ topic, index: 0 })
    }
  }
  const chooseMaterials = () => {
    dispatch({ type: 'open' })
    switchTo('source-picker')
  }
  const returnToDraft = (add) => {
    if (add) dispatch({ type: 'add' })
    else change({ state: '正常', query: '', chosen: [], page: 1 })
    switchTo('business-form')
  }
  const tabs = Object.entries(simulationTopics).map(([key, { title }]) => {
    const Icon = icons[key]
    return (
      <button
        type="button"
        key={key}
        className="erp-sim-tab"
        id={`${prefix}-tab-${key}`}
        role="tab"
        aria-controls={`${prefix}-body`}
        aria-selected={topic === key}
        aria-label={title}
        onClick={() => switchTo(key)}
      >
        <Icon aria-hidden />
        <span>
          {title.slice(0, 2)}
          <wbr />
          {title.slice(2)}
        </span>
      </button>
    )
  })
  return (
    <div className="erp-control-simulation" ref={host}>
      <SlidingTabList className="erp-navigation-tabs erp-sim-tabs" aria-label="业务状态样例">
        {tabs}
      </SlidingTabList>
      <div role="tabpanel" id={`${prefix}-body`} aria-labelledby={`${prefix}-tab-${topic}`} className="erp-sim-body">
        <DevSimulationControls
          options={states}
          value={sample.state}
          onChange={simulate}
          playing={playing}
          paused={playing && playback.paused}
          onPlay={play}
        />
        <div className="erp-sim-content" data-sample-part="simulation-content">
          {topic === 'business-form' && (
            <Draft sample={sample} change={change} narrow={narrow} compact={width < 310} open={chooseMaterials} />
          )}
          {topic === 'source-picker' && (
            <MaterialList
              sample={sample}
              change={change}
              narrow={narrow}
              existing={draft.items}
              locked={cannotEdit(draft)}
              confirm={() => returnToDraft(true)}
              cancel={() => returnToDraft(false)}
            />
          )}
          {topic === 'table' && <MaterialList sample={sample} change={change} narrow={narrow} />}
          {topic === 'task-steps' && <Approval sample={sample} change={change} />}
        </div>
      </div>
    </div>
  )
}

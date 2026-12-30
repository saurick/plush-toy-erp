import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { App, Button, Spin } from 'antd'
import DevSimulationControls from './DevSimulationControls.jsx'
import SearchInput from '@/common/components/SearchInput'
import FilterSelect from '@/common/components/select/FilterSelect.jsx'
import AppTable from '@/common/components/table/AppTable'
import { AppReadTable, AppMatrixTable } from '@/common/components/table/AppReadTable.jsx'
import FilterChip from '@/common/components/navigation/FilterChip'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import AnchoredControlPopover, {
  FilterPopoverButton,
} from '@/common/components/overlay/AnchoredControlPopover.jsx'
import FilterPopoverPanel from '@/common/components/overlay/FilterPopoverPanel.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import { useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { MESSAGE_CONFIG } from '@/common/utils/feedbackConfig.mjs'
import BusinessRowItemCards from '@/erp/components/business-list/BusinessRowItemCards.jsx'
import BusinessCopyButton, { BusinessCopyField } from '@/erp/components/business-list/BusinessCopyButton.jsx'
import { formatDeliverySnapshotCopy } from '@/erp/utils/sourcePartySnapshots.mjs'
import DevControlUsageTable from './DevControlUsageTable.jsx'

const MATERIALS = [
  { id: 1, code: 'DEMO-003', name: '浅灰短毛绒', status: 'available' },
  { id: 2, code: 'DEMO-001', name: '白色填充棉', status: 'available' },
  { id: 3, code: 'DEMO-002', name: '深蓝织带', status: 'paused' },
]
const STATUS = [
  { value: 'available', label: '启用' },
  { value: 'paused', label: '停用' },
]
const TASK_ASSIGNEES = ['王小禾', '李小宁', '王小禾', '周小雨']
const ASSIGNEE_OPTIONS = [...new Set(TASK_ASSIGNEES)].map((name) => ({ value: name, label: name }))
const COLUMNS = [
  {
    title: '编码',
    dataIndex: 'code',
    sorter: (left, right) => left.code.localeCompare(right.code),
    render: (code, record) => <span data-sample-part={record.id === 1 ? 'example-row-id' : undefined}>{code}</span>,
  },
  { title: '材料', dataIndex: 'name' },
  {
    title: '状态',
    dataIndex: 'status',
    render: (value) => STATUS.find((item) => item.value === value)?.label,
  },
]

export function SearchInputExample({ usageExample, simulating }) {
  const [query, setQuery] = useState('')
  const input = useRef(null)
  useLayoutEffect(() => {
    if (usageExample === 'search-submit') setQuery((current) => current || 'DEMO-001')
    if (usageExample === 'search-hint') input.current?.focus({ preventScroll: true })
  }, [usageExample])
  const rows = MATERIALS.filter(({ code, name }) =>
    `${code} ${name}`.toLowerCase().includes(query.toLowerCase())
  )
  return (
    <div className="erp-control-example-stack">
      {simulating && (
        <DevSimulationControls
          options={['未搜索', '有结果', '无匹配']}
          value={!query ? '未搜索' : rows.length ? '有结果' : '无匹配'}
          onChange={(next) => setQuery({ 未搜索: '', 有结果: MATERIALS[0].code, 无匹配: '黑色灯芯绒' }[next])}
        />
      )}
      <SearchInput
        ref={input}
        aria-label="搜索样例材料"
        placeholder="材料名或编码"
        searchHint="可搜索材料名称及 DEMO 编码"
        value={query}
        onSearch={setQuery}
        allowClear
      />
      <output aria-label="材料搜索结果">
        {rows.length
          ? rows.map(({ name }) => name).join('、')
          : '没有匹配的材料'}
      </output>
    </div>
  )
}

export function FilterSelectExample({ usageExample, onDialogClose, simulating }) {
  const [assignee, setAssignee] = useState('')
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!usageExample) return
    setOpen(usageExample !== 'assignee-clear')
    if (usageExample === 'assignee-clear') setAssignee((current) => current || TASK_ASSIGNEES[0])
  }, [usageExample])
  const count = TASK_ASSIGNEES.filter((name) => !assignee || name === assignee).length
  return (
    <>
      {simulating && (
        <DevSimulationControls
          options={['不限', '已选中']}
          value={assignee ? '已选中' : '不限'}
          onChange={(next) => setAssignee(next === '不限' ? '' : TASK_ASSIGNEES[0])}
        />
      )}
      <div className="erp-control-input-field erp-control-filter-select-example">
        <FilterSelect
          label="办理人"
          labelPlacement="stacked"
          placeholder="输入姓名搜索"
          showSearch
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (!next && usageExample?.startsWith('assignee-') && usageExample !== 'assignee-clear') onDialogClose?.()
          }}
          optionFilterProp="label"
          value={assignee}
          onChange={setAssignee}
          options={ASSIGNEE_OPTIONS}
        />
        <output aria-label="筛选当前结果">
          {assignee || '不限'} · {count} 条任务
        </output>
      </div>
    </>
  )
}

export function TableExample({ usageExample }) {
  const [keys, setKeys] = useState([])
  const [loading, setLoading] = useState(false)
  useLayoutEffect(() => {
    if (usageExample) setLoading(usageExample === 'table-loading')
  }, [usageExample])
  const paged = usageExample === 'table-actions'
  return (
    <div className="erp-control-example-stack">
      {loading && (
        <div className="erp-control-example-row erp-control-example-compact" data-sample-part="table-loading" role="status">
          <Spin size="small" />
          <span>正在读取，保留现有列和记录</span>
          <Button onClick={() => setLoading(false)}>完成读取</Button>
        </div>
      )}
      <div data-sample-part="table-surface" aria-busy={loading}>
        <AppTable
          rowKey="id"
          columns={COLUMNS}
          dataSource={MATERIALS}
          rowSelection={{ selectedRowKeys: keys, onChange: setKeys, preserveSelectedRowKeys: true }}
          pagination={paged ? { pageSize: 2, showSizeChanger: false } : false}
        />
      </div>
      <div><output aria-label="表格已选记录">已选 {keys.length} 条</output></div>
    </div>
  )
}

export function ReadTableExample() {
  return (
    <AppReadTable aria-label="材料对照示例">
      <thead><tr><th scope="col">材料</th><th scope="col">编码</th><th scope="col">状态</th></tr></thead>
      <tbody>
        {MATERIALS.map(({ id, name, code, status }) => (
          <tr key={id}>
            <th scope="row">{name}</th><td>{code}</td><td>{STATUS.find((item) => item.value === status)?.label}</td>
          </tr>
        ))}
      </tbody>
    </AppReadTable>
  )
}

const SAMPLE_SCENARIOS = ['正常办理', '无权限']
const SAMPLE_CHECKS = [
  { step: '收货', checks: ['核对到货数量', '拦截未授权收货'] },
  { step: '检验', checks: ['核对检验结果', null] },
]

export function MatrixTableExample() {
  const [selected, setSelected] = useState(null)
  return (
    <div className="erp-control-example-stack">
      <AppMatrixTable aria-label="场景核对示例">
        <thead><tr><th scope="col">环节</th>{SAMPLE_SCENARIOS.map((name) => <th scope="col" key={name}>{name}</th>)}</tr></thead>
        <tbody>
          {SAMPLE_CHECKS.map(({ step, checks }) => (
            <tr key={step}>
              <th scope="row">{step}</th>
              {checks.map((evidence, index) => {
                const label = `${step} · ${SAMPLE_SCENARIOS[index]}`
                const status = evidence ? '已有记录' : '待补证据'
                return (
                  <td key={label}>
                    <button
                      type="button"
                      data-matrix-action=""
                      aria-label={`${label} · ${status}`}
                      aria-pressed={selected?.label === label}
                      onClick={() => setSelected({ label, evidence })}
                    >
                      {status}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </AppMatrixTable>
      <output>{selected ? `${selected.label} · ${selected.evidence || '暂无执行记录'}` : '选择一个场景查看依据'}</output>
    </div>
  )
}

const DEMO_SHIPMENTS = [
  { id: 1, shipmentNo: 'SH-DEMO-01', tracking: 'WL-DEMO-01' },
  { id: 2, shipmentNo: 'SH-DEMO-02', tracking: 'WL-DEMO-02', recipient: '样例收货人', phone: '010-00000000', address: '样例工业园 2 号' },
  { id: 3, shipmentNo: 'SH-DEMO-03' },
]
const copyColumns = (messageApi) => [
  { title: '出货单号', dataIndex: 'shipmentNo' },
  {
    title: '物流单号',
    dataIndex: 'tracking',
    render: (value) => value ? <BusinessCopyField label="物流单号" value={value} messageApi={messageApi} /> : '—',
  },
  {
    title: '收货信息',
    key: 'delivery',
    render: (record) => {
      const value = formatDeliverySnapshotCopy(record)
      return value ? (
        <BusinessCopyButton label="收货信息" value={value} showLabel messageApi={messageApi} />
      ) : '—'
    },
  },
]

export function BusinessCopyExample() {
  const host = useOverlayScope()?.host
  return (
    <App message={{ ...MESSAGE_CONFIG, getContainer: host ? () => host : undefined }}>
      <BusinessCopyTable />
    </App>
  )
}

function BusinessCopyTable() {
  const { message } = App.useApp()
  const columns = useMemo(() => copyColumns(message), [message])
  const [selected, setSelected] = useState([1])
  return (
    <div className="erp-control-example-stack">
      <div data-sample-part="copy-table">
        <AppTable
          rowKey="id"
          dataSource={DEMO_SHIPMENTS}
          columns={columns}
          pagination={false}
          rowSelection={{ type: 'radio', selectedRowKeys: selected, onChange: setSelected }}
          onRow={(record) => ({ onClick: () => setSelected([record.id]) })}
        />
      </div>
      <div><output aria-label="当前选中出货单">{DEMO_SHIPMENTS.find(({ id }) => selected.includes(id))?.shipmentNo ?? '未选中'}</output></div>
      <BusinessRowItemCards
        items={DEMO_SHIPMENTS.filter(({ id }) => selected.includes(id))}
        getItemLabel={() => '选中出货单明细'}
        getItemFields={(item) => [
          { label: '出货单号', value: item.shipmentNo, copyable: true },
          { label: '明细物流单号', value: item.tracking || '未填写', copyable: true, copyValue: item.tracking },
        ]}
      />
    </div>
  )
}

export function CountedFilterExample({ usageExample, simulating }) {
  const [disabled, setDisabled] = useState(false)
  const [selected, setSelected] = useState(false)
  useLayoutEffect(() => {
    if (usageExample === 'chip-selected') setSelected(true)
  }, [usageExample])
  return (
    <div className={simulating ? 'erp-control-example-row' : 'erp-control-example-row erp-control-example-compact'}>
      {simulating && (
        <DevSimulationControls
          options={['未选中', '已选中', '禁用']}
          value={disabled ? '禁用' : selected ? '已选中' : '未选中'}
          onChange={(next) => {
            setDisabled(next === '禁用')
            setSelected(next === '已选中')
          }}
        />
      )}
      <FilterChip
        disabled={disabled}
        count={2}
        data-sample-part="counted-filter"
        selected={selected}
        onClick={() => setSelected((current) => !current)}
      >
        待核对
      </FilterChip>
      <span data-sample-part="counted-filter-help">
        <SupplementalHelp label="待核对数量" content="2 条是当前查询范围内仍待核对的演示记录。" />
      </span>
      {!simulating && <FilterChip disabled data-sample-part="disabled-filter">已取消</FilterChip>}
      <output aria-label="筛选按钮状态">
        {selected ? '仅查看待核对' : '查看全部记录'}
      </output>
    </div>
  )
}

export function FilterPopoverExample({ usageId, usageRules, simulating }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [part, setPart] = useState(null)
  const trigger = useRef(null)
  const panel = useRef(null)
  const ruleRef = useRef(null)
  const panelId = useId()
  const close = () => {
    const destination = ruleRef.current ?? trigger.current
    ruleRef.current = null
    setOpen(false)
    destination?.focus({ preventScroll: true })
  }
  const locateUsage = (nextPart, rule) => {
    ruleRef.current = rule
    trigger.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    setPart(nextPart)
    setOpen(true)
    if (open) panel.current?.focus({ preventScroll: true })
  }
  const preview = (
    <div className="erp-control-example-row">
      <AnchoredControlPopover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            ruleRef.current = null
          } else {
            setPart(null)
          }
        }}
        afterOpenChange={(next) => {
          if (next && ruleRef.current === document.activeElement) {
            panel.current?.focus({ preventScroll: true })
          }
        }}
        trigger="click"
        placement="bottomLeft"
        content={
          <div
            id={panelId}
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-label="样例筛选条件"
            data-usage-popover-part={part ?? undefined}
            onKeyDownCapture={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                close()
              }
            }}
          >
            <FilterPopoverPanel
              panelRef={panel}
              onClear={() => setStatus('')}
              clearDisabled={!status}
              onDismiss={close}
            >
              <FilterChipGroup
                label="材料状态"
                options={STATUS}
                value={status}
                onChange={setStatus}
              />
            </FilterPopoverPanel>
          </div>
        }
      >
        <FilterPopoverButton
          ref={trigger}
          count={status ? 1 : 0}
          className={part === 'trigger' ? 'erp-control-usage-highlight' : undefined}
          aria-controls={open ? panelId : undefined}
          aria-expanded={open}
        />
      </AnchoredControlPopover>
      <output aria-label="总筛选当前条件">
        {STATUS.find(({ value }) => value === status)?.label ?? '不限状态'}
      </output>
    </div>
  )
  return (
    <div className="erp-control-popover-example">
      {simulating && (
        <DevSimulationControls
          options={['不限', '已筛选', '展开']}
          value={open ? '展开' : status ? '已筛选' : '不限'}
          onChange={(next) => {
            setOpen(next === '展开')
            if (next !== '展开') setStatus(next === '不限' ? '' : 'available')
          }}
        />
      )}
      {preview}
      {usageRules && (
        <DevControlUsageTable
          id={usageId}
          rows={usageRules}
          hint="点整行可打开浮层并高亮对应部位"
          activeTarget={part}
          dialogTargets={usageRules.map((row) => row[3])}
          onLocate={locateUsage}
        />
      )}
    </div>
  )
}

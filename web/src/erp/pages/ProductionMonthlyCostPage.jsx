import React, { useState } from 'react'
import { Button, Popconfirm, Space, Tag, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import { useMonthlyCostTrial } from '../components/finance/MonthlyCostTrialProvider.jsx'
import ReviewMonthPicker from '../components/finance/ReviewMonthPicker.jsx'
import MonthlyCostOrderPicker from '../components/finance/MonthlyCostOrderPicker.jsx'
import MonthlyCostDetailsModal from '../components/finance/MonthlyCostDetailsModal.jsx'
import BusinessLink from '../components/business-list/BusinessLink.jsx'
import BusinessStatusFilter from '../components/business-list/BusinessStatusFilter.jsx'
import {
  BusinessActionTooltip,
  SelectionActionBar,
  SelectionClearAction,
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessPageLayout,
  BusinessSearchInput,
  ToolbarButton,
} from '../components/business-list/BusinessListLayout.jsx'
import { calculateMonthlyCost, formatTrialAmount, MONTH_END_CHECK_PATH, MONTHLY_COST_PROGRESS, summarizeMonthlyCosts } from '../utils/monthlyCostTrial.mjs'

const totalsColumns = [
  { key: 'total', title: '归集金额' },
  { key: 'ending', title: '期末在制' },
  { key: 'finished', title: '完工成本' },
  { key: 'variance', title: '与计划差额' },
]

export default function ProductionMonthlyCostPage() {
  const { visibleMenuPaths = [] } = useBusinessPageContext() || {}
  const { month, trials, applyTrial, removeTrial, selectMonth } = useMonthlyCostTrial()
  const [keyword, setKeyword] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [picking, setPicking] = useState(false)
  const [details, setDetails] = useState(null)
  const rows = trials.map((trial) => ({ ...trial, result: calculateMonthlyCost(trial) }))
  const summary = summarizeMonthlyCosts(rows.map(({ result }) => result))
  const visibleRows = rows.filter(({ orderNo, product, result }) =>
    (!statusFilter || !result.ready) && `${orderNo} ${product}`.toLowerCase().includes(submitted)
  )
  const [selection, setSelection] = useState(null)
  const currentRow = visibleRows.find((row) => selection?.month === month && row.id === selection.id)
  const openRow = (row) => setDetails({ month, trial: trials.find(({ id }) => id === row.id) })
  const displayDetails = details?.month === month ? details.trial : null
  const columns = [
    {
      title: '工单 / 产品',
      key: 'order',
      width: 212,
      render: (_, row) => (
        <Space size={0} direction="vertical">
          <Button
            type="link"
            size="small"
            aria-label={`查看 ${row.orderNo} 成本明细`}
            onClick={() => openRow(row)}
          >
            {row.orderNo}
          </Button>
          {row.product && <Typography.Text type="secondary">{row.product}</Typography.Text>}
        </Space>
      ),
    },
    {
      title: '完工进度',
      dataIndex: 'progress',
      width: 114,
      render: (value) => MONTHLY_COST_PROGRESS.find(({ value: option }) => value === option)?.label || '—',
    },
    ...totalsColumns.map(({ key, title }) => ({
      title,
      key,
      width: 117,
      align: 'right',
      render: (_, { result }) => formatTrialAmount(result[key]),
    })),
    {
      title: '试算状态',
      key: 'status',
      width: 100,
      render: (_, { result }) => <Tag color={result.ready ? 'success' : 'warning'}>{result.ready ? '试算就绪' : '待核'}</Tag>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 90,
      render: (_, { id, orderNo }) => (
        <Popconfirm title={`移出 ${orderNo} 的本月试算？`} okText="移出" cancelText="保留" onConfirm={() => removeTrial(month, id)}>
          <Button size="small" type="link" aria-label={`移出 ${orderNo}`}>移出</Button>
        </Popconfirm>
      ),
    },
  ]
  return (
    <BusinessPageLayout>
      <BusinessOperationPanel
        compact
        commandSummary={(
          <ReviewMonthPicker
            label="核算月份"
            month={month}
            onChange={(next) => {
              setPicking(false)
              setDetails(null)
              selectMonth(next)
            }}
          />
        )}
        filters={(
          <>
            <BusinessStatusFilter
              inline
              aria-label="试算状态"
              allLabel="全部状态"
              showCounts={false}
              value={statusFilter}
              onChange={setStatusFilter}
              options={[{ label: '仅看待核', value: 'pending' }]}
            />
            <BusinessSearchInput
              value={keyword}
              aria-label="搜索工单或产品"
              placeholder="搜索工单、产品"
              onChange={(event) => setKeyword(event.target.value)}
              onSearch={(value) => setSubmitted(value.trim().toLowerCase())}
            />
          </>
        )}
        actions={visibleMenuPaths.includes(MONTH_END_CHECK_PATH) ? (
          <BusinessLink to={`${MONTH_END_CHECK_PATH}?month=${month}`}>去月末检查</BusinessLink>
        ) : null}
        primaryAction={<ToolbarButton type="primary" icon={<PlusOutlined />} onClick={() => setPicking(true)}>添加工单</ToolbarButton>}
      >
        <SelectionActionBar embedded selectedCount={currentRow ? 1 : 0} selectedLabel={currentRow?.orderNo}>
          <SelectionClearAction selectedCount={currentRow ? 1 : 0} onClear={() => setSelection(null)} />
          <BusinessActionTooltip disabled={!currentRow} disabledReason="请先选择一条记录">
            <Button icon={recordActionIcons.view} data-business-action-role="view" data-business-action-key="view-details" disabled={!currentRow} onClick={() => openRow(currentRow)}>
              查看成本明细
            </Button>
          </BusinessActionTooltip>
        </SelectionActionBar>
      </BusinessOperationPanel>
      <BusinessDataTable
        rowSelection={{
          type: 'radio',
          selectedRowKeys: currentRow ? [currentRow.id] : [],
          onChange: ([id]) => setSelection({ month, id }),
        }}
        onOpenRecord={openRow}
        tableHeader={(
          <Space wrap size={[12, 4]}>
            <Typography.Text strong>本月试算合计</Typography.Text>
            <Typography.Text type="secondary">{summary.count} 张工单 · {summary.pending} 张待核 · CNY 元</Typography.Text>
            {totalsColumns.map(({ key, title }) => (
              <span key={key}>{title} <strong>{formatTrialAmount(summary[key])}</strong></span>
            ))}
          </Space>
        )}
        rowKey="id"
        columns={columns}
        dataSource={visibleRows}
        pagination={false}
        emptyDescription={rows.length ? '没有符合条件的工单' : '本月暂无试算工单。添加工单后录入费用和来源。'}
      />
      {picking && <MonthlyCostOrderPicker
        key={month}
        month={month}
        trials={trials}
        onClose={() => setPicking(false)}
        onSelect={(trial) => {
          setPicking(false)
          setDetails({ month, trial })
        }}
      />}
      {displayDetails && <MonthlyCostDetailsModal
        key={`${month}:${displayDetails.id}`}
        month={month}
        trial={displayDetails}
        sourceVisible={visibleMenuPaths.includes('/erp/production/orders')}
        onClose={() => setDetails(null)}
        onApply={(trial) => {
          applyTrial(month, trial)
          setDetails(null)
        }}
      />}
    </BusinessPageLayout>
  )
}

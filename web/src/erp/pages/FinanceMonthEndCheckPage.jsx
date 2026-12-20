import React, { useState } from 'react'
import { Button, Descriptions, Space, Tag } from 'antd'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import BusinessModal from '../components/business-list/BusinessModal.jsx'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import BusinessLink from '../components/business-list/BusinessLink.jsx'
import { BusinessActionTooltip, SelectionActionBar, SelectionClearAction, BusinessDataTable, BusinessOperationPanel, BusinessPageLayout } from '../components/business-list/BusinessListLayout.jsx'
import ReviewMonthPicker from '../components/finance/ReviewMonthPicker.jsx'
import { useMonthlyCostTrial } from '../components/finance/MonthlyCostTrialProvider.jsx'
import { calculateMonthlyCost, formatTrialAmount, MONTHLY_COST_PATH, summarizeMonthlyCosts } from '../utils/monthlyCostTrial.mjs'

const payments = { path: '/erp/finance/payments', label: '查看收付款' }
const checks = [
  {
    key: 'settlement',
    title: '应收应付核对',
    role: '往来会计',
    instruction: '核对出货应收、入库或委外应付、预收预付及核销余额。跟进差额和未结项。',
    destinations: [
      { path: '/erp/finance/receivables', label: '查看应收' },
      { path: '/erp/finance/payables', label: '查看应付' },
      { path: '/erp/finance/reconciliation', label: '查看期间对账' },
      payments,
    ],
  },
  {
    key: 'cash',
    title: '银行对账与出纳交接',
    role: '出纳',
    instruction: '准备本月银行流水和现金日记账，与 ERP 收付款记录逐笔核对，标记未达账后交接。',
    destinations: [payments],
  },
  {
    key: 'cost',
    title: '库存与成本检查',
    role: '成本会计 / 仓库',
    instruction: '核对本月工单范围、已过账领退料、委外验收、人工及制造费用分配，再确认在制与完工成本的试算结果。',
    destinations: [{ path: MONTHLY_COST_PATH, label: '查看月度成本', carryMonth: true }],
  },
  {
    key: 'general-ledger',
    title: '凭证交接与总账关账',
    role: '总账会计',
    external: true,
    instruction: '备齐业务单据、成本归集依据和未过账事项清单。在现有财务系统办理凭证、成本结转和正式关账。',
  },
  {
    key: 'assets',
    title: '固定资产折旧',
    role: '资产会计',
    external: true,
    instruction: '在现有财务系统核对折旧、处置及归属。应计入制造费用的折旧，由财务确认分配金额。',
  },
  {
    key: 'tax',
    title: '税控及纳税申报',
    role: '税务会计',
    external: true,
    instruction: '核对发票和申报基础资料，在现有财务或税务系统办理税控和纳税申报。',
    destinations: [{ path: '/erp/finance/invoices', label: '查看发票' }],
  },
]

function CheckStatus({ status }) {
  return <Tag color={status === '试算就绪' ? 'success' : status === '待核' ? 'warning' : undefined}>{status}</Tag>
}

export default function FinanceMonthEndCheckPage() {
  const { visibleMenuPaths = [] } = useBusinessPageContext() || {}
  const { month, trials, selectMonth } = useMonthlyCostTrial()
  const [openKey, setOpenKey] = useState('')
  const costVisible = visibleMenuPaths.includes(MONTHLY_COST_PATH)
  const cost = summarizeMonthlyCosts(costVisible ? trials.map(calculateMonthlyCost) : [])
  const rows = checks.map((check) => ({
    ...check,
    status: check.external ? '外部办理' : check.key === 'cost' && cost.ready ? '试算就绪' : '待核',
    destinations: (check.destinations || []).filter(({ path }) => visibleMenuPaths.includes(path)),
  }))
  const [selection, setSelection] = useState(null)
  const currentRow = rows.find((row) => selection?.month === month && row.key === selection.id)
  const openRow = (row) => setOpenKey(row.key)
  const selected = rows.find(({ key }) => key === openKey)

  function destinationLink({ path, label, carryMonth }) {
    return <BusinessLink key={path} to={carryMonth ? `${path}?month=${month}` : path}>{label}</BusinessLink>
  }
  const columns = [
    {
      title: '检查事项',
      dataIndex: 'title',
      width: 244,
      render: (title, { key }) => (
        <Button type="link" size="small" onClick={() => setOpenKey(key)}>{title}</Button>
      ),
    },
    { title: '责任岗位', dataIndex: 'role', width: 138 },
    { title: '状态', dataIndex: 'status', width: 116, render: (status) => <CheckStatus status={status} /> },
    {
      title: '办理入口',
      key: 'entry',
      width: 196,
      render: (_, row) => {
        if (row.external) return '现有财务 / 税务系统'
        const main = row.key === 'settlement' ? row.destinations.find(({ path }) => path === payments.path) || row.destinations[0] : row.destinations[0]
        return main ? destinationLink(main) : '请交责任岗位核对'
      },
    },
  ]
  return (
    <BusinessPageLayout>
      <BusinessOperationPanel
        compact
        filters={(
          <ReviewMonthPicker
            inline
            label="检查月份"
            month={month}
            onChange={(next) => {
              setOpenKey('')
              selectMonth(next)
            }}
          />
        )}
      >
        <SelectionActionBar embedded selectedCount={currentRow ? 1 : 0} selectedLabel={currentRow?.title}>
          <SelectionClearAction selectedCount={currentRow ? 1 : 0} onClear={() => setSelection(null)} />
          <BusinessActionTooltip disabled={!currentRow} disabledReason="请先选择一条记录">
            <Button icon={recordActionIcons.view} data-business-action-role="view" data-business-action-key="view-details" disabled={!currentRow} onClick={() => openRow(currentRow)}>
              查看检查项
            </Button>
          </BusinessActionTooltip>
        </SelectionActionBar>
      </BusinessOperationPanel>
      <BusinessDataTable
        rowSelection={{
          type: 'radio',
          selectedRowKeys: currentRow ? [currentRow.key] : [],
          onChange: ([id]) => setSelection({ month, id }),
        }}
        onOpenRecord={openRow}
        rowKey="key"
        columns={columns}
        dataSource={rows}
        pagination={false}
      />
      {selected && (
        <BusinessModal
          open
          title={selected.title}
          onCancel={() => setOpenKey('')}
          footer={<Button onClick={() => setOpenKey('')}>返回检查清单</Button>}
        >
          <Descriptions
            size="small"
            column={1}
            items={[
              { key: 'month', label: '检查月份', children: month },
              { key: 'role', label: '责任岗位', children: selected.role },
              { key: 'status', label: '状态', children: <CheckStatus status={selected.status} /> },
              { key: 'instruction', label: '核对与交接', children: selected.instruction },
              ...(selected.key === 'cost' ? [{
                key: 'cost',
                label: '本月试算',
                children: cost.ready
                  ? `${cost.count} 张已纳入工单 · 在制 ${formatTrialAmount(cost.ending)} / 完工 ${formatTrialAmount(cost.finished)} CNY 元`
                  : cost.count ? `${cost.pending} 张工单待核 · 共纳入 ${cost.count} 张` : '本月暂无可查看的试算结果',
              }] : []),
              ...(selected.destinations.length > 0 ? [{
                key: 'destinations',
                label: '相关页面',
                children: <Space wrap>{selected.destinations.map(destinationLink)}</Space>,
              }] : []),
            ]}
          />
        </BusinessModal>
      )}
    </BusinessPageLayout>
  )
}

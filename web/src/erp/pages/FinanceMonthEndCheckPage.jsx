import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Descriptions, Space, Tag } from 'antd'
import { BusinessLineageEmptyState } from '@/erp/components/help/BusinessLineage.jsx'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import BusinessModal from '../components/business-list/BusinessModal.jsx'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import BusinessLink from '../components/business-list/BusinessLink.jsx'
import { BusinessActionTooltip, SelectionActionBar, SelectionClearAction, BusinessDataTable, BusinessOperationPanel, BusinessPageLayout } from '../components/business-list/BusinessListLayout.jsx'
import { refreshPageReads } from '../components/PageLoadFeedback.jsx'
import useFinanceMonthReview from '../components/finance/useFinanceMonthReview.js'
import FinanceMonthReview from '../components/finance/FinanceMonthReview.jsx'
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
      { path: '/erp/finance/reconciliation', label: '查看单笔核对', workspace: 'records' },
      { path: '/erp/finance/reconciliation', label: '查看期间对账', carryMonth: true, workspace: 'statement' },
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
    key: 'supply',
    title: '来源与三单差异',
    role: '往来会计 / 采购',
    instruction: '核实漏生账款、未开票和三单差异。先更正来源，再据实填写处置依据。',
    destinations: [
      { path: '/erp/finance/payables', label: '查看应付' },
      { path: '/erp/finance/receivables', label: '查看应收' },
      { path: '/erp/finance/reconciliation', workspace: 'invoice-checks', label: '查看三单核对' },
      { path: '/erp/finance/invoices', label: '查看发票' },
    ],
  },
  {
    key: 'costReview',
    title: '工单成本复核',
    role: '成本会计',
    instruction: '逐单检查发布至关闭期间的工单。漏算、暂估和来源变化须回月度成本处理。',
    destinations: [{ path: MONTHLY_COST_PATH, label: '查看月度成本', carryMonth: true }],
  },
  {
    key: 'handoff',
    title: '月末汇交复核',
    role: '财务负责人',
    instruction: '往来、出纳、来源与三单、成本四项独立复核后登记三份交接依据。此处不办理正式关账、折旧或申报。',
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
  return <Tag color={['试算就绪', '已核对', '已交接', '已复核'].includes(status) ? 'success' : ['待核', '待复核'].includes(status) ? 'warning' : undefined}>{status}</Tag>
}

export default function FinanceMonthEndCheckPage() {
  const { visibleMenuPaths = [], adminProfile, registerPageRefresh } = useBusinessPageContext() || {}
  const costVisible = visibleMenuPaths.includes(MONTHLY_COST_PATH)
  const { month, trials, saved, reviewsReady, loading, error, retry, selectMonth } = useMonthlyCostTrial(adminProfile, costVisible)
  const settlement = useFinanceMonthReview(adminProfile, month, 'settlement')
  const cash = useFinanceMonthReview(adminProfile, month, 'cash')
  const supply = useFinanceMonthReview(adminProfile, month, 'supply')
  const costReview = useFinanceMonthReview(adminProfile, month, 'cost')
  const handoff = useFinanceMonthReview(adminProfile, month, 'handoff')
  const reviewsByItem = { settlement, cash, supply, costReview, handoff }
  const refresh = useMemo(() => {
    const reads = [settlement.reload, cash.reload, supply.reload, costReview.reload, handoff.reload, retry].filter(Boolean)
    return reads.length ? () => refreshPageReads(...reads.map((read) => read())) : null
  }, [settlement.reload, cash.reload, supply.reload, costReview.reload, handoff.reload, retry])
  useEffect(() => {
    if (!refresh || !registerPageRefresh) return
    // 成本记录按月缓存，切换月份或离开清单后，旧月份的返回不能提示当前页已刷新。
    let active = true
    const unregister = registerPageRefresh(async () => {
      const result = await refresh()
      return active ? result : null
    })
    return () => {
      active = false
      unregister?.()
    }
  }, [registerPageRefresh, refresh])
  const navigate = useBusinessNavigate()
  const [openKey, setOpenKey] = useState('')
  const cost = summarizeMonthlyCosts(reviewsReady ? trials.map((trial) => trial.savedResult ?? calculateMonthlyCost(trial)) : [])
  const reviews = summarizeMonthlyCosts(saved.map((trial) => trial.savedResult))
  const estimated = saved.filter((trial) => trial.savedResult.status === '含暂估').length
  const reviewSummary = reviewsReady
    ? `已保存 ${reviews.count} 张（其中 ${reviews.count - reviews.pending} 张已核对、${reviews.pending} 张待核）${estimated ? ` · ${estimated} 张含暂估` : ''}`
    : loading ? '正在读取本月成本核对记录' : ''
  const costStatus = reviewsReady && reviews.ready ? (costReview.review?.confirmed ? '已复核' : '已录工单核完')
    : !reviews.count && cost.ready ? '试算就绪' : '待核'
  const rows = checks.map((check) => ({
    ...check,
    entry: reviewsByItem[check.key],
    status: check.external ? '外部办理' : check.key === 'cost' ? costStatus : reviewsByItem[check.key].status,
    destinations: (check.destinations || []).filter(({ path }) => visibleMenuPaths.includes(path)),
  }))
  const [selection, setSelection] = useState(null)
  const currentRow = rows.find((row) => selection?.month === month && row.key === selection.id)
  const openRow = (row) => setOpenKey(row.key)
  const destination = currentRow?.destinations.find(({ path }) => path === payments.path) || currentRow?.destinations[0]
  const selected = rows.find(({ key }) => key === openKey)

  function destinationPath({ path, carryMonth, workspace }) {
    if (!carryMonth && !workspace) return path
    const params = new URLSearchParams()
    if (carryMonth) params.set('month', month)
    if (workspace) params.set('workspace', workspace)
    return `${path}?${params}`
  }
  function destinationLink(item) {
    const target = destinationPath(item)
    return <BusinessLink key={target} to={target}>{item.label}</BusinessLink>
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
      title: '办理说明',
      key: 'instruction',
      render: (_, row) => {
        if (row.entry) return row.entry.summary
        if (row.external) return '现有财务 / 税务系统'
        if (row.key === 'cost' && reviewSummary) return <>{reviewSummary}{' · 全月结果见工单成本复核'}</>
        return row.destinations.length ? row.instruction : '请交责任岗位核对'
      },
    },
  ]
  return (
    <BusinessPageLayout>
      <BusinessOperationPanel
        lineage={{ inline: true, pageKey: 'finance-month-end-check' }}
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
          {destination && (
            <Button icon={recordActionIcons.related} data-business-action-role="related" data-business-action-key="open-destination" onClick={() => navigate(destinationPath(destination))}>
              {destination.label}
            </Button>
          )}
        </SelectionActionBar>
      </BusinessOperationPanel>
      {error && <Alert type="warning" message={error} action={<Button onClick={retry}>重新读取</Button>} />}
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
        emptyDescription={error || <BusinessLineageEmptyState pageKey="finance-month-end-check" />}
        pagination={false}
      />
      {selected && (
        <BusinessModal
          open
          size={selected.entry ? 'recordDetails' : 'localAction'}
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
              ...(selected.key === 'cost' && reviewSummary ? [
                { key: 'reviews', label: '成本核对记录', children: reviewSummary },
              ] : []),
              ...(selected.key === 'cost' && reviewsReady ? [{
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
          {selected.entry && (
            <FinanceMonthReview key={[month, selected.key, selected.entry.review?.revision, selected.entry.review?.basis].join('/')} entry={selected.entry} onSaved={refresh} />
          )}
        </BusinessModal>
      )}
    </BusinessPageLayout>
  )
}

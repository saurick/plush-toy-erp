import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Space, Tag, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { BusinessLineageEmptyState } from '@/erp/components/help/BusinessLineage.jsx'
import { message, useModal } from '@/common/utils/antdApp'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import { useMonthlyCostTrial } from '../components/finance/MonthlyCostTrialProvider.jsx'
import ReviewMonthPicker from '../components/finance/ReviewMonthPicker.jsx'
import MonthlyCostMargins from '../components/finance/MonthlyCostMargins.jsx'
import MonthlyCostOrderPicker from '../components/finance/MonthlyCostOrderPicker.jsx'
import { CostHistory } from '../components/finance/ProductionCostPanel.jsx'
import { canReviewCosts, costTrialReviewState, updateCostTrial } from '../utils/productionCost.mjs'
import MonthlyMaterialReview from '../components/finance/MonthlyMaterialReview.jsx'
import MonthlyCostDetailsModal from '../components/finance/MonthlyCostDetailsModal.jsx'
import BusinessFormPage from '../components/business-list/BusinessFormPage.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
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
import { calculateMonthlyCost, formatTrialAmount, MONTHLY_COST_PROGRESS, summarizeMonthlyCosts } from '../utils/monthlyCostTrial.mjs'

const totalsColumns = [
  { key: 'total', title: '归集金额' },
  { key: 'ending', title: '期末在制' },
  { key: 'finished', title: '完工成本' },
  { key: 'variance', title: '与计划差额' },
]

export default function ProductionMonthlyCostPage() {
  const { adminProfile } = useBusinessPageContext() || {}
  const trialState = useMonthlyCostTrial(adminProfile)
  // 离开守卫通过、路由月份实际改变后才释放当月的编辑状态。
  return <MonthlyTrialWorkspace key={`${trialState.month}:${trialState.epoch}`} trialState={trialState} />
}

function MonthlyTrialWorkspace({ trialState }) {
  const { visibleMenuPaths = [], adminProfile, registerPageLeaveGuard } = useBusinessPageContext() || {}
  const { month, trials, applyTrial, mergeCostReceipt, removeTrial, selectMonth } = trialState
  const modal = useModal()
  const [drafts, setDrafts] = useState({})
  const [noteDrafts, setNoteDrafts] = useState({})
  const [submitted, setSubmitted] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [restoreIndex, setRestoreIndex] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [details, setDetails] = useState(null)
  const mayReadSaved = canReviewCosts(adminProfile) && !trialState.restricted
  const rows = useMemo(() => trials.map((trial) => {
    const { newer } = costTrialReviewState(trial)
    const result = trial.savedResult ?? calculateMonthlyCost(trial)
    return {
      ...trial,
      newer,
      result: newer || trial.sourceChanged ? { ...result, ready: false, status: '待核' } : result,
    }
  }), [trials])
  const summary = summarizeMonthlyCosts(rows.map(({ result }) => result))
  const visibleRows = rows.filter(({ orderNo, product, result }) =>
    (!statusFilter || !result.ready) && `${orderNo} ${product}`.toLowerCase().includes(submitted.toLowerCase())
  )
  const [selection, setSelection] = useState(null)
  const currentRow = visibleRows.find((row) => selection?.month === month && row.id === selection.id)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewFooter, setReviewFooter] = useState(null)
  // 调整试算可能令工单退出「仅看待核」，核对结束前仍应留在当前工单。
  const reviewing = reviewOpen ? rows.find((row) => row.id === selection?.id) : null
  // The view may unmount on a tab, month, filter or work order change.
  const reviewKey = reviewing && `${month}:${reviewing.id}`
  const updateCostDraft = useCallback((next) => {
    setDrafts((previous) => ({ ...previous, [reviewKey]: next }))
  }, [reviewKey])
  // 说明只保留在当月工作区；正式保存后才随回执进入跨页共享的工单列表。
  const active = drafts[reviewKey]
  const trialWithNotes = useMemo(() => {
    if (!reviewing || !active) return reviewing
    const notes = active.record ? active.record.input.notes : active.notes
    return { ...reviewing, materialNotes: notes || {} }
  }, [reviewing, active])
  const confirming = useRef(false)
  const confirmDiscard = useCallback((items, overlay) => {
    if (items.some((item) => item?.pending || item?.running)) {
      message.warning('成本核对尚未完成，请先回原工单核实结果。')
      return false
    }
    if (!items.some((item) => item?.unsaved)) return true
    if (confirming.current) return false
    confirming.current = true
    return new Promise((resolve) => {
      let settled = false
      const finish = (confirmed) => {
        if (settled) return
        settled = true
        confirming.current = false
        resolve(confirmed)
      }
      modal.confirm({
        maskClosable: true,
        getContainer: overlay === 'workspace' ? () => document.body : undefined,
        title: '放弃未保存的核对内容？',
        content: '未保存的实耗、核对说明和试算结果将丢失。',
        okText: '放弃修改',
        cancelText: '继续编辑',
        autoFocusButton: 'cancel',
        onOk: () => finish(true),
        onCancel: () => finish(false),
        afterClose: () => finish(false),
      })
    })
  }, [modal])
  // 核对说明尚未应用到试算时，切月、移出和带回历史也会释放这份草稿。
  const hasNoteChanges = (trial) => Object.entries(noteDrafts[trial.id] || {}).some(
    ([key, text]) => text !== (trial.materialNotes?.[key] ?? '')
  )
  const items = Object.values(drafts)
  if (trials.some(hasNoteChanges)) items.push({ unsaved: true })
  const needsGuard = items.some((item) => item.unsaved || item.pending || item.running)
  const currentDrafts = useRef(items)
  currentDrafts.current = items
  useEffect(() => {
    if (!needsGuard) return
    const leave = registerPageLeaveGuard?.(({ overlay } = {}) => confirmDiscard(currentDrafts.current, overlay))
    const beforeUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => { leave?.(); window.removeEventListener('beforeunload', beforeUnload) }
  }, [needsGuard, confirmDiscard, registerPageLeaveGuard])
  // 同页切月也会释放编辑区，路由守卫只负责其余离开路径。
  const changeMonth = async (next) => {
    if (!next || next === month || !(await confirmDiscard(currentDrafts.current))) return
    currentDrafts.current = []
    setNoteDrafts({})
    setDrafts({})
    selectMonth(next)
  }
  const clearDraft = (id) => {
    setNoteDrafts((current) => {
      const next = { ...current }
      delete next[id]
      return next
    })
    setDrafts((current) => {
      const next = { ...current }
      delete next[`${month}:${id}`]
      return next
    })
  }
  const canReplace = (id) => confirmDiscard([
    drafts[`${month}:${id}`],
    { unsaved: trials.some((trial) => trial.id === id && hasNoteChanges(trial)) },
  ])
  const openReview = (row) => {
    setReviewOpen(true)
    setSelection({ month, id: row.id })
  }
  const openRow = (row) => {
    const draft = drafts[`${month}:${row.id}`]
    if (draft?.running || draft?.pending) {
      message.warning('请先核实这张工单的成本核对结果。')
      return
    }
    setDetails({ month, trial: trials.find(({ id }) => id === row.id) })
  }
  const activeDraft = drafts[reviewKey] || (currentRow && drafts[`${month}:${currentRow.id}`])
  const locked = Boolean(activeDraft?.pending || activeDraft?.running)
  const recordReason = !currentRow ? '请先选择一张工单' : locked ? '请先核实这张工单的成本核对结果' : ''
  const removeCurrent = () => {
    if (!currentRow || locked) return
    const { id, orderNo } = currentRow
    modal.confirm({
      maskClosable: true,
      title: `移出 ${orderNo} 的本月试算？`,
      content: activeDraft?.unsaved || hasNoteChanges(currentRow) ? '尚未保存的核对说明、实耗与毛利也会被放弃。' : '仅移出本月试算，保留原工单和已保存的核对版本。',
      okText: '移出',
      cancelText: '保留',
      okButtonProps: { danger: true },
      autoFocusButton: 'cancel',
      onOk: () => {
        clearDraft(id)
        setReviewOpen(false)
        setSelection(null)
        removeTrial(month, id)
      },
    })
  }
  const displayDetails = details?.month === month ? details.trial : null
  const columns = [
    {
      title: '工单与产品',
      key: 'order',
      copyable: { dataIndex: 'orderNo', label: '工单号' },
      width: 212,
      widthGrow: 2,
      render: (_, row) => (
        <Space size={0} direction="vertical">
          <Button
            data-business-cell-interaction="identity"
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
      widthGrow: 1,
      render: (value, row) => (!row.sourceChanged && !row.newer &&
        MONTHLY_COST_PROGRESS.find(({ value: option }) => value === option)?.label) || '待核',
    },
    ...totalsColumns.map(({ key, title }) => ({
      title,
      key,
      width: 117,
      widthGrow: 1,
      align: 'right',
      render: (_, { result }) => formatTrialAmount(result[key]),
    })),
    {
      title: '核对状态',
      key: 'status',
      width: 100,
      widthGrow: 1,
      render: (_, { result, costReceipt, sourceChanged, latestRevision }) => (
        <Space direction="vertical" size={0}>
          <Tag color={result.ready && result.status !== '含暂估' ? 'success' : 'warning'}>
            {result.status ?? (result.ready ? '试算就绪' : '待核')}
          </Tag>
          {sourceChanged && <Typography.Text>来源已变化</Typography.Text>}
          {latestRevision ? (
            <>
              <Typography.Text>{costReceipt ? `试算依据第 ${costReceipt.revision} 版` : '手工试算未引用版本'}</Typography.Text>
              <Typography.Text>最新保存第 {latestRevision} 版</Typography.Text>
            </>
          ) : costReceipt && <Typography.Text>核对已保存第 {costReceipt.revision} 版</Typography.Text>}
        </Space>
      ),
    },
  ]
  return (
    <BusinessPageLayout>
      <BusinessOperationPanel
        lineage={{ pageKey: 'production-monthly-cost' }}
        compact
        commandSummary={(
          <ReviewMonthPicker
            label="核算月份"
            month={month}
            onChange={changeMonth}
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
              value={submitted}
              resetKey={`${month}:${restoreIndex}`}
              aria-label="搜索工单或产品"
              placeholder="搜索工单、产品"
              onSearch={(value) => setSubmitted(value.trim())}
            />
          </>
        )}
        actions={mayReadSaved && (
          <>
            <MonthlyCostMargins month={month} saved={trialState.saved} ready={trialState.reviewsReady} refresh={trialState.retry} />
            <ToolbarButton onClick={() => setHistoryOpen(true)}>成本核对记录</ToolbarButton>
          </>
        )}
        summary={(
          <>
            {trialState.restricted && (
              <Alert
                type="warning"
                message="当前账号无权读取完整成本，请核对成本读取权限和全部仓库范围。"
                description={trialState.error || '可继续手工试算。权限调整后请重新读取。'}
                action={<Button loading={trialState.loading} onClick={trialState.retry}>重新读取</Button>}
              />
            )}
            {trialState.error && !trialState.restricted && (
              <Alert type="warning" message={trialState.error} action={<Button onClick={trialState.retry}>重新读取</Button>} />
            )}
            <Space wrap size={[12, 4]}>
              <Typography.Text strong>本月试算合计</Typography.Text>
              <Typography.Text type="secondary">{summary.count} 张工单 · {summary.pending} 张待核 · CNY 元</Typography.Text>
              {totalsColumns.map(({ key, title }) => (
                <span key={key}>{title} <strong>{formatTrialAmount(summary[key])}</strong></span>
              ))}
            </Space>
          </>
        )}
        primaryAction={<ToolbarButton type="primary" icon={<PlusOutlined />} onClick={() => setPicking(true)}>添加工单</ToolbarButton>}
      >
        <SelectionActionBar embedded selectedCount={currentRow ? 1 : 0} selectedLabel={currentRow?.orderNo}>
          <SelectionClearAction selectedCount={currentRow ? 1 : 0} onClear={() => setSelection(null)} />
          <Button icon={recordActionIcons.materials} data-business-action-role="primary" data-business-action-key="review-materials" disabled={!currentRow} onClick={() => openReview(currentRow)}>
            用料核对
          </Button>
          <BusinessActionTooltip disabled={Boolean(recordReason)} disabledReason={recordReason}>
            <Button icon={recordActionIcons.view} data-business-action-role="view" data-business-action-key="view-details" disabled={Boolean(recordReason)} onClick={() => openRow(currentRow)}>
              查看成本明细
            </Button>
          </BusinessActionTooltip>
          <BusinessActionTooltip disabled={Boolean(recordReason)} disabledReason={recordReason}>
            <Button danger icon={recordActionIcons.cancel} data-business-action-role="danger" data-business-action-key="remove-trial" disabled={Boolean(recordReason)} onClick={removeCurrent}>
              移出试算
            </Button>
          </BusinessActionTooltip>
        </SelectionActionBar>
      </BusinessOperationPanel>
      <BusinessDataTable
        loading={trialState.loading}
        rowSelection={{
          type: 'radio',
          selectedRowKeys: currentRow ? [currentRow.id] : [],
          onChange: ([id]) => setSelection({ month, id }),
        }}
        onOpenRecord={openRow}
        rowKey="id"
        columns={columns}
        dataSource={visibleRows}
        pagination={false}
        emptyDescription={(trialState.restricted && '已保存的成本记录不可见') || trialState.error || (
          <BusinessLineageEmptyState
            pageKey="production-monthly-cost"
            filtered={Boolean(statusFilter || submitted)}
            onClear={() => { setStatusFilter(''); setSubmitted('') }}
          >
            <div>本月暂无试算工单。添加工单后录入费用和来源。</div>
            <div>点击「添加工单」查看可选工单。{canReviewCosts(adminProfile) && '打开「成本核对记录」可查看本月已保存的核对。'}</div>
          </BusinessLineageEmptyState>
        )}
      />
      {historyOpen && mayReadSaved && <CostHistory
        key={month}
        month={month}
        onDenied={trialState.denyRead}
        onClose={() => setHistoryOpen(false)}
        onRestore={async (record) => {
          const id = record.production_order_id
          if (!await canReplace(id)) return
          clearDraft(id)
          setRestoreIndex((v) => v + 1)
          mergeCostReceipt(month, record)
          setSubmitted('')
          setStatusFilter('')
          setHistoryOpen(false)
          openReview({ id })
        }}
      />}
      <BusinessFormPage
        open={Boolean(reviewing)}
        className="monthly-cost-review-page"
        title={`工单核对 · ${reviewing?.orderNo || ''}`}
        onCancel={() => setReviewOpen(false)}
        footer={(
          <>
            <div className="cost-review-footer" ref={setReviewFooter} />
            <ToolbarButton onClick={() => setReviewOpen(false)}>返回工单列表</ToolbarButton>
          </>
        )}
      >
        {reviewing && <MonthlyMaterialReview
          key={`${month}:${reviewing.id}:${restoreIndex}`}
          trial={trialWithNotes}
          footer={reviewFooter}
          month={month}
          adminProfile={adminProfile}
          onCostDenied={trialState.denyRead}
          allowCostReview={trialState.reviewsReady && (!reviewing.newer || Boolean(active?.pending || active?.running))}
          controls={(
            <>
              {reviewing.newer && <Typography.Text type="warning">已有新版，请从成本核对记录带回第 {reviewing.latestRevision} 版</Typography.Text>}
              <ReviewMonthPicker label="核算月份" month={month} onChange={changeMonth} />
              {visibleRows.length > 1 && currentRow && (
                <AppSelect
                  aria-label="切换核对工单"
                  allowClear={false /* 不可清空：核对内容和待保存草稿必须归属一张工单。 */}
                  value={reviewing.id}
                  options={visibleRows.map((row) => ({ value: row.id, label: row.orderNo }))}
                  onChange={(id) => setSelection({ month, id })}
                />
              )}
            </>
          )}
          onEdit={locked ? null : () => openRow(reviewing)}
          noteDrafts={noteDrafts[reviewing.id]}
          onDraftNote={(key, text) => setNoteDrafts((current) => ({
            ...current,
            [reviewing.id]: { ...current[reviewing.id], [key]: text },
          }))}
          costDraft={drafts[reviewKey]}
          updateCostDraft={updateCostDraft}
          onSaved={(record) => mergeCostReceipt(month, record)}
          onNote={(key, value) => {
            const notes = { ...trialWithNotes.materialNotes, [key]: value }
            const record = active?.record
            updateCostDraft(record ? {
              ...active,
              saved: false,
              unsaved: true,
              record: { ...record, input: { ...record.input, notes } },
            } : { notes, unsaved: true })
          }}
        />}
      </BusinessFormPage>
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
        onApply={async (trial) => {
          const changed = trial !== displayDetails
          if (changed) {
            if (!await canReplace(trial.id)) return
            clearDraft(trial.id)
          }
          const applied = changed || !trial.costReceipt
          const { hint } = costTrialReviewState(displayDetails)
          if (applied) applyTrial(month, updateCostTrial(displayDetails, trial))
          setDetails(null)
          if (hint) message.info(`${applied ? '已更新本地试算' : '试算内容未变化'}。${hint}`)
          else if (applied) message.success('已应用到本月试算')
          else message.info('试算内容未变化')
        }}
      />}
    </BusinessPageLayout>
  )
}

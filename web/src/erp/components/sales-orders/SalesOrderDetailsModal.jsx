import React, { useEffect, useId, useRef, useState } from 'react'
import { Alert, Button, Form, Input, Spin, Tag } from 'antd'
import Pagination from '@/common/components/pagination/AppPagination'
import Select from '@/common/components/select/AppSelect.jsx'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { PermissionCode } from '@/common/consts/permissions.generated.mjs'
import { SalesDeliveryChangeStatus } from '@/common/consts/statuses.generated.mjs'
import { SalesDeliveryChangePolicy } from '@/common/consts/policies.generated.mjs'
import {
  confirmSalesOrderDeliveryChange,
  listSalesOrderDeliveryChanges,
  requestSalesOrderDeliveryChange,
} from '../../api/salesOrderDeliveryChangeApi.mjs'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { formatUnixDateTime, hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { unixSecondsToBusinessDate } from '../../utils/businessDate.mjs'
import { salesOrderEngineeringLabel, salesOrderRequirementName } from '../../utils/salesOrderRequirements.mjs'
import { isMutationResultUnknown, secureMutationUUID } from '../../utils/mutationAttempt.mjs'
import { getBusinessDocumentTitle } from '../../config/businessModules.mjs'
import BusinessAttachmentPanel from '../business-list/BusinessAttachmentPanel.jsx'
import BusinessDetailsModal from '../business-list/BusinessDetailsModal.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import BusinessRecordDetails from '../business-list/BusinessRecordDetails.jsx'
import { DateInput } from '../business-list/BusinessDateInputs.jsx'
import './salesOrderDeliveryChange.css'

const Status = SalesDeliveryChangeStatus
const PAGE_SIZE = 10
const statusLabels = {
  [Status.PENDING]: '待确认',
  [Status.CONFIRMED]: '已生效',
  [Status.NO_REMAINDER]: '已交齐，申请结束',
  [Status.SOURCE_CLOSED]: '明细已结束',
  [Status.QUANTITY_REOPENED]: '待交范围已变化，申请结束',
}
const reviewMessages = {
  [Status.NO_REMAINDER]: '这条明细已经交齐，可以结束本次申请。',
  [Status.SOURCE_CLOSED]: '订单或明细已关闭，可以结束本次申请。',
  [Status.QUANTITY_REOPENED]: '出货发生冲正或待交范围扩大，请结束本次申请，再根据最新待交数量重新核对客户并申请。',
}

function lineLabel(item) {
  return [`明细 ${item.line_no}`, salesOrderRequirementName(item), item.product_code_snapshot].filter(Boolean).join(' · ')
}

function dateLabel(value, fallback = '未约定') {
  return value ? value.replaceAll('-', '/') : fallback
}

function personLabel(name, id, at) {
  return id ? `${name || '经办人未命名'} · ${formatUnixDateTime(at)}` : '待办理'
}

function Facts({ fields }) {
  return (
    <BusinessRecordDetails
      column={{ xs: 1, sm: 2, lg: 4 }}
      columns={fields.map(([title, value], index) => ({ title, key: String(index), detailValue: () => value }))}
      record={{}}
    />
  )
}

function DeliveryChangeForm({ formId, line, orderDate, draft, disabled, unit, onDraft, onSubmit }) {
  return (
    <BusinessFormSection title="申请信息" layout="content">
      <BusinessForm
        id={formId}
        name={formId}
        layout="vertical"
        className="erp-sales-delivery-change__form"
        initialValues={draft}
        disabled={disabled}
        onValuesChange={(_, values) => onDraft(values)}
        onFinish={onSubmit}
        scrollToFirstError={{ focus: true }}
      >
        <Form.Item label="当前承诺交期">
          <strong>{dateLabel(line.current_delivery_date, line.delivery_date_requires_review ? '交期待核对' : '未约定')}</strong>
        </Form.Item>
        <Form.Item
          label="新交期"
          name="new_delivery_date"
          rules={[
            { required: true, message: '请选择新交期' },
            { validator: (_, value) => value && value === line.current_delivery_date
              ? Promise.reject(new Error('新交期须与当前承诺交期不同'))
              : Promise.resolve() },
            { validator: (_, value) => value && orderDate && value < orderDate
              ? Promise.reject(new Error('新交期不能早于下单日'))
              : Promise.resolve() },
          ]}
        >
          <DateInput inputReadOnly={false} />
        </Form.Item>
        <Form.Item label="改期原因" name="reason" className="erp-sales-delivery-change__full" rules={[{ required: true, whitespace: true, message: '请填写改期原因' }]}>
          <Input.TextArea rows={2} maxLength={SalesDeliveryChangePolicy.reasonMaxCharacters} placeholder="例如：客户要求余量延期交付" />
        </Form.Item>
        <Form.Item label="客户确认依据" name="customer_evidence" className="erp-sales-delivery-change__full" rules={[{ required: true, whitespace: true, message: '请填写客户确认依据' }]}>
          <Input.TextArea rows={2} maxLength={SalesDeliveryChangePolicy.evidenceMaxCharacters} placeholder="例如：客户邮件或确认单编号" />
        </Form.Item>
      </BusinessForm>
      <p className="erp-business-inline-note">新交期仅适用于剩余待交的 {line.unshipped_quantity} {unit}，确认后生效。</p>
    </BusinessFormSection>
  )
}

function ChangeRecord({ change, line, unit, reviewAllowed, ownRequest }) {
  const pending = change.status === Status.PENDING
  const outcome = line.delivery_change_outcome
  const remainingChanged = line.unshipped_quantity !== change.requested_remaining_quantity
  const reviewedQuantity = pending ? line.unshipped_quantity : change.reviewed_remaining_quantity
  const note = pending
    ? reviewMessages[outcome] || (!outcome
      ? '实际出货暂不能核对，请刷新后再办理。'
      : ownRequest
        ? '请由其他具备确认权限的经办人办理。'
        : remainingChanged
          ? '待交数量已变化，确认将采用当前待交数量。'
          : '确认后更新当前待交余量的交期。')
    : change.status === Status.CONFIRMED
      ? '确认结果适用于办理当时剩余待交的数量。'
      : '本次申请已结束。'
  const fields = [
    ['改期状态', <Tag color={pending ? 'gold' : change.status === Status.CONFIRMED ? 'green' : undefined}>{statusLabels[change.status]}</Tag>],
    ['当前承诺交期', dateLabel(line.current_delivery_date, line.delivery_date_requires_review ? '交期待核对' : '未约定')],
    ['申请前承诺交期', dateLabel(change.previous_delivery_date, '待核对或未约定')],
    ['申请新交期', dateLabel(change.new_delivery_date)],
    ['申请时待交', `${change.requested_remaining_quantity} ${unit}`],
    [pending ? '当前待交' : '办理时待交', reviewedQuantity === null ? '待核对' : `${reviewedQuantity} ${unit}`],
    ['申请人', personLabel(change.requested_by_name, change.requested_by, change.requested_at)],
    ['确认人', personLabel(change.reviewed_by_name, change.reviewed_by, change.reviewed_at)],
  ]
  return (
    <>
      <Facts fields={fields} />
      <dl className="erp-sales-delivery-change__evidence">
        <div><dt>改期原因</dt><dd>{change.reason}</dd></div>
        <div><dt>客户确认依据</dt><dd>{change.customer_evidence}</dd></div>
      </dl>
      {pending && reviewAllowed && (remainingChanged || outcome !== Status.CONFIRMED)
        ? <Alert type="warning" message={note} showIcon />
        : <p className="erp-business-inline-note">{note}</p>}
    </>
  )
}

export default function SalesOrderDetailsModal({
  record, lineItems, readOnly = false, mayRequestChange, mayConfirmChange, actorID, getUnitLabel, ...detailsProps
}) {
  const { adminProfile } = useBusinessPageContext() || {}
  const formId = useId()
  const [view, setView] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [unknown, setUnknown] = useState({})
  const [selectedChange, setSelectedChange] = useState(null)
  const [revision, refresh] = useState(0)
  const drafts = useRef(new Map())
  const detailControls = useRef(null)
  const lastLine = useRef(null)
  const submitting = useRef(false)
  const lineID = view?.lineID
  const page = view?.page
  const orderID = record?.id

  useEffect(() => {
    if (orderID) return
    drafts.current.clear()
    detailControls.current = null
    lastLine.current = null
    setUnknown({})
    setView(null)
    setData(null)
    setSelectedChange(null)
    setError(null)
  }, [orderID])

  useEffect(() => {
    if (!lineID || !orderID) return undefined
    const controller = new AbortController()
    listSalesOrderDeliveryChanges({
      sales_order_id: orderID,
      sales_order_item_id: lineID,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) {
        setData(result)
        detailControls.current?.updateItem(result.line)
      }
    }).catch((nextError) => {
      if (!controller.signal.aborted) setError({ value: nextError, read: true })
    })
    return () => controller.abort()
  }, [lineID, orderID, page, revision])

  function goBack() {
    setView(null)
    setData(null)
    setSelectedChange(null)
    setError(null)
  }

  function enter(mode, candidates, controls, trigger) {
    controls.capturePosition(trigger)
    detailControls.current = controls
    const initial = candidates.find(({ id }) => id === lastLine.current) ||
      candidates.find(({ id }) => controls.pageItems.some((item) => item.id === id)) ||
      candidates[0]
    lastLine.current = initial.id
    setView({ mode, candidates, lineID: initial.id, page: 1 })
  }

  function selectLine(id) {
    lastLine.current = id
    setData(null)
    setError(null)
    setSelectedChange(null)
    setView((previous) => ({ ...previous, lineID: id, page: 1 }))
  }

  function reload() {
    setError(null)
    setData(null)
    refresh((value) => value + 1)
  }

  async function execute(attempt) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      const mutate = attempt.review ? confirmSalesOrderDeliveryChange : requestSalesOrderDeliveryChange
      const result = await mutate(attempt.params)
      setUnknown((previous) => ({ ...previous, [attempt.params.sales_order_item_id]: null }))
      detailControls.current?.updateItem(result.line)
      if (attempt.review) {
        goBack()
        message.success(result.change.status === Status.CONFIRMED
          ? `余量新交期 ${dateLabel(result.change.new_delivery_date)} 已生效`
          : '本次改期申请已结束')
      } else {
        drafts.current.delete(result.line.id)
        setSelectedChange(result.change.id)
        setData({ line: result.line, changes: [result.change], total: (data?.total || 0) + 1 })
        setView((previous) => ({ ...previous, mode: 'record', page: 1 }))
        refresh((value) => value + 1)
      }
    } catch (nextError) {
      setUnknown((previous) => ({
        ...previous,
        [attempt.params.sales_order_item_id]: isMutationResultUnknown(nextError) ? attempt : null,
      }))
      setError({ value: nextError, read: false })
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const selectedItem = view?.candidates.find(({ id }) => id === lineID)
  const line = data?.line
  const unit = selectedItem ? getUnitLabel(selectedItem.unit_id) : ''
  const change = data?.changes.find(({ id }) => id === selectedChange) || data?.changes[0]
  const ownRequest = Number(actorID) === change?.requested_by
  const reviewing = view?.mode === 'record' && change?.status === Status.PENDING
  const reviewAllowed = reviewing && mayConfirmChange && !ownRequest && Boolean(line?.delivery_change_outcome)
  const mayApply = view?.mode === 'apply' && mayRequestChange && line?.delivery_change_can_request
  const retryAttempt = unknown[lineID]
  const baseParams = line && {
    sales_order_id: orderID,
    sales_order_item_id: lineID,
    expected_remaining_quantity: line.unshipped_quantity,
  }

  function submit(values) {
    if (!mayApply || retryAttempt) return
    try {
      execute({ review: false,
params: {
        ...baseParams,
expected_current_date: line.current_delivery_date,
request_key: secureMutationUUID(),
        new_delivery_date: values.new_delivery_date,
reason: values.reason.trim(),
customer_evidence: values.customer_evidence.trim(),
      } })
    } catch (nextError) {
      setError({ value: nextError, read: false })
    }
  }

  const action = retryAttempt ? (
    <Button type="primary" loading={busy} onClick={() => execute(retryAttempt)}>核对提交结果</Button>
  ) : mayApply ? (
    <Button type="primary" form={formId} htmlType="submit" loading={busy}>提交申请</Button>
  ) : reviewAllowed ? (
    <Button
      type="primary"
      loading={busy}
      onClick={() => execute({ review: true, params: { ...baseParams, change_id: change.id, expected_outcome: line.delivery_change_outcome } })}
    >
      {line.delivery_change_outcome === Status.CONFIRMED ? '确认生效' : '结束申请'}
    </Button>
  ) : null

  const subview = view && record && {
    key: view.mode,
    title: `${record.order_no} / ${view.mode === 'apply' ? '申请改期' : reviewing ? '余量改期待确认' : '余量改期记录'}`,
    backLabel: '返回订单详情',
    busy,
    onBack: goBack,
    actions: action,
    content: (
      <>
        <BusinessFormSection title="改期范围" layout="content">
          <Facts fields={[
            ['销售订单明细', view.candidates.length > 1 ? (
              <Select
                aria-label="销售订单明细"
                value={selectedItem.id}
                options={view.candidates.map((item) => ({ value: item.id, label: lineLabel(item) }))}
                onChange={(id) => selectLine(id)}
                disabled={busy || Boolean(retryAttempt)}
              />
            ) : lineLabel(selectedItem)],
            ['已出货', line?.shipped_quantity == null ? '待核对' : `${line.shipped_quantity} ${unit}`],
            ['剩余待交', line?.unshipped_quantity == null ? '待核对' : <strong>{line.unshipped_quantity} {unit}</strong>],
            ['工程资料', salesOrderEngineeringLabel(selectedItem)],
          ]}
          />
          {error ? (
            <Alert
              type="error"
              showIcon
              message={getActionErrorMessage(error.value, error.read ? '读取改期记录' : view.mode === 'apply' ? '提交改期申请' : '确认改期')}
              action={!retryAttempt && <Button size="small" onClick={() => reload()}>刷新后核对</Button>}
            />
          ) : !line ? <Spin size="small" tip="正在核对交付进度"><div className="erp-sales-delivery-change__loading" /></Spin> : null}
        </BusinessFormSection>
        {mayApply ? (
          <DeliveryChangeForm
            key={lineID}
            formId={formId}
            line={line}
            orderDate={unixSecondsToBusinessDate(record.order_date)}
            draft={drafts.current.get(lineID)}
            disabled={busy || Boolean(retryAttempt)}
            unit={unit}
            onDraft={(values) => drafts.current.set(lineID, values)}
            onSubmit={(values) => submit(values)}
          />
        ) : view.mode === 'apply' && line ? (
          <BusinessFormSection title="申请信息" layout="content">
            {line.pending_delivery_change_id
              ? <Button onClick={() => setView((previous) => ({ ...previous, mode: 'record' }))}>查看改期申请</Button>
              : <p className="erp-business-inline-note">当前明细没有可申请改期的待交数量。</p>}
          </BusinessFormSection>
        ) : null}
        {view.mode === 'record' && line ? (
          <BusinessFormSection title="申请记录" layout="content">
            {data.changes.length > 1 ? (
              <Select
                aria-label="改期申请单"
                value={change?.id}
                options={data.changes.map((item) => ({ value: item.id, label: `${formatUnixDateTime(item.requested_at)} · ${dateLabel(item.new_delivery_date)} · ${statusLabels[item.status]}` }))}
                onChange={setSelectedChange}
                disabled={busy || Boolean(retryAttempt)}
              />
            ) : null}
            {change
              ? <ChangeRecord change={change} line={line} unit={unit} reviewAllowed={reviewAllowed} ownRequest={ownRequest} />
              : <p className="erp-business-inline-note">当前明细暂无改期记录。</p>}
            {data.total > PAGE_SIZE ? (
              <Pagination
                current={page}
                pageSize={PAGE_SIZE}
                total={data.total}
                showSizeChanger={false}
                disabled={busy || Boolean(retryAttempt)}
                onChange={(nextPage) => {
                setData(null)
                setSelectedChange(null)
                setView((previous) => ({ ...previous, page: nextPage }))
              }}
              />
            ) : null}
          </BusinessFormSection>
        ) : null}
      </>
    ),
  }

  function renderExtraActions(controls) {
    const pending = controls.items.filter((item) => item.pending_delivery_change_id)
    const history = controls.items.filter((item) => item.latest_delivery_change_id)
    const eligible = mayRequestChange ? controls.items.filter((item) => item.delivery_change_can_request) : []
    const primary = pending.length ? pending : history.length ? history : eligible
    return (
      <>
        {primary.length ? (
          <Button key="delivery-change" onClick={(event) => enter(history.length ? 'record' : 'apply', primary, controls, event.currentTarget)}>
            {pending.length ? '查看改期申请' : history.length ? '查看改期记录' : '申请改期'}
          </Button>
        ) : null}
        {history.length && eligible.length ? (
          <Button onClick={(event) => enter('apply', eligible, controls, event.currentTarget)}>{eligible.some((item) => item.latest_delivery_change_id) ? '再次申请改期' : '申请改期'}</Button>
        ) : null}
        {pending.length && history.length > pending.length ? (
          <Button onClick={(event) => enter('record', history, controls, event.currentTarget)}>查看改期记录</Button>
        ) : null}
      </>
    )
  }

  return (
    <BusinessDetailsModal
      title={`${getBusinessDocumentTitle('sales_order')}详情`}
      documentType="sales_order"
      documentNumber={record?.order_no}
      {...detailsProps}
      record={record}
      lineItems={lineItems}
      subview={subview}
      renderExtraActions={readOnly ? undefined : renderExtraActions}
    >
      {Number.isSafeInteger(orderID) && orderID > 0 && hasActionPermission(adminProfile, PermissionCode.SALES_ORDER_READ) && (
        <BusinessAttachmentPanel
          title="订单附件"
          description="查看此销售订单的合同、图片和确认资料。"
          ownerType="sales_order"
          ownerId={record.id}
          canUpload={false}
          canWithdraw={false}
          allowPendingAttachmentsWithoutOwner={false}
        />
      )}
    </BusinessDetailsModal>
  )
}

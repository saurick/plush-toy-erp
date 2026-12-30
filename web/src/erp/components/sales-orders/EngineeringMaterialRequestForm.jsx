import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Form, Radio, Space, Spin, Tag } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import DocumentStatusHistory from '../business-list/DocumentStatusHistory.jsx'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import { MaterialRequestStatus, SalesOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import EngineeringMaterialPurchaseOrders from './EngineeringMaterialPurchaseOrders.jsx'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import {
  getEngineeringMaterialRequest,
  reviewEngineeringMaterialRequest,
} from '../../api/masterDataOrderApi.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message } from '@/common/utils/antdApp'
import EngineeringMaterialSummarySheet, { EngineeringMaterialBasis } from './EngineeringMaterialSummarySheet.jsx'
import { materialNoteFits } from '../../utils/engineeringMaterialSummary.mjs'
import { engineeringMaterialStatusLabel } from '../../utils/engineeringMaterialTask.mjs'
import './EngineeringMaterialRequest.css'
import BusinessForm from '../business-list/BusinessForm.jsx'

export default function EngineeringMaterialRequestForm({
  orderID,
  requestID,
  workflowTask,
  mobile = false,
  readOnly = false,
  details = false,
  preview = false,
  permissions,
  onCancel,
  onChanged,
  taskProcessing = false,
  onBusyChange,
  leaveGuardRef,
  draftRef,
  materialChoice,
  onDraftChange,
  render,
}) {
  const [form] = Form.useForm()
  const [request, setRequest] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [decision, setDecision] = useState('approve')
  const submitting = useRef(false)
  const taskID = workflowTask?.id
  const taskVersion = workflowTask?.version
  const draftKey = `${taskID}:${taskVersion}:${orderID}:${requestID}`
  const [taskSettled, setTaskSettled] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState({ key: 0, preview })
  const install = useCallback(
    (value) => {
      setRequest(value)
      setDirty(false)
      form.resetFields()
      form.setFieldsValue({ note: '' })
      const draft = draftRef?.current
      const saved = draft?.key === draftKey && draft.requestVersion === value.version
      const choice = taskID && materialChoice?.taskID === taskID ? materialChoice : null
      // 一次选择只对应用户刚核对过的任务和用料版本。更新后须重选，不能把退回默认为通过。
      const changed = choice && (choice.taskVersion !== taskVersion || choice.version !== value.version)
      setDecision(changed ? null : choice?.decision || (saved ? draft.decision : 'approve'))
      if (saved) {
        form.setFieldsValue({ note: draft.values?.note || '' })
        setDirty(true)
      }
    },
    [form, draftKey, draftRef, materialChoice, taskID, taskVersion]
  )
  useEffect(() => {
    if (!orderID) return undefined
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setRequest(null)
    getEngineeringMaterialRequest(
      {
        sales_order_id: orderID,
        preview: reload.preview,
        ...(!reload.preview && requestID ? { request_id: requestID } : {}),
      },
      { signal: controller.signal }
    )
      .then((value) => {
        if (!controller.signal.aborted) install(value)
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(getActionErrorMessage(cause, '读取工程用料汇总'))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [orderID, requestID, reload, install])

  const orderClosed = Boolean(
    request?.order_status && request.order_status !== SalesOrderStatus.ACTIVE
  )
  const canFinance =
    !readOnly &&
    !orderClosed &&
    !taskSettled &&
    request?.status === MaterialRequestStatus.BOSS_APPROVED &&
    permissions.finance
  const canBoss =
    !readOnly &&
    !orderClosed &&
    !taskSettled &&
    request?.status === MaterialRequestStatus.SUBMITTED &&
    permissions.boss
  const act = async (action) => {
    if (taskProcessing && !decision) return
    if (readOnly || submitting.current || saving || loading || !request) return
    if (
      (action === 'BOSS_APPROVE' && !canBoss) ||
      (action === 'FINANCE_APPROVE' && !canFinance) ||
      (action === 'REJECT' && !canBoss && !canFinance)
    ) {
      return
    }
    const values = form.getFieldsValue(true)
    if (!materialNoteFits(values.note)) {
      message.warning('审批备注过长，请适当精简')
      return
    }
    if (action === 'REJECT' && !String(values.note || '').trim()) {
      form.setFields([{ name: 'note', errors: ['请填写退回原因'] }])
      form.getFieldInstance('note')?.focus?.()
      return
    }
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    setError('')
    const taskVersionParams = workflowTask
      ? {
          task_id: workflowTask.id,
          expected_task_version: workflowTask.version,
        }
      : {}
    try {
      const value = await reviewEngineeringMaterialRequest(
        { id: request.id, expected_version: request.version, action, ...taskVersionParams, note: values.note || null },
        canBoss ? 'boss' : 'finance'
      )
      const expectedStatus = {
        BOSS_APPROVE: 'BOSS_APPROVED',
        FINANCE_APPROVE: 'APPROVED',
        REJECT: 'REJECTED',
      }[action]
      if (
        value.status !== expectedStatus ||
        Number(value.sales_order_id) !== Number(orderID) ||
        !Number.isSafeInteger(value.id) ||
        value.id <= 0 ||
        !Number.isSafeInteger(value.version) ||
        value.version <= 0 ||
        (action === 'FINANCE_APPROVE' &&
          (!Array.isArray(value.purchase_orders) ||
            !value.purchase_orders.length)) ||
        (value.id !== request.id || value.version <= request.version)
      ) {
        throw new Error('用料办理结果尚未确认，请重新读取后核对')
      }
      if (draftRef) draftRef.current = null
      onDraftChange?.(null)
      install(value)
      if (workflowTask) setTaskSettled(true)
      const successMessage =
        action === 'FINANCE_APPROVE'
          ? `已批准，已生成 ${value.purchase_orders.length} 张采购订单`
          : action === 'REJECT'
            ? '已退回工程修改'
            : '审核已通过，已交财务审核'
      onChanged?.(value, { action, reason: values.note || '', successMessage })
      if (!mobile || !taskProcessing) message.success(successMessage)
    } catch (cause) {
      setError(getActionErrorMessage(cause, '办理工程用料审批'))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const discardThen = (next) => {
    if (submitting.current || saving) return false
    if (typeof next === 'function') next()
    return true
  }
  const title = readOnly
    ? preview
      ? '待重提用料预览'
      : '材料汇总'
    : permissions.finance
      ? '审核工程用料'
      : permissions.boss
        ? '审核工程用料'
        : '处理工程用料'
  const saveDraft = (nextDecision) => {
    if (draftRef && request) {
      draftRef.current = {
        key: draftKey,
        requestVersion: request.version,
        values: form.getFieldsValue(true),
        decision: nextDecision,
      }
      onDraftChange?.(draftRef.current)
    }
  }
  useEffect(() => {
    onBusyChange?.(saving)
    return () => onBusyChange?.(false)
  }, [saving, onBusyChange])
  useEffect(() => {
    if (!leaveGuardRef) return undefined
    leaveGuardRef.current = discardThen
    return () => {
      leaveGuardRef.current = null
    }
  })
  useEffect(() => {
    if (!saving) return undefined
    const beforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [saving])
  const selectedAction = decision === 'reject'
      ? 'REJECT'
      : canBoss
        ? 'BOSS_APPROVE'
        : 'FINANCE_APPROVE'
  const selectedLabel = !decision ? '请选择处理方式' : decision === 'reject'
      ? '确认退回工程'
      : canBoss
        ? '确认通过，交财务'
        : '批准并生成采购订单'
  const footer = taskProcessing ? (
    <div className="erp-material-task-action__footer">
      {canBoss || canFinance ? (
        <Button
          className="erp-icon-action"
          icon={decision === 'reject' ? recordActionIcons.reject : recordActionIcons.confirm}
          type="primary"
          danger={decision === 'reject'}
          loading={saving}
          disabled={loading || !decision}
          onClick={() => act(selectedAction)}
        >
          {selectedLabel}
        </Button>
      ) : null}
    </div>
  ) : readOnly ? null : (
    <div className="erp-material-summary-footer">
      <Space wrap className="erp-material-summary-actions">
        <Button className="erp-icon-action" icon={recordActionIcons.close} disabled={saving} onClick={() => discardThen(onCancel)}>
          关闭
        </Button>
        {!mobile ? (
          <Button
            className="erp-icon-action"
            icon={recordActionIcons.reload}
            disabled={saving || loading}
            onClick={() =>
              discardThen(() =>
                setReload({ key: reload.key + 1, preview: reload.preview })
              )
            }
          >
            重新读取
          </Button>
        ) : null}
        {canBoss || canFinance ? (
          <Button className="erp-icon-action" icon={recordActionIcons.reject} danger disabled={saving} onClick={() => act('REJECT')}>
            退回工程
          </Button>
        ) : null}
        {canBoss ? (
          <Button
            className="erp-icon-action"
            icon={recordActionIcons.confirm}
            type="primary"
            loading={saving}
            onClick={() => act('BOSS_APPROVE')}
          >
            审核通过，交财务
          </Button>
        ) : null}
        {canFinance ? (
          <Button
            className="erp-icon-action"
            icon={recordActionIcons.approve}
            type="primary"
            loading={saving}
            onClick={() => act('FINANCE_APPROVE')}
          >
            批准并生成采购订单
          </Button>
        ) : null}
      </Space>
    </div>
  )
  const summary = request && (
    <>
      {(!mobile && !details) || orderClosed || dirty ? (
        <Space wrap>
          {!details && <Tag>{engineeringMaterialStatusLabel(request.status)}</Tag>}
          {orderClosed ? <Tag>订单已结束，仅供查看</Tag> : null}
          {dirty ? <Tag color="orange">审核意见尚未保存</Tag> : null}
        </Space>
      ) : null}
      {request.status === 'PREVIEW' ? (
        <p className="erp-material-summary-hint">
          根据订单与 BOM 自动统计；完成工程资料且订单生效后自动送审。
        </p>
      ) : null}
      {request.issues.length ? (
        <Alert
          type="warning"
          message="待补齐资料"
          description={
            <ul>
              {[...new Set(request.issues)].map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          }
        />
      ) : null}
      {taskProcessing && (canBoss || canFinance) ? (
        <Form.Item
          className="erp-material-task-action__field"
          label="处理方式"
          help={decision ? undefined : '用料已更新，请核对后重新选择处理方式。'}
        >
          <Radio.Group
            value={decision}
            disabled={saving}
            onChange={(event) => {
              setDecision(event.target.value)
              saveDraft(event.target.value)
            }}
            options={[
              {
                value: 'approve',
                label: '审批通过',
              },
              { value: 'reject', label: '退回工程' },
            ]}
          />
        </Form.Item>
      ) : null}
      <EngineeringMaterialSummarySheet
        request={request}
        onReload={() =>
          discardThen(() =>
            setReload({ key: reload.key + 1, preview: reload.preview })
          )
        }
        mobile={mobile}
        details={details}
        saving={saving}
      />
      {!taskProcessing &&
      request.status === MaterialRequestStatus.REJECTED &&
      request.review_note ? (
        <p>审批备注：{request.review_note}</p>
      ) : null}
      {!taskProcessing && request.boss_reviewed_at ? (
        <p>
          老板审核：{request.boss_reviewed_at.slice(0, 10)}{' '}
          {request.boss_review_note || ''}
        </p>
      ) : null}
      {!taskProcessing && request.finance_reviewed_at ? (
        <p>
          财务批准：{request.finance_reviewed_at.slice(0, 10)}{' '}
          {request.finance_review_note || ''}
        </p>
      ) : null}
    </>
  )
  const content = (
    <Spin spinning={loading}>
      <BusinessForm
        form={form}
        layout="vertical"
        onValuesChange={() => {
          setDirty(true)
          saveDraft(decision)
        }}
        onFinish={taskProcessing ? () => act(selectedAction) : undefined}
        className="erp-engineering-material-review"
      >
        {error ? (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button
                className="erp-icon-action"
                icon={recordActionIcons.reload}
                disabled={loading}
                onClick={() =>
                  discardThen(() =>
                    setReload({ key: reload.key + 1, preview: reload.preview })
                  )
                }
              >
                重试
              </Button>
            }
          />
        ) : null}
        {request ? (
          <>
            {details ? (
              <BusinessFormSection title="材料明细" layout="content">{summary}</BusinessFormSection>
            ) : summary}
            {details && <EngineeringMaterialBasis inventory={request.inventory_reference} details />}
            {canBoss || canFinance ? (
              <Form.Item
                className="erp-material-task-action__field"
                label={
                  taskProcessing
                    ? decision === 'reject'
                      ? '退回原因'
                      : '审批意见（选填）'
                    : '审批备注 / 退回原因'
                }
                name="note"
              >
                <BusinessTextArea
                  showCount
                  maxLength={BusinessTextPolicy.noteMaxCharacters}
                  minRows={2}
                  disabled={saving}
                />
              </Form.Item>
            ) : null}
            {!details && !taskProcessing && request.status !== 'PREVIEW' && !loading && (
              <DocumentStatusHistory type="engineering_material_request" id={request.id} inline />
            )}
            <EngineeringMaterialPurchaseOrders
              details={details}
              request={request}
              canPrint={!mobile && permissions.purchaseRead && !saving}
            />
          </>
        ) : null}
      </BusinessForm>
    </Spin>
  )
  return render({ content, footer, title, request, saving, discardThen, form })
}

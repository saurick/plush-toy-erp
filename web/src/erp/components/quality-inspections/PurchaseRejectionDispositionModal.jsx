import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Descriptions,
  Form,
  Input,
  Popconfirm,
  Space,
  Tag,
} from 'antd'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE, getBusinessPaginationParams } from '../../utils/businessPagination.mjs'
import Select from '@/common/components/select/AppSelect'
import { PurchaseRejectionStatus } from '../../../common/consts/statuses.generated.mjs'
import { unitQuantityRule } from '../../utils/unitQuantity.mjs'
import {
  isPositiveNumeric20Scale6Units,
  numeric20Scale6Units,
} from '../../utils/numeric20Scale6.mjs'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import Table from '@/common/components/table/AppTable'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'
import { isSourceActionPermissionDenied, SOURCE_ACCESS_REVOKED_MESSAGE } from '../../utils/sourceActionAccess.mjs'

import {
  cancelPurchaseRejectionDisposition,
  createPurchaseRejectionDisposition,
  getPurchaseRejectionDisposition,
  listPurchaseRejectionDispositions,
  postPurchaseRejectionDisposition,
} from '../../api/purchaseApi.mjs'
import {
  createSourceBusinessActionAttemptStore,
  isSourceBusinessActionResultUnknown,
  sourceBusinessActionNo,
  sourceBusinessActionUUID,
} from '../../utils/sourceBusinessAction.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'

const STATUS_META = Object.freeze({
  [PurchaseRejectionStatus.DRAFT]: { label: '草稿', color: 'blue' },
  [PurchaseRejectionStatus.POSTED]: { label: '已确认', color: 'green' },
  [PurchaseRejectionStatus.CANCELLED]: { label: '已取消', color: 'default' },
})

function draftDispositionFormValues(inspectionNo) {
  return {
    disposition_no: sourceBusinessActionNo(
      'IQC-DISP',
      inspectionNo || 'QUALITY',
      sourceBusinessActionUUID()
    ),
    disposition_type: 'RETURN_TO_VENDOR',
    quantity: '',
    reason: '首次来料检验不合格',
    cancel_reason: '',
  }
}

function recordDispositionFormValues(record) {
  return {
    disposition_no: record.disposition_no,
    disposition_type: record.disposition_type,
    quantity: record.quantity,
    reason: record.reason,
    cancel_reason: '',
    counted_quantity: '',
  }
}

export default function PurchaseRejectionDispositionModal({
  open,
  inspection,
  initialRecord,
  sourceAccess,
  canPost = false,
  canReceiveReplacement = false,
  canCancel = false,
  onClose,
  onChanged,
}) {
  const taskBusiness = useBusinessPageContext()?.taskBusiness
  const reportResult = useWorkflowTaskBusinessResult()
  const readOnly = taskBusiness?.readOnly === true
  const taskDispositionID = taskBusiness?.task?.source_type === 'purchase_rejection_disposition' ? taskBusiness.task.source_id : null
  canPost = canPost && !readOnly
  canReceiveReplacement = canReceiveReplacement && !readOnly
  canCancel = canCancel && !taskBusiness
  const [form] = Form.useForm()
  const unitName = inspection?.unit_name?.trim() || '待核对'
  const [loading, setLoading] = useState(false)
  const [record, setRecord] = useState(null)
  const [postConfirmOpen, setPostConfirmOpen] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [loadRevision, setLoadRevision] = useState(0)
  const attemptsRef = useRef(createSourceBusinessActionAttemptStore())
  const beginSourceRequest = useLatestRequestCoordinator()
  const submittingRef = useRef(false)
  const formConnectedRef = useRef(false)
  const accessRef = useRef(sourceAccess)
  accessRef.current = sourceAccess
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onChangedRef = useRef(onChanged)
  useEffect(() => {
    onChangedRef.current = onChanged
  }, [onChanged])
  const sourceRef = useRef(null)
  sourceRef.current = open && sourceAccess.allowed ? Number(inspection?.id || 0) : null
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_BUSINESS_PAGE_SIZE })
  const [summary, setSummary] = useState(null)
  const preferred = useRef(null)
  useEffect(() => {
    preferred.current = null
    setPagination((page) => page.current === 1 ? page : { ...page, current: 1 })
  }, [open, inspection?.id])
  const [history, setHistory] = useState([])
  const revokeSource = useCallback(() => {
    sourceRef.current = null
    beginSourceRequest('mutation').finish()
    beginSourceRequest('recovery').finish()
    setRecord(null)
    setHistory([])
    setLoading(false)
    setPostConfirmOpen(false)
    onCloseRef.current?.()
    message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
  }, [beginSourceRequest])
  useEffect(() => {
    if (open && !sourceAccess.allowed) revokeSource()
  }, [open, sourceAccess.allowed, revokeSource])
  useEffect(() => () => {
    beginSourceRequest('mutation').finish()
    beginSourceRequest('recovery').finish()
  }, [open, inspection?.id, sourceAccess.allowed, beginSourceRequest])
  useEffect(() => {
    setPostConfirmOpen(false)
  }, [open, record?.id, record?.status])
  useEffect(() => {
    if (!record || !formConnectedRef.current) return
    form.setFieldsValue(recordDispositionFormValues(record))
  }, [form, record])

  const initializeOpenForm = useCallback(
    (visible) => {
      formConnectedRef.current = visible
      if (!visible || !inspection?.id || !sourceAccess.allowed) return
      form.resetFields()
      form.setFieldsValue(
        record
          ? recordDispositionFormValues(record)
          : draftDispositionFormValues(inspection?.inspection_no)
      )
    },
    [form, inspection?.id, inspection?.inspection_no, record, sourceAccess.allowed]
  )

  const remember = useCallback((next) => {
    if (
      !sourceRef.current ||
      Number(next?.quality_inspection_id) !== sourceRef.current ||
      (taskDispositionID && next?.id !== taskDispositionID)
    )
      { return }
    setRecord(next || null)
    setLoadError('')
    if (!taskDispositionID && next?.id) {
      preferred.current = next.id
      if (next.status === PurchaseRejectionStatus.DRAFT) setPagination((page) => ({ ...page, current: 1 }))
      setLoadRevision((revision) => revision + 1)
    }
    onChangedRef.current?.(next || null)
  }, [taskDispositionID])

  const recover = useCallback(
    async (id, quiet = false) => {
      if (!sourceRef.current || !accessRef.current.allowed) return null
      const request = beginSourceRequest('recovery')
      try {
        const next = await getPurchaseRejectionDisposition({ id: Number(id) }, { signal: request.signal })
        if (!request.isCurrent() || !sourceRef.current || !accessRef.current.allowed) return null
        if (!next?.id) throw new Error('退厂处置回执不完整')
        remember(next)
        return next
      } catch (error) {
        if (!request.isCurrent()) return null
        if (isSourceActionPermissionDenied(error)) {
          revokeSource()
          return null
        }
        if (!quiet) {
          message.error(getActionErrorMessage(error, '恢复退厂处置记录'))
        }
        return null
      } finally {
        request.finish()
      }
    },
    [remember, beginSourceRequest, revokeSource]
  )

  useEffect(() => {
    setHistory([])
    setSummary(null)
    setRecord(null)
    setLoading(false)
    setLoadError('')
    if (!open || !inspection?.id || !sourceAccess.allowed) return
    let active = true
    const request = beginSourceRequest('history')
    setLoading(true)
    const read = taskDispositionID
      ? (initialRecord?.id === taskDispositionID && loadRevision === 0
        ? Promise.resolve(initialRecord)
        : getPurchaseRejectionDisposition({ id: taskDispositionID }, { signal: request.signal })).then((value) => {
        if (value?.id !== taskDispositionID || value.quality_inspection_id !== inspection.id) throw new Error('本次补换记录与质检来源不一致')
        return { purchase_rejection_dispositions: [value] }
      })
      : listPurchaseRejectionDispositions({
          quality_inspection_id: Number(inspection.id),
          ...getBusinessPaginationParams(pagination),
        }, { signal: request.signal })
    read
      .then((data) => {
        if (!active) return
        const rows = Array.isArray(data?.purchase_rejection_dispositions)
          ? data.purchase_rejection_dispositions
          : []
        if (!taskDispositionID) {
          if (!Number.isSafeInteger(data?.total) || !Number.isSafeInteger(data.active_count) ||
            !Number.isSafeInteger(data.cancelled_count) || data.active_count + data.cancelled_count !== data.total ||
            numeric20Scale6Units(data.active_quantity) === null ||
            rows.some((row) => row.quality_inspection_id !== inspection.id)) {
            throw new Error('来料处置汇总与来源不一致，请重新读取')
          }
          setSummary(data)
          if (!rows.length && pagination.current > 1 && data.total <= (pagination.current - 1) * pagination.pageSize) {
            setPagination({ ...pagination, current: Math.max(1, Math.ceil(data.total / pagination.pageSize)) })
            return
          }
        }
        setHistory(rows)
        setRecord(
          rows.find((item) => item.id === preferred.current) || rows.find((item) => item?.status === PurchaseRejectionStatus.DRAFT) || rows[0] || null
        )
      })
      .catch((error) => {
        if (!active) return
        if (isSourceActionPermissionDenied(error)) revokeSource()
        else setLoadError(getActionErrorMessage(error, '读取来料处置记录'))
      })
      .finally(() => { if (active) { setLoading(false); request.finish() } })
    return () => {
      active = false
      beginSourceRequest('history').finish()
    }
  }, [inspection?.id, open, sourceAccess.allowed, revokeSource, beginSourceRequest, taskDispositionID, loadRevision, initialRecord, pagination])

  const create = async () => {
    if (readOnly || taskDispositionID || loadError || !sourceRef.current || submittingRef.current || !accessRef.current.allowed) return
    const sourceID = sourceRef.current
    let values
    try {
      values = await form.validateFields([
        'disposition_no',
        'disposition_type',
        'quantity',
        'reason',
      ])
    } catch {
      return
    }
    if (sourceRef.current !== sourceID || !accessRef.current.allowed) return
    const payload = {
      disposition_no: String(values.disposition_no || '').trim(),
      quality_inspection_id: Number(inspection?.id || 0),
      disposition_type: values.disposition_type,
      quantity: String(values.quantity || '').trim(),
      reason: String(values.reason || '').trim(),
    }
    const scope = `purchase-rejection:${inspection?.id || 0}`
    const attempt = attemptsRef.current.prepare(scope, payload)
    const request = beginSourceRequest('mutation')
    submittingRef.current = true
    setLoading(true)
    try {
      const next = await createPurchaseRejectionDisposition(attempt.params)
      if (!next?.id || next.quality_inspection_id !== sourceID || next.status !== PurchaseRejectionStatus.DRAFT) {
        throw Object.assign(new Error('退厂处置结果暂时无法确认'), {
          isInvalidResponse: true,
        })
      }
      attemptsRef.current.settle(scope, attempt, null)
      if (!request.isCurrent() || !accessRef.current.allowed) return
      remember(next)
      reportResult('退厂处置草稿已生成，尚待确认', next)
      message.success('退厂处置草稿已生成，请核对后确认')
    } catch (error) {
      const retained = attemptsRef.current.settle(scope, attempt, error)
      if (!request.isCurrent()) return
      if (isSourceActionPermissionDenied(error)) {
        revokeSource()
        return
      }
      message[retained ? 'warning' : 'error'](
        retained
          ? '提交结果暂时无法确认，请保持内容不变后重试'
          : getActionErrorMessage(error, '生成退厂处置')
      )
    } finally {
      submittingRef.current = false
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }

  const prepareNew = () => {
    if (readOnly || taskDispositionID) return
    setRecord(null)
    form.setFieldsValue(draftDispositionFormValues(inspection?.inspection_no))
  }

  const transition = async (action) => {
    if (readOnly || (taskDispositionID && record?.id !== taskDispositionID) || !record?.id || !sourceRef.current || submittingRef.current || !accessRef.current.allowed) return
    const targetStatus = action === 'post' ? PurchaseRejectionStatus.POSTED : PurchaseRejectionStatus.CANCELLED
    const replacement = record.disposition_type === 'REPLACE'
    if (
      action === 'post' &&
      (!canPost || (replacement && !canReceiveReplacement))
    )
      { return }
    if (action === 'cancel' && !canCancel) return
    let countedQuantity
    if (action === 'post' && replacement) {
      try {
        const values = await form.validateFields(['counted_quantity'])
        countedQuantity = String(values.counted_quantity).trim()
      } catch {
        return
      }
    }
    const cancelReason = String(
      form.getFieldValue('cancel_reason') || ''
    ).trim()
    if (action === 'cancel' && !cancelReason) {
      message.warning('请填写取消原因')
      return
    }
    if (!sourceRef.current || !accessRef.current.allowed) return
    const request = beginSourceRequest('mutation')
    submittingRef.current = true
    setLoading(true)
    try {
      const next =
        action === 'post'
          ? await postPurchaseRejectionDisposition({
              id: record.id,
              expected_version: record.version,
              ...(replacement ? { counted_quantity: countedQuantity } : {}),
            })
          : await cancelPurchaseRejectionDisposition({
              id: record.id,
              expected_version: record.version,
              reason: cancelReason,
            })
      if (next?.id !== record.id || next.quality_inspection_id !== sourceRef.current || next.status !== targetStatus) {
        throw Object.assign(new Error('退厂处置结果暂时无法确认'), {
          isInvalidResponse: true,
        })
      }
      if (!request.isCurrent() || !accessRef.current.allowed) return
      remember(next)
      reportResult(action === 'post' ? '退厂处置已确认' : '退厂处置已取消', next)
      message.success(action === 'post' ? '退厂处置已确认' : '退厂处置已取消')
    } catch (error) {
      if (!request.isCurrent()) return
      if (isSourceActionPermissionDenied(error)) {
        revokeSource()
        return
      }
      if (isSourceBusinessActionResultUnknown(error)) {
        const recovered = await recover(record.id, true)
        if (!request.isCurrent() || !accessRef.current.allowed) return
        if (recovered?.id === record.id && recovered.quality_inspection_id === sourceRef.current && recovered.status === targetStatus) {
          reportResult('已重新读取并确认退厂处置结果', recovered)
          message.success('已重新读取退厂处置结果')
          return
        }
      }
      message.error(getActionErrorMessage(error, '处理退厂处置'))
    } finally {
      submittingRef.current = false
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }

  const changePostConfirmation = async (nextOpen) => {
    if (nextOpen && record?.disposition_type === 'REPLACE') {
      try {
        await form.validateFields(['counted_quantity'])
      } catch {
        return
      }
    }
    setPostConfirmOpen(nextOpen)
  }

  const status = STATUS_META[record?.status] || null
  return (
    <BusinessModal
      taskInline
      form={form}
      confirmLoading={loading}
      className="erp-purchase-rejection-disposition-modal"
      title="首次来料不合格退厂处置"
      open={open}
      size="recordDetails"
      destroyOnHidden
      maskClosable={!loading}
      keyboard={!loading}
      closable={!loading}
      afterOpenChange={initializeOpenForm}
      onCancel={() => !loading && onClose?.()}
      footer={
        <Space wrap>
          <Button disabled={loading} onClick={onClose}>
            关闭
          </Button>
          {!record && !taskDispositionID && !loadError ? (
            <Button icon={recordActionIcons.createBill} type="primary" loading={loading} onClick={create}>
              生成处置草稿
            </Button>
          ) : null}
          {record && !taskDispositionID && record.status !== PurchaseRejectionStatus.DRAFT ? (
            <Button icon={recordActionIcons.createBill} disabled={loading} onClick={prepareNew}>
              继续登记
            </Button>
          ) : null}
          {record && record.status !== PurchaseRejectionStatus.CANCELLED && canCancel ? (
            <Popconfirm
              title="确认取消这笔处置？"
              okText="确认取消"
              cancelText="返回"
              onConfirm={() => transition('cancel')}
            >
              <Button icon={recordActionIcons.cancel} danger disabled={loading}>
                取消处置
              </Button>
            </Popconfirm>
          ) : null}
          {record?.status === PurchaseRejectionStatus.DRAFT &&
          canPost &&
          (record.disposition_type !== 'REPLACE' || canReceiveReplacement) ? (
            <Popconfirm
              title="确认退厂处置？"
              open={postConfirmOpen}
              onOpenChange={changePostConfirmation}
              description={
                record.disposition_type === 'REPLACE'
                  ? '请确认补换实物已到货且已逐项清点。实点数量必须与本笔补换一致，确认后才交品质人员重新检验。'
                  : '确认本笔退厂数量及实物交接。原收货未入库，不生成库存退货流水。'
              }
              okText="确认处置"
              cancelText="返回"
              onConfirm={() => transition('post')}
            >
              <Button icon={recordActionIcons.confirm} type="primary" loading={loading}>
                确认处置
              </Button>
            </Popconfirm>
          ) : null}
        </Space>
      }
    >
      {loadError ? <Alert type="error" message={loadError} action={<Button icon={recordActionIcons.reload} onClick={() => setLoadRevision((value) => value + 1)}>重新读取</Button>} /> : null}
      {!taskDispositionID ? <Alert
        type="warning"
        showIcon
        message="采购按不合格来源行登记退厂或补换方案。补换由仓库实点到货后确认，再交品质人员重新检验；部分处置不会取消整张收货。"
      /> : null}
      {summary && !taskDispositionID ? (
        <Alert type="info" showIcon message={`有效处置 ${summary.active_count} 笔，累计数量 ${summary.active_quantity} ${unitName}，已取消 ${summary.cancelled_count} 笔`} />
      ) : null}
      {summary && !taskDispositionID ? (
        <Table
          size="small"
          rowKey="id"
          loading={loading}
          pagination={createBusinessTablePagination({
            pagination,
            total: summary.total,
            onChange: (current, pageSize) => {
              if (loading) return
              preferred.current = null
              setRecord(null)
              setPagination({ current, pageSize })
            },
          })}
          dataSource={history}
          scroll={{ y: 'min(28dvh, 240px)' }}
          rowSelection={{
            type: 'radio',
            selectedRowKeys: record?.id ? [record.id] : [],
            onChange: (_, rows) => setRecord(rows[0] || null),
          }}
          columns={[
            { title: '处置单号', dataIndex: 'disposition_no', render: (value) => <BusinessCopyField label="处置单号" value={value} /> },
            {
              title: '方式',
              dataIndex: 'disposition_type',
              render: (value) =>
                value === 'REPLACE' ? '供应商补换' : '退回供应商',
            },
            { align: 'right', title: `数量（${unitName}）`, dataIndex: 'quantity' },
            {
              title: '状态',
              dataIndex: 'status',
              render: (value) => STATUS_META[value]?.label || '待确认',
            },
          ]}
        />
      ) : null}
      <Descriptions
        size="small"
        column={{ xs: 1, sm: 2 }}
        items={[
          {
            key: 'inspection',
            label: '质检单',
            children: inspection?.inspection_no || '已关联质检单',
          },
          {
            key: 'supplier',
            label: '供应商',
            children: record?.supplier_name || '将按质检来源带入',
          },
          ...(status
            ? [
                {
                  key: 'status',
                  label: '处置状态',
                  children: <Tag color={status.color}>{status.label}</Tag>,
                },
              ]
            : []),
        ]}
      />
      <BusinessForm form={form} name="purchase-rejection-disposition" layout="vertical" preserve={false} disabled={loading}>
        <Form.Item
          name="disposition_no"
          label="处置单号"
          rules={[
            { required: true, whitespace: true, message: '请填写处置单号' },
          ]}
        >
          <Input maxLength={64} disabled={Boolean(record)} />
        </Form.Item>
        <Form.Item
          name="disposition_type"
          label="处置方式"
          rules={[{ required: true, message: '请选择处置方式' }]}
        >
          <Select
            placeholder="请选择处置方式"
            disabled={Boolean(record)}
            options={[
              { value: 'RETURN_TO_VENDOR', label: '退回供应商' },
              { value: 'REPLACE', label: '供应商补换' },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="quantity"
          label="处置数量"
          rules={[
            unitQuantityRule(inspection?.unit_precision),
            { required: true, message: '请填写处置数量' },
            {
              validator: (_, value) =>
                isPositiveNumeric20Scale6Units(numeric20Scale6Units(value))
                  ? Promise.resolve()
                  : Promise.reject(new Error('处置数量必须大于 0')),
            },
          ]}
        >
          <Input inputMode="decimal" suffix={unitName} disabled={Boolean(record)} />
        </Form.Item>
        <Form.Item
          name="reason"
          label="处置原因"
          rules={[
            { required: true, whitespace: true, message: '请填写处置原因' },
          ]}
        >
          <Input.TextArea
            rows={2}
            maxLength={255}
            showCount
            disabled={Boolean(record)}
          />
        </Form.Item>
        {record?.status === PurchaseRejectionStatus.DRAFT && record.disposition_type === 'REPLACE' ? (
          <Form.Item
            name="counted_quantity"
            label="补换实际到货数量"
            extra={
              canReceiveReplacement
                ? '按实物清点填写；数量与本笔方案不符时，先取消本笔并按实际数量重新登记。'
                : '等待仓库实点并确认，采购登记方案不代表补换已到货。'
            }
            rules={[
              { required: true, message: '请填写补换实际到货数量' },
              // 实点只能确认已按来源单位校验的方案数量，不重新推定单位精度。
              {
                validator: (_, value) =>
                  isPositiveNumeric20Scale6Units(numeric20Scale6Units(value)) &&
                  numeric20Scale6Units(value) ===
                    numeric20Scale6Units(record.quantity)
                    ? Promise.resolve()
                    : Promise.reject(
                        new Error(
                          '实点数量须与本笔补换一致；不一致请先调整处置方案'
                        )
                      ),
              },
            ]}
          >
            <Input inputMode="decimal" suffix={unitName} disabled={!canReceiveReplacement} />
          </Form.Item>
        ) : null}
        {record && record.status !== PurchaseRejectionStatus.CANCELLED && canCancel ? (
          <Form.Item name="cancel_reason" label="取消原因（取消时必填）">
            <Input.TextArea rows={2} maxLength={255} showCount />
          </Form.Item>
        ) : null}
      </BusinessForm>
    </BusinessModal>
  )
}

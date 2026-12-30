import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Space, Tag } from 'antd'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { quantityUnitName } from '../../utils/unitQuantity.mjs'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { PRODUCT_SKU_LABEL } from '../../utils/referenceSelectOptions.mjs'
import { OperationalFactStatus } from '../../../common/consts/statuses.generated.mjs'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import Table from '@/common/components/table/AppTable'

import {
  OUTSOURCING_RETURN_QUALITY_GATE_STATES,
  resolveOutsourcingReturnQualityGate,
} from '../../utils/qualityInspectionSourceAction.mjs'
import { outsourcingFactProductSKUText } from '../../utils/outsourcingFactDisplay.mjs'
import { operationalFactActionPresentation } from '../../utils/businessFactActionPresentation.mjs'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { outsourcingTaskFactMatches, outsourcingTaskScope } from '../../utils/outsourcingTaskScope.mjs'
import BusinessRecordDetails from '../business-list/BusinessRecordDetails.jsx'
import { formatDateTime } from '../../utils/businessDate.mjs'

const STATUS_LABELS = Object.freeze({
  [OperationalFactStatus.DRAFT]: '草稿',
  [OperationalFactStatus.POSTED]: '已过账',
  [OperationalFactStatus.CANCELLED]: '已取消',
})

const STATUS_COLORS = Object.freeze({
  [OperationalFactStatus.DRAFT]: 'default',
  [OperationalFactStatus.POSTED]: 'blue',
  [OperationalFactStatus.CANCELLED]: 'red',
})

const FACT_TYPE_LABELS = Object.freeze({
  MATERIAL_ISSUE: '委外发料',
  RETURN_RECEIPT: '委外回货',
})

const OUTSOURCING_FACT_TYPES = new Set(Object.keys(FACT_TYPE_LABELS))

function statusTag(value) {
  const status = String(value || '').toUpperCase()
  return (
    <Tag color={STATUS_COLORS[status] || 'default'}>
      {STATUS_LABELS[status] || '业务状态'}
    </Tag>
  )
}

function qualityInspectionsForFact(qualityInspectionByFactID, factID) {
  const value =
    qualityInspectionByFactID?.[String(factID)] ||
    qualityInspectionByFactID?.[factID]
  return Array.isArray(value) ? value : value ? [value] : []
}

function qualityGateTag(gate) {
  const colors = {
    [OUTSOURCING_RETURN_QUALITY_GATE_STATES.ACCEPTED]: 'green',
    [OUTSOURCING_RETURN_QUALITY_GATE_STATES.PENDING]: 'gold',
    [OUTSOURCING_RETURN_QUALITY_GATE_STATES.REJECTED]: 'red',
  }
  return <Tag color={colors[gate.state] || 'default'}>{gate.label}</Tag>
}

function normalizedFactType(fact) {
  return String(fact?.fact_type || '').toUpperCase()
}

function normalizedFactStatus(fact) {
  return String(fact?.status || '').toUpperCase()
}

function isPostedReturnReceipt(fact) {
  return (
    normalizedFactType(fact) === 'RETURN_RECEIPT' &&
    normalizedFactStatus(fact) === OperationalFactStatus.POSTED
  )
}

export default function OutsourcingReturnRecordsModal({
  unitOptions = [],
  open,
  order,
  facts = [],
  loading = false,
  actionLoading = '',
  canPostFact = false,
  canCancelFact = false,
  canEditMaterialIssue = false,
  canEditReturnReceipt = false,
  canCreatePayable = false,
  canViewPayable = false,
  canCreateQualityInspection = false,
  canViewQualityInspection = false,
  canViewDisposition = false,
  qualityInspectionByFactID = {},
  onCancel,
  onPostFact,
  onCancelFact,
  onEditFact,
  onCreateQualityInspection,
  onViewQualityInspection,
  onViewDisposition,
  onGeneratePayable,
  onViewPayable,
}) {
  const taskBusiness = useBusinessPageContext()?.taskBusiness
  const scope = useMemo(() => outsourcingTaskScope(taskBusiness), [taskBusiness])
  canPostFact = canPostFact && (!scope || (scope.writable && scope.post))
  canCancelFact = canCancelFact && !scope
  canEditMaterialIssue = canEditMaterialIssue && (!scope || (scope.writable && scope.create && scope.factType === 'MATERIAL_ISSUE'))
  canEditReturnReceipt = canEditReturnReceipt && (!scope || (scope.writable && scope.create && scope.factType === 'RETURN_RECEIPT'))
  canCreateQualityInspection = canCreateQualityInspection && (!scope || (scope.writable && scope.quality))
  canViewDisposition = canViewDisposition && !scope
  canCreatePayable = canCreatePayable && !scope
  canViewPayable = canViewPayable && !scope
  const [selected, setSelected] = useState(null)
  const orderFacts = useMemo(
    () =>
      (Array.isArray(facts) ? facts : []).filter((fact) =>
        OUTSOURCING_FACT_TYPES.has(normalizedFactType(fact)) && outsourcingTaskFactMatches(scope, fact)
      ),
    [facts, scope]
  )

  useEffect(() => {
    if (!open) {
      setSelected(null)
      return
    }
    setSelected((current) =>
      current?.id
        ? orderFacts.find((fact) => fact.id === current.id) || null
        : taskBusiness && orderFacts.length === 1 ? orderFacts[0] : null
    )
  }, [open, order?.id, orderFacts, taskBusiness])

  const selectedStatus = normalizedFactStatus(selected)
  const postPresentation = operationalFactActionPresentation('outsourcing', selected)
  const cancelPresentation = operationalFactActionPresentation('outsourcing', selected, 'cancel')
  const selectedDraft = selectedStatus === OperationalFactStatus.DRAFT
  const selectedDraftEditable =
    selectedDraft &&
    ((normalizedFactType(selected) === 'MATERIAL_ISSUE' &&
      canEditMaterialIssue) ||
      (normalizedFactType(selected) === 'RETURN_RECEIPT' &&
        canEditReturnReceipt))
  const selectedPosted = selectedStatus === OperationalFactStatus.POSTED
  const selectedPostedReturn = isPostedReturnReceipt(selected)
  const selectedQualityInspections =
    selectedPostedReturn && selected?.id
      ? qualityInspectionsForFact(qualityInspectionByFactID, selected.id)
      : []
  const hasActiveQualityInspection = selectedQualityInspections.some(
    (inspection) =>
      String(inspection?.status || '').toUpperCase() !== OperationalFactStatus.CANCELLED
  )
  const selectedQualityInspection =
    selectedQualityInspections.find(
      (inspection) =>
        String(inspection?.status || '').toUpperCase() !== OperationalFactStatus.CANCELLED
    ) || selectedQualityInspections[0]
  const selectedQualityGate = resolveOutsourcingReturnQualityGate(
    selectedQualityInspections
  )
  const selectedPayableEligible =
    selectedPostedReturn &&
    selectedQualityGate.state ===
      OUTSOURCING_RETURN_QUALITY_GATE_STATES.ACCEPTED
  const actionBusy = Boolean(actionLoading)
  const columns = [
    {
      title: '业务单号',
      dataIndex: 'fact_no',
      render: (value) => <BusinessCopyField label="委外业务单号" value={value} />,
      width: 180,
    },
    {
      align: 'center',
title: '业务类型',
      dataIndex: 'fact_type',
      width: 110,
      render: (value) =>
        FACT_TYPE_LABELS[String(value || '').toUpperCase()] || '-',
    },
    {
      align: 'center',
title: '状态',
      dataIndex: 'status',
      width: 100,
      render: statusTag,
    },
    {
      align: 'center',
title: '质检状态',
      key: 'quality_gate',
      width: 120,
      render: (_value, fact) => {
        if (!isPostedReturnReceipt(fact)) return <Tag>不适用</Tag>
        return qualityGateTag(
          resolveOutsourcingReturnQualityGate(
            qualityInspectionsForFact(qualityInspectionByFactID, fact?.id)
          )
        )
      },
    },
    { align: 'right', title: '数量', dataIndex: 'quantity', width: 120 },
    { align: 'center', title: '单位', key: 'unit', width: 88, render: (_, row) => quantityUnitName(row, unitOptions), detailValue: (row) => quantityUnitName(row, unitOptions) },
    {
      align: 'left',
      title: PRODUCT_SKU_LABEL,
      key: 'product_sku',
      width: 240,
      className: 'erp-product-identity-cell',
      render: (_value, fact) => (
        <BusinessCopyField label={PRODUCT_SKU_LABEL} value={fact.sku_code_snapshot}>
          {normalizedFactType(fact) === 'RETURN_RECEIPT' ? (
            <ProductIdentity productId={fact.subject_id} name="委外回货产品" compact>
              {outsourcingFactProductSKUText(fact)}
            </ProductIdentity>
          ) : outsourcingFactProductSKUText(fact)}
        </BusinessCopyField>
      ),
    },
    {
      align: 'center',
title: '发生时间',
      dataIndex: 'occurred_at',
      width: 170,
      render: formatDateTime,
    },
    { align: 'left', title: '备注', dataIndex: 'note', width: 240 },
  ]

  return (
    <BusinessModal
      taskInline
      confirmLoading={actionBusy}
      title={`委外记录 · ${order?.outsourcing_order_no || '当前委外订单'}`}
      open={open}
      size="lineItems"
      footer={
        <Space wrap>
          {selectedDraft && canPostFact ? (
            <Button
              icon={recordActionIcons.confirm}
              type="primary"
              loading={actionLoading === `post:${selected.id}`}
              disabled={loading || actionBusy}
              title={postPresentation.description}
              onClick={() => onPostFact?.(selected)}
            >
              {postPresentation.label}
            </Button>
          ) : null}
          {selectedDraftEditable ? (
            <Button
              icon={recordActionIcons.edit}
              className="erp-action-button"
              disabled={loading || actionBusy}
              onClick={() => onEditFact?.(selected)}
            >
              编辑草稿
            </Button>
          ) : null}
          {selectedDraft && canCancelFact ? (
            <Button
              icon={recordActionIcons.cancel}
              className="erp-action-button"
              danger
              loading={actionLoading === `cancel:${selected.id}`}
              disabled={loading || actionBusy}
              onClick={() => onCancelFact?.(selected)}
            >
              {cancelPresentation.label}
            </Button>
          ) : null}
          {selectedPosted && canCancelFact ? (
            <Button
              icon={recordActionIcons.reverse}
              className="erp-action-button"
              danger
              loading={actionLoading === `cancel:${selected.id}`}
              disabled={loading || actionBusy}
              onClick={() => onCancelFact?.(selected)}
            >
              {cancelPresentation.label}
            </Button>
          ) : null}
          {canCreateQualityInspection ? (
            <Button
              icon={recordActionIcons.inspect}
              disabled={
                !selectedPostedReturn ||
                hasActiveQualityInspection ||
                loading ||
                actionBusy
              }
              onClick={() => onCreateQualityInspection?.(selected)}
            >
              {hasActiveQualityInspection ? '已发起质检' : '发起质检'}
            </Button>
          ) : null}
          {canViewQualityInspection &&
          selectedPostedReturn &&
          selectedQualityInspection ? (
            <Button
              icon={recordActionIcons.inspect}
              className="erp-action-button"
              onClick={() =>
                onViewQualityInspection?.(selectedQualityInspection)
              }
            >
              {[OperationalFactStatus.DRAFT, 'SUBMITTED'].includes(
                String(selectedQualityInspection.status || '').toUpperCase()
              )
                ? '继续质检'
                : '查看质检'}
            </Button>
          ) : null}
          {canViewDisposition && selectedPostedReturn ? (
            <Button icon={recordActionIcons.disposition} onClick={() => onViewDisposition?.(selected)}>
              返厂处置
            </Button>
          ) : null}
          {canViewPayable ? (
            <Button
              icon={recordActionIcons.view}
              className="erp-action-button"
              disabled={!selectedPostedReturn || loading || actionBusy}
              onClick={() => onViewPayable?.(selected)}
            >
              查看应付
            </Button>
          ) : null}
          {canCreatePayable ? (
            <Button
              icon={recordActionIcons.payable}
              type="primary"
              disabled={!selectedPayableEligible || loading || actionBusy}
              onClick={() => onGeneratePayable?.(selected)}
            >
              生成应付
            </Button>
          ) : null}
          <Button disabled={actionBusy} onClick={onCancel}>
            关闭
          </Button>
        </Space>
      }
      destroyOnHidden
      onCancel={onCancel}
    >
      {!taskBusiness ? <Alert
        type="info"
        showIcon
        message="草稿可编辑、确认办理或作废，作废草稿不会改变库存；撤销已确认的发料或回货会恢复本次库存影响。回货入库后可发起质检，判定合格或让步接收后才可生成应付。"
      /> : null}
      {taskBusiness ? (
        <section aria-label="本次委外记录">
          <Space wrap>{orderFacts.map((fact) => <BusinessCopyField key={fact.id} label="委外业务单号" value={fact.fact_no}><Button aria-pressed={selected?.id === fact.id} onClick={() => setSelected(fact)}>{fact.fact_no}</Button></BusinessCopyField>)}</Space>
          {selected ? <BusinessRecordDetails columns={columns} record={selected} presentation="mobile-task" /> : <p>选择本次办理记录</p>}
        </section>
      ) : <Table
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={orderFacts}
        loading={loading}
        pagination={false}
        scroll={{ x: 1220 }}
        rowSelection={{
          type: 'radio',
          selectedRowKeys: selected ? [selected.id] : [],
          onChange: (_keys, rows) => setSelected(rows[0] || null),
        }}
        onRow={(record) => ({ onClick: () => setSelected(record) })}
        locale={{ emptyText: '暂无委外记录' }}
      />}
    </BusinessModal>
  )
}

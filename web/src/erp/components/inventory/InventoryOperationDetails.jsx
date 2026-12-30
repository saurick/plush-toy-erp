import React from 'react'
import { Descriptions } from 'antd'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { PRODUCT_SKU_LABEL } from '../../utils/referenceSelectOptions.mjs'
import BusinessDetailsModal from '../business-list/BusinessDetailsModal.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import DocumentStatusHistory from '../business-list/DocumentStatusHistory.jsx'
import Table from '@/common/components/table/AppTable'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import { getTaskOverviewProducts } from '../../utils/workflowTaskIdentity.mjs'

const fields = [
  { key: 'number', title: '作业单号', detailValue: (row) => <BusinessCopyField label="作业单号" value={row.operation_no} /> },
  { key: 'reason', title: '业务原因', detailValue: (row) => row.reason },
  { key: 'scope', title: '作业范围', detailValue: (row) => `${row.items?.length || 0} 行库存` },
]

export default function InventoryOperationDetails({ operation, overviewTask, dialog }) {
  const count = operation?.operation_type === 'CYCLE_COUNT'
  const transfer = operation?.operation_type === 'TRANSFER'
  const overviewProducts = getTaskOverviewProducts(overviewTask, 'inventory_operation', operation?.id)
  const historyType = operation?.operation_type === 'MANUAL_ADJUSTMENT' && !overviewTask
    ? 'inventory_operation' : undefined
  const lines = (
    <>
      {count ? <div className="erp-business-inline-note">逐行核对账面数、实盘数与差异。零差异也保留完成记录；批准后由仓库确认盘点并更新库存，库存变化时须重新盘点。</div> : null}
      <Table
        rowKey="id"
        size="small"
        pagination={false}
        scroll={{ x: 760 }}
        dataSource={operation?.items || []}
        columns={[
      {
        title: '存货',
        dataIndex: 'subject_name',
        className: 'erp-product-identity-cell',
        render: (value, row) => {
          const name = value || '名称暂不可用'
          return row.subject_type === 'PRODUCT' && row.subject_id > 0 && !overviewProducts.get(row.subject_id)?.hasImage
            ? <ProductIdentity productId={row.subject_id} name={name} compact />
            : name
        },
      },
      { title: PRODUCT_SKU_LABEL, dataIndex: 'sku_code', render: (value) => <BusinessCopyField label={PRODUCT_SKU_LABEL} value={value}>{value || '—'}</BusinessCopyField> },
      { title: transfer ? '来源仓库' : '仓库', dataIndex: 'warehouse_name', render: (value) => value || '名称暂不可用' },
      ...(transfer ? [{ title: '目标仓库', dataIndex: 'to_warehouse_name', render: (value) => value || '名称暂不可用' }] : []),
      { title: '批次', dataIndex: 'lot_no', render: (value, row) => <BusinessCopyField label="批次" value={value}>{value || (row.from_lot_id ? '批次暂不可用' : '未分批次')}</BusinessCopyField> },
      { align: 'center', title: '单位', dataIndex: 'unit_name' },
      ...(count ? [
        { title: '账面数量', dataIndex: 'expected_quantity', align: 'right' },
        { title: '实盘数量', dataIndex: 'counted_quantity', align: 'right' },
      ] : []),
      { title: transfer ? '调拨数量' : '差异数量', dataIndex: 'adjustment_quantity', align: 'right' },
      { title: '备注', dataIndex: 'note' },
    ]}
      />
    </>
  )
  if (dialog) {
    return (
      <BusinessDetailsModal
        title={`库存作业明细 · ${operation?.operation_no || ''}`}
        open={dialog.open}
        onClose={dialog.onClose}
        record={operation}
        documentType={historyType}
        documentNumber={operation?.operation_no}
        summaryTitle="作业信息"
        columns={fields}
      >
        <BusinessFormSection title="库存明细" layout="content">{lines}</BusinessFormSection>
      </BusinessDetailsModal>
    )
  }
  return (
    <>
      <Descriptions
        size="small"
        column={1}
        items={fields.map(({ key, title, detailValue }) => ({ key, label: title, children: detailValue(operation) }))}
      />
      {lines}
      {historyType && <DocumentStatusHistory type={historyType} id={operation.id} inline />}
    </>
  )
}

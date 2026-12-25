import React from 'react'
import { Button } from 'antd'
import DocumentStatusHistory from '../business-list/DocumentStatusHistory.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import BusinessRecordDetails from '../business-list/BusinessRecordDetails.jsx'
import BusinessCopyButton from '../business-list/BusinessCopyButton.jsx'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import './productionRecords.css'

export function ProductionRecordContent({ record, columns, summary, documentType, open, preview = false }) {
  return (
    <>
      <section
        className="erp-production-record-drawer__summary"
        aria-label="当前事项与下一步"
      >
        <div className="erp-production-record-drawer__reference">
          <small>
            {record?.fact_no || record?.decision_no || '记录待核对'}
          </small>
          <BusinessCopyButton
            label="单号"
            value={record?.fact_no || record?.decision_no || ''}
          />
        </div>
        <h3>{summary.title}</h3>
        <p>{summary.next}</p>
        {record?.fact_type === 'REWORK' && record.handover_at ? (
          <p>仓库核对人编号 {record.handover_by} · {new Date(record.handover_at * 1000).toLocaleString()} · {record.quantity} {record.unit_name}</p>
        ) : null}
      </section>
      <BusinessRecordDetails
        columns={columns.filter(
          (column) => !['fact_no', 'decision_no'].includes(column.dataIndex)
        )}
        record={record}
        column={preview ? 1 : { xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }}
      />
      {open && documentType && <DocumentStatusHistory type={documentType} id={record?.id} inline />}
    </>
  )
}

export default function ProductionRecordDrawer({
  open,
  onClose,
  title,
  record,
  columns,
  summary,
  documentType,
  actions,
  loading = false,
}) {
  const taskBusiness = useBusinessPageContext()?.taskBusiness
  const content = (
    <ProductionRecordContent {...{ record, columns, summary, documentType, open }} />
  )
  if (taskBusiness) {
    return (
      <BusinessFormPage
        open={open}
        title={title}
        confirmLoading={loading}
        footer={actions}
        onCancel={onClose}
      >
        {content}
      </BusinessFormPage>
    )
  }
  return (
    <AppPanel
      sidePanel={{ purpose: 'production-record' }}
      rootClassName="erp-production-record-drawer"
      title={title}
      open={open}
      onClose={onClose}
      closable={Boolean(onClose) && !loading}
      maskClosable={Boolean(onClose) && !loading}
      keyboard={Boolean(onClose) && !loading}
      width="min(640px, 100vw)"
      destroyOnHidden
      footer={
        <div className="erp-production-record-drawer__actions">
          {actions}
          <Button disabled={!onClose || loading} onClick={onClose}>
            返回列表
          </Button>
        </div>
      }
    >
      {content}
    </AppPanel>
  )
}

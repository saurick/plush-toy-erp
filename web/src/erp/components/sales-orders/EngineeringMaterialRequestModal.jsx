import React from 'react'
import BusinessDetailsModal from '../business-list/BusinessDetailsModal.jsx'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import EngineeringMaterialRequestForm from './EngineeringMaterialRequestForm.jsx'
import { engineeringMaterialStatusLabel } from '../../utils/engineeringMaterialTask.mjs'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'

export default function EngineeringMaterialRequestModal(props) {
  const { mobile = false, readOnly: sourceReadOnly = false, orderID, onCancel, onChanged, permissions: sourcePermissions, onBusyChange: sourceBusyChange } = props
  const taskBusiness = useBusinessPageContext()?.taskBusiness
  const readOnly = sourceReadOnly || taskBusiness?.readOnly === true
  const details = readOnly && !mobile && !taskBusiness
  const reportResult = useWorkflowTaskBusinessResult()
  return (
    <EngineeringMaterialRequestForm
      {...props}
      readOnly={readOnly}
      details={details}
      permissions={taskBusiness ? { ...sourcePermissions, boss: false, finance: false } : sourcePermissions}
      onBusyChange={taskBusiness?.onBusyChange || sourceBusyChange}
      onChanged={(record, result) => { reportResult(result.successMessage, record); onChanged?.(record, result) }}
      render={({ content, footer, title, request, saving, discardThen, form }) => details ? (
        <BusinessDetailsModal
          title={[title, request?.order_no, request && engineeringMaterialStatusLabel(request.status)].filter(Boolean).join(' · ')}
          documentType="engineering_material_request"
          documentID={request?.status === 'PREVIEW' ? undefined : request?.id}
          open={Boolean(orderID)}
          onClose={onCancel}
        >
          {content}
        </BusinessDetailsModal>
      ) : (
        <BusinessFormModal
          taskInline
          form={form}
          className={
            mobile
              ? 'erp-material-summary-modal erp-material-summary-modal--mobile'
              : 'erp-material-summary-modal'
          }
          title={
            mobile
              ? `${title}${readOnly && request ? ` · ${engineeringMaterialStatusLabel(request.status)}` : ''}`
              : `${title}${request?.order_no ? ` · ${request.order_no}` : ''}`
          }
          description={
            mobile || readOnly
              ? undefined
              : '工程资料齐全后自动送老板审核，财务审核通过后按厂商生成采购订单。在对应材料查看「部位用量」，核对产品与部位用量。'
          }
          size="lineItems"
          width={mobile ? '100%' : undefined}
          closable={!saving}
          maskClosable={!saving}
          open={Boolean(orderID)}
          onCancel={() => discardThen(onCancel)}
          footer={footer}
        >
          {content}
        </BusinessFormModal>
      )}
    />
  )
}

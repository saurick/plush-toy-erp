import React from 'react'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'

export default function MaterialSupplierSelect({
  outsourcingOnly = false,
  placeholder = outsourcingOnly ? '选择加工厂' : '选择厂商 / 供应商',
  ...props
}) {
  return (
    <RemoteReferenceSelect
      {...props}
      referenceType="suppliers"
      params={outsourcingOnly ? { supplier_types: ['outsourcing', 'mixed'] } : {}}
      style={{ width: '100%' }}
      allowClear
      placeholder={placeholder}
    />
  )
}

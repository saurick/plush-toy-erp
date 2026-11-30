import React from 'react'
import AppTable from '@/common/components/table/AppTable'

export default function MaintenanceSelectionTable({ selected, onSelect, selectionDisabled, getSelectionLabel, rowClassName, ...props }) {
  return (
    <AppTable
      {...props}
      size="small"
      rowKey="id"
      rowSelection={{
        type: 'radio',
        columnTitle: null,
        selectedRowKeys: selected ? [selected.id] : [],
        getCheckboxProps: (row) => ({ disabled: selectionDisabled, 'aria-label': getSelectionLabel(row) }),
        onChange: (_keys, rows) => { if (!selectionDisabled) onSelect(rows[0] ?? null) },
      }}
      rowClassName={(row) => [rowClassName?.(row), row.id === selected?.id && 'ant-table-row-selected'].filter(Boolean).join(' ')}
      onRow={selectionDisabled ? undefined : (row) => ({
        onClick: (event) => {
          if (!event.target.closest('button, a, label, input')) onSelect(row)
        },
      })}
    />
  )
}

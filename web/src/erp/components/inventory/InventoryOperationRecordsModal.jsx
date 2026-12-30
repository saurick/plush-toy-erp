import { ReloadOutlined } from '@ant-design/icons'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, Space } from 'antd'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { statusTagColors } from '../../utils/businessStatusTone.mjs'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import { InventoryOperationStatus } from '../../../common/consts/statuses.generated.mjs'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import Table from '@/common/components/table/AppTable'

import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { listInventoryOperations } from '../../api/inventoryApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import useBusinessSingleSelection from '../business-list/useBusinessSingleSelection.js'
import { SelectionActionBar, SelectionClearAction, BusinessDataTable, BusinessOperationPanel } from '../business-list/BusinessListLayout.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { formatDateTime } from '../../utils/businessDate.mjs'

const TYPE_LABELS = Object.freeze({
  CYCLE_COUNT: '库存盘点',
  TRANSFER: '库存调拨',
  MANUAL_ADJUSTMENT: '人工调整',
})

const STATUS_LABELS = Object.freeze({
  [InventoryOperationStatus.DRAFT]: '草稿',
  [InventoryOperationStatus.SUBMITTED]: '待审批',
  [InventoryOperationStatus.APPROVED]: '已批准待执行',
  [InventoryOperationStatus.REJECTED]: '已驳回',
  [InventoryOperationStatus.POSTED]: '已过账',
  [InventoryOperationStatus.CANCELLED]: '已取消',
})

const STATUS_COLORS = statusTagColors('inventory_operation')

function OperationFilters({ children }) {
  return <div className="erp-inventory-operation-filters">{children}</div>
}

const TYPE_OPTIONS = [
  { label: '全部作业类型', value: '' },
  ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
]

const STATUS_OPTIONS = [
  { label: '全部状态', value: '' },
  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
]

function statusTag(value) {
  const status = String(value || '').toUpperCase()
  return (
    <BusinessStatusTag color={STATUS_COLORS[status] || 'default'}>
      {STATUS_LABELS[status] || '状态待核对'}
    </BusinessStatusTag>
  )
}

export default function InventoryOperationRecordsModal({
  open,
  inline = false,
  refreshKey = 0,
  currentAdminID = 0,
  canCreate = false,
  onCreate,
  onCancel,
  onSelect,
  onEdit,
}) {
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [operationType, setOperationType] = useState('')
  const [status, setStatus] = useState('')
  const [onlyMine, setOnlyMine] = useState(true)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [loading, setLoading] = useState(false)
  const [actionKey, setActionKey] = useState('')
  const busy = loading || Boolean(actionKey)
  const { record, rowSelection, clear } = useBusinessSingleSelection(rows, 'id', busy)
  const canEdit = canCreate && record?.status === InventoryOperationStatus.DRAFT &&
    Number(currentAdminID) > 0 && Number(record?.created_by || 0) === Number(currentAdminID || 0)
  const beginLatestRequest = useLatestRequestCoordinator()
  const { current: currentPage, pageSize } = pagination

  const loadRecords = useCallback(async () => {
    if (!open) return
    const request = beginLatestRequest('inventory-operation-records')
    setLoading(true)
    try {
      const result = await listInventoryOperations(
        {
          operation_type: operationType || undefined,
          status: status || undefined,
          created_by:
            onlyMine && Number(currentAdminID) > 0
              ? Number(currentAdminID)
              : undefined,
          limit: pageSize,
          offset: (currentPage - 1) * pageSize,
        },
        { signal: request.signal }
      )
      if (!request.isCurrent()) return
      setRows(
        Array.isArray(result?.inventory_operations)
          ? result.inventory_operations
          : []
      )
      setTotal(Number(result?.total || 0))
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return
      setRows([])
      setTotal(0)
      message.error(getActionErrorMessage(error, '读取库存作业记录'))
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [
    beginLatestRequest,
    currentAdminID,
    onlyMine,
    open,
    operationType,
    currentPage,
    pageSize,
    status,
  ])

  useEffect(clear, [clear, open, currentAdminID, operationType, status, onlyMine, currentPage, pageSize])

  useEffect(() => {
    if (!open) {
      const request = beginLatestRequest('inventory-operation-records')
      request.finish()
      setLoading(false)
      setActionKey('')
      return
    }
    loadRecords()
  }, [beginLatestRequest, loadRecords, open, refreshKey])

  const runRecordAction = useCallback(async (kind, record, action) => {
    if (!record?.id || !action) return
    const key = `${kind}:${record.id}`
    setActionKey(key)
    try {
      await action(record)
    } finally {
      setActionKey('')
    }
  }, [])

  const columns = useMemo(
    () => [
      {
        title: '作业单号',
        dataIndex: 'operation_no',
        width: 180,
        render: (value) => <BusinessCopyField label="作业单号" value={value}>{value || '已登记作业'}</BusinessCopyField>,
      },
      {
        title: '作业类型',
        dataIndex: 'operation_type',
        width: 120,
        render: (value) => TYPE_LABELS[value] || '库存作业',
      },
      {
        title: '状态',
        dataIndex: 'status',
        width: 120,
        render: statusTag,
      },
      {
        align: 'left',
        title: '业务原因',
        dataIndex: 'reason',
        render: (value) => value || '-',
      },
      {
        title: '最近更新',
        dataIndex: 'updated_at',
        width: 170,
        render: formatDateTime,
      },
    ],
    []
  )

  const recordActions = (
    <SelectionActionBar embedded selectedCount={record ? 1 : 0} selectedLabel={record?.operation_no}>
      <SelectionClearAction selectedCount={record ? 1 : 0} onClear={clear} />
      <Button
        data-business-action-role="view"
        data-business-action-key="check-operation"
        icon={recordActionIcons.inspect}
        loading={actionKey === `select:${record?.id}`}
        disabled={busy || !record}
        onClick={() => runRecordAction('select', record, onSelect)}
      >
        核对
      </Button>
      {canCreate && onEdit && (
        <Button
          data-business-action-role="edit"
          data-business-action-key="edit-operation"
          icon={recordActionIcons.edit}
          type="primary"
          loading={actionKey === `edit:${record?.id}`}
          disabled={busy || !canEdit}
          title={!canEdit ? '仅可编辑本人创建的草稿' : undefined}
          onClick={() => runRecordAction('edit', record, onEdit)}
        >
          编辑草稿
        </Button>
      )}
    </SelectionActionBar>
  )

  const filters = (
    <>
      <FilterChipGroup
        allowClear
        label="作业类型"
        labelPlacement={inline ? 'inline' : 'stacked'}
        aria-label="作业类型"
        value={operationType}
        options={TYPE_OPTIONS}
        onChange={(value) => {
            setOperationType(value)
            setPagination((current) => ({ ...current, current: 1 }))
          }}
      />
      <FilterChipGroup
        allowClear
        label="作业状态"
        labelPlacement={inline ? 'inline' : 'stacked'}
        aria-label="作业状态"
        value={status}
        options={STATUS_OPTIONS}
        onChange={(value) => {
            setStatus(value)
            setPagination((current) => ({ ...current, current: 1 }))
          }}
      />
      <Checkbox
        checked={onlyMine}
        onChange={(event) => {
            setOnlyMine(event.target.checked)
            setPagination((current) => ({ ...current, current: 1 }))
          }}
      >
        仅看我创建
      </Checkbox>
    </>
  )
  const refreshAction = (
    <Button
      icon={<ReloadOutlined aria-hidden="true" />}
      className="erp-action-button"
      disabled={loading}
      onClick={loadRecords}
    >
      刷新
    </Button>
  )
  const note = <span className="erp-business-inline-note" role="note">仅草稿可继续编辑，已提交内容只读。</span>
  const TableComponent = inline ? BusinessDataTable : Table
  const content = (
    <>
      {inline ? (
        <BusinessOperationPanel
          inWorkspace
          lineage={{ pageKey: 'inventory', viewKey: 'operations' }}
          compact
          filters={<OperationFilters inline>{filters}</OperationFilters>}
          actions={note}
          primaryAction={onCreate ? <Button type="primary" onClick={onCreate}>选择库存登记盘点、调拨或调整</Button> : null}
        >
          {recordActions}
        </BusinessOperationPanel>
      ) : (
        <>{note}<Space wrap style={{ margin: '16px 0' }}>{filters}{refreshAction}</Space>{recordActions}</>
      )}
      <TableComponent
        rowKey="id"
        size="small"
        rowSelection={rowSelection}
        scroll={{ x: 864 }}
        loading={loading}
        columns={columns}
        dataSource={rows}
        pagination={{
          ...pagination,
          total,
          showSizeChanger: true,
        }}
        onChange={(next) =>
          setPagination({
            current: next.pageSize === pageSize ? next.current : 1,
            pageSize: next.pageSize,
          })
        }
      />
    </>
  )
  if (inline) return content
  return (
    <BusinessModal
      className="erp-inventory-operation-records-modal"
      title={<BusinessHelpLabel label="库存作业记录" description="盘点、调拨和人工调整记录；核对明细、复核与过账结果。" />}
      open={open}
      size="lineItems"
      footer={null}
      destroyOnHidden
      onCancel={onCancel}
    >{content}
    </BusinessModal>
  )
}

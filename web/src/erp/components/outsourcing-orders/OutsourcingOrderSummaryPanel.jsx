import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Alert, Button, Space, Tag } from 'antd'
import { DownloadOutlined, SettingOutlined } from '@ant-design/icons'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'
import { BusinessLineageEmptyState } from '@/erp/components/help/BusinessLineage.jsx'
import { PRODUCT_SKU_LABEL } from '../../utils/referenceSelectOptions.mjs'
import { useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'

import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import {
  listOutsourcingOrderSummary,
  listAllOutsourcingOrderSummary,
} from '../../api/masterDataOrderApi.mjs'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  SelectFilter,
} from '../business-list/BusinessListLayout.jsx'
import { OUTSOURCING_ORDER_DATE_FILTER_OPTIONS } from './outsourcingOrderPageConfig.mjs'
import { DateRangeFilter } from '../business-list/BusinessDateInputs.jsx'
import useBusinessListExport from '../../hooks/useBusinessListExport.js'
import { useBusinessColumnOrder } from '../business-list/BusinessListToolbarActions.jsx'
import {
  hasActionPermission,
  OUTSOURCING_ORDER_STATUS_LABELS,
  unixToDateInputValue,
} from '../../utils/masterDataOrderView.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { createWorkCenterTablePagination } from '../../utils/workCenterPagination.mjs'
import {
  outsourcingSummarySubjectCode,
  outsourcingSummarySubjectName,
  outsourcingSummaryStatus,
} from '../../utils/outsourcingOrderSummary.mjs'
import ProductIdentity from '../master-data/ProductIdentity.jsx'

const valueOrDash = (value) =>
  value === undefined || value === null || value === '' ? '—' : value
const dateLabel = (value) => unixToDateInputValue(value) || '—'

export default forwardRef((
  { adminProfile, supplierOptions, processOptions, onOpenContract, onShowContracts, filters, update },
  ref
) => {
  const visible = useOverlayScope()?.visible !== false
  const activeFilterCount = [
    filters.supplier_id, filters.process_id, filters.lifecycle_status, filters.date_from || filters.date_to,
  ].filter(Boolean).length
  const clearSummary = (includeSearch) => update({
    supplier: '',
process: '',
status: '',
date: '',
from: '',
to: '',
    ...(includeSearch ? { q: '' } : {}),
  })
  const requestKey = JSON.stringify(filters)
  const [response, setResponse] = useState(null)
  // 同一查询重新显示时保留表体，切换条件后不能展示上一次的结果。
  const result = response?.requestKey === requestKey ? response.data : { items: [], total: 0 }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestRef = useRef(null)
  const loadRows = useCallback(async () => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true)
    setError('')
    try {
      const data = await listOutsourcingOrderSummary(JSON.parse(requestKey), {
        signal: controller.signal,
      })
      if (controller.signal.aborted) return false
      setResponse({ requestKey, data })
      return true
    } catch (cause) {
      if (!controller.signal.aborted) {
        setResponse(null)
        setError(getActionErrorMessage(cause, '读取加工明细'))
      }
      return false
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [requestKey])
  useEffect(() => {
    if (!visible) return undefined
    loadRows()
    return () => requestRef.current?.abort()
  }, [loadRows, visible])
  useImperativeHandle(ref, () => ({ refresh: loadRows }), [loadRows])

  const columns = useMemo(
    () => [
      {
        title: '加工合同号',
        dataIndex: 'outsourcing_order_no',
copyable: true,
        width: 175,
        render: (value, row) => (
          <Button data-business-cell-interaction="identity" type="link" onClick={() => onOpenContract(row)}>
            {value}
          </Button>
        ),
      },
      {
        title: '产品订单编号',
        dataIndex: 'product_order_no_snapshot',
copyable: true,
        width: 165,
        render: valueOrDash,
      },
      {
        align: 'center',
title: '加工对象编号',
        key: 'subject_code',
        copyable: { resolveValue: (_, row) => outsourcingSummarySubjectCode(row) },
        width: 155,
        render: (_, row) => valueOrDash(outsourcingSummarySubjectCode(row)),
        exportValue: outsourcingSummarySubjectCode,
      },
      {
        align: 'left',
        title: '加工对象名称',
        key: 'subject_name',
        width: 270,
        className: 'erp-product-identity-cell',
        render: (_, row) =>
          row.subject_type === 'MATERIAL' ? (
            valueOrDash(outsourcingSummarySubjectName(row))
          ) : (
            <ProductIdentity
              productId={row.product_id}
              name={outsourcingSummarySubjectName(row) || '委外产品'}
              compact
            />
          ),
        exportValue: outsourcingSummarySubjectName,
      },
      {
        align: 'left',
        title: '加工项目',
        dataIndex: 'processing_item',
        width: 190,
        render: valueOrDash,
      },
      {
        align: 'left',
        title: '厂家名称',
        dataIndex: 'supplier_name',
        width: 170,
        render: valueOrDash,
      },
      {
        title: '工序',
        dataIndex: 'process_name_snapshot',
        width: 115,
        render: valueOrDash,
      },
      {
        align: 'center',
title: '单位',
        dataIndex: 'unit_name_snapshot',
        width: 80,
        render: valueOrDash,
      },
      ...(hasActionPermission(adminProfile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ)
        ? [
            {
              title: '单价',
              dataIndex: 'unit_price',
              width: 100,
              align: 'right',
              render: valueOrDash,
            },
          ]
        : []),
      {
        title: '加工数量',
        dataIndex: 'outsourcing_quantity',
        width: 120,
        align: 'right',
        render: valueOrDash,
      },
      ...(hasActionPermission(adminProfile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ)
        ? [
            {
              title: '加工金额',
              dataIndex: 'amount',
              width: 120,
              align: 'right',
              render: valueOrDash,
            },
          ]
        : []),
      ...(hasActionPermission(adminProfile, PermissionCode.FIELD_FINANCE_SETTLEMENT_READ)
        ? [{ align: 'center', title: '币种', dataIndex: 'currency', width: 80 }]
        : []),
      {
        align: 'left',
        title: '行备注',
        dataIndex: 'note',
        defaultHidden: true,
        width: 200,
        render: valueOrDash,
      },
      {
        title: '委托人',
        dataIndex: 'buyer_contact',
        defaultHidden: true,
        width: 120,
        render: valueOrDash,
      },
      ...(hasActionPermission(adminProfile, PermissionCode.FIELD_PARTY_PRIVATE_READ)
        ? [
            {
              title: '委托方电话',
              dataIndex: 'buyer_phone',
              defaultHidden: true,
              width: 150,
              render: valueOrDash,
            },
          ]
        : []),
      {
        align: 'center',
title: '预计回货日期',
        dataIndex: 'expected_return_date',
        width: 140,
        render: dateLabel,
        exportValue: (row) => unixToDateInputValue(row.expected_return_date),
      },
      {
        align: 'center',
title: '下单日期',
        dataIndex: 'order_date',
        width: 120,
        render: dateLabel,
        exportValue: (row) => unixToDateInputValue(row.order_date),
      },
      {
        title: '加工品类',
        dataIndex: 'subject_type',
        defaultHidden: true,
        width: 120,
        render: (value) => (value === 'MATERIAL' ? '材料' : '产品 / 半成品'),
        exportValue: (row) =>
          row.subject_type ? row.subject_type === 'MATERIAL' ? '材料' : '产品 / 半成品' : '',
      },
      {
        title: PRODUCT_SKU_LABEL,
        dataIndex: 'sku_code_snapshot',
copyable: true,
        width: 160,
        render: valueOrDash,
      },
      {
        align: 'center',
title: '合同状态',
        key: 'status',
        width: 160,
        render: (_, row) => <Tag>{outsourcingSummaryStatus(row)}</Tag>,
        exportValue: outsourcingSummaryStatus,
      },
    ],
    [adminProfile, onOpenContract]
  )
  const { tableColumns, exportColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'outsourcing-order-summary',
      moduleTitle: '委外加工汇总',
      columns,
    })

  const { exporting, exportRows } = useBusinessListExport({
    requestKey: `outsourcing-summary:${requestKey}`,
    loadRows: async (options) =>
      (await listAllOutsourcingOrderSummary(filters, options)).items,
    filename: () => `委外加工明细-${currentBusinessDate()}`,
    columns: exportColumns,
    recordLabel: '加工明细',
  })
  return (
    <section aria-label="委外加工明细汇总" data-page-table-region>
      <BusinessOperationPanel
        lineage={{ pageKey: 'processing-contracts', viewKey: 'items', onParent: onShowContracts }}
        inWorkspace
        hidden={!visible}
        compact
        activeFilterCount={activeFilterCount}
        filters={
          <>
            <RemoteReferenceSelect
              component={SelectFilter}
              referenceType="suppliers"
              aria-label="明细加工厂"
              showSearch
              optionFilterProp="label"
              value={filters.supplier_id || ''}
              options={[{ value: '', label: '全部加工厂' }, ...supplierOptions]}
              onChange={(supplier) => update({ supplier })}
            />
            <RemoteReferenceSelect
              component={SelectFilter}
              referenceType="processes"
              aria-label="明细工序"
              showSearch
              optionFilterProp="label"
              value={filters.process_id || ''}
              options={[{ value: '', label: '全部工序' }, ...processOptions]}
              onChange={(process) => update({ process })}
            />
            <SelectFilter
              aria-label="明细合同状态"
              value={filters.lifecycle_status}
              options={[
                { value: '', label: '全部合同状态' },
                ...Object.entries(OUTSOURCING_ORDER_STATUS_LABELS).map(
                  ([value, label]) => ({ value, label })
                ),
              ]}
              onChange={(status) => update({ status })}
            />
            <DateRangeFilter
              value={filters.date_field}
              options={OUTSOURCING_ORDER_DATE_FILTER_OPTIONS}
              startValue={filters.date_from?.slice(0, 10) || ''}
              endValue={filters.date_to?.slice(0, 10) || ''}
              onRangeChange={(from, to, date) => update({ date, from, to })}
            />
          </>
        }
        onClearFilters={() => clearSummary(false)}
        actions={
          <Space wrap>
            <Button
              icon={<SettingOutlined aria-hidden="true" />}
              onClick={openColumnOrder}
            >
              列设置
            </Button>
            <Button
              icon={<DownloadOutlined aria-hidden="true" />}
              loading={exporting}
              disabled={loading || Boolean(error) || result.total === 0}
              onClick={exportRows}
            >
              导出加工明细
            </Button>
          </Space>
        }
      />
      {error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          action={<Button onClick={loadRows}>重新加载</Button>}
        />
      ) : (
        <BusinessDataTable
          rowKey="id"
          columns={tableColumns}
          dataSource={result.items}
          loading={loading}
          emptyDescription={(
            <BusinessLineageEmptyState
              pageKey="processing-contracts"
              viewKey="items"
              filtered={Boolean(activeFilterCount || filters.keyword)}
              onClear={() => clearSummary(true)}
              onParent={onShowContracts}
            />
          )}
          scroll={{ x: tableColumns.reduce((total, col) => total + col.width, 0) }}
          pagination={createWorkCenterTablePagination({
            current: filters.offset / filters.limit + 1,
            pageSize: filters.limit,
            total: result.total,
            onChange: (page, size) => update({ page, size }),
          })}
        />
      )}
      {columnOrderModal}
    </section>
  )
})

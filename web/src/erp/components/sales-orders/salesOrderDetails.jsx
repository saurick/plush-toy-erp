import React from 'react'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { listAllSalesOrderItems, listAllUnits } from '../../api/masterDataOrderApi.mjs'
import { filterColumnsByEffectiveFieldPolicy } from '../../utils/adminProfileSync.mjs'
import {
  formatUnixDate,
  hasActionPermission,
  SALES_ORDER_ITEM_STATUS_LABELS,
  SOURCE_DOCUMENT_ITEM_STATUS_TONES,
  statusText,
} from '../../utils/masterDataOrderView.mjs'
import { referenceLabel, uniqueReferenceOptions, unitOption } from '../../utils/referenceSelectOptions.mjs'
import { salesOrderEngineeringLabel, salesOrderRequirementName } from '../../utils/salesOrderRequirements.mjs'
import { salesOrderLineGroupKey } from '../../utils/sourceDocumentLineGroupKeys.mjs'
import { ProductThumbnail } from '../master-data/ProductIdentity.jsx'
import { buildSalesOrderColumns } from './salesOrderColumns.jsx'

export function buildSalesOrderDetailColumns(adminProfile) {
  return filterColumnsByEffectiveFieldPolicy(buildSalesOrderColumns(), adminProfile, 'sales_orders.default')
}

function getSalesOrderItemFields(item, unitOptions) {
  return [
    {
      label: '产品图',
      media: true,
      value: (
        <ProductThumbnail
          productId={item?.product_id}
          name={salesOrderRequirementName(item)}
          code={item?.product_code_snapshot}
        />
      ),
    },
    {
      label: '需求名称',
      value: salesOrderRequirementName(item),
      strong: true,
      wide: true,
    },
    { label: '客户款号', copyable: true, value: item?.customer_product_no },
    {
      label: '类别',
      value: item?.order_category === 'REPEAT' ? '返单' : '新单',
    },
    {
      label: '行状态',
      tone: SOURCE_DOCUMENT_ITEM_STATUS_TONES[item?.line_status],
      value: statusText(
        item?.line_status,
        SALES_ORDER_ITEM_STATUS_LABELS,
        '明细状态待核对'
      ),
    },
    { label: '产品编号', copyable: true, value: item?.product_code_snapshot },
    {
      label: '产品名称',
      value: item?.product_name_snapshot,
      strong: true,
      wide: true,
    },
    { label: '颜色', value: item?.color_snapshot },
    {
      label: '计划交付日期',
      value: formatUnixDate(item?.planned_delivery_date),
    },
    ...(item?.latest_delivery_change_id ? [{
      label: '当前待交交期',
      value: item.delivery_date_requires_review
        ? '交期待核对'
        : [
            item.current_delivery_date?.replaceAll('-', '/') || '未约定',
            item.pending_delivery_change_id
              ? '改期待确认'
              : item.current_delivery_date && item.current_delivery_date !== item.original_delivery_date
                ? '余量新交期已生效'
                : '',
          ].filter(Boolean).join(' · '),
      wide: true,
    }] : []),
    { label: '订单数量', value: item?.ordered_quantity, rowStart: true },
    { label: '船头版数量', value: item?.pre_shipment_sample_quantity },
    { label: '生产数量', value: item?.production_quantity },
    { label: '已出货数', value: item?.shipped_quantity },
    { label: '未出货数', value: item?.unshipped_quantity },
    {
      label: '单位',
      value: item.unitLabel ?? referenceLabel(unitOptions, item?.unit_id, '单位'),
    },
    { label: '单价', value: item?.unit_price, rowStart: true },
    { label: '金额', value: item?.amount },
    {
      label: '工程资料',
      value: salesOrderEngineeringLabel(item),
      wide: true,
    },
    { label: '设计师', value: item?.designer, wide: true },
    { label: '工艺要求', value: item?.process_requirement, fullWidth: true },
    { label: '备注', value: item?.note, fullWidth: true },
  ]
}

async function loadSalesOrderDetailsItems(order, { signal }) {
  const data = await listAllSalesOrderItems(
    {
      sales_order_id: order.id,
      expected_version: order.version,
    },
    { signal }
  )
  return {
    items: data?.sales_order_items,
    total: data?.total,
  }
}

// 汇总没有编辑页的单位字典。按明细的单位核对，不能沿用被点击那一款的单位。
async function loadSalesOrderDetailsWithUnits(order, options) {
  const [data, { units }] = await Promise.all([
    loadSalesOrderDetailsItems(order, options),
    listAllUnits({}, options),
  ])
  const choices = uniqueReferenceOptions(units, unitOption)
  return {
    ...data,
    items: data.items.map((item) => ({ ...item, unitLabel: referenceLabel(choices, item.unit_id, '单位') })),
  }
}

export function buildSalesOrderLineItems(adminProfile, unitOptions) {
  if (!hasActionPermission(adminProfile, PermissionCode.SALES_ORDER_ITEM_READ)) return null
  return {
    emptyDescription: '当前销售订单暂无明细',
    getItemFields: (item) => getSalesOrderItemFields(item, unitOptions),
    getItemGroup: (item) => ({
      key: salesOrderLineGroupKey(item),
      label: [salesOrderRequirementName(item), item?.product_code_snapshot].filter(Boolean).join(' · '),
    }),
    getItemLabel: (item, { index }) => `明细 ${item?.line_no || index + 1}`,
    load: unitOptions ? loadSalesOrderDetailsItems : loadSalesOrderDetailsWithUnits,
    title: '销售订单明细',
  }
}

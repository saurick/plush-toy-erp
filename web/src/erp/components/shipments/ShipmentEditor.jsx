import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpenOutlined } from '@ant-design/icons'
import { Alert, AutoComplete, Button, Form, Input, InputNumber, Space, Tag, Typography } from 'antd'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import DocumentStatusHistoryButton from '../business-list/DocumentStatusHistoryButton.jsx'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'
import BusinessLineItemActionButton from '../business-list/BusinessLineItemActionButton.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import TaskSourceFacts from '../business-list/TaskSourceFacts.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import Select from '@/common/components/select/AppSelect'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import { InventoryLotStatus, ShipmentStatus, StockReservationStatus } from '../../../common/consts/statuses.generated.mjs'
import { listAllInventoryBalances, listAllInventoryLots } from '../../api/inventoryApi.mjs'
import { listAllStockReservations } from '../../api/operationalFactApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import {
  isQuantityTextWithinUnitPrecision,
  unitPrecisionFromOptions,
  unitQuantityRuleFromOptions,
} from '../../utils/unitQuantity.mjs'
import Table from '@/common/components/table/AppTable'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import DeliveryAddressFields from '../business-list/DeliveryAddressFields.jsx'
import ProductFieldControl from '../master-data/ProductFieldControl.jsx'
import ProductIdentity, {
  ProductThumbnail,
  renderProductOption,
} from '../master-data/ProductIdentity.jsx'

import { DateInput } from '../business-list/BusinessDateInputs.jsx'
import BusinessAttachmentPanel from '../business-list/BusinessAttachmentPanel.jsx'
import BusinessCopyButton, { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import {
  shipmentApprovalState,
} from '../../utils/shipmentApproval.mjs'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import BusinessLineItemsFooter, {
  BusinessLineItemsAddButton,
  BusinessLineItemsHeader,
} from '../business-list/BusinessLineItemsFooter.jsx'
import FieldWithUnitSuffix from '../business-list/FieldWithUnitSuffix.jsx'
import SourceImportPickerModal from '../business-list/SourceImportPickerModal.jsx'
import BusinessImportActions from '../business-list/BusinessImportActions.jsx'
import { useLineItemAppendScroll } from '../business-list/useLineItemAppendScroll.mjs'
import {
  buildShipmentProductChangePatch,
  buildShipmentSKUChangePatch,
  buildShipmentSourceItemChangePatch,
  createBlankShipmentItem,
  filterShipmentInventoryLotOptions,
  filterShipmentProductSKUOptions,
} from '../../utils/businessLineItems.mjs'
import { numeric20Scale6Units } from '../../utils/numeric20Scale6.mjs'
import BusinessCellStack from '../business-list/BusinessCellStack.jsx'
import { PRODUCT_SKU_LABEL, inventoryLotOption, productReferenceLabel, referenceLabel, uniqueReferenceOptions } from '../../utils/referenceSelectOptions.mjs'
import {
  calculateShipmentLineNetWeightG,
  hasFinalShipmentWeight,
  normalizeNetWeightG,
  normalizeShipmentQuantity,
  parseShipmentNetWeightEntry,
  resolveShipmentWeightPreview,
  SHIPMENT_NET_WEIGHT_ENTRY_SCALE,
  shipmentGrossNetWeightError,
  shipmentNetWeightEntryFromGrams,
  shipmentNetWeightEntryToGrams,
  shipmentWeightItemsSignature,
} from '../../utils/shipmentWeight.mjs'
import { message } from '@/common/utils/antdApp'
import {
  BusinessLineItemRow,
} from '../business-list/BusinessLineItemsTable.jsx'
import BusinessGroupedLineItems from '../business-list/BusinessGroupedLineItems.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'

const SHIPMENT_ITEM_COLUMNS = [
  { label: '产品', width: 240, flexible: true, required: true },
  { label: PRODUCT_SKU_LABEL, width: 150 },
  { label: '仓库', width: 140, required: true },
  { label: '批次', width: 160 },
  { label: '数量 / 单位', width: 200, required: true },
]

const { Text } = Typography
const EMPTY_SHIPMENT_ITEMS = Object.freeze([])
const SHIPMENT_TRANSPORT_METHOD_OPTIONS = Object.freeze(
  ['快递', '物流专线', '海运', '空运', '铁路', '自提'].map((value) => ({
    value,
  }))
)

function isPositiveNumeric20Scale6(value) {
  const units = numeric20Scale6Units(value)
  return units !== null && BigInt(units) > BigInt(0)
}

export function salesOrderCustomerText(order = {}) {
  const snapshot = order.customer_snapshot
  if (typeof snapshot === 'string' && snapshot.trim()) {
    return snapshot.trim()
  }
  return (
    snapshot?.name ||
    snapshot?.short_name ||
    snapshot?.code ||
    order.customer_name ||
    (order.customer_id ? '客户已关联' : '')
  )
}

export function sourceLineProductText(
  item = {},
  productOptions = [],
  skuOptions = [],
  overviewNumbers = null
) {
  const extraNumber = (code) => overviewNumbers?.has(String(code ?? '').trim()) ? '' : code
  const productSnapshot = [
    extraNumber(item.product_code_snapshot),
    item.product_name_snapshot,
  ]
    .filter(Boolean)
    .join(' ')
  const productText = [extraNumber(item.product_code), item.product_name]
    .filter(Boolean)
    .join(' ')
  const skuText = [item.sku_code, item.sku_name].filter(Boolean).join(' ')
  return [
    productSnapshot ||
      productText ||
      productReferenceLabel(productOptions, item.product_id, { overviewNumbers }),
    item.product_sku_id
      ? skuText || referenceLabel(skuOptions, item.product_sku_id, '产品规格')
      : '',
  ]
    .filter(Boolean)
    .join(' ')
}

function ShipmentFormFields({
  form,
  disabled = false,
  copyShipmentNo = '',
  requireIdempotencyKey = false,
  customerOptions = [],
  salesOrderOptions = [],
  sourceCurrency = '',
  storedFreightCurrency = '',
  sourceSelectionOnly = false,
  sourceLocked = false,
  products = [],
  productSKUs = [],
  itemsSection,
  attachmentPanel,
}) {
  const { taskBusiness } = useBusinessPageContext() || {}
  const showSourceFacts = Boolean(taskBusiness || sourceLocked)
  const normalizedSourceCurrency = String(sourceCurrency || '')
    .trim()
    .toUpperCase()
  const normalizedStoredFreightCurrency = String(storedFreightCurrency || '')
    .trim()
    .toUpperCase()
  const displayedFreightCurrency =
    (disabled ? normalizedStoredFreightCurrency : normalizedSourceCurrency) ||
    ''

  return (
    <>
      <BusinessFormSection fieldLayout="adaptive" title={taskBusiness ? '本次出货' : '单据与客户'}>
        {showSourceFacts ? <TaskSourceFacts
          form={form}
          label={taskBusiness ? '本次任务来源' : '销售来源'}
          inline={!taskBusiness}
          fields={[
          ...(taskBusiness ? [{ name: 'shipment_no', label: '出货单号' }] : []),
          { name: 'sales_order_id', label: '销售订单', options: salesOrderOptions },
          { name: 'customer_snapshot', label: '客户' },
          { name: 'currency', label: '币种', value: normalizedSourceCurrency },
        ]}
        /> : null}
        <Form.Item
          className="erp-business-action-form__field"
          hidden={Boolean(taskBusiness)}
          label="出货单号（自动）"
          name="shipment_no"
          rules={[{ required: true, message: '请填写或保留自动出货单号' }]}
        >
          <Input
            allowClear
            autoComplete="off"
            disabled={disabled}
            suffix={
              <BusinessCopyButton
                label="出货单号"
                value={disabled ? copyShipmentNo : ''}
              />
            }
            placeholder="自动生成"
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field"
          hidden={showSourceFacts}
          label="销售订单"
          name="sales_order_id"
        >
          <RemoteReferenceSelect
            referenceType="sales_orders"
            params={{ lifecycle_scope: 'current' }}
            allowClear
            disabled={disabled || sourceSelectionOnly}
            optionFilterProp="label"
            options={salesOrderOptions}
            placeholder="请选择销售订单"
            showSearch
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field erp-business-action-form__field--wide"
          hidden={showSourceFacts}
          label="客户"
          name="customer_id"
        >
          <RemoteReferenceSelect
            referenceType="customers"
            allowClear
            disabled={disabled || sourceLocked}
            optionFilterProp="label"
            options={customerOptions}
            placeholder="请选择客户"
            showSearch
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field"
          hidden={showSourceFacts}
          label="单据客户名称"
          name="customer_snapshot"
        >
          <Input
            allowClear
            autoComplete="off"
            disabled={disabled || sourceLocked}
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field"
          hidden={showSourceFacts}
          label="币种（跟随销售订单）"
        >
          <Input
            aria-label="币种（跟随销售订单）"
            disabled
            placeholder="由订单带入"
            value={normalizedSourceCurrency}
          />
        </Form.Item>
        <Form.Item name="idempotency_key" hidden rules={[{ required: requireIdempotencyKey, message: '出货标识尚未准备，请重新打开后再保存' }]}>
          <Input disabled={disabled} />
        </Form.Item>

        <Form.Item
          className="erp-business-action-form__field erp-business-action-form__field--short"
          label="计划出货日期"
          name="planned_ship_at"
        >
          <DateInput disabled={disabled} />
        </Form.Item>
      </BusinessFormSection>
      {itemsSection}
      <BusinessFormSection title="收货信息">
        <DeliveryAddressFields
          form={form}
          disabled={disabled}
          description="从销售订单带出后可按本次出货调整；保存后固定为本单收货信息。"
        />
      </BusinessFormSection>
      <BusinessFormSection fieldLayout="adaptive" title="运输与费用">
        <Form.Item
          className="erp-business-action-form__field"
          label="运输方式"
          name="transport_method"
        >
          <AutoComplete
            allowClear
            disabled={disabled}
            maxLength={64}
            options={SHIPMENT_TRANSPORT_METHOD_OPTIONS}
            placeholder="选择或填写"
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field"
          label="承运商"
          name="carrier_name"
        >
          <Input
            allowClear
            autoComplete="off"
            disabled={disabled}
            maxLength={128}
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field"
          label="物流 / 提单号"
          name="tracking_no"
        >
          <Input
            allowClear
            autoComplete="off"
            disabled={disabled}
            maxLength={128}
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field erp-business-action-form__field--short"
          label="件数 / 箱数"
          name="package_count"
          rules={[
            {
              type: 'integer',
              min: 1,
              message: '件数 / 箱数必须为大于 0 的整数',
            },
          ]}
        >
          <InputNumber disabled={disabled} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field erp-business-action-form__field--short"
          label="毛重（千克）"
          name="gross_weight_kg"
          dependencies={['total_net_weight_g', 'items']}
          rules={[
            {
              validator: async (_, value) => {
                if (value === undefined || value === null || value === '') {
                  return
                }
                if (!isPositiveNumeric20Scale6(value)) {
                  throw new Error('毛重必须大于 0，且最多保留 6 位小数')
                }
                const preview = resolveShipmentWeightPreview({ items: form.getFieldValue('items'), products, productSKUs })
                const error = shipmentGrossNetWeightError(preview.complete ? preview.totalNetWeightG : form.getFieldValue('total_net_weight_g'), value)
                if (error) throw new Error(error)
              },
            },
          ]}
        >
          <InputNumber
            disabled={disabled}
            stringMode
            style={{ width: '100%' }}
          />
        </Form.Item>
        <Form.Item
          className="erp-business-action-form__field erp-business-action-form__field--short"
          label="体积（立方米）"
          name="volume_m3"
          rules={[
            {
              validator: async (_, value) => {
                if (value === undefined || value === null || value === '') {
                  return
                }
                if (!isPositiveNumeric20Scale6(value)) {
                  throw new Error('体积必须大于 0，且最多保留 6 位小数')
                }
              },
            },
          ]}
        >
          <InputNumber
            disabled={disabled}
            stringMode
            style={{ width: '100%' }}
          />
        </Form.Item>

        <Form.Item
          className="erp-business-action-form__field"
          label={<BusinessHelpLabel label="实际运费金额" description="只记录本次出货的实际物流金额，并沿用销售订单币种；不自动生成应付或付款记录。" />}
          name="freight_amount"
          rules={[
            {
              validator: async (_, value) => {
                if (value === undefined || value === null || value === '') {
                  return
                }
                if (!normalizedSourceCurrency) {
                  throw new Error('请先导入销售订单以确定单据币种')
                }
                if (numeric20Scale6Units(value) === null) {
                  throw new Error('实际运费必须为非负数，且最多保留 6 位小数')
                }
              },
            },
          ]}
        >
          <FieldWithUnitSuffix
            control={<InputNumber aria-label="实际运费金额" stringMode />}
            disabled={disabled}
            suffixAriaLabel="实际运费币种（自动）"
            unitText={displayedFreightCurrency}
          />
        </Form.Item>

        <Form.Item
          className="erp-business-action-form__field erp-business-action-form__field--full"
          label="唛头"
          name="shipping_mark"
        >
          <BusinessTextArea
            minRows={1}
            allowClear
            disabled={disabled}
            maxLength={255}
            showCount
          />
        </Form.Item>
      </BusinessFormSection>
      <BusinessFormSection fieldLayout="support" title="备注与附件">
        <Form.Item
          className="erp-business-action-form__field"
          label="备注"
          name="note"
        >
          <BusinessTextArea
            minRows={2}
            allowClear
            disabled={disabled}
            maxLength={BusinessTextPolicy.noteMaxCharacters}
            showCount
          />
        </Form.Item>

        {attachmentPanel ? <div className="erp-business-form-section__attachments">{attachmentPanel}</div> : null}
      </BusinessFormSection>
    </>
  )
}

function selectedShipmentSourceRows(formItems = [], sourceRows = []) {
  const sourceItemIDs = new Set(
    (Array.isArray(formItems) ? formItems : [])
      .map((item) => Number(item?.sales_order_item_id || 0))
      .filter((itemID) => Number.isFinite(itemID) && itemID > 0)
  )
  return sourceRows.filter((row) => sourceItemIDs.has(Number(row.id)))
}

function ShipmentImportedLineCount({ shipmentSourceRows }) {
  return (
    <Form.Item
      noStyle
      shouldUpdate={(previous, current) => previous?.items !== current?.items}
    >
      {({ getFieldValue }) => {
        const selectedSourceRows = selectedShipmentSourceRows(
          getFieldValue('items') || [],
          shipmentSourceRows
        )
        return (
          <>
            <span role="note">已导入 {selectedSourceRows.length} 行</span>
            <span aria-hidden="true"> · </span>
          </>
        )
      }}
    </Form.Item>
  )
}

function shipmentWeightText(value, emptyText = '待补齐') {
  const text = String(value ?? '').trim()
  return text ? `${text} 克` : emptyText
}

const SHIPMENT_NET_WEIGHT_ENTRY_UNITS = [
  { value: 'kg', label: '公斤' },
  { value: 'g', label: '克' },
]

const ShipmentNetWeightInput = React.forwardRef((
  { value, onChange, unit, onUnitChange, disabled, ...inputProps },
  ref
) => (
  <div className="erp-shipment-net-weight-input">
    <InputNumber
      {...inputProps}
      ref={ref}
      className="erp-shipment-net-weight-input__amount"
      controls={false}
      disabled={disabled}
      inputMode="decimal"
      parser={parseShipmentNetWeightEntry}
      stringMode
      value={shipmentNetWeightEntryFromGrams(value, unit)}
      onChange={(amount) => onChange?.(shipmentNetWeightEntryToGrams(amount, unit))}
    />
    <Select
      allowClear={false /* 不可清空：实际净重录入必须保留一个确定的计量单位。 */}
      aria-label="实际总净重单位"
      className="erp-shipment-net-weight-input__unit"
      disabled={disabled}
      options={SHIPMENT_NET_WEIGHT_ENTRY_UNITS}
      value={unit}
      onChange={onUnitChange}
    />
  </div>
))

const WeightEstimateContext = React.createContext(null)

function ShipmentEstimate() {
  return React.useContext(WeightEstimateContext)
}

function selectShipmentWeightDraft(values) {
  return {
    items: values.items?.map((line) => ({
      product_id: line?.product_id,
      product_sku_id: line?.product_sku_id,
      sales_order_item_id: line?.sales_order_item_id,
      unit_id: line?.unit_id,
      quantity: line?.quantity,
    })),
    manualWeight: values.total_net_weight_g,
    manualItemsSignature: values.total_net_weight_items_signature,
  }
}

function ShipmentWeightEditor({ form, products, productSKUs, unitOptions, baselineKey, children }) {
  const [weightEntryUnit, setWeightEntryUnit] = useState('kg')
  const [clearedBaselineKey, setClearedBaselineKey] = useState(null)
  const previousDraftRef = useRef(null)
  const { items = EMPTY_SHIPMENT_ITEMS, manualWeight, manualItemsSignature } =
    Form.useWatch(selectShipmentWeightDraft, { form, preserve: true }) || {}
  const itemsSignature = shipmentWeightItemsSignature(items)
  const preview = useMemo(
    () => resolveShipmentWeightPreview({ items, products, productSKUs }),
    [items, products, productSKUs]
  )
  const hasManualWeight = String(manualWeight ?? '').trim() !== ''
  const hasValidManualWeight = Boolean(normalizeNetWeightG(manualWeight))
  const manualWeightMatchesItems = manualItemsSignature === itemsSignature
  const hasWeightInput = items.some((item) =>
    [item?.product_id, item?.product_sku_id, item?.sales_order_item_id, item?.quantity]
      .some((value) => String(value ?? '').trim() !== '')
  )
  const referenceIssue = preview.issues.find(
    ({ code }) => code === 'product_missing' || code === 'sku_unavailable'
  )
  const needsLineCorrection = Boolean(referenceIssue) ||
    preview.issues.some(({ code }) => code === 'quantity_invalid') ||
    items.some((item) => !isQuantityTextWithinUnitPrecision(
      item?.quantity,
      unitPrecisionFromOptions(unitOptions, item?.unit_id)
    ))

  useEffect(() => {
    const previous = previousDraftRef.current
    previousDraftRef.current = { baselineKey, hasManualWeight, itemsSignature }
    if (!hasManualWeight) {
      // 导入可同时替换明细和清空净重，表单不会先呈现一份已失效的人工净重。
      if (previous?.baselineKey === baselineKey && previous.hasManualWeight &&
        previous.itemsSignature !== itemsSignature) {
        setClearedBaselineKey(baselineKey)
      }
      return
    }
    if (preview.complete || !manualWeightMatchesItems) {
      if (!manualWeightMatchesItems) setClearedBaselineKey(baselineKey)
      form.setFieldsValue({
        total_net_weight_g: undefined,
        total_net_weight_items_signature: undefined,
      })
      if (preview.complete) {
        message.info('当前明细已可自动计算，旧人工总净重已清空')
      } else {
        message.warning('出货明细已变更，已清空原实际总净重')
      }
    } else if (hasValidManualWeight) {
      setClearedBaselineKey(null)
    }
  }, [
    baselineKey,
    form,
    hasManualWeight,
    hasValidManualWeight,
    itemsSignature,
    manualWeightMatchesItems,
    preview.complete,
  ])

  const canEnterManualWeight = hasWeightInput && !needsLineCorrection && !preview.complete
  const manualWeightCleared = !hasManualWeight && clearedBaselineKey === baselineKey
  const manualWeightHelp = manualWeightCleared
    ? <span className="erp-shipment-weight-entry__cleared">出货明细已变更，原净重已清空，可按需重填。</span>
    : hasValidManualWeight && manualWeightMatchesItems
      ? '修改出货明细会清空已填净重。'
      : undefined
  const estimate = useMemo(() => (
    <div
      className="erp-shipment-weight-summary erp-business-inline-note"
      role={hasWeightInput ? 'status' : undefined}
    >
      {!hasWeightInput ? (
        '填写出货明细后显示预计总净重。'
      ) : needsLineCorrection ? (
        referenceIssue ? `${referenceIssue.message}。` : '请先修正出货明细，再核对预计总净重。'
      ) : preview.complete ? (
        <Text strong>预计总净重：{preview.totalNetWeightG} 克</Text>
      ) : (
        <>
          <span><Text strong>预计总净重：</Text>暂无法计算</span>
          <span>{preview.issues[0].message}。</span>
        </>
      )}
    </div>
  ), [hasWeightInput, needsLineCorrection, preview, referenceIssue])

  return (
    <>
      <Form.Item name="total_net_weight_items_signature" hidden>
        <Input />
      </Form.Item>
      <WeightEstimateContext.Provider value={estimate}>{children}</WeightEstimateContext.Provider>
      {canEnterManualWeight ? (
        <div className="erp-shipment-weight-entry">
          <Form.Item
            className="erp-business-action-form__field erp-shipment-weight-entry__field"
            extra={manualWeightHelp}
            label={(
              <span className="erp-shipment-weight-entry__label">
                实际总净重<span className="erp-shipment-weight-entry__optional" aria-hidden="true">选填</span>
              </span>
            )}
            name="total_net_weight_g"
            rules={[
              {
                validator: async (_, value) => {
                  if (value === undefined || value === null || value === '') {
                    return
                  }
                  if (!normalizeNetWeightG(value)) {
                    const { kg, g } = SHIPMENT_NET_WEIGHT_ENTRY_SCALE
                    throw new Error(`实际总净重须大于 0 且在可保存范围内；公斤最多 ${kg} 位小数，克最多 ${g} 位小数`)
                  }
                },
              },
            ]}
          >
            <ShipmentNetWeightInput
              aria-label="实际总净重"
              placeholder="填写实测净重"
              unit={weightEntryUnit}
              onUnitChange={setWeightEntryUnit}
              onChange={(value) =>
                form.setFieldsValue({
                  total_net_weight_items_signature: String(value ?? '').trim()
                    ? itemsSignature
                    : undefined,
                })
              }
            />
          </Form.Item>
        </div>
      ) : null}
    </>
  )
}

function ShipmentWeightDetailSummary({ shipment, products, productSKUs }) {
  const status = String(shipment?.status || '').toUpperCase()
  if (hasFinalShipmentWeight(status)) {
    const finalWeight = String(shipment?.total_net_weight_g ?? '').trim()
    if (!finalWeight) {
      return (
        <Alert
          showIcon
          type="warning"
          message="最终总净重未记录"
          description="确认出货时单重信息不完整且未填实际总净重，因此未生成部分合计。"
        />
      )
    }
    return (
      <div className="erp-business-inline-note" role="note">
        <Text strong>最终总净重：{finalWeight} 克</Text>
        <Text type="secondary">确认出货时形成的整单净重</Text>
      </div>
    )
  }
  if (status === ShipmentStatus.DRAFT) {
    const preview = resolveShipmentWeightPreview({
      items: shipment?.items || [],
      products,
      productSKUs,
    })
    if (preview.complete) {
      return (
        <div className="erp-business-inline-note" role="note">
          <Text strong>预计总净重：{preview.totalNetWeightG} 克</Text>
          <Text type="secondary">草稿预估值，确认出货后形成最终结果</Text>
        </div>
      )
    }
    return (
      <div className="erp-business-inline-note" role="note">
        <Text strong>
          {shipment?.total_net_weight_g
            ? `实际总净重：${shipmentWeightText(shipment.total_net_weight_g)}`
            : '预计总净重：待补齐'}
        </Text>
        <Text type="secondary">当前仍是草稿</Text>
      </div>
    )
  }
  return (
    <div className="erp-business-inline-note" role="note">
      <Text strong>
        出货记录总净重：{shipmentWeightText(shipment?.total_net_weight_g)}
      </Text>
    </div>
  )
}

function ShipmentItemFormFields(props) {
  const { field } = props
  const fieldPath = (name) =>
    field ? ['items', field.name, name] : name
  const sourcePath = fieldPath('sales_order_item_id')
  const productPath = fieldPath('product_id')
  const skuPath = fieldPath('product_sku_id')
  const warehousePath = fieldPath('warehouse_id')
  const unitPath = fieldPath('unit_id')

  return (
    <Form.Item noStyle dependencies={[sourcePath, productPath, skuPath, warehousePath, unitPath, 'sales_order_id']}>
      {({ getFieldValue }) => (
        <ShipmentItemFormContent
          {...props}
          sourceItemID={getFieldValue(sourcePath)}
          productID={getFieldValue(productPath)}
          productSkuID={getFieldValue(skuPath)}
          warehouseID={getFieldValue(warehousePath)}
          unitID={getFieldValue(unitPath)}
          salesOrderID={getFieldValue('sales_order_id')}
        />
      )}
    </Form.Item>
  )
}

function ShipmentLotSelect({ stockContext, canViewInventory, inventoryLotOptions, onBlur, ...fieldProps }) {
  const { productID, productSkuID, warehouseID, unitID, salesOrderID, sourceItemID } = stockContext
  const beginRequest = useLatestRequestCoordinator()
  const scope = [productID, productSkuID, warehouseID, unitID, salesOrderID, sourceItemID].join(':')
  const [result, setResult] = useState(null)
  const [openScope, setOpenScope] = useState(null)
  const [searchValue, setSearchValue] = useState('')
  const current = result?.scope === scope ? result : null
  const canLoad = canViewInventory && Boolean(productID && warehouseID && unitID)
  const wantsOpen = canLoad && openScope === scope
  const pending = wantsOpen && current?.loading
  const close = useCallback(() => {
    setOpenScope(null)
    setSearchValue('')
  }, [])

  useEffect(close, [close, scope, canLoad])

  const loadLots = useCallback(async () => {
    const request = beginRequest('shipment-lots')
    setResult({ scope, loading: true, options: [] })
    const params = {
      subject_type: 'PRODUCT',
      subject_id: productID,
      ...(productSkuID ? { product_sku_id: productSkuID } : {}),
      warehouse_id: warehouseID,
    }
    const requestOptions = { signal: request.signal }
    try {
      const [{ inventory_balances: balances }, { inventory_lots: lots }] = await Promise.all([
        listAllInventoryBalances(params, requestOptions),
        listAllInventoryLots({ ...params, status: InventoryLotStatus.ACTIVE }, requestOptions),
      ])
      const hasReservedStock = balances.some((balance) => {
        const reserved = numeric20Scale6Units(balance.active_reserved_quantity)
        return Number(balance.unit_id) === Number(unitID) && reserved && reserved !== '0'
      })
      const reservations = salesOrderID && sourceItemID && hasReservedStock
        ? (await listAllStockReservations({
          status: StockReservationStatus.ACTIVE,
          source_id: salesOrderID,
          warehouse_id: warehouseID,
          product_id: productID,
        }, requestOptions)).stock_reservations
        : []
      const options = filterShipmentInventoryLotOptions(
        uniqueReferenceOptions(lots, inventoryLotOption),
        balances,
        { productID, productSkuID, warehouseID, unitID, salesOrderID, sourceItemID, reservations }
      )
      if (request.isCurrent()) setResult({ scope, options })
    } catch {
      if (request.isCurrent()) setResult({ scope, failed: true, options: [] })
    } finally {
      request.finish()
    }
  }, [beginRequest, productID, productSkuID, salesOrderID, scope, sourceItemID, unitID, warehouseID])

  const options = current?.options || []
  const existing = inventoryLotOptions.find((option) => Number(option.value) === Number(fieldProps.value))
  const displayOptions = existing && !options.some(({ value }) => value === existing.value)
    ? [...options, { ...existing, label: current && !current.loading && !current.failed ? `${existing.label} · 暂不可发` : existing.label, disabled: true }]
    : options
  return (
    <Select
      {...fieldProps}
      allowClear
      presentation="reference"
      disabled={!canLoad}
      open={wantsOpen && Boolean(current) && !pending}
      loading={pending}
      aria-busy={Boolean(pending)}
      optionFilterProp="label"
      options={displayOptions}
      placeholder={!canViewInventory ? '无库存查看权限' : !productID ? '先选产品' : !warehouseID ? '先选成品仓' : !unitID ? '先选单位' : '选择批次'}
      notFoundContent={current?.failed ? '库存暂未读到，重新打开再试' : options.length ? undefined : '该仓库没有可出货的批次'}
      onOpenChange={(open) => {
        if (!open) close()
        else if (canLoad && !wantsOpen) {
          // The loading indicator stays on the trigger until the menu can open at its final size.
          setOpenScope(scope)
          loadLots()
        }
      }}
      onBlur={(event) => {
        if (pending) close()
        onBlur?.(event)
      }}
      onInputKeyDown={(event) => {
        if (pending && event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
      searchValue={searchValue}
      onSearch={setSearchValue}
      showSearch
    />
  )
}

function ShipmentItemFormContent({
  index,
  rowRef,
  actions,
  field,
  form,
  canViewInventory,
  inventoryLotOptions = [],
  products = [],
  productOptions = [],
  productSKUs = [],
  productSKUOptions = [],
  salesOrderItems = [],
  salesOrderItemOptions = [],
  sourceItemID,
  productID,
  productSkuID,
  warehouseID,
  unitID,
  salesOrderID,
  sourceSelectionDisabled = false,
  unitOptions = [],
  warehouseOptions = [],
}) {
  const namePrefix = field ? field.name : undefined
  const fieldName = (key) => (field ? [namePrefix, key] : key)
  const itemPath = field ? ['items', namePrefix] : []
  const sourceLocked = Number(sourceItemID || 0) > 0
  const filteredProductSKUOptions = filterShipmentProductSKUOptions(
    productSKUOptions,
    productSKUs,
    productID
  )
  const finishedWarehouseOptions = warehouseOptions.filter(({ type }) => type === 'FINISHED_GOODS')
  const selectedWarehouse = warehouseOptions.find(({ value }) => Number(value) === Number(warehouseID))
  const warehouseMatches = selectedWarehouse?.type === 'FINISHED_GOODS'
  const editableWarehouseOptions = selectedWarehouse && !warehouseMatches
    ? [...finishedWarehouseOptions, { ...selectedWarehouse, disabled: true }]
    : finishedWarehouseOptions
  const applyItemPatch = (patch) => {
    if (!form || !field) return
    const current = form.getFieldValue(itemPath) || {}
    form.setFieldValue(itemPath, { ...current, ...patch })
  }
  const productField = (
    <Form.Item
      className="erp-business-action-form__field"
      label="产品"
      name={fieldName('product_id')}
      rules={[{ required: true, message: '请选择产品' }]}
    >
      <ProductFieldControl
        as={RemoteReferenceSelect}
        referenceType="products"
        thumbnail={productID ? <ProductThumbnail productId={productID} name={referenceLabel(productOptions, productID, '产品')} /> : null}
        allowClear
        disabled={sourceLocked}
        optionFilterProp="label"
        options={productOptions}
        listItemHeight={48}
        optionRender={renderProductOption}
        aria-label={`第 ${index + 1} 行产品`}
        placeholder="请选择产品"
        showSearch
        onChange={(nextID) =>
          applyItemPatch(buildShipmentProductChangePatch(nextID, products))
        }
      />
    </Form.Item>
  )
  return (
    <BusinessLineItemRow
      index={index}
      detailsLabel="来源、包装与备注"
      detailsLayout="adaptive"
      showDetailsHeading={false}
      rowRef={rowRef}
      actions={actions}
      cells={[
        productField,
        <Form.Item
          className="erp-business-action-form__field"
          label={PRODUCT_SKU_LABEL}
          name={fieldName('product_sku_id')}
        >
          <RemoteReferenceSelect
            referenceType="product_skus"
            params={{ product_id: productID }}
            allowClear
            disabled={sourceLocked || !Number(productID || 0)}
            optionFilterProp="label"
            options={filteredProductSKUOptions}
            placeholder={!Number(productID || 0) ? '请先选择产品' : sourceLocked ? '来源未指定规格' : '选择产品规格'}
            showSearch
            onChange={(nextID) =>
              applyItemPatch(buildShipmentSKUChangePatch(nextID, productSKUs))
            }
          />
        </Form.Item>,
        <Form.Item
          className="erp-business-action-form__field"
          label="仓库"
          name={fieldName('warehouse_id')}
          rules={[{ required: true, message: '请选择仓库' }]}
        >
          <Select
            allowClear
            aria-label={`第 ${index + 1} 行成品仓`}
            optionFilterProp="label"
            options={editableWarehouseOptions}
            placeholder="成品仓"
            onChange={(value) => applyItemPatch({ warehouse_id: value, lot_id: undefined })}
            showSearch
          />
        </Form.Item>,
        <Form.Item
          className="erp-business-action-form__field"
          label="批次"
          name={fieldName('lot_id')}
        >
          <ShipmentLotSelect
            aria-label={`第 ${index + 1} 行批次`}
            canViewInventory={canViewInventory}
            inventoryLotOptions={inventoryLotOptions}
            stockContext={{ productID, productSkuID, warehouseID: warehouseMatches ? warehouseID : undefined, unitID, salesOrderID, sourceItemID }}
          />
        </Form.Item>,
        <div className="erp-line-editor__quantity">
          <Form.Item
            className="erp-business-action-form__field"
            label="数量"
            name={fieldName('quantity')}
            dependencies={[[...itemPath, 'unit_id']]}
            rules={[
            unitQuantityRuleFromOptions(unitOptions, () =>
              form.getFieldValue([...itemPath, 'unit_id'])
            ),
            { required: true, message: '请填写数量' },
            {
              validator: async (_, value) => {
                if (value === undefined || value === null || value === '') {
                  return
                }
                if (!normalizeShipmentQuantity(value)) {
                  throw new Error('数量必须大于 0，且最多保留 6 位小数')
                }
              },
            },
          ]}
          >
            <Input allowClear autoComplete="off" placeholder="如 120.5" />
          </Form.Item>
          <Form.Item
            className="erp-business-action-form__field"
            label="单位"
            name={fieldName('unit_id')}
            rules={[{ required: true, message: '请选择单位' }]}
          >
            <Select
              allowClear
              disabled={sourceLocked}
              optionFilterProp="searchText"
              options={unitOptions}
              placeholder="单位"
              onChange={(value) => applyItemPatch({ unit_id: value, lot_id: undefined })}
              showSearch
            />
          </Form.Item>
        </div>
]}
    >
      <Form.Item
        className="erp-business-action-form__field erp-business-action-form__field--wide"
        label="销售订单行追溯"
        name={fieldName('sales_order_item_id')}
      >
        <Select
          allowClear
          disabled={sourceSelectionDisabled}
          optionFilterProp="label"
          options={salesOrderItemOptions}
          placeholder="请选择销售订单行"
          showSearch
          onChange={(nextID) =>
            applyItemPatch(
              buildShipmentSourceItemChangePatch(nextID, salesOrderItems)
            )
          }
        />
      </Form.Item>
      <Form.Item
        className="erp-business-action-form__field"
        label="箱号"
        name={fieldName('case_no')}
      >
        <Input allowClear autoComplete="off" maxLength={128} />
      </Form.Item>
      <Form.Item
        className="erp-business-action-form__field erp-business-action-form__field--wide"
        label="包装说明"
        name={fieldName('package_description')}
      >
        <BusinessTextArea minRows={1} allowClear autoComplete="off" maxLength={255} />
      </Form.Item>
      <Form.Item
        className="erp-business-action-form__field erp-line-item-field--note"
        label="备注"
        name={fieldName('note')}
      >
        <BusinessTextArea allowClear maxLength={BusinessTextPolicy.noteMaxCharacters} showCount />
      </Form.Item>
    </BusinessLineItemRow>
  )
}

function ShipmentEditableLines({
  fields, form, remove, registerLineItemRow, requestLineItemScroll, selectedSalesOrder, shipmentSourceRows, headerActions, ...options
}) {
  const productOptions = useMemo(
    () => new Map(options.productOptions.map((option) => [Number(option.value), option])),
    [options.productOptions]
  )
  const { canViewInventory, inventoryLotOptions, products, productSKUs, productSKUOptions, salesOrderItems, salesOrderItemOptions, unitOptions, warehouseOptions } = options
  return (
    <BusinessGroupedLineItems
      title="出货明细"
      description={(
        <>
          {selectedSalesOrder ? <ShipmentImportedLineCount shipmentSourceRows={shipmentSourceRows} /> : null}
          <span>确认出货时才会扣减相应库存。</span>
        </>
      )}
      headerActions={headerActions}
      fields={fields}
      form={form}
      tableProps={{ columns: SHIPMENT_ITEM_COLUMNS, label: '出货明细' }}
      getGroup={(item, field, index) => {
        const productID = Number(item.product_id) || undefined
        const product = productOptions.get(productID)
        const label = product?.identity?.name || products.find((entry) => Number(entry.id) === productID)?.name || (productID ? '产品已关联' : `待选择产品 · 第 ${index + 1} 条`)
        return { key: productID, label, title: <ProductIdentity productId={productID} name={label} code={product?.identity?.code} /> }
      }}
    >
      {(field, index) => (
        <ShipmentItemFormFields
          key="line"
          index={index}
          rowRef={(node) => registerLineItemRow(index, node)}
          actions={
            <BusinessLineItemActionButton
              action="remove"
              disabled={fields.length <= 1}
              onClick={() => { remove(field.name); requestLineItemScroll(Math.min(index, fields.length - 2), { focusField: false }) }}
            >
              移除明细
            </BusinessLineItemActionButton>
          }
          field={field}
          form={form}
          canViewInventory={canViewInventory}
          inventoryLotOptions={inventoryLotOptions}
          products={products}
          productOptions={options.productOptions}
          productSKUs={productSKUs}
          productSKUOptions={productSKUOptions}
          salesOrderItems={salesOrderItems}
          salesOrderItemOptions={salesOrderItemOptions}
          sourceSelectionDisabled={Boolean(selectedSalesOrder)}
          unitOptions={unitOptions}
          warehouseOptions={warehouseOptions}
        />
      )}
    </BusinessGroupedLineItems>
  )
}

function ShipmentItemsTable({
  inventoryLotOptions = [],
  items = [],
  productOptions = [],
  productSKUOptions = [],
  salesOrderItemOptions = [],
  status = '',
  unitOptions = [],
  warehouseOptions = [],
}) {
  return (
    <Table
      rowKey="id"
      size="small"
      dataSource={items}
      pagination={false}
      locale={{ emptyText: <Empty description="暂无出货明细" /> }}
      scroll={{ x: hasFinalShipmentWeight(status) ? 1770 : 1450 }}
      columns={[
        {
          title: '销售订单行',
          dataIndex: 'sales_order_item_id',
          width: 160,
          render: (value) =>
            referenceLabel(salesOrderItemOptions, value, '销售订单行'),
        },
        {
          align: 'left',
          title: '产品',
          dataIndex: 'product_id',
          width: 280,
          className: 'erp-product-identity-cell',
          render: (value) => (
            <ProductIdentity
              productId={value}
              name={referenceLabel(productOptions, value, '产品')}
            />
          ),
        },
        {
          title: PRODUCT_SKU_LABEL,
          dataIndex: 'product_sku_id',
          width: 130,
          render: (value) => referenceLabel(productSKUOptions, value, '产品规格'),
        },
        {
          align: 'left',
          title: '仓库与批次',
          key: 'warehouseLot',
          width: 210,
          render: (_, record) => (
            <BusinessCellStack
              primary={referenceLabel(warehouseOptions, record.warehouse_id, '仓库', { emptyText: '' })}
              secondary={record.lot_id ? (
                <BusinessCopyField label="批次号" value={inventoryLotOptions.find((option) => option.value === Number(record.lot_id))?.identity?.name}>
                  {referenceLabel(inventoryLotOptions, record.lot_id, '批次', { emptyText: '' })}
                </BusinessCopyField>
              ) : ''}
            />
          ),
        },
        { align: 'right', title: '数量', dataIndex: 'quantity', width: 120 },
        { align: 'center', title: '单位', dataIndex: 'unit_id', width: 80, render: (value) => referenceLabel(unitOptions, value, '单位') },
        {
          align: 'left',
          title: '包装说明',
          dataIndex: 'package_description',
          width: 180,
          render: (value) => value || '-',
        },
        {
          align: 'center',
          title: '箱号',
          dataIndex: 'case_no',
          width: 130,
          render: (value) => value || '-',
        },
        ...(hasFinalShipmentWeight(status)
          ? [
              {
                align: 'right',
                title: '确认出货单重（克）',
                dataIndex: 'unit_net_weight_g_snapshot',
                width: 180,
                render: (value) => {
                  const weight = String(value ?? '').trim()
                  if (!weight) return '-'
                  return `${weight} 克`
                },
              },
              {
                align: 'right',
                title: '行净重（克）',
                width: 140,
                render: (_, record) => {
                  const lineWeight = calculateShipmentLineNetWeightG(
                    record.quantity,
                    record.unit_net_weight_g_snapshot
                  )
                  return lineWeight ? `${lineWeight} 克` : '-'
                },
              },
            ]
          : []),
        { align: 'left', title: '备注', dataIndex: 'note' },
      ]}
    />
  )
}

export default function ShipmentEditor({
  canCreate = false,
  canUpdate = false,
  canImportSalesOrderSource = false,
  canViewInventory = false,
  customerOptions = [],
  form,
  importSalesOrderToShipment,
  sourceImportUndoState = '',
  onUndoSourceImport,
  inventoryLotOptions = [],
  isCreateModal = false,
  isEditModal = false,
  isViewModal = false,
  modalSelectedShipment,
  onCancel,
  onOk,
  taskFocused = false,
  onSubmitApproval = null,
  onOpenSalesOrderImport,
  products = [],
  productOptions = [],
  productSKUs = [],
  productSKUOptions = [],
  salesOrderImportColumns = [],
  salesOrderImportOpen = false,
  salesOrderItems = [],
  salesOrderItemOptions = [],
  salesOrderOptions = [],
  salesOrderSources = [],
  salesOrderSourceTotal = 0,
  salesOrderSourceCurrent = 1,
  salesOrderSourceEmptyDescription = '暂无可导入销售订单行',
  salesOrderSourceLoadError,
  salesOrderSourceImportDisabled = false,
  onSalesOrderSourcePageChange,
  onSalesOrderSourceReload,
  onSalesOrderSourceSearchChange,
  onSalesOrderSourceSelectAll,
  salesOrderSourceFilters = {},
  salesOrderSourceOrderOptions = [],
  salesOrderSourceCustomerOptions = [],
  onSalesOrderSourceFiltersChange,
  salesOrderSourcePageSize = 20,
  saving = false,
  selectedSalesOrder,
  setSalesOrderImportOpen,
  shipmentAttachmentRef,
  shipmentSourceRows = [],
  sourceLoading = false,
  unitOptions = [],
  warehouseOptions = [],
}) {
  const { registerLineItemRow, requestLineItemScroll } =
    useLineItemAppendScroll(undefined, { initialFocusSelector: '.erp-product-field-control input' })
  const appendShipmentItem = (add, index) => {
    add(createBlankShipmentItem())
    requestLineItemScroll(index)
  }
  const isWritableModal = isCreateModal || isEditModal
  const canSave = isCreateModal ? canCreate : isEditModal ? canUpdate : false
  const boundSalesOrderID = Form.useWatch('sales_order_id', { form, preserve: true })
  const sourceImportButtonRef = useRef(null)
  const baselineKey = `${modalSelectedShipment?.id || ''}:${modalSelectedShipment?.version || ''}`

  return (
    <BusinessFormPage
      form={form}
      baselineKey={baselineKey}
      readOnly={isViewModal}
      title={
        taskFocused ? '核对本次出货' : isCreateModal
          ? '新建出货单'
          : isEditModal
            ? '编辑出货草稿'
            : '查看出货明细'
      }
      open={Boolean(isWritableModal || isViewModal)}
      headerActions={isViewModal && <DocumentStatusHistoryButton type="shipment" id={modalSelectedShipment?.id} number={modalSelectedShipment?.shipment_no} />}
      onCancel={onCancel}
      onOk={isWritableModal ? onSubmitApproval || onOk : undefined}
      okText={onSubmitApproval ? '保存并提交审批' : taskFocused ? '保存草稿' : '保存'}
      showCancel={!taskFocused}
      secondaryAction={onSubmitApproval ? <Button disabled={saving || !canSave} onClick={onOk}>保存草稿</Button> : null}
      confirmLoading={saving}
      okButtonProps={{ disabled: !canSave, hidden: isViewModal }}
    >
      {isViewModal && modalSelectedShipment ? (
        <BusinessFormSection title="财务审批">
          <Space wrap>
            <BusinessStatusTag color={shipmentApprovalState(modalSelectedShipment).color}>
              {shipmentApprovalState(modalSelectedShipment).label}
            </BusinessStatusTag>
            {modalSelectedShipment.finance_release_note ? (
              <span>{modalSelectedShipment.finance_release_note}</span>
            ) : null}
          </Space>
        </BusinessFormSection>
      ) : null}
      <BusinessForm layout="vertical" form={form} className="erp-business-action-form">
        <ShipmentFormFields
          form={form}
          products={products}
          productSKUs={productSKUs}
          customerOptions={customerOptions}
          disabled={!isWritableModal}
          requireIdempotencyKey={isCreateModal}
          copyShipmentNo={isViewModal ? modalSelectedShipment?.shipment_no : ''}
          salesOrderOptions={salesOrderOptions}
          sourceCurrency={
            selectedSalesOrder?.currency ||
            modalSelectedShipment?.items?.find(
              (item) => item?.currency_snapshot
            )?.currency_snapshot
          }
          sourceSelectionOnly={isWritableModal}
          sourceLocked={Boolean(selectedSalesOrder)}
          storedFreightCurrency={modalSelectedShipment?.freight_currency}
          attachmentPanel={
            <BusinessAttachmentPanel
              compact
              ref={shipmentAttachmentRef}
              ownerType="shipment"
              ownerId={modalSelectedShipment?.id}
              title="出货附件"
              description="上传装箱照片、物流单、签收回单、交付或出口凭证；上传附件后仍需单独确认出货。"
              canUpload={isWritableModal && canSave}
              canWithdraw={isWritableModal && canSave}
              variant="inline"
            />
          }
          itemsSection={
            <BusinessFormSection
              title="出货明细"
              showHeading={false}
              layout="content"
            >
              {isViewModal && modalSelectedShipment ? (
                <section className="erp-sales-order-lines-form erp-shipment-modal-items">
                  <BusinessLineItemsHeader title="出货明细">
                    <Tag>{modalSelectedShipment.items?.length || 0} 行</Tag>
                  </BusinessLineItemsHeader>
                  <ShipmentWeightDetailSummary
                    shipment={modalSelectedShipment}
                    products={products}
                    productSKUs={productSKUs}
                  />
                  <ShipmentItemsTable
                    inventoryLotOptions={inventoryLotOptions}
                    items={modalSelectedShipment.items || []}
                    productOptions={productOptions}
                    productSKUOptions={productSKUOptions}
                    salesOrderItemOptions={salesOrderItemOptions}
                    status={modalSelectedShipment.status}
                    unitOptions={unitOptions}
                    warehouseOptions={warehouseOptions}
                  />
                </section>
              ) : null}
              {isWritableModal ? (
                <ShipmentWeightEditor
                  baselineKey={baselineKey}
                  form={form}
                  products={products}
                  productSKUs={productSKUs}
                  unitOptions={unitOptions}
                >
                  <Form.List name="items">
                    {(fields, { add, remove }) => (
                      <section className="erp-sales-order-lines-form erp-shipment-modal-items">
                        {canImportSalesOrderSource && <SourceImportPickerModal
                          open={salesOrderImportOpen}
                          title={<BusinessHelpLabel label="从销售订单导入出货明细" description="产品、产品规格（SKU）、单位和订单行沿用销售订单。" />}
                          description="请选择同一张销售订单的明细，导入后回到编辑页核对仓库和批次。"
                          rows={salesOrderSources}
                          columns={salesOrderImportColumns}
                          multiple
                          loading={sourceLoading}
                          importDisabled={salesOrderSourceImportDisabled}
                          importDisabledReason="销售订单加载失败，请重新加载"
                          serverPagination
                          total={salesOrderSourceTotal}
                          current={salesOrderSourceCurrent}
                          pageSize={salesOrderSourcePageSize}
                          onPageChange={onSalesOrderSourcePageChange}
                          onReload={onSalesOrderSourceReload}
                          onSearchChange={onSalesOrderSourceSearchChange}
                          onSelectAllFiltered={onSalesOrderSourceSelectAll}
                          getSelectionGroup={(item) => item.sales_order_id}
                          selectionGroup={selectedSalesOrder?.id || salesOrderSourceFilters.salesOrderID}
                          selectAllDisabledReason={salesOrderSourceFilters.selectable === false ? '先返回可导入明细，再全选' : undefined}
                          filterResetKey={JSON.stringify([selectedSalesOrder?.id, salesOrderSourceFilters, canImportSalesOrderSource])}
                          hasActiveFilters={Boolean(salesOrderSourceFilters.customerID || salesOrderSourceFilters.salesOrderID || salesOrderSourceFilters.selectable === false)}
                          onClearFilters={() => onSalesOrderSourceFiltersChange?.({ selectable: true }, { keyword: '' })}
                          renderFilters={({ selectedRows, confirmSelectionReset }) => {
                              const changeSource = (next) => {
                                const apply = () => onSalesOrderSourceFiltersChange?.(next)
                                const selected = selectedRows[0]
                                if (selected && ((next.customerID && next.customerID !== selected.customer_id) ||
                                  (next.salesOrderID && next.salesOrderID !== selected.sales_order_id))) confirmSelectionReset(apply)
                                else apply()
                              }
                              return [
                                <Select
                                  key="customer"
                                  aria-label="导入来源客户"
                                  placeholder="按客户筛选"
                                  allowClear
                                  showSearch
                                  optionFilterProp="label"
                                  disabled={Boolean(selectedSalesOrder)}
                                  options={selectedSalesOrder ? customerOptions : salesOrderSourceCustomerOptions}
                                  value={selectedSalesOrder?.customer_id || salesOrderSourceFilters.customerID}
                                  onChange={(customerID) => changeSource({ ...salesOrderSourceFilters, customerID, salesOrderID: undefined })}
                                />,
                                <Select
                                  key="order"
                                  aria-label="导入来源销售订单"
                                  placeholder="按销售订单筛选"
                                  allowClear
                                  showSearch
                                  optionFilterProp="label"
                                  disabled={Boolean(selectedSalesOrder)}
                                  options={selectedSalesOrder ? salesOrderOptions : salesOrderSourceOrderOptions}
                                  value={selectedSalesOrder?.id || salesOrderSourceFilters.salesOrderID}
                                  onChange={(salesOrderID) => changeSource({ ...salesOrderSourceFilters, salesOrderID })}
                                />,
                                <Button
                                  key="eligibility"
                                  type="link"
                                  onClick={() => onSalesOrderSourceFiltersChange?.({ ...salesOrderSourceFilters, selectable: salesOrderSourceFilters.selectable === false })}
                                >
                                  {salesOrderSourceFilters.selectable === false ? '返回可导入明细' : '查看不可导入原因'}
                                </Button>,
                              ]
                            }}
                          getSelectedLabel={(item) =>
                              `${item.order_no} · 第 ${item?.line_no || '-'} 行 · ${item.product_name_snapshot || item.product_name || '产品'}`
                            }
                          getRowDisabledReason={(item) => item.disabledReason}
                          isRowDisabled={(item) => Boolean(item.disabledReason)}
                          searchPlaceholder="搜索订单"
                          searchMaxLength={128}
                          searchHint="可搜索：销售订单号、客户订单号、客户、产品"
                          emptyDescription={salesOrderSourceEmptyDescription}
                          filteredEmptyDescription={salesOrderSourceFilters.selectable === false ? '当前范围没有不可导入明细' : '没有符合条件的可导入明细'}
                          loadError={salesOrderSourceLoadError}
                          onCancel={() => setSalesOrderImportOpen(false)}
                          onImport={importSalesOrderToShipment}
                        />}
                        <ShipmentEditableLines
                          headerActions={!taskFocused ? (
                            <>
                              {!canImportSalesOrderSource ? (
                                <Text type="secondary" role="status">当前账号无权导入销售订单</Text>
                                ) : null}
                              <BusinessImportActions
                                undoState={sourceImportUndoState}
                                disabled={saving || sourceLoading || !canSave}
                                onUndo={() => {
                                    if (onUndoSourceImport?.()) sourceImportButtonRef.current?.focus()
                                  }}
                              >
                                {canImportSalesOrderSource && (
                                  <Button
                                    ref={sourceImportButtonRef}
                                    icon={<FolderOpenOutlined aria-hidden="true" />}
                                    className="erp-line-items-form__import-button erp-action-button"
                                    disabled={saving || sourceLoading || !canSave}
                                    onClick={onOpenSalesOrderImport}
                                  >
                                    从销售订单导入
                                  </Button>
                                )}
                              </BusinessImportActions>
                              <BusinessLineItemsAddButton addDisabled={Boolean(boundSalesOrderID || selectedSalesOrder)} disabledReason="已绑定销售订单，请通过销售订单导入补充明细" addLabel="添加出货明细" onAdd={() => appendShipmentItem(add, fields.length)} />
                            </>
                            ) : null}
                          fields={fields}
                          form={form}
                          remove={remove}
                          registerLineItemRow={registerLineItemRow}
                          requestLineItemScroll={requestLineItemScroll}
                          selectedSalesOrder={selectedSalesOrder}
                          shipmentSourceRows={shipmentSourceRows}
                          canViewInventory={canViewInventory}
                          inventoryLotOptions={inventoryLotOptions}
                          products={products}
                          productOptions={productOptions}
                          productSKUs={productSKUs}
                          productSKUOptions={productSKUOptions}
                          salesOrderItems={salesOrderItems}
                          salesOrderItemOptions={salesOrderItemOptions}
                          unitOptions={unitOptions}
                          warehouseOptions={warehouseOptions}
                        />
                        <BusinessLineItemsFooter
                          summary={<ShipmentEstimate />}
                          stats={[
                              {
                                key: 'count',
                                label: '已录入',
                                value: fields.length,
                                suffix: '条',
                              },
                            ]}
                        />
                      </section>
                      )}
                  </Form.List>
                </ShipmentWeightEditor>
              ) : null}
            </BusinessFormSection>
          }
        />
      </BusinessForm>
    </BusinessFormPage>
  )
}

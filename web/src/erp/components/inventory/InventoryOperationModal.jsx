import React, { useEffect, useMemo } from 'react'
import { Form, Input } from 'antd'
import TemplateDraftImport from '../business-list/TemplateDraftImport.jsx'
import { countDraft, countHeaders, countTemplate } from '../../utils/draftWorkbooks.mjs'
import BusinessGroupedLineItems from '../business-list/BusinessGroupedLineItems.jsx'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import { inventoryOperationRequiresApproval } from '../../utils/inventoryOperationTransition.mjs'
import Select from '@/common/components/select/AppSelect'
import ProcessSubmissionRoute from '../workflow/ProcessSubmissionRoute.jsx'
import useQuantityUnits from '../../hooks/useQuantityUnits.mjs'
import { unitQuantityRuleFromOptions } from '../../utils/unitQuantity.mjs'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import BusinessCompactFieldTable, {
  BusinessCompactFieldRow,
} from '../business-list/BusinessCompactFieldTable.jsx'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import { warehouseAcceptsSubject } from '../../utils/warehouseClassification.mjs'

import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import {
  isPositiveNumeric20Scale6Units,
  numeric20Scale6Units,
} from '../../utils/numeric20Scale6.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'

const TYPE_META = Object.freeze({
  CYCLE_COUNT: {
    createTitle: '登记库存盘点',
    editTitle: '编辑盘点草稿',
    createSubmit: '提交盘点复核',
    notice:
      '范围为本次选中的库存行。盘点须由另一人复核后确认盘点并更新库存；零差异也留存记录。库存变化会阻止确认，须重新盘点。',
  },
  TRANSFER: {
    createTitle: '登记库存调拨',
    editTitle: '编辑调拨草稿',
    createSubmit: '生成调拨作业',
    notice: '确认调拨后系统会同时记录调出和调入，不会改写原库存记录。',
  },
  MANUAL_ADJUSTMENT: {
    createTitle: '登记人工库存调整',
    editTitle: '编辑人工调整草稿',
    createSubmit: '提交调整审批',
    notice:
      '人工调整启动审批后内容即冻结；审批不会改变库存，确认库存调整后才形成库存变动。',
  },
})

function isSignedNumeric20Scale6(value) {
  const text = String(value ?? '').trim()
  return /^-?(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/u.test(text)
}

function selectedInventoryText(record, labels = {}) {
  const quantity = record?.quantity ?? record?.expected_quantity ?? '-'
  return [
    labels.subject || '存货已关联',
    ...(record?.subject_type === 'PRODUCT' ? [labels.sku || (record.product_sku_id ? '规格已关联' : '未分规格')] : []),
    labels.warehouse || '仓库已关联',
    labels.lot || '未分批次',
    labels.unit || '单位已关联',
    `账面数量 ${String(quantity)}`,
  ].join(' ')
}

function draftItemValues(item = {}, operationType = '') {
  return {
    id: item.id || undefined,
    counted_quantity:
      operationType === 'CYCLE_COUNT'
        ? String(item.counted_quantity ?? '')
        : undefined,
    adjustment_quantity:
      operationType === 'CYCLE_COUNT'
        ? undefined
        : String(item.adjustment_quantity ?? ''),
    to_warehouse_id: item.to_warehouse_id || undefined,
    note: item.note || '',
  }
}

export default function InventoryOperationModal({
  open,
  customerKey,
  mode = 'create',
  operation,
  operationType,
  sourceRecords,
  sourceRecord,
  sourceLabels,
  resolveSourceLabels,
  warehouseOptions = [],
  loading = false,
  onCancel,
  onSubmit,
}) {
  const [form] = Form.useForm()
  const quantityUnitOptions = useQuantityUnits(open)
  const isEdit = mode === 'edit'
  const effectiveType = operation?.operation_type || operationType
  const meta = TYPE_META[effectiveType] || TYPE_META.CYCLE_COUNT
  const sourceRows = useMemo(() => {
    if (isEdit) {
      return Array.isArray(operation?.items) ? operation.items : []
    }
    return sourceRecords || (sourceRecord ? [sourceRecord] : [])
  }, [isEdit, operation?.items, sourceRecord, sourceRecords])
  const sourceContextKey = `${effectiveType}:${operation?.id || sourceRows.map((row) =>
    row.id || [row.subject_type, row.subject_id, row.warehouse_id, row.lot_id, row.product_sku_id, row.unit_id].join(':')
  ).join('|')}`

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue({
      operation_no: isEdit ? operation?.operation_no || '' : '',
      reason: isEdit ? operation?.reason || '' : '',
      items: sourceRows.map((item) => draftItemValues(item, effectiveType)),
    })
  }, [effectiveType, form, isEdit, open, operation, sourceRows])

  const countRows = open && !isEdit && effectiveType === 'CYCLE_COUNT'
    ? countTemplate(sourceRows, (row, i) => selectedInventoryText(row, resolveSourceLabels?.(row, i) || sourceLabels || {}))
    : []
  const submit = async () => {
    try {
      await onSubmit?.(await form.validateFields())
    } catch (error) {
      if (!error?.errorFields) throw error
    }
  }

  return (
    <BusinessFormPage
      form={form}
      className="erp-inventory-operation-modal"
      baselineKey={sourceContextKey}
      title={isEdit ? meta.editTitle : meta.createTitle}
      open={open}
      okText={isEdit ? '保存草稿' : meta.createSubmit}
      confirmLoading={loading}
      onCancel={() => !loading && onCancel?.()}
      onOk={submit}
    >
      <div className="erp-business-inline-note" role="note">{isEdit ? '来源存货、仓库、批次和单位保持不变。' : ''}{meta.notice}</div>
      {inventoryOperationRequiresApproval(effectiveType) && !isEdit ? (
        <ProcessSubmissionRoute processKey="inventory_adjustment_approval" customerKey={customerKey} open={open} />
      ) : null}
      {countRows.length > 0 && (
        <TemplateDraftImport
          key={countRows.map(([key]) => key).join('|')}
          title="库存盘点"
          label="导入实盘数"
          action="填入实盘数量"
          headers={countHeaders}
          templateRows={countRows}
          disabled={loading || !quantityUnitOptions.length}
          guide="先下载本次选定库存，仅填写实盘数量。导入会替换本次表单的实盘数，仍须提交他人复核。"
          prepare={(rows) => countDraft(rows, sourceRows, countRows, quantityUnitOptions)}
          apply={({ values }) => form.setFields(values.map((value, i) => ({ name: ['items', i, 'counted_quantity'], value })))}
        />
      )}
      <BusinessForm
        name="inventory-operation"
        form={form}
        className="erp-business-action-form"
        layout="vertical"
        disabled={loading}
        style={{ marginTop: 16 }}
      >
        <div className="erp-inventory-operation-fields">
          <Form.Item
            name="operation_no"
            label="作业单号"
            rules={[
              { required: true, whitespace: true, message: '请填写作业单号' },
            ]}
          >
            <Input maxLength={64} autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="reason"
            label="业务原因"
            rules={[
              { required: true, whitespace: true, message: '请填写业务原因' },
            ]}
          >
            <BusinessTextArea minRows={1} maxLength={255} />
          </Form.Item>
        </div>
        <Form.List name="items">
          {(fields) => (
            <BusinessGroupedLineItems
              fields={fields}
              form={form}
              table={BusinessCompactFieldTable}
              getGroup={(item, field) => {
                const source = sourceRows[field.name] || {}
                const labels = resolveSourceLabels?.(source, field.name) || sourceLabels || {}
                return {
                  key: source.subject_id && source.unit_id ? `${source.subject_type}:${source.subject_id}:${source.unit_id}` : undefined,
                  label: labels.subject || '存货已关联',
                  title: [labels.subject || '存货已关联', labels.unit].filter(Boolean).join(' · '),
                }
              }}
              tableProps={{
                    label: '库存作业明细',
                    showSequence: true,
                    columns: [
                {
                  label: '来源库存',
                },
                {
                  label:
                    effectiveType === 'CYCLE_COUNT'
                      ? '实盘数量'
                      : effectiveType === 'TRANSFER'
                        ? '调拨数量'
                        : '调整数量（增加填正数，扣减填负数）',
                  required: true,
                  width: 180,
                },
                ...(effectiveType === 'TRANSFER'
                  ? [{ label: '目标仓库', width: '25%', required: true }]
                  : []),
              ] }}
            >
              {(field, index) => {
                const { key, name } = field
                const source = sourceRows[index] || {}
                const labels = resolveSourceLabels?.(source, index) || sourceLabels || {}
                const fromWarehouseID =
                  source.from_warehouse_id || source.warehouse_id
                const targetWarehouseOptions = warehouseOptions.filter(
                  (option) =>
                    Number(option?.value || 0) !==
                      Number(fromWarehouseID || 0) &&
                    warehouseAcceptsSubject(
                      option,
                      source.subject_type,
                      source.stock_category
                    )
                )

                return (
                  <BusinessCompactFieldRow
                    key={key}
                    label={`作业明细 ${index + 1}`}
                    sequence={index + 1}
                    cells={[
                      <div>
                        <Form.Item name={[name, 'id']} hidden>
                          <Input />
                        </Form.Item>
                        <span className="erp-inventory-operation-source-label">
                          来源库存
                        </span>
                        {source.subject_type === 'PRODUCT' ? (
                          <ProductIdentity
                            productId={source.subject_id}
                            name={labels.subject}
                            compact
                          >
                            {selectedInventoryText(source, labels)}
                          </ProductIdentity>
                        ) : (
                          selectedInventoryText(source, labels)
                        )}
                      </div>,

                      effectiveType === 'CYCLE_COUNT' ? (
                        <Form.Item
                          name={[name, 'counted_quantity']}
                          label="实盘数量"
                          rules={[
                            unitQuantityRuleFromOptions(
                              quantityUnitOptions,
                              source.unit_id
                            ),
                            { required: true, message: '请填写实盘数量' },
                            {
                              validator: (_, value) =>
                                numeric20Scale6Units(value) !== null
                                  ? Promise.resolve()
                                  : Promise.reject(
                                      new Error('实盘数量必须是非负数')
                                    ),
                            },
                          ]}
                        >
                          <Input inputMode="decimal" autoComplete="off" />
                        </Form.Item>
                      ) : null,
                      effectiveType === 'TRANSFER' ? (
                        <Form.Item
                          name={[name, 'adjustment_quantity']}
                          label="调拨数量"
                          rules={[
                            unitQuantityRuleFromOptions(
                              quantityUnitOptions,
                              source.unit_id
                            ),
                            { required: true, message: '请填写调拨数量' },
                            {
                              validator: (_, value) =>
                                isPositiveNumeric20Scale6Units(
                                  numeric20Scale6Units(value)
                                )
                                  ? Promise.resolve()
                                  : Promise.reject(
                                      new Error('调拨数量必须大于 0')
                                    ),
                            },
                          ]}
                        >
                          <Input inputMode="decimal" autoComplete="off" />
                        </Form.Item>
                      ) : null,
                      effectiveType === 'TRANSFER' ? (
                        <Form.Item
                          name={[name, 'to_warehouse_id']}
                          label="目标仓库"
                          rules={[
                            { required: true, message: '请选择目标仓库' },
                          ]}
                        >
                          <Select
                            placeholder="请选择目标仓库"
                            showSearch
                            optionFilterProp="label"
                            options={targetWarehouseOptions}
                          />
                        </Form.Item>
                      ) : null,
                      effectiveType === 'MANUAL_ADJUSTMENT' ? (
                        <Form.Item
                          name={[name, 'adjustment_quantity']}
                          label="调整数量（增加填正数，扣减填负数）"
                          rules={[
                            unitQuantityRuleFromOptions(
                              quantityUnitOptions,
                              source.unit_id
                            ),
                            { required: true, message: '请填写调整数量' },
                            {
                              validator: (_, value) =>
                                isSignedNumeric20Scale6(value) &&
                                Number(value) !== 0
                                  ? Promise.resolve()
                                  : Promise.reject(
                                      new Error('调整数量不能为 0')
                                    ),
                            },
                          ]}
                        >
                          <Input inputMode="decimal" autoComplete="off" />
                        </Form.Item>
                      ) : null,
                    ].filter(Boolean)}
                  >
                    <Form.Item name={[name, 'note']} label="明细备注">
                      <BusinessTextArea maxLength={BusinessTextPolicy.noteMaxCharacters} />
                    </Form.Item>
                  </BusinessCompactFieldRow>
                )
              }}
            </BusinessGroupedLineItems>
          )}
        </Form.List>
      </BusinessForm>
    </BusinessFormPage>
  )
}

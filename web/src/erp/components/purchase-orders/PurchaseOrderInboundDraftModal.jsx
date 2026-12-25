import React, { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Spin,
  Tag,
} from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import BusinessLineItemGroupControls from '../business-list/BusinessLineItemGroupControls.jsx'
import { BusinessLineItemGroupHeading } from '../business-list/BusinessLineItemsTable.jsx'
import useBusinessLineItemGroups from '../business-list/useBusinessLineItemGroups.js'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import Select from '@/common/components/select/AppSelect'
import { unitQuantityRuleFromOptions } from '../../utils/unitQuantity.mjs'
import useQuantityUnits from '../../hooks/useQuantityUnits.mjs'
import { useModal } from '@/common/utils/antdApp'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import { BusinessLineItemsHeader } from '../business-list/BusinessLineItemsFooter.jsx'
import BusinessCompactFieldTable, {
  BusinessCompactFieldRow,
} from '../business-list/BusinessCompactFieldTable.jsx'
import { DateInput } from '../business-list/BusinessDateInputs.jsx'
import { formatQuantity } from '../../utils/businessLineItems.mjs'
import {
  arrivalDifference,
  arrivalItemErrors,
  arrivalItemHasInput,
} from '../../utils/incomingAcceptance.mjs'
import {
  normalizePositiveNumeric20Scale6,
  formatNumeric20Scale6Summary,
  sumNumeric20Scale6Values,
} from '../../utils/numeric20Scale6.mjs'
import './purchaseOrderArrival.css'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessLineFields from '../business-list/BusinessLineFields.jsx'
import BusinessLineEditor from '../business-list/BusinessLineEditor.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import { focusBusinessFormField } from '../../utils/businessFormSections.mjs'

function ArrivalCount({ form }) {
  const count = Form.useWatch((draft) => draft.arrival_items?.filter(arrivalItemHasInput).length, form)
  return count ? `本次填写 ${count} 条到货记录` : '请填写本次实际收到的数量'
}

function ArrivalTotal({ row, fields }) {
  return (
    <Form.Item
      noStyle
      shouldUpdate={(before, after) => fields.some(({ name }) =>
      before.arrival_items?.[name]?.quantity !== after.arrival_items?.[name]?.quantity
    )}
    >
      {({ getFieldValue }) => {
        const quantities = fields.map(({ name }) => getFieldValue(['arrival_items', name, 'quantity']))
        return quantities.some((value) => normalizePositiveNumeric20Scale6(value))
          ? `${formatNumeric20Scale6Summary(sumNumeric20Scale6Values(quantities))} ${row.unit}`
          : '待填写'
      }}
    </Form.Item>
  )
}

function ArrivalRecord({
  field,
  item,
  row,
  form,
  disabled,
  onRemove,
  quantityUnitOptions,
}) {
  const number = field.name + 1
  const dependencies = [
    'quantity',
    'declared_quantity',
    'warehouse_id',
    'lot_no',
    'note',
  ].map((key) => ['arrival_items', field.name, key])
  const rules = (key) => [
    ...(['quantity', 'declared_quantity'].includes(key)
      ? [unitQuantityRuleFromOptions(quantityUnitOptions, row.unitID)]
      : []),
    {
      validator: async () => {
        const error = arrivalItemErrors(
          form.getFieldValue(['arrival_items', field.name])
        )[key]
        if (error) throw new Error(error)
      },
    },
  ]
  const counted = normalizePositiveNumeric20Scale6(item.quantity)
  const difference = counted
    ? arrivalDifference(item.quantity, item.declared_quantity)
    : ''
  const discrepant = difference.startsWith('少') || difference.startsWith('多')

  return (
    <BusinessCompactFieldRow
      className="erp-purchase-arrival__record"
      label={`第${number}条到货记录`}
      sequence={number}
      lineItemIndex={field.name}
      actions={
        <Popconfirm
          title="移除这条到货记录？"
          description="这条记录已填写的内容将被清除。"
          okText="移除记录"
          cancelText="保留"
          okButtonProps={{ danger: true }}
          disabled={disabled || !arrivalItemHasInput(item)}
          onConfirm={onRemove}
        >
          <Button
            type="text"
            danger
            aria-label={`移除第${number}条到货记录`}
            disabled={disabled}
            onClick={() => {
              if (!arrivalItemHasInput(item)) onRemove()
            }}
          >
            移除
          </Button>
        </Popconfirm>
      }
      cells={[
        <Form.Item
          name={[field.name, 'quantity']}
          label={`实点数量（${row.unit}）`}
          dependencies={dependencies}
          rules={rules('quantity')}
        >
          <InputNumber
            aria-label={`第${number}条实点数量`}
            stringMode
            min="0"
            controls={false}
            placeholder="填写本次实收"
          />
        </Form.Item>,
        <Form.Item
          name={[field.name, 'declared_quantity']}
          label={`送货标示数量（${row.unit}）`}
          dependencies={dependencies}
          rules={rules('declared_quantity')}
        >
          <InputNumber
            aria-label={`第${number}条标示数量`}
            stringMode
            min="0"
            controls={false}
            placeholder="未提供可不填"
          />
        </Form.Item>,
        <Form.Item
          name={[field.name, 'warehouse_id']}
          label="入库仓库"
          dependencies={dependencies}
          rules={rules('warehouse_id')}
        >
          <Select
            aria-label={`第${number}条入库仓库`}
            options={row.warehouseOptions || []}
            placeholder="仓库"
          />
        </Form.Item>,
        <Form.Item name={[field.name, 'lot_no']} label="批次 / 卷包编号">
          <Input
            maxLength={64}
            aria-label={`第${number}条批次号`}
            placeholder="选填"
          />
        </Form.Item>,
        <span className="erp-purchase-arrival__comparison" aria-live="polite">
          {counted ? (
            <Tag
              color={
                discrepant
                  ? 'warning'
                  : difference === '一致'
                    ? 'success'
                    : undefined
              }
            >
              {discrepant
                ? `比标示${difference} ${row.unit}`
                : difference === '一致'
                  ? '与标示一致'
                  : '未提供标示数量'}
            </Tag>
          ) : (
            '待清点'
          )}
        </span>,
      ]}
    >
      <Form.Item name={[field.name, 'note']} label="补充说明">
        <BusinessTextArea
          maxLength={BusinessTextPolicy.noteMaxCharacters}
          aria-label={`第${number}条说明`}
          placeholder="填写入库说明"
        />
      </Form.Item>
    </BusinessCompactFieldRow>
  )
}

export default function PurchaseOrderInboundDraftModal({
  open,
  form,
  order,
  rows,
  loading,
  loadError,
  submitting,
  mobileTask = false,
  referenceDataReady = false,
  hasRemaining,
  resolveSupplierName,
  onOk,
  onCancel,
  onRetry,
}) {
  const modal = useModal()
  const sourceIDs = Form.useWatch((draft) =>
    draft.arrival_items?.map((item) => Number(item?.purchase_order_item_id)), form
  ) || []
  const indexesBySource = new Map()
  sourceIDs.forEach((id, index) => {
    if (!indexesBySource.has(id)) indexesBySource.set(id, [])
    indexesBySource.get(id).push(index)
  })
  const disclosureGroups = (rows || []).map((row) => ({
    id: String(row.key),
    indexes: indexesBySource.get(Number(row.key)) || [],
  })).filter((group) => group.indexes.length > 0)
  const disclosure = useBusinessLineItemGroups({ form, groups: disclosureGroups, name: 'arrival_items' })
  const [dirty, setDirty] = useState(false)
  const quantityUnitOptions = useQuantityUnits(open)
  const [emptyError, setEmptyError] = useState(false)
  const confirmingRef = useRef(false)
  const initialFocusRef = useRef(false)
  const materialPickerRef = useRef(null)
  const sectionBodyRef = useRef(null)
  const detailSectionRef = useRef(null)
  const disabled = loading || !!loadError || !referenceDataReady || submitting
  const sectionNavigation = !mobileTask && rows.filter((row) => row.canGenerate).length > 1
  const showGroupControls = !loading && !loadError && hasRemaining && disclosureGroups.length > 1

  useEffect(() => {
    if (open) {
      initialFocusRef.current = false
      setDirty(false)
      setEmptyError(false)
    }
  }, [open])

  useEffect(() => {
    if (!open || disabled || !sourceIDs.length || initialFocusRef.current) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      if (initialFocusRef.current) return
      initialFocusRef.current = true
      window.requestAnimationFrame(() => form.scrollToField(['arrival_items', 0, 'quantity'], {
        block: 'nearest',
        focus: true,
      }))
    }, 200)
    return () => window.clearTimeout(timer)
  }, [disabled, form, open, sourceIDs.length])

  const focusQuantity = (index, { highlight = false } = {}) => {
    window.requestAnimationFrame(async () => {
      if (index < 0) {
        sectionBodyRef.current?.revealSection(detailSectionRef.current)
        window.requestAnimationFrame(() => materialPickerRef.current?.focus())
      } else {
        await focusBusinessFormField(form, ['arrival_items', index, 'quantity'], sectionBodyRef.current, detailSectionRef.current)
        if (highlight) {
          window.requestAnimationFrame(() => {
            const row = document.activeElement?.closest(
              '.erp-compact-field-table__row'
            )
            if (!row) return
            row.classList.remove('erp-line-item--appended')
            row.addEventListener(
              'animationend',
              () => row.classList.remove('erp-line-item--appended'),
              { once: true }
            )
            row.classList.add('erp-line-item--appended')
          })
        }
      }
    })
  }
  const markChanged = () => {
    setDirty(true)
    setEmptyError(false)
  }
  const handleCancel = () => {
    if (submitting || confirmingRef.current) return
    if (!dirty) {
      onCancel()
      return
    }
    confirmingRef.current = true
    modal.confirm({
      maskClosable: true,
      centered: true,
      title: '放弃本次到货登记？',
      content: '关闭后将清除当前填写的内容。',
      okText: '放弃登记',
      cancelText: '继续填写',
      onOk: () => {
        confirmingRef.current = false
        onCancel()
      },
      onCancel: () => {
        confirmingRef.current = false
      },
    })
  }
  const handleSave = async () => {
    if (disabled || !hasRemaining) return
    if (!form.getFieldValue('arrival_items')?.some(arrivalItemHasInput)) {
      setEmptyError(true)
      focusQuantity(sourceIDs.length ? 0 : -1)
      return
    }
    let errors
    try {
      await onOk()
      errors = form.getFieldsError().filter((field) => field.errors.length > 0)
    } catch (error) {
      if (!Array.isArray(error?.errorFields)) throw error
      errors = error.errorFields
    }
    if (errors?.length) await focusBusinessFormField(form, errors[0].name, sectionBodyRef.current)
  }

  return (
    <BusinessFormModal
      taskInline
      form={form}
      dirty={dirty}
      title="登记采购到货"
      open={open}
      size="lineItems"
      sectionNavigation={sectionNavigation}
      sectionBodyRef={sectionBodyRef}
      initialSection="清点明细"
      className="erp-purchase-arrival"
      okText="保存到货并送检"
      cancelText="关闭"
      confirmLoading={submitting}
      closable={!submitting}
      keyboard={!submitting}
      maskClosable={!submitting}
      cancelButtonProps={{ disabled: submitting }}
      okButtonProps={{ disabled: disabled || !hasRemaining }}
      onOk={handleSave}
      onCancel={handleCancel}
      footer={
        <div className="erp-purchase-arrival__footer">
          <span className="erp-purchase-arrival__footer-summary" role="status">
            <ArrivalCount form={form} />
          </span>
          <div className="erp-purchase-arrival__footer-actions">
            <Button disabled={submitting} onClick={handleCancel}>
              关闭
            </Button>
            <Button
              type="primary"
              aria-label="保存到货并送检"
              loading={submitting}
              disabled={disabled || !hasRemaining}
              onClick={handleSave}
            >
              保存到货并送检
            </Button>
          </div>
        </div>
      }
    >
      <div className="erp-purchase-arrival__source">
        <strong>{order?.purchase_order_no || '采购订单'}</strong>
        <span>{resolveSupplierName(order)}</span>
      </div>
      <BusinessForm
        name="purchase-arrival"
        form={form}
        layout="vertical"
        disabled={disabled}
        className="erp-business-action-form erp-purchase-arrival__form"
        data-mobile-arrival={mobileTask ? '' : undefined}
        onValuesChange={markChanged}
        onFocusCapture={() => {
          initialFocusRef.current = true
        }}
      >
        <BusinessFormSection title="收货信息" showHeading={sectionNavigation} layout="content">
          <div className="erp-purchase-arrival__receipt" data-stacked={mobileTask ? '' : undefined}>
            <Form.Item
              name="received_at"
              label="收货日期"
              rules={[{ required: true, message: '请选择收货日期' }]}
            >
              <DateInput disabled={disabled} />
            </Form.Item>
            <Form.Item
              name="receipt_no"
              label="入库单号"
              rules={[
                { required: true, whitespace: true, message: '请输入入库单号' },
              ]}
            >
              <Input maxLength={64} />
            </Form.Item>
            <Form.Item name="note" label="到货备注">
              <BusinessTextArea
                showCount
                minRows={2}
                maxLength={BusinessTextPolicy.noteMaxCharacters}
                placeholder="填写送货备注"
              />
            </Form.Item>
          </div>
        </BusinessFormSection>
        <BusinessFormSection title="清点明细" showHeading={false} layout="content" sectionRef={detailSectionRef}>
          <BusinessLineEditor
            as="section"
            className="erp-purchase-arrival__items"
            aria-label="采购到货清点明细"
            compactThreshold={880}
            data-table-scroll-scope
          >
            <BusinessLineItemsHeader
              title="清点明细"
              description="按采购单位填写，空白记录不保存"
              groupCount={showGroupControls ? disclosureGroups.length : undefined}
              groupActions={showGroupControls ? <BusinessLineItemGroupControls controller={disclosure} form={form} label="采购到货清点明细" /> : null}
              scrollControls={!mobileTask}
            />
            {loadError ? (
              <Alert
                type="error"
                showIcon
                message={loadError}
                action={
                  <Button
                    size="small"
                    disabled={loading || submitting}
                    onClick={onRetry}
                  >
                    重新加载
                  </Button>
                }
              />
            ) : !loading && !hasRemaining ? (
              <Empty
                description="当前订单没有可登记的剩余材料"
              />
            ) : (
              <Spin spinning={loading}>
                <Form.List name="arrival_items">
                  {(fields, { add, remove }) => {
                    const groups = rows.map((row) => ({
                      row,
                      fields: (indexesBySource.get(Number(row.key)) || []).map((index) => fields[index]).filter(Boolean),
                    }))
                    const missing = groups.filter(
                      (group) => group.row.canGenerate && !group.fields.length
                    )
                    const addRecord = (row, warehouse, index = fields.length) => {
                      add(
                        {
                          purchase_order_item_id: row.key,
                          warehouse_id: warehouse,
                        },
                        index
                      )
                      markChanged()
                      focusQuantity(index, { highlight: true })
                    }
                    return (
                      <div className="erp-purchase-arrival__materials" ref={disclosure.rootRef}>
                        {missing.length > 0 && (
                          <Form.Item label="添加本次到货材料">
                            <Select
                              ref={materialPickerRef}
                              aria-label="补充到货材料"
                              value={undefined}
                              showSearch
                              optionFilterProp="label"
                              placeholder="选择采购材料"
                              disabled={disabled || fields.length >= 200}
                              options={missing.map(({ row }) => ({
                                value: row.key,
                                label: `${row.lineNo} · ${row.material}`,
                              }))}
                              onChange={(key) => {
                                const row = rows.find((item) => item.key === key)
                                addRecord(row, row.defaultWarehouseID)
                              }}
                            />
                          </Form.Item>
                        )}
                        {groups
                          .filter((group) => group.fields.length)
                          .map(({ row, fields: materialFields }) => {
                            const lastField =
                              materialFields[materialFields.length - 1]
                            return (
                              <section
                                className="erp-purchase-arrival__material"
                                key={row.key}
                                aria-label={row.material}
                              >
                                <BusinessLineItemGroupHeading
                                  standalone
                                  count={materialFields.length}
                                  countLabel="条记录"
                                  controller={disclosure}
                                  groupId={String(row.key)}
                                >
                                  <div className="erp-purchase-arrival__material-head">
                                    <div className="erp-purchase-arrival__material-name">
                                      <span>采购第 {row.lineNo} 行</span>
                                      <strong>{row.material}</strong>
                                    </div>
                                    <div className="erp-purchase-arrival__material-quantity">
                                      <span>
                                        可登记{' '}
                                        {formatQuantity(
                                          row.remainingGeneratableQuantity
                                        )}{' '}
                                        {row.unit}
                                      </span>
                                      <strong>
                                        本次实点{' '}
                                        <ArrivalTotal fields={materialFields} row={row} />
                                      </strong>
                                    </div>
                                    <Button
                                      className="erp-line-items-form__add-button"
                                      icon={<PlusOutlined />}
                                      disabled={disabled || fields.length >= 200}
                                      onClick={() =>
                                      addRecord(
                                        row,
                                        form.getFieldValue(['arrival_items', lastField.name, 'warehouse_id']),
                                        lastField.name + 1
                                      )
                                    }
                                    >
                                      增加一卷 / 包
                                    </Button>
                                  </div>
                                </BusinessLineItemGroupHeading>
                                <div className="erp-purchase-arrival__records">
                                  <BusinessCompactFieldTable
                                    scrollControlsInToolbar
                                    stickyHeader={false}
                                    showSequence
                                    label={`${row.material}到货记录`}
                                    className="erp-purchase-arrival__table"
                                    columns={[
                                    {
                                      label: `实点数量（${row.unit}）`,
                                      width: 144,
                                    },
                                    {
                                      label: `送货标示（${row.unit}）`,
                                      width: 144,
                                    },
                                    { label: '入库仓库', width: 192 },
                                    { label: '批次 / 卷包编号', width: 216 },
                                    { label: '差异', width: 112 },
                                    { actions: true, label: '操作', width: 52 },
                                  ]}
                                  >
                                    {materialFields.map((field) => (
                                      <BusinessLineFields key={field.key} name="arrival_items" index={field.name}>
                                        {(item) => (
                                          <ArrivalRecord
                                            field={field}
                                            item={item}
                                            row={row}
                                            quantityUnitOptions={quantityUnitOptions}
                                            form={form}
                                            disabled={disabled}
                                            onRemove={() => {
                                            remove(field.name)
                                            markChanged()
                                            focusQuantity(
                                              Math.min(field.name, fields.length - 2)
                                            )
                                          }}
                                          />
                                        )}
                                      </BusinessLineFields>
                                  ))}
                                  </BusinessCompactFieldTable>
                                </div>
                              </section>
                            )
                          })}
                        {!loading && !fields.length && (
                          <Empty
                            description="选择本次到货的材料后开始清点"
                          />
                        )}
                      </div>
                    )
                  }}
                </Form.List>
              </Spin>
            )}
            {emptyError && (
              <p className="erp-purchase-arrival__error" role="alert">
                请至少填写一条实点数量；未到货的材料可留空。
              </p>
            )}
          </BusinessLineEditor>
        </BusinessFormSection>
      </BusinessForm>
      <p className="erp-purchase-arrival__help">
        数量差异只比较本次送货标示与实点；保存后送检，仓库确认入库后才增加库存。
      </p>
    </BusinessFormModal>
  )
}

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Alert, Button, Form, Tag, Typography } from 'antd'
import Select from '@/common/components/select/AppSelect'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import {
  SalesOrderFormFields,
  SalesOrderItemsFormSection,
} from './SalesOrderForm.jsx'
import { useSalesOrderPaymentReview } from './useSalesOrderPaymentReview.mjs'
import {
  reviewSalesOrderImportEntries,
  saveSalesOrderImportBatch,
} from '../../utils/salesOrderImportBatch.mjs'
import {
  buildSalesOrderCustomerSourceValues,
  buildSalesOrderContactFormValues,
} from '../../utils/sourcePartySnapshots.mjs'
import {
  listAllContactsByOwner,
  listAllSalesOrderItems,
  listSalesOrders,
  saveSalesOrderWithItems,
} from '../../api/masterDataOrderApi.mjs'
import {
  listBusinessAttachments,
  uploadBusinessAttachment,
} from '../../api/attachmentApi.mjs'
import { businessFormSnapshot } from '../../utils/businessFormSnapshot.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'
import './salesOrderBatchImportEditor.css'

const statusLabels = {
  pending: '待保存',
  saving: '保存中',
  complete: '已完成',
  failed: '保存失败',
  invalid: '待补齐',
  unconfirmed: '结果待核对',
  attachments_pending: '订单已保存，图片待处理',
}

// setFieldsValue（例如换客户后带入付款条件）不触发 onFieldsChange。
function ReviewChanges({ values, schedule }) {
  useLayoutEffect(schedule, [values, schedule])
  return null
}

export default function SalesOrderBatchImportEditor({
  drafts,
  customers,
  units,
  unitOptions,
  productSKUs,
  salesOwnerOptions,
  customerKey,
  container,
  onClose,
  onSaved,
}) {
  const [form] = Form.useForm()
  const [entries, setEntries] = useState(() =>
    reviewSalesOrderImportEntries(
      drafts.map((draft, index) => ({
        ...draft,
        key: index,
        status: 'pending',
        errors: [],
        uploadStates: {},
      })),
      { customers, units }
    )
  )
  const entriesRef = useRef(entries)
  const [index, setIndex] = useState(0)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const switchingRef = useRef(false)
  const [contacts, setContacts] = useState([])
  const customerID = Form.useWatch('customer_id', form)
  const reviewFrame = useRef(null)
  const payment = useSalesOrderPaymentReview({ customers, form })
  const { rememberPaymentCondition } = payment
  const current = entries[index]
  const completed = entries.filter(
    (entry) => entry.status === 'complete'
  ).length
  const saved = entries.filter((entry) => entry.savedOrder).length
  const submitLabel = entries.some(
    (entry) => entry.savedOrder || entry.uncertainOrder
  )
    ? '重试未完成项 / 核对结果'
    : `保存全部 ${entries.length} 张草稿`
  const locked = saving || Boolean(current.savedOrder || current.uncertainOrder)
  const updateEntries = useCallback((next) => {
    entriesRef.current = next
    setEntries(next)
  }, [])

  useLayoutEffect(() => {
    const next = entriesRef.current[index]
    form.resetFields()
    form.setFieldsValue(next.values)
    form.setFields(next.formErrors || [])
    rememberPaymentCondition(next.values)
  }, [index, form, rememberPaymentCondition])

  const refreshReview = useCallback(() => {
    if (savingRef.current || switchingRef.current) return
    const next = [...entriesRef.current]
    const entry = next[index]
    if (entry.savedOrder || entry.uncertainOrder) return
    const values = form.getFieldsValue(true)
    const edited = entry.status === 'failed' &&
      businessFormSnapshot(values) !== businessFormSnapshot(entry.values)
    next[index] = {
      ...entry,
      values,
      formErrors: form.getFieldsError().filter((field) => field.errors.length),
      ...(edited
        ? { status: 'pending', errors: [] }
        : {}),
    }
    const reviewed = reviewSalesOrderImportEntries(next, { customers, units })
    // 表单持有逐键新值。只有导航、错误或明细数改变时才刷新整个批次界面。
    const visibleChange = reviewed.some((item, position) => {
      const previous = entriesRef.current[position]
      return previous.status !== item.status || previous.values.order_no !== item.values.order_no ||
        previous.values.items.length !== item.values.items.length ||
        previous.errors.length !== item.errors.length ||
        item.errors.some((message, i) => message !== previous.errors[i])
    })
    entriesRef.current = reviewed
    if (visibleChange) setEntries(reviewed)
  }, [customers, form, index, units])

  // 同一次编辑会分别发出值、校验中和校验结束通知。切单与保存由 capture 同步读回，不等待预览。
  const scheduleReview = useCallback(() => {
    if (reviewFrame.current !== null || savingRef.current || switchingRef.current) return
    reviewFrame.current = requestAnimationFrame(() => {
      reviewFrame.current = null
      refreshReview()
    })
  }, [refreshReview])
  useLayoutEffect(() => {
    scheduleReview()
    return () => {
      cancelAnimationFrame(reviewFrame.current)
      reviewFrame.current = null
    }
  }, [scheduleReview])

  useEffect(() => {
    let active = true
    setContacts([])
    if (customerID) {
      listAllContactsByOwner({
        owner_type: 'CUSTOMER',
        owner_id: customerID,
        active_only: true,
      })
        .then((result) => {
          if (active) setContacts(result.contacts || [])
        })
        .catch((error) => {
          if (active) {
            message.warning(getActionErrorMessage(error, '加载客户联系人'))
          }
        })
    }
    return () => {
      active = false
    }
  }, [customerID])

  const capture = async () => {
    const next = [...entriesRef.current]
    if (!next[index].savedOrder && !next[index].uncertainOrder) {
      let formErrors = []
      try {
        await form.validateFields()
      } catch (error) {
        formErrors = error.errorFields || []
      }
      next[index] = {
        ...next[index],
        values: form.getFieldsValue(true),
        formErrors,
      }
    }
    return reviewSalesOrderImportEntries(next, { customers, units })
  }
  const selectOrder = async (nextIndex) => {
    if (savingRef.current || switchingRef.current || nextIndex === index) return
    switchingRef.current = true
    try {
      updateEntries(await capture())
      setIndex(nextIndex)
    } finally {
      switchingRef.current = false
    }
  }
  const onCustomerChange = (id) => {
    form.setFieldsValue({
      ...buildSalesOrderCustomerSourceValues(
        customers.find((customer) => customer.id === id)
      ),
      ...buildSalesOrderContactFormValues(),
    })
    payment.applyCustomerPaymentDefaults(id)
  }

  const reconcileOrder = async (params) => {
    const result = await listSalesOrders({
      keyword: params.order_no,
      limit: 200,
      lifecycle_scope: 'all',
    })
    const matches =
      result.sales_orders?.filter(
        (order) => order.order_no === params.order_no
      ) || []
    if (matches.length !== 1) return null
    const order = matches[0]
    if (
      order.customer_id !== params.customer_id ||
      order.currency !== params.currency
    ) {
      return null
    }
    const details = await listAllSalesOrderItems({ sales_order_id: order.id })
    const items = details.sales_order_items || []
    // Reconcile only the same source lines and demand. A same-number order is
    // never treated as permission to overwrite another record.
    if (
      items.length !== params.items.length ||
      items.some((item, position) => {
        const expected = params.items[position]
        return (
          [
            'requested_product_name',
            'customer_product_no',
            'ordered_quantity',
            'pre_shipment_sample_quantity',
            'unit_price',
            'unit_id',
            'order_category',
            'process_requirement',
            'note',
          ].some(
            (key) => String(item[key] ?? '') !== String(expected[key] ?? '')
          ) ||
          businessFormSnapshot(item.import_source) !==
            businessFormSnapshot(expected.import_source)
        )
      })
    ) {
      return null
    }
    return order
  }

  const saveAll = async () => {
    if (savingRef.current || switchingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      let next = await capture()
      const invalid = next.findIndex((entry) => entry.status === 'invalid')
      updateEntries(next)
      if (invalid >= 0) {
        setIndex(invalid)
        setSaving(false)
        // Load and unlock the selected order before focusing its field errors.
        await new Promise((resolve) => window.requestAnimationFrame(resolve))
        form.setFields(next[invalid].issues)
        message.warning(
          `订单 ${next[invalid].values.order_no || '未编号'}：${next[invalid].errors[0]}，暂未保存`
        )
        throw Object.assign(new Error('请补齐订单信息'), {
          errorFields: next[invalid].issues,
        })
      }
      next = await saveSalesOrderImportBatch(next, {
        customers,
        saveOrder: (params) =>
          saveSalesOrderWithItems({
            ...params,
            customer_key: customerKey || undefined,
          }),
        uploadImage: uploadBusinessAttachment,
        listAttachments: listBusinessAttachments,
        reconcileOrder,
        onChange: updateEntries,
        errorMessage: getActionErrorMessage,
      })
      const incomplete = next.findIndex((entry) => entry.status !== 'complete')
      if (incomplete >= 0) {
        setIndex(incomplete)
        message.warning('部分订单或图片需要处理，请查看逐单结果')
      } else {
        message.success(
          `已导入 ${next.length} 张订单、${next.reduce((count, entry) => count + entry.values.items.length, 0)} 条明细`
        )
      }
      await onSaved?.()
    } catch (error) {
      if (error?.errorFields) throw error
      message.warning(getActionErrorMessage(error, '刷新导入结果'))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <BusinessFormPage
      container={container}
      open
      form={form}
      validateOnSave={false}
      title="批量导入销售订单"
      confirmLoading={saving}
      baselineKey={completed === entries.length}
      hasChanges={completed < entries.length}
      readOnly={completed === entries.length}
      okText={submitLabel}
      okButtonProps={{ 'aria-label': submitLabel }}
      onOk={saveAll}
      onCancel={onClose}
    >
      <div className="erp-sales-order-import-navigation">
        <Button
          disabled={saving || index === 0}
          onClick={() => selectOrder(index - 1)}
        >
          上一单
        </Button>
        <Select
          allowClear={false /* 不可清空：当前编辑表单必须绑定一张导入草稿，切换前保存该单的编辑值。 */}
          label="切换导入订单"
          placeholder="切换导入订单"
          aria-label="切换导入订单"
          className="erp-sales-order-import-navigation__select"
          showSearch
          optionFilterProp="label"
          value={index}
          disabled={saving}
          onChange={selectOrder}
          options={entries.map((entry, position) => ({
            value: position,
            label: `${position + 1}. ${entry.values.order_no}（${entry.values.items.length} 条明细） · ${statusLabels[entry.status]}`,
          }))}
        />
        <Button
          disabled={saving || index === entries.length - 1}
          onClick={() => selectOrder(index + 1)}
        >
          下一单
        </Button>
        <Tag>
          已保存 {saved} / {entries.length} 张
        </Tag>
        <Tag color={completed === entries.length ? 'success' : undefined}>
          含图片已完成 {completed} / {entries.length} 张
        </Tag>
      </div>
      {current.errors?.length ? (
        <Alert
          data-sales-import-issue-count={
            current.status === 'invalid' ? current.issues.length : undefined
          }
          showIcon
          type="warning"
          message={statusLabels[current.status]}
          description={current.errors.join('；')}
        />
      ) : null}
      <Typography.Paragraph type="secondary">
        本单原表客户：{current.review.customer || '未填写'}；共{' '}
        {current.values.items.length}{' '}
        条明细。原表设计师及未出货数保留供核对；工程分工和实际出货进度由对应业务记录确定。
      </Typography.Paragraph>
      {current.review.warnings.length ? (
        <Alert
          type="warning"
          message="原表有内容需要核对"
          description={current.review.warnings.join('；')}
        />
      ) : null}
      <BusinessForm
        name="sales-order-import"
        form={form}
        layout="vertical"
        className="erp-business-action-form"
        disabled={locked}
        onFieldsChange={scheduleReview}
      >
        <Form.Item noStyle shouldUpdate={(before, after) => before !== after}>
          {() => <ReviewChanges values={form.getFieldsValue(true)} schedule={scheduleReview} />}
        </Form.Item>
        <SalesOrderFormFields
          itemsSection={
            <BusinessFormSection title="订货明细" showHeading={false}>
              <SalesOrderItemsFormSection
                form={form}
                canCreateItem={!locked}
                canUpdateItem={false}
                canCancelItem={false}
                unitOptions={unitOptions}
                productSKUs={productSKUs}
                importImages={current.images}
                orderID={current.savedOrder?.id}
              />
            </BusinessFormSection>
          }
          form={form}
          customers={customers}
          contactOptions={contacts}
          salesOwnerOptions={salesOwnerOptions}
          onCustomerChange={onCustomerChange}
          onContactSelect={(contact) =>
            form.setFieldsValue(buildSalesOrderContactFormValues(contact))
          }
          onPaymentConditionBlur={payment.requestPaymentConditionPriceReview}
        />
      </BusinessForm>
    </BusinessFormPage>
  )
}

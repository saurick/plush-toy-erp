import React from 'react'
import { Alert, Descriptions, Form, Input } from 'antd'
import { PRODUCT_SKU_LABEL } from '../../utils/referenceSelectOptions.mjs'
import { submitValidatedForm } from '../../utils/submitValidatedForm.mjs'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import { DateTimeInput } from '../business-list/BusinessDateInputs.jsx'
import { formatLocalDateTimeInputValue } from '../../utils/dateRange.mjs'

import {
  FINANCE_BUSINESS_SOURCE_ACTIONS,
  financeBusinessSourceActionConfig,
  suggestedFinanceBusinessNo,
} from '../../utils/financeBusinessSourceAction.mjs'
import { outsourcingFactProductSKUText } from '../../utils/outsourcingFactDisplay.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'

const FINANCE_FACT_TYPE_LABELS = Object.freeze({
  RECEIVABLE: '应收',
  PAYABLE: '应付',
  INVOICE: '发票',
})

function sourceNo(action, source = {}) {
  const record = source && typeof source === 'object' ? source : {}
  if (action === FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_ORDER_PAYABLE) return record.outsourcing_order_no || '委外合同待核对'
  return action === FINANCE_BUSINESS_SOURCE_ACTIONS.PURCHASE_RECEIPT_PAYABLE
    ? record.receipt_no || '采购入库单待核对'
    : record.fact_no || '业务记录待核对'
}

function sourcePartner(action, source = {}) {
  const record = source && typeof source === 'object' ? source : {}
  if (action === FINANCE_BUSINESS_SOURCE_ACTIONS.PURCHASE_RECEIPT_PAYABLE) {
    return record.supplier_name || '供应商由入库单确定'
  }
  if (action === FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_ORDER_PAYABLE) return record.supplier_snapshot?.name || '加工厂由委外合同确定'
  if (action === FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_RETURN_PAYABLE) {
    return record.supplier_name || '加工厂由委外订单确定'
  }
  const type = String(record.counterparty_type || '').toUpperCase()
  if (type === 'CUSTOMER') return '客户已关联'
  if (type === 'SUPPLIER') return '供应商已关联'
  return '往来方已关联'
}

function sourceSummaryItems(action, source = {}) {
  const record = source && typeof source === 'object' ? source : {}
  const currency = String(record.currency || '').trim()
  const items = [
    {
      key: 'source',
      label:
        action === FINANCE_BUSINESS_SOURCE_ACTIONS.PURCHASE_RECEIPT_PAYABLE
          ? '采购入库'
          : action ===
              FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_RETURN_PAYABLE
            ? '委外回货'
            : action === FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_ORDER_PAYABLE ? '工序委外合同' : '待核对记录',
      children: sourceNo(action, record),
    },
    {
      key: 'partner',
      label:
        action === FINANCE_BUSINESS_SOURCE_ACTIONS.SINGLE_FACT_RECONCILIATION
          ? '往来方'
          : '供应商',
      children: sourcePartner(action, record),
    },
  ]
  if (action === FINANCE_BUSINESS_SOURCE_ACTIONS.SINGLE_FACT_RECONCILIATION) {
    const factType = String(record.fact_type || '').toUpperCase()
    items.push(
      {
        key: 'type',
        label: '记录类型',
        children: FINANCE_FACT_TYPE_LABELS[factType] || '财务记录',
      },
      {
        key: 'amount',
        label: '账面金额',
        children: `${record.amount || '0'} ${currency || '币种未记录'}`,
      }
    )
  } else if (
    action === FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_RETURN_PAYABLE
  ) {
    items.push(
      {
        key: 'product_sku',
        label: PRODUCT_SKU_LABEL,
        children: outsourcingFactProductSKUText(record),
      },
      {
        key: 'quantity',
        label: '回货数量',
        children: record.quantity || '-',
      }
    )
  }
  return items
}

export default function FinanceBusinessSourceModal({
  action,
  open,
  source,
  initialValues,
  loading = false,
  onCancel,
  onSubmit,
}) {
  const [form] = Form.useForm()
  const effectiveAction =
    action || FINANCE_BUSINESS_SOURCE_ACTIONS.PURCHASE_RECEIPT_PAYABLE
  const config = financeBusinessSourceActionConfig(effectiveAction)
  const isReconciliation =
    effectiveAction ===
    FINANCE_BUSINESS_SOURCE_ACTIONS.SINGLE_FACT_RECONCILIATION
  const formInitialValues = {
    fact_no: suggestedFinanceBusinessNo(effectiveAction, source),
    note: '',
    ...(initialValues || {}),
    occurred_at: isReconciliation
      ? initialValues?.occurred_at ?? formatLocalDateTimeInputValue()
      : undefined,
  }

  const submit = () => submitValidatedForm(form, onSubmit)

  return (
    <BusinessModal
      taskInline
      form={form}
      title={config.title}
      open={open}
      size="confirm"
      okText={config.okText}
      cancelText="取消"
      confirmLoading={loading}
      closable={!loading}
      destroyOnHidden
      keyboard={!loading}
      maskClosable={!loading}
      afterOpenChange={(visible) => {
        if (!visible) form.resetFields()
      }}
      onCancel={() => {
        if (!loading) onCancel?.()
      }}
      onOk={submit}
    >
      <Alert
        type="info"
        showIcon
        message={
          isReconciliation
            ? '本次只核对一条已确认记录；往来方、金额和币种由系统沿用，不是多单据核销。'
            : effectiveAction === FINANCE_BUSINESS_SOURCE_ACTIONS.OUTSOURCING_ORDER_PAYABLE
              ? '全部关联工序验收后，按合同金额生成一笔应付草稿；发生时间取最后一批验收完成时间。'
              : '来源、供应商、金额和币种由系统核算，发生时间沿用来源单据；提交后只生成待确认草稿。'
        }
      />
      <Descriptions
        size="small"
        column={1}
        items={sourceSummaryItems(effectiveAction, source)}
      />
      <BusinessForm
        key={`${effectiveAction}:${source?.id || 'closed'}`}
        name="finance_business_source"
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={formInitialValues}
        disabled={loading}
      >
        <Form.Item
          name="fact_no"
          label="业务编号"
          rules={[
            { required: true, whitespace: true, message: '请填写业务编号' },
            { max: 64, message: '业务编号不能超过 64 个字符' },
          ]}
        >
          <Input autoComplete="off" maxLength={64} showCount />
        </Form.Item>
        {isReconciliation ? (
          <Form.Item name="occurred_at" label="发生时间">
            <DateTimeInput />
          </Form.Item>
        ) : null}
        <Form.Item name="note" label="备注">
          <BusinessTextArea minRows={2} maxLength={BusinessTextPolicy.noteMaxCharacters} showCount />
        </Form.Item>
      </BusinessForm>
    </BusinessModal>
  )
}

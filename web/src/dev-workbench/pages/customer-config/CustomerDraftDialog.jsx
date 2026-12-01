import { useRef, useState } from 'react'
import { Alert, Form, Input, Typography } from 'antd'
import AppModal from '@/common/components/modal/AppModal'
import { CUSTOMER_KEY_PATTERN } from '../../../../../config/customers/index.mjs'
import templateSource from '../../../../../config/customers/reference-customer/customer-draft.template.json?raw'
import { customerPackageSchema } from '../../../../../config/schemas/customerPackageSchema.mjs'
import CustomerDraftFlowSelection, { draftRuntimeSelections } from './CustomerDraftFlowSelection.jsx'
import { customerDraftFailureMessage } from './presentation.jsx'

const keyLimit = customerPackageSchema.draftCustomerKeyMaxLength
const nameLimit = customerPackageSchema.draftCustomerNameMaxLength
const templateUrl = `data:application/json;charset=utf-8,${encodeURIComponent(templateSource)}`
function readTemplateSelections() {
  try {
    const value = JSON.parse(templateSource).customerPackage?.runtimeProcessSelections
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}
const templateSelections = readTemplateSelections()

export function CustomerDraftDialog({ open, busy, onClose, onCreate, onCreated }) {
  const [form] = Form.useForm()
  const keyInput = useRef(null)
  const [error, setError] = useState('')
  const [overrides, setOverrides] = useState({})

  const submit = async ({ customerKey, customerName }) => {
    if (busy) return
    setError('')
    try {
      const runtimeProcessSelections = draftRuntimeSelections(overrides)
      const createdCustomer = await onCreate({
        customerKey: customerKey.trim(),
        customerName: customerName.trim(),
        ...(runtimeProcessSelections.length ? { runtimeProcessSelections } : {}),
      })
      onCreated(createdCustomer, runtimeProcessSelections.length > 0)
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      const code = failure?.draftCode
      if (code === 'customer_key_taken' || code === 'invalid_customer_key') {
        form.setFields([{
          name: 'customerKey',
          errors: [code === 'customer_key_taken' ? '客户标识已使用，请填写其他标识。' : '请填写有效的客户标识。'],
        }])
        keyInput.current?.focus()
        return
      }
      if (code === 'invalid_customer_name') {
        form.setFields([{ name: 'customerName', errors: ['请填写有效的客户名称。'] }])
        return
      }
      setError(customerDraftFailureMessage(code))
    }
  }

  return (
    <AppModal
      open={open}
      title="从模板新建草稿"
      width={640}
      okText="创建并检查"
      cancelText="取消"
      confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      keyboard={!busy}
      maskClosable={!busy}
      destroyOnHidden
      onCancel={() => {
        if (busy) return
        setError('')
        setOverrides({})
        onClose()
      }}
      onOk={() => form.submit()}
      afterOpenChange={(visible) => {
        if (visible) keyInput.current?.focus()
      }}
    >
      <Typography.Paragraph type="secondary">
        填写客户标识和名称，可为草稿选择登记流程。其余配置取自标准 JSON 模板。{' '}
        <Typography.Link href={templateUrl} download="customer-draft.template.json">
          下载 JSON 模板
        </Typography.Link>
      </Typography.Paragraph>
      <Form form={form} layout="vertical" preserve={false} disabled={busy} onFinish={submit}>
        <Form.Item
          name="customerKey"
          label="客户标识"
          rules={[
            { required: true, whitespace: true, message: '请填写客户标识。' },
            { pattern: CUSTOMER_KEY_PATTERN, transform: (value) => value?.trim(), message: '请使用小写字母、数字和连字符。' },
          ]}
        >
          <Input ref={keyInput} maxLength={keyLimit} placeholder="例如 acme-toys" autoComplete="off" />
        </Form.Item>
        <Form.Item
          name="customerName"
          label="客户名称"
          rules={[{ required: true, whitespace: true, message: '请填写客户名称。' }]}
        >
          <Input maxLength={nameLimit} placeholder="填写客户的显示名称" autoComplete="off" />
        </Form.Item>
      </Form>
      <CustomerDraftFlowSelection
        disabled={busy}
        overrides={overrides}
        templateSelections={templateSelections}
        onChange={(processKey, key) => setOverrides((previous) => {
          const next = { ...previous }
          if (key) next[processKey] = key
          else delete next[processKey]
          return next
        })}
      />
      {error && <Alert type="error" message={error} showIcon />}
    </AppModal>
  )
}

import React from 'react'
import { Form, Input } from 'antd'
import Select from '@/common/components/select/AppSelect'
import { BUSINESS_CURRENCY_OPTIONS } from '../../utils/masterDataOrderView.mjs'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'

import { OperationalFactStatus } from '../../../common/consts/statuses.generated.mjs'

import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'

import {
  isPositiveNumeric20Scale6Units,
  numeric20Scale6Units,
} from '../../utils/numeric20Scale6.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'

export function FinanceCreditEditor({
  financeFactTypes,
  loading,
  creditOpen,
  setCreditOpen,
  creditForm,
  submitCredit,
}) {
  const [filter, setFilter] = React.useState({})
  React.useEffect(() => { setFilter({}) }, [creditOpen])
  const updateFilter = (patch) => {
    setFilter((current) => ({ ...current, ...patch }))
    creditForm.setFieldValue('finance_fact_id', undefined)
  }
  const factType = financeFactTypes.length === 1 ? financeFactTypes[0] : filter.type
  const isCreatingCredit = creditOpen !== 'reverse'
  const CreditEditor = isCreatingCredit ? BusinessFormPage : BusinessFormModal
  const reversalFieldClass = isCreatingCredit ? undefined : 'erp-business-action-form__field--full'
  const reasonLabel = isCreatingCredit ? '原因' : '冲回原因'

  return (
    <CreditEditor
      {...(isCreatingCredit
        ? { form: creditForm }
        : {
            size: 'localAction',
            cancelText: '取消',
            description: '冲回会撤销本次调增或调减的余额影响；已有核销或后续调整时须先处理依赖。',
          })}
      title={creditOpen === 'reverse' ? '冲回账款调整' : '登记红冲'}
      open={Boolean(creditOpen)}
      okText={creditOpen === 'reverse' ? '确认冲销' : '确认红冲'}
      confirmLoading={loading}
      onCancel={() => !loading && setCreditOpen(false)}
      onOk={() => submitCredit(creditOpen === 'reverse')}
    >
      <BusinessForm
        form={creditForm}
        name="finance-credit-note"
        className="erp-business-action-form"
        layout="vertical"
        preserve={false}
        disabled={loading}
      >
        {creditOpen !== 'reverse' && (
          <>
            {financeFactTypes.length > 1 && (
              <Form.Item label="账款类型">
                <Select
                  allowClear
                  placeholder="全部账款"
                  value={filter.type}
                  options={financeFactTypes.map((value) => ({ value, label: value === 'RECEIVABLE' ? '应收' : '应付' }))}
                  onChange={(type) => updateFilter({ type, party: undefined })}
                />
              </Form.Item>
            )}
            {factType && (
              <Form.Item label={factType === 'RECEIVABLE' ? '客户' : '供应商'}>
                <RemoteReferenceSelect
                  referenceType={factType === 'RECEIVABLE' ? 'customers' : 'suppliers'}
                  allowClear
                  placeholder="全部往来方"
                  value={filter.party}
                  onChange={(party) => updateFilter({ party })}
                />
              </Form.Item>
            )}
            <Form.Item label="币种">
              <Select allowClear placeholder="全部币种" options={BUSINESS_CURRENCY_OPTIONS} value={filter.currency} onChange={(currency) => updateFilter({ currency })} />
            </Form.Item>
          </>
        )}
        {creditOpen !== 'reverse' ? (
          <Form.Item
            name="finance_fact_id"
            label="来源应收 / 应付"
            rules={[{ required: true, message: '请选择来源财务记录' }]}
          >
            <RemoteReferenceSelect
              referenceType="finance_facts"
              placeholder="按单号搜索可红冲账款"
              disabled={!financeFactTypes.length}
              params={{
                status: OperationalFactStatus.POSTED,
                credit_eligible: true,
                fact_type: factType,
                counterparty_id: filter.party,
                currency: filter.currency,
              }}
            />
          </Form.Item>
        ) : null}
        <Form.Item
          name="credit_note_no"
          className={reversalFieldClass}
          label={creditOpen === 'reverse' ? '冲销单号' : '红冲单号'}
          rules={[{ required: true, whitespace: true, message: '请填写单号' }]}
        >
          <Input maxLength={64} />
        </Form.Item>
        {creditOpen !== 'reverse' ? (
          <Form.Item
            name="amount"
            label="红冲金额"
            rules={[
              { required: true, message: '请填写红冲金额' },
              {
                validator: (_, value) =>
                  isPositiveNumeric20Scale6Units(numeric20Scale6Units(value))
                    ? Promise.resolve()
                    : Promise.reject(new Error('金额必须大于 0')),
              },
            ]}
          >
            <Input inputMode="decimal" />
          </Form.Item>
        ) : null}
        <Form.Item
          name="reason"
          className={reversalFieldClass}
          label={reasonLabel}
          rules={[{ required: true, whitespace: true, message: `请填写${reasonLabel}` }]}
        >
          <Input.TextArea rows={3} maxLength={255} showCount />
        </Form.Item>
      </BusinessForm>
    </CreditEditor>
  )
}

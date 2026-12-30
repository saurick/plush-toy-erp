import React, { useId, useLayoutEffect, useState } from 'react'
import { Alert, Form, Input, InputNumber } from 'antd'
import { BusinessTextPolicy } from '../../common/consts/policies.generated.mjs'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import BusinessFormPage from '@/erp/components/business-list/BusinessFormPage.jsx'
import { BusinessEditorPaneContext } from '@/erp/components/business-list/BusinessFormPageContext.js'
import BusinessFormSection from '@/erp/components/business-list/BusinessFormSection.jsx'
import BusinessLineItemActionButton from '@/erp/components/business-list/BusinessLineItemActionButton.jsx'
import ContactFormList from '@/erp/components/master-data/ContactFormList.jsx'
import BusinessLineItemsSection from '@/erp/components/business-list/BusinessLineItemsSection.jsx'
import BusinessCompactFieldTable, { BusinessCompactFieldRow } from '@/erp/components/business-list/BusinessCompactFieldTable.jsx'
import BusinessGroupedLineItems from '@/erp/components/business-list/BusinessGroupedLineItems.jsx'
import { BusinessLineItemRow } from '@/erp/components/business-list/BusinessLineItemsTable.jsx'
import BusinessTextArea from '@/erp/components/business-list/BusinessTextArea.jsx'
import { DateInput } from '@/erp/components/business-list/BusinessDateInputs.jsx'
import '../styles/dev-ui-controls.css'

const LINE_COLUMNS = [
  { key: 'name', label: '材料名称', width: 200, flexible: true, required: true },
  { key: 'quantity', label: '数量', width: 120, required: true },
]
const INITIAL_DRAFT = {
  subject: '毛绒材料采购',
  date: '2026-10-24',
  items: [{ name: '短毛绒', quantity: 10, note: '分色包装' }],
  compactItems: [{ name: '高弹填充棉', quantity: 18 }],
  contacts: [{ name: '演示联系人', title: '采购跟单', is_primary: true }],
}
const SUPPLEMENT_DRAFT = {
  ...INITIAL_DRAFT,
  items: [{
    ...INITIAL_DRAFT.items[0],
    materialCode: 'MAT-DEMO-001',
    materialName: '米白色高密度短毛绒面料（环保染色 · 双面柔软工艺）',
    color: '米白',
  }],
}
const DETAIL_LAYOUTS = {
  standard: { label: '普通明细', field: 'items', countUnit: '条明细' },
  compact: { label: '紧凑字段明细', field: 'compactItems', countUnit: '条明细' },
  contacts: { label: '联系人', field: 'contacts', countUnit: '位联系人' },
}
const DETAIL_OPTIONS = Object.entries(DETAIL_LAYOUTS).map(([value, { label }]) => ({ value, label }))
const SAMPLE_EDITOR_PANE = { autoFocus: false }

export default function DevUIBusinessExamples({ active, discardOnLeave = false, usageExample, adaptiveDetails = false }) {
  const [form] = Form.useForm()
  const [saveMode, setSaveMode] = useState('success')
  const [failure, setFailure] = useState(false)
  const [layout, setLayout] = useState('standard')
  const [savedDraft, setSavedDraft] = useState(adaptiveDetails ? SUPPLEMENT_DRAFT : INITIAL_DRAFT)
  const [result, setResult] = useState('')
  const saveModeLabel = useId()
  const formName = useId()
  const { field, countUnit } = DETAIL_LAYOUTS[layout]

  useLayoutEffect(() => {
    if (['form-lines', 'form-line-actions'].includes(usageExample)) setLayout('standard')
  }, [usageExample])

  useLayoutEffect(() => {
    if (active || !discardOnLeave) return
    form.resetFields()
    setFailure(false)
  }, [active, discardOnLeave, form])

  const selectSaveMode = (value) => {
    setSaveMode(value)
    setFailure(false)
  }
  const save = () => {
    if (saveMode === 'failure' && !failure) {
      setFailure(true)
      return
    }
    const values = form.getFieldsValue(true)
    setSavedDraft(values)
    setResult(`上次保存成功，${values.subject} · ${values[field].length} ${countUnit}`)
    setFailure(false)
  }

  return (
    <div className="erp-control-business-editor" hidden={!active}>
      <BusinessEditorPaneContext.Provider value={SAMPLE_EDITOR_PANE}>
        <BusinessFormPage
          open={active}
          form={form}
          title="演示采购草稿"
          baselineKey={savedDraft}
          showCancel={false}
          onOk={save}
          okButtonProps={{ 'data-sample-part': 'form-save' }}
          headerActions={adaptiveDetails ? undefined : (
            <Segmented
              aria-label="明细表结构"
              value={layout}
              onChange={setLayout}
              options={DETAIL_OPTIONS}
            />
          )}
          secondaryAction={(
            <div className="erp-control-business-editor__simulation">
              <div className="erp-control-example-row" data-sample-part="form-save-simulation">
                <span id={saveModeLabel}>模拟保存结果</span>
                <Segmented
                  aria-labelledby={saveModeLabel}
                  hierarchy="secondary"
                  value={saveMode}
                  onChange={selectSaveMode}
                  options={[
                    { value: 'success', label: '保存成功' },
                    { value: 'failure', label: '首次失败后重试' },
                  ]}
                />
              </div>
              {failure ? (
                <Alert
                  type="error"
                  showIcon
                  role="alert"
                  data-sample-part="form-failure"
                  message="演示保存失败，输入已保留。再次保存可重试。"
                />
              ) : result && <output aria-label="业务表单示例结果">{result}</output>}
            </div>
          )}
        >
          <Form
            name={formName}
            form={form}
            layout="vertical"
            className="erp-business-action-form"
            initialValues={savedDraft}
          >
            <BusinessFormSection title="基本信息">
              <Form.Item
                name="subject"
                label="草稿名称"
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: '请填写草稿名称',
                  },
                ]}
              >
                <Input allowClear />
              </Form.Item>
              <Form.Item name="date" label="下单日期">
                <DateInput />
              </Form.Item>
            </BusinessFormSection>
            {layout === 'standard' ? (
              <BusinessFormSection
                title="材料明细"
                layout="stack"
                showHeading={false}
              >
                <BusinessLineItemsSection
                  grouping={{ form, getGroup: (item) => ({ label: item.name || '待填写材料' }) }}
                  title="材料明细"
                  columns={LINE_COLUMNS}
                  emptyDescription="暂无演示明细，可添加一条继续操作"
                  lineControls={({ add, fields }) => ({
                    onAdd: () => add({ name: '', quantity: 1, note: '' }),
                    addButtonProps: { 'data-sample-part': 'form-add-line' },
                    stats: [
                      {
                        key: 'count',
                        label: '明细',
                        value: fields.length,
                        suffix: ' 条',
                      },
                    ],
                  })}
                  renderRow={({ field, index, remove }) => (
                    <BusinessLineItemRow
                      key={field.key}
                      index={index}
                      detailsLayout={adaptiveDetails ? 'adaptive' : undefined}
                      cells={[
                        <Form.Item
                          key="name"
                          name={[field.name, 'name']}
                          rules={[
                            {
                              required: true,
                              whitespace: true,
                              message: '请填写材料名称',
                            },
                          ]}
                        >
                          <BusinessTextArea
                            minRows={1}
                            aria-label={`第 ${index + 1} 条材料名称`}
                          />
                        </Form.Item>,
                        <Form.Item
                          key="quantity"
                          name={[field.name, 'quantity']}
                          rules={[
                            {
                              required: true,
                              type: 'number',
                              min: 0.01,
                              message: '数量须大于零',
                            },
                          ]}
                        >
                          <InputNumber
                            aria-label={`第 ${index + 1} 条数量`}
                            min={0.01}
                          />
                        </Form.Item>,
                      ]}
                      actions={
                        <BusinessLineItemActionButton
                          action="remove"
                          onClick={() => remove(field.name)}
                          aria-label={`移除第 ${index + 1} 条明细`}
                          data-sample-part={index === 0 ? 'form-line-actions' : undefined}
                        >
                          移除
                        </BusinessLineItemActionButton>
                      }
                    >
                      {adaptiveDetails ? (
                        <>
                          <Form.Item name={[field.name, 'materialCode']} label="下单材料编码">
                            <Input maxLength={64} />
                          </Form.Item>
                          <Form.Item className="erp-business-action-form__field--wide" name={[field.name, 'materialName']} label="下单材料名称">
                            <BusinessTextArea minRows={1} maxLength={255} />
                          </Form.Item>
                          <Form.Item className="erp-business-action-form__field--short" name={[field.name, 'color']} label="下单颜色">
                            <Input maxLength={64} />
                          </Form.Item>
                          <div className="erp-line-item-details__note-row">
                            <Form.Item name={[field.name, 'note']} label="明细备注">
                              <BusinessTextArea showCount maxLength={BusinessTextPolicy.noteMaxCharacters} />
                            </Form.Item>
                          </div>
                        </>
                      ) : (
                        <Form.Item name={[field.name, 'note']} label="明细备注">
                          <BusinessTextArea
                            aria-label={`第 ${index + 1} 条备注`}
                            maxLength={BusinessTextPolicy.noteMaxCharacters}
                          />
                        </Form.Item>
                      )}
                    </BusinessLineItemRow>
                  )}
                />
              </BusinessFormSection>
            ) : null}
            {layout === 'compact' ? (
              <BusinessFormSection title="紧凑字段明细" layout="content" showHeading={false}>
                <Form.List name="compactItems">
                  {(fields) => (
                    <BusinessGroupedLineItems
                      name="compactItems"
                      title="紧凑字段明细"
                      form={form}
                      fields={fields}
                      getGroup={(item) => ({ label: item.name || '待填写材料' })}
                      table={BusinessCompactFieldTable}
                      tableProps={{
                        label: '紧凑字段明细',
                        showSequence: true,
                        columns: LINE_COLUMNS,
                      }}
                    >
                      {(field, index) => (
                        <BusinessCompactFieldRow
                          key={field.key}
                          sequence={index + 1}
                          label={`紧凑明细 ${index + 1}`}
                          cells={[
                            <Form.Item key="name" name={[field.name, 'name']} label="紧凑明细材料名称" rules={[{ required: true, whitespace: true, message: '请填写材料名称' }]}>
                              <BusinessTextArea minRows={1} />
                            </Form.Item>,
                            <Form.Item key="quantity" name={[field.name, 'quantity']} label="紧凑明细数量" rules={[{ required: true, type: 'number', min: 0.01, message: '数量须大于零' }]}>
                              <InputNumber min={0.01} />
                            </Form.Item>,
                          ]}
                        />
                      )}
                    </BusinessGroupedLineItems>
                  )}
                </Form.List>
              </BusinessFormSection>
            ) : null}
            {layout === 'contacts' ? (
              <BusinessFormSection title="联系人" layout="content" showHeading={false}>
                <ContactFormList form={form} entityLabel="演示" />
              </BusinessFormSection>
            ) : null}
            <BusinessFormSection title="备注">
              <Form.Item
                name="note"
                label="整单备注"
                className="erp-business-action-form__field--full"
              >
                <BusinessTextArea aria-label="整单备注" minRows={2} maxLength={BusinessTextPolicy.noteMaxCharacters} showCount allowClear />
              </Form.Item>
            </BusinessFormSection>
          </Form>
        </BusinessFormPage>
      </BusinessEditorPaneContext.Provider>
    </div>
  )
}

const PRESSURE_COLUMNS = [
  { key: 'name', label: '材料名称', width: 220 },
  { key: 'quantity', label: '数量', width: 140 },
  { key: 'note', label: '说明', width: 280, flexible: true },
]

function EntrySheet({ size }) {
  const [form] = Form.useForm()
  const [initialValues] = useState(() => ({
    items: Array.from({ length: size }, (_, index) => ({
      name: `示例面料 ${Math.floor(index / 2) + 1}`, quantity: '10', note: '',
    })),
  }))
  return (
    <Form form={form} initialValues={initialValues} layout="vertical" className="erp-business-action-form">
      <BusinessLineItemsSection
        title="模拟材料明细"
        columns={PRESSURE_COLUMNS}
        grouping={{ form, getGroup: (item) => ({ key: item.name, label: item.name || '待填写材料' }) }}
        lineControls={() => ({ stats: [{ key: 'count', label: '模拟明细', value: size, suffix: '行' }] })}
        renderRow={({ field, index }) => (
          <BusinessLineItemRow
            key={field.key}
            index={index}
            cells={PRESSURE_COLUMNS.map(({ key, label }) => (
              <Form.Item key={key} name={[field.name, key]}>
                {key === 'quantity'
                  ? <Input aria-label={`第 ${index + 1} 行数量`} inputMode="decimal" />
                  : <BusinessTextArea aria-label={`第 ${index + 1} 行${label}`} minRows={1} />}
              </Form.Item>
            ))}
          />
        )}
      />
    </Form>
  )
}

export const DevLineEntrySheet = React.memo(EntrySheet)

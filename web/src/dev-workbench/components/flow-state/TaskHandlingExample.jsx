import { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Form, InputNumber, Space } from 'antd'
import AppModal from '@/common/components/modal/AppModal.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import BusinessTextArea from '../../../erp/components/business-list/BusinessTextArea.jsx'
import { workflowTaskActionInput } from '../../../erp/utils/workflowTaskActionContract.mjs'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'

// The sample identities and quantities belong to the local walkthrough.
export const TASK_HANDLING_EXAMPLES = Object.freeze({
  'process/sales_order_acceptance/order_approval': { source: 'SO-DEMO-001', action: '审批通过', reason: true, approve: true },
  purchase_receipt: { source: 'PO-DEMO-003', action: '确认采购收货', quantity: 100 },
  engineering_data: { source: 'SO-DEMO-002', action: '补齐工程资料', reason: true },
  'source/sales_order/finance_review': { source: 'MR-DEMO-004', action: '批准并生成采购订单', reason: true, approve: true },
  finished_goods_qc: { source: 'FG-DEMO-005', action: '保存成品质检结论', quantity: 80, inspection: true },
  shipment: { source: 'SHP-DEMO-006', action: '确认出货', quantity: 72 },
})

const SCENARIOS = [
  { value: 'ok', label: '正常办理' },
  { value: 'permission', label: '无办理权限', error: '所示岗位缺少这项模拟办理权限，请用正确岗位再试。' },
  { value: 'conflict', label: '来源状态变化', error: '模拟来源状态已变化，先核对原单状态再试。' },
  { value: 'offline', label: '连接暂时失败', error: '模拟连接失败，已保留填写内容。可切换正常办理后重试。' },
]

export default function TaskHandlingExample({ row, roleName, receipt, onSave, onClose, inline = false }) {
  const example = TASK_HANDLING_EXAMPLES[row.key]
  const [scenario, setScenario] = useState('ok')
  const [decision, setDecision] = useState('complete')
  const [issue, setIssue] = useState('')
  const receiptFocus = useRef(null)
  useLayoutEffect(() => {
    if (receipt) receiptFocus.current?.focus({ preventScroll: true })
  }, [receipt])
  const rejection = decision === 'reject'
  const reason = workflowTaskActionInput({}, decision)
  const run = (input) => {
    const candidate = SCENARIOS.find(({ value }) => value === scenario)
    setIssue(candidate.error || '')
    if (!candidate.error) { onSave({
      id: `DEMO-READBACK-${example.source}`,
      quantity: input.quantity,
      note: input.note?.trim(),
      status: rejection ? '已退回' : '已完成',
      result: input.result,
    }) }
  }
  const content = (
    <>
      <WorkbenchFacts items={[
        { label: '办理事项', value: row.label },
        { label: '样例来源', value: example.source },
        { label: '岗位', value: roleName },
        { label: '适用端', value: row.mobile === 'desktop' ? '电脑办理' : row.mobile === 'limited' ? '手机可核对与执行' : '电脑与手机可办理' },
      ]}
      />
      {receipt ? (
        <section ref={receiptFocus} tabIndex={-1} aria-label="模拟办理回执">
          <Alert
            type="success"
            showIcon
            message={`模拟回执 · ${receipt.status}`}
            description={<WorkbenchFacts items={[
            { label: '回执编号', value: receipt.id },
            ...(receipt.quantity ? [{ label: '办理数量', value: receipt.quantity }] : []),
            ...(receipt.result ? [{ label: '检验结论', value: receipt.result }] : []),
            ...(receipt.note ? [{ label: '办理说明', value: receipt.note }] : []),
          ]}
            />}
          />
        </section>
      ) : (
        <Form layout="vertical" onFinish={run}>
          <Space wrap>
            <AppSelect label="模拟场景" aria-label="模拟场景" options={SCENARIOS} value={scenario} onChange={(value) => { setScenario(value || 'ok'); setIssue('') }} />
            {example.approve ? (
              <AppSelect
                label="办理决定"
                aria-label="办理决定"
                options={[{ value: 'complete', label: example.action }, { value: 'reject', label: '审批退回' }]}
                value={decision}
                onChange={(value) => { setDecision(value || 'complete'); setIssue('') }}
              />
            ) : null}
          </Space>
          {example.quantity && !rejection ? (
            <Form.Item
              name="quantity"
              label={`本次办理数量（最多 ${example.quantity}）`}
              rules={[{ required: true, message: '请输入办理数量' }, { type: 'number', min: 1, max: example.quantity, message: `数量须在 1 到 ${example.quantity} 之间` }]}
            >
              <InputNumber precision={0} placeholder="输入办理数量" />
            </Form.Item>
          ) : null}
          {example.inspection && !rejection ? (
            <Form.Item name="result" label="检验结论" rules={[{ required: true, message: '请选择检验结论' }]}>
              <AppSelect options={[{ value: '合格', label: '合格' }, { value: '不合格', label: '不合格' }]} />
            </Form.Item>
          ) : null}
          <Form.Item
            name="note"
            label={rejection ? reason.label : example.reason ? '办理说明' : '办理说明（选填）'}
            rules={[{ required: rejection || Boolean(example.reason), whitespace: true, message: rejection ? '请填写退回原因' : '请填写办理说明' }]}
          >
            <BusinessTextArea />
          </Form.Item>
          {issue ? <Alert type="warning" showIcon message={issue} /> : null}
          <Button type="primary" htmlType="submit">{rejection ? '提交退回样例' : '提交办理样例'}</Button>
        </Form>
      )}
    </>
  )
  return inline ? content : <AppModal title="任务办理示例" open onCancel={onClose} footer={null} destroyOnHidden>{content}</AppModal>
}

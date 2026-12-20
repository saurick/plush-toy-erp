import React, { useState } from 'react'
import { Alert, Form, Input, Radio, Space, Tag } from 'antd'
import BusinessModal from '../business-list/BusinessModal.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'

const results = { approve: '已批准', reject: '已驳回', withdraw: '已撤回' }

export default function ProductionPlanReviewModal({ order, canApprove, canWithdraw, onSubmit, onCancel, loading }) {
  const [form] = Form.useForm()
  const [decision, setDecision] = useState('approve')
  const review = order.plan_review
  const pending = !review.decision
  const action = pending && (canApprove ? decision : canWithdraw ? 'withdraw' : '')
  const sectionNavigation = review.materials.length > 2 && Boolean(action || review.decision)
  const save = async () => {
    if (!action) return onCancel()
    const { reason } = await form.validateFields()
    await onSubmit({ production_order_item_id: review.item_id, review_action: action, reason: reason.trim() })
  }
  return (
    <BusinessModal
      open
      title="在制变更核对"
      width={820}
      form={form}
      sectionNavigation={sectionNavigation}
      onCancel={onCancel}
      okText={action === 'approve' ? '批准并复查齐套' : action === 'reject' ? '驳回申请' : action === 'withdraw' ? '撤回申请' : '关闭'}
      confirmLoading={loading}
      onOk={save}
    >
      <BusinessForm form={form} layout="vertical">
        <BusinessFormSection title="变更与物料" showHeading={sectionNavigation} layout="content">
          <Space wrap>
            <strong>{order.order_no}</strong>
            <Tag color={pending ? 'gold' : 'blue'}>{results[review.decision] || '待生产经理审批'}</Tag>
            <span>计划 {review.old_quantity} → {review.target_quantity}</span>
            <span>已安排 {review.committed_quantity}</span>
            <span>净收仓 {review.completed_quantity}</span>
            <span>调整后待安排 {review.remaining_quantity}</span>
          </Space>
          <p>申请原因 {review.reason}</p>
          {review.materials.map((line) => (
            <Form.Item key={line.requirement_id} label={`${line.material_name}${line.requirement_id === review.requirement_id ? ` → ${review.replacement_name}` : ''}（${line.unit_name}）`}>
              <Space wrap>
                <span>销售单关联已购 {line.ordered ?? '无关联'}</span>
                <span>已领及委外发料 {line.issued}</span>
                <span>领料草稿 {line.reserved}</span>
                <span>调整后需求 {line.required}</span>
                <strong>待领 {line.remaining}</strong>
              </Space>
            </Form.Item>
          ))}
          <Alert type="info" showIcon message="采购数量按原销售单和原料汇总，不抵扣可领库存。已投入批次和原领料保留，批准后按新版本核对齐套。" />
        </BusinessFormSection>
        {action || review.decision ? (
          <BusinessFormSection title="办理" showHeading={sectionNavigation} layout="content">
            {canApprove && pending && (
              <Form.Item label="办理决定">
                <Radio.Group
                  value={decision}
                  onChange={(e) => setDecision(e.target.value)}
                  options={[{ value: 'approve', label: '批准' }, { value: 'reject', label: '驳回' }]}
                />
              </Form.Item>
            )}
            {action ? (
              <Form.Item name="reason" label="办理意见" rules={[{ required: true, whitespace: true, message: '请填写办理意见' }]}>
                <Input.TextArea maxLength={255} rows={2} />
              </Form.Item>
            ) : null}
            {review.decision && <p>办理意见 {review.decision_note}</p>}
          </BusinessFormSection>
        ) : null}
      </BusinessForm>
    </BusinessModal>
  )
}

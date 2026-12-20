import React, { useId, useRef, useState } from 'react'
import { CheckCircleOutlined, InfoCircleOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Flex, Form, Input, Typography } from 'antd'
import ClipboardCopyButton from '@/common/components/feedback/ClipboardCopyButton.jsx'
import { RpcMethod } from '@/common/consts/rpcMethods.generated.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import { getAdminAccountName } from '../../utils/adminIdentity.mjs'
import { adminPasswordPolicyRule, generateAdminPassword } from '../../utils/adminPasswordPolicy.mjs'
import { ADMIN_ACCOUNT_STATUS, getAdminAccountStatus } from '../../utils/permissionCenterSearch.mjs'

const { Text } = Typography

export default function EmployeePasswordReset({
  admin, superAdmin, inputProps, adminRpc, saving, setSaving, onClose, onReset,
}) {
  const [form] = Form.useForm()
  const fieldId = useId()
  const input = useRef(null)
  const pending = useRef(false)
  const [source, setSource] = useState('')
  const [failure, setFailure] = useState('')
  const [confirmed, setConfirmed] = useState('')
  const password = Form.useWatch('password', form)
  const demoPassword = import.meta.env.DEV && superAdmin && admin?.username?.startsWith('demo_')
    ? '12345678'
    : ''

  const close = () => {
    if (pending.current) return
    form.resetFields()
    setSource('')
    setFailure('')
    setConfirmed('')
    onClose()
    if (confirmed) onReset()
  }

  const fill = (value, origin) => {
    // 重建字段，防止新密码沿用上一个值的明文显示状态。
    form.resetFields(['password'])
    form.setFieldsValue({ password: value })
    setSource(origin)
    setFailure('')
  }

  const generate = () => {
    try {
      fill(generateAdminPassword(), 'random')
    } catch {
      setFailure('当前浏览器无法生成随机密码，请手动输入新密码。')
    }
  }

  const submit = async (values) => {
    const status = getAdminAccountStatus(admin)
    if (
      pending.current || saving || confirmed || !admin?.id ||
      !status || status === ADMIN_ACCOUNT_STATUS.REVOKED || admin.is_super_admin
    ) return
    pending.current = true
    setSaving(true)
    setFailure('')
    try {
      // 最终密码可能已经被改写，审计按管理员指定的值办理。
      await adminRpc.call(RpcMethod.admin.RESET_PASSWORD, { id: admin.id, password: values.password })
      form.resetFields()
      setConfirmed(values.password)
    } catch (error) {
      setFailure(error?.isNetworkError || error?.isInvalidResponse
        ? '暂时无法确认密码是否已重置，请先核对系统操作记录。'
        : getActionErrorMessage(error, '重置员工账号密码'))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <BusinessFormModal
      size="confirm"
      form={form}
      open={Boolean(admin)}
      title={confirmed ? '重置成功' : '重置密码'}
      onCancel={close}
      onOk={confirmed ? close : () => form.submit()}
      okText="确认重置"
      cancelText="取消"
      okButtonProps={{ disabled: saving || !password }}
      confirmLoading={saving}
      maskClosable={!confirmed}
      footer={confirmed ? <Button type="primary" onClick={close}>完成</Button> : undefined}
      afterOpenChange={(open) => { if (open) input.current?.focus() }}
      forceRender
    >
      <Flex wrap align="baseline" gap="small" className="break-all">
        <Text strong className="text-base">{getAdminAccountName(admin)}</Text>
        <span className="text-[color:var(--erp-text-muted)]">{admin?.username}</span>
      </Flex>
      <BusinessForm
        form={form}
        name="admin-password-reset"
        className="erp-business-action-form"
        layout="vertical"
        disabled={saving}
        onFinish={submit}
        onValuesChange={() => {
          setSource('')
          setFailure('')
        }}
        scrollToFirstError={{ focus: true }}
      >
        <Flex vertical gap="small" className="min-w-0">
          {confirmed && (
            <span role="status" className="text-[color:var(--erp-visual-success-text)]">
              <CheckCircleOutlined /> 密码已重置，所有设备已退出登录。
            </span>
          )}
          <Flex wrap justify="space-between" align="center" gap="small">
            <span>
              {!confirmed && <Text type="danger" aria-hidden="true">* </Text>}
              <label htmlFor={fieldId}><Text strong>新密码</Text></label>
            </span>
            {confirmed ? (
              <ClipboardCopyButton
                label="密码"
                text={confirmed}
                preserveWhitespace
                showLabel
                autoFocus
                failureMessage="复制失败，请显示密码后手动复制。"
              />
            ) : superAdmin && (
              <Flex wrap align="center">
                {demoPassword && (
                  <Button size="small" type="text" onClick={() => fill(demoPassword, 'demo')}>
                    填入 {demoPassword}
                  </Button>
                )}
                <Button size="small" type="link" icon={<ReloadOutlined />} onClick={generate}>
                  {source === 'random' ? '重新生成' : '生成临时密码'}
                </Button>
              </Flex>
            )}
          </Flex>
          {confirmed ? (
            <Input.Password {...inputProps} id={fieldId} value={confirmed} readOnly />
          ) : (
            <Form.Item
              name="password"
              rules={[
                { required: true, message: '请输入新密码' },
                adminPasswordPolicyRule(),
              ]}
            >
              <Input.Password
                {...inputProps}
                id={fieldId}
                ref={input}
                aria-required="true"
                autoFocus={Boolean(source)}
              />
            </Form.Item>
          )}
          {failure ? <Alert type="error" message={failure} showIcon /> : source && !confirmed && (
            <span className="text-[color:var(--erp-text-muted)]" role="status">
              已填入{source === 'random' ? '临时' : '演示'}密码，确认后生效。
            </span>
          )}
          <span className="text-[color:var(--erp-text-muted)]">
            {confirmed
              ? '关闭后无法再次查看。请交给本人，并提醒登录后修改。'
              : <><InfoCircleOutlined /> 重置后，该员工将在所有设备上退出登录。</>}
          </span>
        </Flex>
      </BusinessForm>
    </BusinessFormModal>
  )
}

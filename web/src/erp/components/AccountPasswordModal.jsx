import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Form, Input } from 'antd'
import { useLocation, useNavigate } from 'react-router-dom'
import { RpcDomain, RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import { AUTH_SCOPE, getLoginPath, getToken, logout } from '@/common/auth/auth'
import { RpcErrorCode } from '@/common/consts/errorCodes'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { JsonRpc } from '@/common/utils/jsonRpc'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { accountRequestSignal } from '@/common/api/accountSessions.mjs'
import { adminPasswordPolicyRule } from '../utils/adminPasswordPolicy.mjs'
import { isMutationResultUnknown } from '../utils/mutationAttempt.mjs'
import { mobileBusinessRole } from '../utils/businessTaskRoute.mjs'
import BusinessForm from './business-list/BusinessForm.jsx'

const accountRpc = new JsonRpc({ url: RpcDomain.ADMIN, basePath: ADMIN_BASE_PATH })

export function AccountPasswordForm({ children, busyRef, autoFocus = false, onReauthenticate }) {
  const [form] = Form.useForm()
  const navigate = useNavigate()
  const location = useLocation()
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const localBusy = useRef(false)
  const savingRef = busyRef || localBusy
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const changePassword = async ({ old_password, new_password }) => {
    if (savingRef.current) return
    const requestToken = getToken(AUTH_SCOPE.ADMIN)
    savingRef.current = true
    setSaving(true)
    setFailure('')
    setUncertain(false)
    try {
      await accountRpc.call(RpcMethod.admin.CHANGE_PASSWORD, { old_password, new_password }, { signal: accountRequestSignal() })
      if (!mountedRef.current || getToken(AUTH_SCOPE.ADMIN) !== requestToken) {
        return
      }
      form.resetFields()
      logout(AUTH_SCOPE.ADMIN)
      message.success('密码已修改，请使用新密码重新登录')
      const role = mobileBusinessRole(location.pathname)
      navigate(getLoginPath(AUTH_SCOPE.ADMIN), {
        replace: true,
        ...(role ? { state: { from: { pathname: `/m/${role}/tasks` } } } : {}),
      })
    } catch (error) {
      if (!mountedRef.current || getToken(AUTH_SCOPE.ADMIN) !== requestToken) {
        return
      }
      if (Number(error?.code) === RpcErrorCode.AUTH_INVALID_PASSWORD) {
        form.setFields([{ name: 'old_password', errors: ['旧密码不正确'] }])
      } else {
        const unknown = isMutationResultUnknown(error)
        setUncertain(unknown)
        setFailure(
          unknown
            ? '未能确认密码是否修改成功，请重新登录确认；若旧密码不可用，请尝试新密码。'
            : getActionErrorMessage(error, '修改密码')
        )
      }
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }

  const reauthenticate = async () => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      await onReauthenticate()
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }
  const fields = (
    <>
      <p>修改后，所有设备上的当前登录都会失效。</p>
      {failure ? (
        <Alert
          type="error"
          showIcon
          message={failure}
          action={uncertain && onReauthenticate ? <Button disabled={saving} onClick={reauthenticate}>重新登录</Button> : undefined}
        />
      ) : null}
      <BusinessForm
        form={form}
        name="account-password"
        layout="vertical"
        onFinish={changePassword}
        disabled={saving}
      >
        <Form.Item
          label="旧密码"
          name="old_password"
          rules={[{ required: true, message: '请输入旧密码' }]}
        >
          <Input.Password autoComplete="current-password" autoFocus={autoFocus} />
        </Form.Item>
        <Form.Item
          label="新密码"
          name="new_password"
          dependencies={['old_password']}
          rules={[
            { required: true, message: '请输入新密码' },
            adminPasswordPolicyRule(),
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                value && value === getFieldValue('old_password')
                  ? Promise.reject(new Error('新密码不能与旧密码相同'))
                  : Promise.resolve(),
            }),
          ]}
        >
          <Input.Password
            autoComplete="new-password"
            placeholder="8 到 20 位"
          />
        </Form.Item>
        <Form.Item
          label="确认新密码"
          name="confirm_password"
          dependencies={['new_password']}
          rules={[
            { required: true, message: '请再次输入新密码' },
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                value && value !== getFieldValue('new_password')
                  ? Promise.reject(new Error('两次输入的新密码不一致'))
                  : Promise.resolve(),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </BusinessForm>
      {onReauthenticate && <p>忘记旧密码？请联系管理员重置。</p>}
    </>
  )
  return children({ fields, saving, submit: () => form.submit() })
}

export default function AccountPasswordModal({ onClose }) {
  return (
    <AccountPasswordForm autoFocus>
      {({ fields, saving, submit }) => (
        <BusinessModal
          className="erp-account-password-modal"
          title="修改密码"
          open
          centered
          size="confirm"
          onCancel={() => { if (!saving) onClose() }}
          onOk={submit}
          okText="修改并重新登录"
          cancelText="取消"
          confirmLoading={saving}
          cancelButtonProps={{ disabled: saving }}
          closable={!saving}
          keyboard={!saving}
          maskClosable={!saving}
        >
          {fields}
        </BusinessModal>
      )}
    </AccountPasswordForm>
  )
}

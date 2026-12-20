import React from 'react'
import { Alert, Button } from 'antd'
import { PermissionChecklist } from './PermissionChecklist.jsx'
import { constrainRolePermissionSelection } from '../../utils/rolePermissionPolicy.mjs'
import './role-permission-policy.css'

export function RolePermissionPolicyPanel({
  role,
  policy,
  children,
  ...checklist
}) {
  return (
    <PermissionChecklist
      {...checklist}
      allowed={policy.allowed}
      disabled={checklist.disabled || policy.outside.length > 0}
    >
      {children}
      {policy.registered && policy.outside.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message="当前配置包含不可分配的功能"
          description={`有 ${policy.outside.length} 项功能超出业务权限范围，移除后才能保存。`}
          action={
            <Button
              disabled={checklist.disabled}
              onClick={() =>
                checklist.onChange(
                  constrainRolePermissionSelection(role, checklist.value),
                  '移除不可分配功能'
                )
              }
            >
              移除不可分配功能
            </Button>
          }
        />
      )}
    </PermissionChecklist>
  )
}

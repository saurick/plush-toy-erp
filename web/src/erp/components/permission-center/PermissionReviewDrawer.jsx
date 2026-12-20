import React from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import {
  MinusCircleOutlined,
  PlusCircleOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import { getPermissionLabel } from '../../utils/permissionCenterAccess.mjs'
import { isSensitivePermission } from '../../utils/permissionMatrix.mjs'
import { describeWarehouseScope } from './permissionCenterModel.mjs'

export default function PermissionReviewDrawer({
  open,
  onClose,
  roleName,
  accountCount,
  changes,
  permissionDetailMap,
  history,
  savedScope,
  draftScope,
  scopeOptions,
  scopeDirty,
  scopeInvalid,
  onRevert,
  onRevertScope,
  onReset,
  onSave,
  saveDisabled,
  disabled,
  saving,
}) {
  const added = [...changes.values()].filter((item) => item.added).length
  const hasChanges = changes.size > 0 || scopeDirty
  const label = (key) => getPermissionLabel(permissionDetailMap, key)
  const changeSource = ({ triggerKey, reason, added }) => {
    if (!reason) return '与最新岗位设置不同，请核对'
    if (!triggerKey) return reason
    return added
      ? `勾选「${label(triggerKey)}」时自动补齐入口`
      : `关闭「${label(triggerKey)}」时自动取消本页独有操作`
  }
  return (
    <AppDrawer
      sidePanel={{ purpose: 'permission-review' }}
      title={
        <Space wrap>
          <span>本次岗位调整 · {roleName}</span>
          <Tag color={hasChanges ? 'orange' : 'default'}>
            {saving ? '正在保存' : hasChanges ? '未保存' : '无改动'}
          </Tag>
        </Space>
      }
      open={open}
      width="min(560px, var(--erp-overlay-width, 100vw))"
      closable={!saving}
      keyboard={!saving}
      maskClosable={!saving}
      onClose={onClose}
      destroyOnHidden
      footer={
        <div className="erp-role-review__actions">
          <Button disabled={saving} onClick={onClose}>继续编辑</Button>
          <Button
            type="primary"
            disabled={saveDisabled}
            loading={saving}
            onClick={onSave}
          >
            确认保存
          </Button>
        </div>
      }
    >
      <div className="erp-role-review">
        <div className="erp-role-review__summary">
          <div>
            新增<strong>+{added}</strong>
          </div>
          <div>
            撤销<strong>−{changes.size - added}</strong>
          </div>
          {accountCount != null && (
            <div>
              关联账号<strong>{accountCount}</strong>
            </div>
          )}
          <Button
            size="small"
            icon={<UndoOutlined aria-hidden="true" />}
            disabled={disabled || !hasChanges}
            onClick={onReset}
          >
            撤销全部
          </Button>
        </div>
        <BusinessFormSection title={`功能差异 · ${changes.size} 项`} layout="content">
          {!changes.size && <Typography.Text type="secondary">暂无功能差异</Typography.Text>}
          {[...changes.values()].map((change) => {
            const { key, added } = change
            const Icon = added ? PlusCircleOutlined : MinusCircleOutlined
            return (
              <div className="erp-role-review__change" key={key}>
                <Icon aria-label={added ? '新增' : '撤销'} />
                <div>
                  <strong>{label(key)}</strong>
                  {isSensitivePermission(permissionDetailMap.get(key)) && (
                    <Tag color="orange">敏感操作</Tag>
                  )}
                  <div>
                    <Typography.Text type="secondary">
                      {added ? '未选 → 已选' : '已选 → 未选'} · {changeSource(change)}
                    </Typography.Text>
                  </div>
                </div>
                <Button
                  size="small"
                  aria-label={`撤销调整：${label(key)}`}
                  onClick={() => onRevert(change)}
                  disabled={disabled}
                >
                  撤销
                </Button>
              </div>
            )
          })}
        </BusinessFormSection>
        <BusinessFormSection title="仓库数据范围" layout="content">
          <dl className="erp-role-review__scope">
            <dt>已保存</dt>
            <dd>{describeWarehouseScope(savedScope, scopeOptions)}</dd>
            {scopeDirty && (
              <>
                <dt>当前草稿</dt>
                <dd><strong>{describeWarehouseScope(draftScope, scopeOptions)}</strong></dd>
              </>
            )}
          </dl>
          {scopeInvalid && (
            <Typography.Text type="danger" role="alert">
              请先在数据范围中选择至少一个仓库。
            </Typography.Text>
          )}
          {scopeDirty && (
            <Button size="small" disabled={disabled} onClick={onRevertScope}>
              撤销范围调整
            </Button>
          )}
        </BusinessFormSection>
        {history.length > 0 && (
          <details
            open={history.some((batch) =>
              batch.some((edit) => edit.triggerKey)
            )}
          >
            <summary>本次操作记录（{history.length}）</summary>
            <ol>
              {history.map((batch, index) => (
                <li key={index}>
                  {batch.map((edit) => (
                    <div key={edit.key}>
                      {edit.added ? '勾选' : '取消'}
                      {label(edit.key)} · {changeSource(edit)}
                    </div>
                  ))}
                </li>
              ))}
            </ol>
          </details>
        )}
        <BusinessFormSection title="影响范围" layout="content">
          <Typography.Text type="secondary">
            员工兼岗时会合并各岗位的权限。实际能否办理还取决于数据范围、审批责任和单据状态。
          </Typography.Text>
        </BusinessFormSection>
      </div>
    </AppDrawer>
  )
}

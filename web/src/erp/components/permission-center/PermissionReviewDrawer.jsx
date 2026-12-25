import React from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import {
  MinusCircleOutlined,
  PlusCircleOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { BusinessStateText } from '../business-list/BusinessEventMark.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import { getPermissionLabel } from '../../utils/permissionCenterAccess.mjs'
import { isSensitivePermission } from '../../utils/permissionMatrix.mjs'
import { describeWarehouseScope, MANUAL_PERMISSION_EDIT } from './permissionCenterModel.mjs'

export default function PermissionReviewDrawer({
  open,
  onClose,
  roleName,
  accountCount,
  changes,
  permissionDetailMap,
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
  const items = [...changes.values()]
  const addedCount = items.filter((item) => item.added).length
  const hasChanges = changes.size > 0 || scopeDirty
  const label = (key) => getPermissionLabel(permissionDetailMap, key)
  const changeSource = ({ triggerKey, reason, added }) => {
    if (!reason) return '与最新岗位设置不同，请核对'
    if (!triggerKey) return reason === MANUAL_PERMISSION_EDIT ? null : reason
    return added
      ? `勾选「${label(triggerKey)}」时自动补齐入口`
      : `关闭「${label(triggerKey)}」时自动取消本页独有操作`
  }
  return (
    <AppPanel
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
        {changes.size > 0 && (
          <div className="erp-role-review__summary" role="status">
            <span>新增 <strong>{addedCount}</strong> 项</span>
            <span>撤销 <strong>{changes.size - addedCount}</strong> 项</span>
            {scopeDirty && <strong>仓库范围已改</strong>}
            <Button
              size="small"
              icon={<UndoOutlined aria-hidden="true" />}
              disabled={disabled}
              onClick={onReset}
            >
              全部还原
            </Button>
          </div>
        )}
        {changes.size > 0 ? (
          <ul className="erp-role-review__changes" aria-label="功能差异">
            {items.map((change) => {
              const { key, added } = change
              const Icon = added ? PlusCircleOutlined : MinusCircleOutlined
              const source = changeSource(change)
              return (
                <li className="erp-role-review__change" key={key}>
                  <BusinessStateText tone={added ? 'success' : 'danger'}>
                    <Icon aria-hidden="true" /> {added ? '新增' : '撤销'}
                  </BusinessStateText>
                  <div>
                    <div className="erp-role-review__name">
                      <strong>{label(key)}</strong>
                      {isSensitivePermission(permissionDetailMap.get(key)) && (
                        <Tag color="orange">敏感操作</Tag>
                      )}
                    </div>
                    {source && <div className="erp-role-review__note">{source}</div>}
                  </div>
                  <Button
                    size="small"
                    aria-label={`还原：${label(key)}`}
                    onClick={() => onRevert(change)}
                    disabled={disabled}
                  >
                    还原
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : (
          <span>{scopeDirty ? '仅调整仓库范围，功能权限未变' : '暂无功能差异'}</span>
        )}
        <BusinessFormSection title="影响范围" layout="content">
          <dl className="erp-role-review__scope">
            {accountCount != null && (
              <>
                <dt>关联账号</dt>
                <dd>{accountCount} 个</dd>
              </>
            )}
            <dt>仓库数据范围</dt>
            <dd>
              {scopeDirty ? (
                <dl className="erp-role-review__scope">
                  <dt>已保存</dt>
                  <dd>{describeWarehouseScope(savedScope, scopeOptions)}</dd>
                  <dt>调整后</dt>
                  <dd><strong>{describeWarehouseScope(draftScope, scopeOptions)}</strong></dd>
                </dl>
              ) : (
                <>{describeWarehouseScope(savedScope, scopeOptions)}（未变）</>
              )}
            </dd>
          </dl>
          {scopeInvalid && (
            <Typography.Text type="danger" role="alert">
              请先在数据范围中选择至少一个仓库。
            </Typography.Text>
          )}
          {scopeDirty && (
            <Button size="small" disabled={disabled} onClick={onRevertScope}>
              还原仓库范围
            </Button>
          )}
          <span className="erp-role-review__note">
            兼岗员工仍可使用其他岗位授予的权限。实际办理还受数据范围、审批责任和单据状态限制。
          </span>
        </BusinessFormSection>
        <div className="erp-role-review__note">
          保存后可查「系统操作记录」→「岗位设置变更」
        </div>
      </div>
    </AppPanel>
  )
}

import React from 'react'
import { Space, Tag, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import BusinessActionRelations from './flow-state/BusinessActionRelations.jsx'
import { WorkbenchEmpty } from './WorkbenchPattern.jsx'

const { Text } = Typography
const statusColor = (status) =>
  status === '可用' ? 'green' : status === '受限' ? 'orange' : undefined

export default function DevRoleResponsibilityGraph({
  model,
  selectedKey,
  actionKey,
  onSelect,
  onSelectAction,
  onViewRole,
  onOpenRole,
  onOpenChain,
}) {
  const selected =
    model.duties.find((duty) => duty.key === selectedKey) || model.duties[0]
  return (
    <div className="erp-dev-role-responsibilities">
      <div className="erp-dev-role-responsibilities__layout">
        <section
          className="erp-dev-role-responsibilities__duties"
          aria-label="岗位与业务职责"
        >
          {model.roles.map((role) => (
            <section
              key={role.key}
              className="erp-dev-role-responsibilities__role"
            >
              <div className="erp-dev-role-responsibilities__heading">
                <Text strong>{role.name}</Text>
                <Text type="secondary">{role.activeAccounts} 个启用账号</Text>
              </div>
              <Text type="secondary">
                {role.policy.registered
                  ? `预设功能 · ${role.defaults.length} 项`
                  : '未登记职责模板，请在明细核对已授予功能'}
              </Text>
              <div className="erp-dev-role-responsibilities__nodes">
                {role.duties.map((duty) => (
                  <button
                    key={duty.key}
                    type="button"
                    aria-pressed={selected?.key === duty.key}
                    className="erp-dev-role-responsibilities__node"
                    onClick={() => onSelect(duty.key)}
                  >
                    <span>{duty.label}</span>
                    <small>{duty.actions.length} 个关联动作</small>
                  </button>
                ))}
              </div>
              {!role.duties.length ? (
                <Text type="secondary">
                  当前范围没有登记的业务链动作，可在明细核对中查看功能。
                </Text>
              ) : null}
              {role.additional.length ? (
                <div className="erp-dev-role-responsibilities__optional">
                  <Text type="secondary">另外授权</Text>
                  {role.additional.map((item) => (
                    <div key={item.key}>
                      <span>{item.label}</span>
                      <Tag color={statusColor(item.status)}>{item.status}</Tag>
                    </div>
                  ))}
                </div>
              ) : null}
              <section className="erp-dev-role-responsibilities__core">
                <h3>预设功能差异</h3>
                {role.defaults.every((item) => item.status === '可用') && <Text type="secondary">没有预设功能差异</Text>}
                {role.defaults.filter((item) => item.status !== '可用').map((item) => (
                  <div key={item.key}>
                    <span>{item.label}</span>
                    <Tag color={statusColor(item.status)}>{item.status}</Tag>
                  </div>
                ))}
              </section>
              <Space wrap>
                <ToolbarButton onClick={() => onViewRole(role.key)}>
                  查看岗位功能
                </ToolbarButton>
                <ToolbarButton onClick={() => onOpenRole(role.key)}>
                  配置此岗位
                </ToolbarButton>
              </Space>
            </section>
          ))}
        </section>
        <section
          className="erp-dev-role-responsibilities__detail"
          aria-label="职责关联详情"
        >
          {selected ? (
            <>
              <div className="erp-dev-role-responsibilities__heading">
                <Text strong>{selected.label}</Text>
                <ToolbarButton
                  onClick={() => onOpenChain(selected, actionKey)}
                >
                  打开业务链路
                </ToolbarButton>
              </div>
              <Text type="secondary">
                标准职责与办理条件；当前单据的责任人、审批设置仍由业务规则确定。
              </Text>
              <BusinessActionRelations
                actions={selected.actions}
                selectedKey={actionKey}
                onSelect={onSelectAction}
              />
            </>
          ) : (
            <WorkbenchEmpty title="当前范围没有关联动作" />
          )}
        </section>
      </div>
      <section
        className="erp-dev-role-responsibilities__gaps"
        aria-label="职责配置检查"
      >
        <Text strong>
          全部岗位职责检查 ·{' '}
          {model.gaps.length
            ? `${model.gaps.length} 个岗位需核对`
            : '未发现岗位配置缺口'}
        </Text>
        <p>
          检查全部已登记岗位的启用、账号分配和当前授权。未选用预设功能不算配置缺口；审批责任请在依据中查看。
        </p>
        {model.gaps.map((gap) => (
          <div key={gap.key}>
            <ToolbarButton size="small" onClick={() => onViewRole(gap.key)}>
              {gap.name}
            </ToolbarButton>
            <span>{gap.reasons.join('；')}</span>
          </div>
        ))}
      </section>
    </div>
  )
}

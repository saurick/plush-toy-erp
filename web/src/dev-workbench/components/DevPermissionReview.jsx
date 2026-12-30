import React, { useMemo } from 'react'
import { Typography } from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ConnectionStroke } from '@/common/components/diagram/DiagramConnections.jsx'
import FilterChip from '@/common/components/navigation/FilterChip'
import Table from '@/common/components/table/AppTable'
import FormulaRefBadge from './FormulaRefBadge.jsx'
import FormulaDiagram, { stepLegend } from './flow-state/FormulaDiagram.jsx'
import { getPermissionCenterRoleKey } from '../../erp/utils/permissionCenterAccess.mjs'
import { getRoleWarehouseScope } from '../config/devPermissionRelationshipGraph.mjs'
import { useFormulaWidth } from './flow-state/BusinessFormulaCharts.jsx'
import { useWorkbenchPagination } from '../config/devPagination.mjs'
import {
  reviewPermissions,
  reviewCategories,
} from '../config/devPermissionReview.mjs'
import { WorkbenchEmpty } from './WorkbenchPattern.jsx'

function PermissionGates({ context, permissions, rows, items }) {
  const registered = new Set(permissions.map((item) => item.permission_key).filter(Boolean))
  const roles = context.roles.filter((role) => !role.disabled)
  const activeRoles = new Set(roles.map(getPermissionCenterRoleKey))
  const decisions = rows.filter((row) => row.kind === 'permission' && activeRoles.has(row.roleKey) && registered.has(row.permissionKey))
  const granted = new Set(decisions.filter((row) => ['已生效', '受限'].includes(row.status)).map((row) => row.permissionKey))
  const effective = new Set(decisions.filter((row) => row.status === '已生效').map((row) => row.permissionKey))
  const ready = context.ready && !context.blocked && !context.special
  const known = ready && registered.size > 0 && activeRoles.size > 0 &&
    decisions.length === registered.size * activeRoles.size && !decisions.some((row) => row.status === '待核对')
  const scope = roles.length === 1 ? getRoleWarehouseScope(roles[0]) : '按岗位核对'
  const nodes = [
    ['1. 角色权限集', known ? `已授权 ${granted.size} / ${registered.size}` : '授权待核对'],
    ['2. 仓库数据范围', ready ? scope : '范围待核对'],
    ['3. 单据状态与领域守卫', '前置状态与 DMN 规则'],
    ['4. 职责与人工复核', ready ? `待核对 ${items.length} 项` : '核对依据不足'],
  ]
  return (
    <div className="erp-business-formulas__chart">
      <FormulaDiagram title="有效办理能力的四项条件" notation="flowchart" connections={stepLegend(nodes.map(([label]) => label), '依次核对')}>
        <PermissionSteps nodes={nodes} />
      </FormulaDiagram>
      <p>
        {known && <>按岗去重已生效 {effective.size} 项。{context.projectionOnly && '多岗并集仅供核对。'}</>}
        箭头表示依次核对，适用条件须同时满足。待核对项含敏感权限与候选项，具体单据和指派仍由服务端校验。
      </p>
    </div>
  )
}

function PermissionSteps({ nodes }) {
  const [ref, width] = useFormulaWidth()
  const vertical = width < 740
  const step = vertical ? 80 : width / 4
  const box = vertical ? width - 4 : step - 26
  return (
    <div className="erp-business-formulas__chart" ref={ref}>
      {width > 0 && (
        <svg viewBox={`0 0 ${width} ${vertical ? 302 : 62}`} role="img" aria-label={nodes.map((node) => node.join(' ')).join('，')} fontSize="13">
          {nodes.map(([label, detail], i) => (
            <g key={label} data-graph-node={String(i)} transform={`translate(${vertical ? 2 : 13 + i * step} ${vertical ? 2 + i * step : 2})`}>
              <rect width={box} height="58" rx="6" fill="var(--erp-surface-bg-soft)" stroke="var(--erp-border)" />
              <text x={box / 2} y="23" textAnchor="middle" fill="var(--erp-text)" fontWeight="600">{label}</text>
              <text x={box / 2} y="44" textAnchor="middle" fill="var(--erp-primary)">{detail}</text>
              {i < 3 && (
                <g transform={vertical ? `translate(${box / 2} 60) rotate(90)` : `translate(${box + 4} 29)`}>
                  <ConnectionStroke
                    edgeKey={String(i)}
                    d="M0 0H17L11 -5M17 0L11 5"
                    fill="none"
                    stroke="var(--erp-primary)"
                    strokeWidth="2"
                  />
                </g>
              )}
            </g>
          ))}
        </svg>
      )}
    </div>
  )
}

export default function DevPermissionReview({
  diagram,
  context,
  permissions,
  rows,
  category,
  onCategory,
  onEvidence,
}) {
  const items = useMemo(
    () => reviewPermissions(context, permissions, rows),
    [context, permissions, rows]
  )
  const matches = category
    ? items.filter((item) => item.category === category)
    : items
  const pagination = useWorkbenchPagination(matches.length, category)
  return (
    <section
      className="erp-permission-relationship__tab-panel"
      aria-label="职责与权限差异"
    >
      <div className="erp-permission-relationship__section-head">
        <Typography.Text>
          逐岗核对办理要求。敏感权限和候选项需人工确认，不自动调整授权。
        </Typography.Text>
        <FormulaRefBadge modelTopic="effective-capability" label="权限公式" />
      </div>
      {diagram ? (
        <PermissionGates context={context} permissions={permissions} rows={rows} items={items} />
      ) : (
        <>
          <div className="erp-dev-permission-lookups">
            {['', ...reviewCategories].map((key) => (
              <FilterChip
                key={key}
                selected={category === key}
                onClick={() => onCategory(key)}
                count={
                  key
                    ? items.filter((item) => item.category === key).length
                    : items.length
                }
              >
                {key || '全部'}
              </FilterChip>
            ))}
          </div>
          {matches.length ? (
            <Table
              size="small"
              rowKey="key"
              dataSource={matches}
              onRow={(item) => item.permissionKey
                ? recordRowAction((trigger) => onEvidence(item.permissionKey, trigger), { title: '查证权限依据' })
                : {}}
              pagination={pagination}
              scroll={{ x: 740 }}
              columns={[
                { title: '核对项', dataIndex: 'category', width: 135 },
                { title: '岗位', dataIndex: 'source', width: 135 },
                { title: '事项或功能', dataIndex: 'label' },
                { title: '核对依据', dataIndex: 'reason' },
              ]}
            />
          ) : (
            <WorkbenchEmpty title="当前范围未发现对应核对项" />
          )}
        </>
      )}
    </section>
  )
}

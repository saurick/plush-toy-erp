import { Fragment, useId, useState } from 'react'
import { SafetyCertificateOutlined } from '@ant-design/icons'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ReadingSwitch } from '../../components/WorkbenchReadingViews.jsx'
import { Slice } from './ModelParts.jsx'

const VIEW_OPTIONS = Object.freeze([
  { value: 'topology', label: '1:1 映射拓扑' },
  { value: 'table', label: '六维落点明细表' },
])

const FIVE_TUPLE_SLOTS = Object.freeze([
  ['input', 'In'],
  ['guard', 'Guard'],
  ['execution', 'Exec'],
  ['commit', 'Commit'],
  ['output', 'Out'],
])

function uniqueList(items) {
  return [...new Set(items.filter(Boolean))]
}

function truncateLabel(text, max = 16) {
  const value = String(text || '')
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

// 仅在分隔符后插入断行机会，防止代码标识符或路由末端被切成 1–2 个字母孤行。
function formatBreakableCode(text) {
  const value = String(text || '')
  const parts = value.split(/([./:_])/u)
  return parts.map((part, index) => (
    /^[./:_]$/u.test(part)
      ? <Fragment key={`${index}-${part}`}>{part}<wbr /></Fragment>
      : <Fragment key={`${index}-${part}`}>{part}</Fragment>
  ))
}

function accessConstraint({ anyOf, required, sourcePermissions, condition }, rbac) {
  const single = anyOf.length === 1
  if (single && !required.length && !sourcePermissions.length && !condition &&
    rbac.some(({ code }) => code === anyOf[0])) return ''
  return [
    anyOf.length && (single ? `需 ${anyOf[0]}` : `任选其一：${anyOf.join(' 或 ')}`),
    required.length && `另需 ${required.join('、')}`,
    sourcePermissions.length && `来源读取 ${sourcePermissions.join('、')}`,
    condition,
  ].filter(Boolean).join('，')
}

function buildBindingSections(binding, members) {
  const { erpEntry, rbac, rpc, goTarget, storage, verification, trigger, access = [] } = binding
  const related = verification.relatedProcess
  const memberValues = (read) =>
    members
      .filter((part) => part.action)
      .flatMap((part) => read(part.binding).map((value) => `${part.label} · ${value}`))

  const pages = erpEntry.filter(Boolean)
  const rbacItems = uniqueList([
    ...rbac.map(({ label, code }) => `${label || '权限未登记'} · ${code}`),
    ...access.map((item) => accessConstraint(item, rbac)),
    trigger,
    ...memberValues((item) => item.rbac.map((p) => `${p.label} · ${p.code}`)),
  ])
  const rpcItems = uniqueList([
    ...rpc.map((key) => (trigger ? `触发入口 · ${key}` : key)),
    ...memberValues((item) => item.rpc),
  ])
  const goItems = uniqueList([...goTarget, ...memberValues((item) => item.goTarget)])
  const storageItems = uniqueList([
    storage.machineKeys.length && `状态机 · ${storage.machineKeys.join('、')}`,
    storage.factKeys.length && `关联事实 · ${storage.factKeys.join('、')}`,
    `Ent · ${storage.schemas.map((s) => s.table).join('、')}`,
  ])
  const verificationItems = uniqueList([
    verification.ruleIds.join('、'),
    related &&
      `关联流程 · ${related.ruleIds.join('、')} · ${related.count} 项 · ${related.examples.join('、')}`,
    verification.count
      ? `${verification.count} 项具名依据 · ${verification.examples.join('、')}`
      : '未直接登记具名测试',
  ])

  return { pages, rbacItems, rpcItems, goItems, storageItems, verificationItems }
}

function resolveBridgeSemantics(binding, members, contract) {
  const actionMembers = members.filter((part) => part.action)
  const isAction = Boolean(binding.action)
  const isReadOnlyAction = Boolean(isAction && (binding.readOnly || contract?.boundary === 'read_only'))
  const isWriteAction = Boolean(isAction && !isReadOnlyAction)
  const isCarrierGroup = Boolean(!isAction && actionMembers.length > 0)

  if (isWriteAction) {
    return {
      kind: 'action',
      solidEdges: true,
      roleKicker: binding.stage ? '履约工序' : 'V_action 写动作',
      leftMeta: binding.stage ? '场景工序 · 写事务映射' : 'In·Guard·Exec·Commit·Out',
      edgeOneLabel: '办理入口',
      edgeTwoLabel: '写事务',
      lockState: binding.complete ? 'ready' : 'incomplete',
      badge: binding.complete ? '六维落点已齐备' : '待补齐契约落点',
      boundaryText: binding.stage
        ? '履约工序经由 ERP 业务页触发受控写接口，执行状态迁移与在制实表更新。'
        : '写动作节点直接绑定受控 RPC 与领域事务，经由中栏真实 ERP 页面触发。',
      actionMembers,
    }
  }
  if (isReadOnlyAction) {
    return {
      kind: 'read-only-action',
      solidEdges: false,
      roleKicker: 'V_action 只读查询',
      leftMeta: '只读核对 · 无领域写入',
      edgeOneLabel: '只读查询',
      edgeTwoLabel: '只读接口',
      lockState: 'readonly',
      badge: binding.complete ? '只读查询 · 六维落点已齐备' : '只读查询 · 待补齐落点',
      boundaryText: '只读查询动作仅通过受控读接口核对状态与齐套，不写入库存或财务事实。',
      actionMembers,
    }
  }
  if (isCarrierGroup) {
    return {
      kind: 'carrier-group',
      solidEdges: false,
      roleKicker: 'V_carrier 载体聚合',
      leftMeta: `载体聚合 · ${actionMembers.length} 个成员动作`,
      edgeOneLabel: '载体聚合',
      edgeTwoLabel: '成员事务',
      lockState: 'carrier',
      badge: `载体聚合 · ${actionMembers.length} 个成员动作`,
      boundaryText: '分组载体本身不直接写入，各项权限、RPC 与领域方法归属下方成员动作。',
      actionMembers,
    }
  }
  return {
    kind: 'carrier',
    solidEdges: false,
    roleKicker: 'V_carrier 只读载体',
    leftMeta: '只读查阅与溯源载体',
    edgeOneLabel: '只读查阅',
    edgeTwoLabel: '实表映射',
    lockState: 'carrier',
    badge: '只读载体 · V_carrier ∩ Write = ∅',
    boundaryText: '只读业务载体仅用于页面查阅与数据溯源，不独立触发领域写事务。',
    actionMembers,
  }
}

function ErpPageEntry({ item, variant = 'card' }) {
  if (variant === 'table') {
    return (
      <span className="erp-model-binding__table-text">
        {item.title} · <code>{formatBreakableCode(item.path)}</code>
      </span>
    )
  }

  return (
    <div className="erp-model-bridge__erp-card" data-erp-link-state="coordinate-only">
      <span className="erp-model-bridge__erp-link-copy">
        <strong>{item.title}</strong>
        <code>{formatBreakableCode(item.path)}</code>
      </span>
      <span className="erp-model-bridge__erp-hint">ERP 路由</span>
    </div>
  )
}

function ErpBindingTopology({ binding, members, node, contract, sections }) {
  const markerBase = useId().replace(/:/gu, '')
  const { pages, rbacItems, rpcItems, goItems, storageItems, verificationItems } = sections
  const semantics = resolveBridgeSemantics(binding, members, contract)
  const { kind, solidEdges, roleKicker, leftMeta, edgeOneLabel, edgeTwoLabel, lockState, badge, boundaryText, actionMembers } = semantics
  const nodeTitle = node?.label || (binding.stage ? '履约工序' : binding.action ? '动作节点契约' : '只读载体节点')
  const firstPageTitle = pages[0]?.title || '页面未登记'
  const pageSummary = pages.length > 1 ? `${firstPageTitle} 等 ${pages.length} 页` : firstPageTitle
  const rightHeadline = kind === 'carrier'
    ? 'Ent 实表映射（只读）'
    : `${rpcItems.length} RPC · ${goItems.length} Go 方法`
  const rightMeta = `${binding.storage.schemas.length} 张实表 · ${binding.verification.count} 项具名测试`
  const tupleSummary = contract?.fiveTuple
    ? FIVE_TUPLE_SLOTS.map(([slot, label]) => ({
        slot,
        label,
        text: contract.fiveTuple[slot]?.[0] || '',
      })).filter((entry) => entry.text)
    : []

  const arrowPrimaryId = `${markerBase}-arrow-primary`
  const arrowSuccessId = `${markerBase}-arrow-success`
  const arrowMutedId = `${markerBase}-arrow-muted`

  return (
    <div className="erp-model-bridge" data-binding-kind={kind}>
      <div className="erp-model-bridge__status">
        <span className="erp-model-bridge__formula">
          Φ(N) 控制台建模 ↔ ERP 真实页面 ↔ Go/Ent 代码 1:1 对应
        </span>
        <span className="erp-model-bridge__lock" data-lock-state={lockState}>
          <SafetyCertificateOutlined aria-hidden="true" />
          <span>{badge}</span>
        </span>
      </div>

      <svg
        className="erp-model-bridge__svg"
        viewBox="0 0 780 104"
        role="img"
        aria-label={`${nodeTitle} 跨越控制台建模、ERP 真实页面与后端 Go 代码的 1:1 穿透关系图`}
      >
        <defs>
          <marker
            id={arrowPrimaryId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" className="erp-model-bridge__marker-primary" />
          </marker>
          <marker
            id={arrowSuccessId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" className="erp-model-bridge__marker-success" />
          </marker>
          <marker
            id={arrowMutedId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" className="erp-model-bridge__marker-muted" />
          </marker>
        </defs>

        <g className="erp-model-bridge__node" data-column="model">
          <rect className="erp-model-bridge__node-box" x="4" y="8" width="218" height="88" rx="9" />
          <rect x="4" y="8" width="5" height="88" rx="2" className="erp-model-bridge__accent-primary" />
          <text x="18" y="30" className="erp-model-bridge__svg-kicker">
            1 · {roleKicker}
          </text>
          <text x="18" y="55" className="erp-model-bridge__svg-title">
            {truncateLabel(nodeTitle, 13)}
          </text>
          <text x="18" y="79" className="erp-model-bridge__svg-meta">
            {truncateLabel(leftMeta, 28)}
          </text>
        </g>

        <g className="erp-model-bridge__edge">
          <line
            x1="222"
            y1="52"
            x2="278"
            y2="52"
            className={solidEdges ? 'erp-model-bridge__line-primary' : 'erp-model-bridge__line-dashed'}
            markerEnd={`url(#${solidEdges ? arrowPrimaryId : arrowMutedId})`}
          />
          <text x="250" y="42" textAnchor="middle" className="erp-model-bridge__edge-label">
            {edgeOneLabel}
          </text>
        </g>

        <g className="erp-model-bridge__node" data-column="erp">
          <rect className="erp-model-bridge__node-box" x="281" y="8" width="218" height="88" rx="9" />
          <rect x="281" y="8" width="5" height="88" rx="2" className="erp-model-bridge__accent-info" />
          <text x="295" y="30" className="erp-model-bridge__svg-kicker">
            2 · ERP 真实页面与守卫
          </text>
          <text x="295" y="55" className="erp-model-bridge__svg-title">
            {truncateLabel(pageSummary, 13)}
          </text>
          <text x="295" y="79" className="erp-model-bridge__svg-meta">
            {pages.length} 个入口 · {rbacItems.length} 项权限守卫
          </text>
        </g>

        <g className="erp-model-bridge__edge">
          <line
            x1="499"
            y1="52"
            x2="555"
            y2="52"
            className={solidEdges ? 'erp-model-bridge__line-success' : 'erp-model-bridge__line-dashed'}
            markerEnd={`url(#${solidEdges ? arrowSuccessId : arrowMutedId})`}
          />
          <text x="527" y="42" textAnchor="middle" className="erp-model-bridge__edge-label">
            {edgeTwoLabel}
          </text>
        </g>

        <g className="erp-model-bridge__node" data-column="backend">
          <rect className="erp-model-bridge__node-box" x="558" y="8" width="218" height="88" rx="9" />
          <rect x="558" y="8" width="5" height="88" rx="2" className="erp-model-bridge__accent-success" />
          <text x="572" y="30" className="erp-model-bridge__svg-kicker">
            3 · Go 事务与测试真源
          </text>
          <text x="572" y="55" className="erp-model-bridge__svg-title">
            {truncateLabel(rightHeadline, 15)}
          </text>
          <text x="572" y="79" className="erp-model-bridge__svg-meta">
            {truncateLabel(rightMeta, 18)}
          </text>
        </g>
      </svg>

      <div className="erp-model-bridge__columns">
        <section className="erp-model-bridge__col" data-column="model" aria-label="控制台建模契约">
          <header className="erp-model-bridge__col-head">
            <span className="erp-model-bridge__step">1</span>
            <h4>控制台建模契约</h4>
          </header>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">登记身份</span>
            <code className="erp-model-bridge__code">{formatBreakableCode(binding.id || '未登记标识')}</code>
          </div>
          {tupleSummary.length > 0 ? (
            <div className="erp-model-bridge__group">
              <span className="erp-model-bridge__label">五元组核心槽位</span>
              <ul className="erp-model-bridge__tuple-list">
                {tupleSummary.map(({ slot, label, text }) => (
                  <li key={slot}>
                    <span className="erp-model-bridge__slot-tag">{label}</span>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="erp-model-bridge__group">
              <span className="erp-model-bridge__label">节点边界</span>
              <p className="erp-model-bridge__text">{boundaryText}</p>
            </div>
          )}
          {actionMembers.length > 0 ? (
            <div className="erp-model-bridge__group">
              <span className="erp-model-bridge__label">聚合动作成员</span>
              <ul className="erp-model-bridge__list">
                {actionMembers.map((part) => (
                  <li key={part.ref?.id || part.label}>{part.label}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <div className="erp-model-bridge__stack-connector" aria-hidden="true">
          <span>↓ {edgeOneLabel}</span>
        </div>

        <section className="erp-model-bridge__col" data-column="erp" aria-label="ERP 真实业务页面落点">
          <header className="erp-model-bridge__col-head">
            <span className="erp-model-bridge__step">2</span>
            <h4>ERP 真实业务页面</h4>
          </header>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">桌面页面落点</span>
            {pages.length > 0 ? (
              <div className="erp-model-bridge__links">
                {pages.map((item) => (
                  <ErpPageEntry key={item.path} item={item} />
                ))}
              </div>
            ) : (
              <p className="erp-model-bridge__text">页面未登记</p>
            )}
          </div>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">RBAC 权限与访问守卫</span>
            {rbacItems.length > 0 ? (
              <ul className="erp-model-bridge__list">
                {rbacItems.map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
            ) : (
              <p className="erp-model-bridge__text">只读载体，无独立办理入口</p>
            )}
          </div>
        </section>

        <div className="erp-model-bridge__stack-connector" aria-hidden="true">
          <span>↓ {edgeTwoLabel}</span>
        </div>

        <section className="erp-model-bridge__col" data-column="backend" aria-label="后端 Go 事务与测试真源">
          <header className="erp-model-bridge__col-head">
            <span className="erp-model-bridge__step">3</span>
            <h4>Go 领域事务与测试真源</h4>
          </header>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">JSON-RPC 接口</span>
            {rpcItems.length > 0 ? (
              <ul className="erp-model-bridge__list erp-model-bridge__list--mono">
                {rpcItems.map((entry) => (
                  <li key={entry}>{formatBreakableCode(entry)}</li>
                ))}
              </ul>
            ) : (
              <p className="erp-model-bridge__text">只读载体，无独立写接口</p>
            )}
          </div>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">Go 领域方法</span>
            {goItems.length > 0 ? (
              <ul className="erp-model-bridge__list erp-model-bridge__list--mono">
                {goItems.map((entry) => (
                  <li key={entry}>{formatBreakableCode(entry)}</li>
                ))}
              </ul>
            ) : (
              <p className="erp-model-bridge__text">无独立写方法</p>
            )}
          </div>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">状态机与 Ent 实表</span>
            <ul className="erp-model-bridge__list">
              {storageItems.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          </div>
          <div className="erp-model-bridge__group">
            <span className="erp-model-bridge__label">自动化测试依据</span>
            <ul className="erp-model-bridge__list">
              {verificationItems.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  )
}

export default function ErpBindingTable({ binding, members = [], node, contract }) {
  const [viewMode, setViewMode] = useState('topology')
  const sections = buildBindingSections(binding, members)
  const { pages, rbacItems, rpcItems, goItems, storageItems, verificationItems } = sections

  const rows = [
    [
      'ERP 办理页面',
      pages.length > 0
        ? pages.map((item) => <ErpPageEntry key={item.path} item={item} variant="table" />)
        : [<span key="missing">页面未登记</span>],
    ],
    ['RBAC 权限码', rbacItems],
    ['JSON-RPC 接口', rpcItems],
    ['Go 领域方法', goItems],
    ['状态与数据载体', storageItems],
    ['自动化测试', verificationItems],
  ]

  return (
    <Slice
      title="ERP 系统 1:1 对应落点"
      more={(
        <ReadingSwitch
          label="ERP 1:1 对应视图"
          options={VIEW_OPTIONS}
          value={viewMode}
          onChange={setViewMode}
        />
      )}
    >
      {viewMode === 'topology' ? (
        <ErpBindingTopology
          binding={binding}
          members={members}
          node={node}
          contract={contract}
          sections={sections}
        />
      ) : (
        <div role="document" className="erp-model-binding">
          <AppReadTable className="erp-dev-tool-table" aria-label="ERP 系统对应落点">
            <thead>
              <tr>
                <th scope="col">ERP 层级</th>
                <th scope="col">精确绑定真源</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, items], index) => (
                <tr key={name}>
                  <th scope="row">
                    {index + 1}. {name}
                  </th>
                  <td>
                    {items.length
                      ? items.map((item, itemIndex) => (
                        <div key={typeof item === 'string' ? item : `${name}-${itemIndex}`}>
                          {item}
                        </div>
                      ))
                      : '只读载体，无独立办理入口'}
                  </td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        </div>
      )}
    </Slice>
  )
}

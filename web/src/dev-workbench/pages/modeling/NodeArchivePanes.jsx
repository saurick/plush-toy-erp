import { useState } from 'react'
import { Tag } from 'antd'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import Seg from '@/common/components/navigation/SlidingSegmented.jsx'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import { DecisionTable } from '../../components/flow-state/DecisionRulesView.jsx'
import { NodeReferences } from '../../components/flow-state/BusinessNodeFlow.jsx'
import { CarrierBoundary } from '../../components/flow-state/BusinessChainDesignDetails.jsx'
import { describeFactBoundary } from '../../config/devChainEvidenceLabels.mjs'
import { Slice, TextRow } from './ModelParts.jsx'
import { Paths } from './StepTransitions.jsx'

const titleOf = (part) => part.label || part.node.label
const permissionName = (key) => PermissionLabel[key] || key
const ids = (parts) => parts.map(titleOf).join('、')
const labelStates = (items) => items.map((x) => `${x.object} · ${x.label}`).join('、')

function Owners({ items }) {
  return items.some((part) => part.ref) ? <TextRow title="所属动作">{ids(items)}</TextRow> : null
}

export function MemberTable({ members, delivery = false }) {
  return (
    <div className="erp-dev-tool-table-wrap">
      <table
        data-table-lines="appearance"
        className="erp-dev-tool-table erp-archive-members"
        aria-label={delivery ? '成员输入与交接' : '岗位与任务分工'}
      >
        <thead>
          <tr>
            <th>{delivery ? '成员' : '负责方'}</th>
            <th>{delivery ? '业务输入' : '办理任务'}</th>
            <th>{delivery ? '交接结果' : '所需权限与交接'}</th>
          </tr>
        </thead>
        <tbody>
          {members.map((part) => {
            const { node, ref, action, role, permissions, ports } = part
            const title = (
              <>
                {titleOf(part)}
                {ref.representedBy && <small>引用 · {node.label}</small>}
              </>
            )
            return (
              <tr key={ref.id} data-member={ref.id}>
                <th scope="row">{delivery ? title : action ? role : '业务载体'}</th>
                <td>
                  {delivery ? (
                    node.input || ports[0]
                  ) : (
                    <>
                      {title}
                      {part.states.changes.map((t) => (
                        <small key={t.uid}>{t.guard}</small>
                      ))}
                    </>
                  )}
                </td>
                <td>
                  {!action ? (
                    '本项不直接办理'
                  ) : delivery ? (
                    node.output || ports[1]
                  ) : (
                    <>
                      {permissions.map((p) => (
                        <div key={p}>
                          {permissionName(p)} <code>{p}</code>
                        </div>
                      ))}
                      {!permissions.length && (
                        <div>{node.type === 'system' ? '系统自动处理' : '按实际入口核对授权'}</div>
                      )}
                      <div>{node.output || ports[1]}</div>
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function Inputs({ detail }) {
  const { model, members, ports } = detail
  const { node, action, purchase, entry, states } = model
  return (
    <>
      <Slice title={action || members.length ? '输入与输出' : '来源与去向'}>
        {ports[0].length > 0 && <TextRow title="上游来源">{ports[0].join('、')}</TextRow>}
        {action && <TextRow title="输入对象">{entry.contract.fiveTuple.input.join('、')}</TextRow>}
        {action && <TextRow title="输出结果">{entry.contract.fiveTuple.output.join('、')}</TextRow>}
        {!!states.before.length && <TextRow title="办理前提">{labelStates(states.before)}</TextRow>}
        {purchase && <TextRow title="适用范围">{purchase.scope}</TextRow>}
        {!action && !ports[0].length && <TextRow title="来源依据">{node.input || model.overview}</TextRow>}
        {!action && !!ports[1].length && <TextRow title="输出去向">{ports[1].join('、')}</TextRow>}
      </Slice>
      {members.length ? (
        <MemberTable members={members} delivery />
      ) : (
        !action && <CarrierBoundary node={node} />
      )}
    </>
  )
}

export function Rules({ detail }) {
  const { model, tables, actions, members } = detail
  const [key, choose] = useState()
  const current = tables.find((item) => item.value.key === key) || tables[0]
  const selected = current?.value
  const linked = current?.owners.find((part) => part.related === selected)
  return (
    <>
      {selected && (
        <Slice title="正式 DMN 决策表" more={<Tag color="blue">唯一命中 (U)</Tag>}>
          {tables.length > 1 && (
            <div className="erp-model-row">
              {tables.map(({ value: t }) => (
                <Button
                  key={t.key}
                  aria-pressed={selected === t}
                  type={selected === t ? 'primary' : 'default'}
                  onClick={() => choose(t.key)}
                >
                  {t.label}
                </Button>
              ))}
            </div>
          )}
          <Owners items={current.owners} />
          {linked && (
            <p className="erp-archive-note">
              关联整单命令 · {linked.purchase.command} 此表用于整单交接核对，逐行入口沿用本行条件。
            </p>
          )}
          <strong>{selected.label}</strong>
          <p>{selected.scope}</p>
          {selected.check.valid ? (
            <div className="erp-dev-tool-table-wrap erp-node-contract__decision">
              <DecisionTable entry={selected} />
            </div>
          ) : (
            <p role="alert">{selected.check.error || selected.check.issues.join('。')}</p>
          )}
          <TextRow title="规则依据">
            <code>{selected.source}</code>
          </TextRow>
        </Slice>
      )}
      {actions.length ? (
        <Slice title="办理条件">
          {actions.map((part) => (
            <TextRow key={part.node.id} title={members.length ? titleOf(part) : '条件与限制'}>
              {members.length
                ? part.node.atomicEvidence?.condition || part.overview
                : part.entry.contract.fiveTuple.guard.map((text, i) => (
                  <p key={i}>{permissionName(text)}</p>
                  ))}
            </TextRow>
          ))}
          {!selected && <span className="erp-model-muted">未单独登记决策表。</span>}
        </Slice>
      ) : (
        <CarrierBoundary node={model.node} />
      )}
    </>
  )
}

export function States({ detail }) {
  const { model, members, changes, facts } = detail
  const { node, states } = model
  const [edge, pick] = useState()
  const active = changes.find((x) => x.value.uid === edge) || changes[0]
  const flows = [...new Set(changes.map((x) => x.value.flow))]
  const flow = active?.value.flow
  return (
    <>
      {flows.length > 1 && (
        <Seg
          aria-label="状态对象"
          options={flows.map((f) => ({ value: f.key, label: f.label }))}
          value={flow.key}
          onChange={(key) => pick(changes.find((x) => x.value.flow.key === key).value.uid)}
        />
      )}
      {active ? (
        <Paths
          rows={changes.map((x) => x.value).filter((t) => t.flow === flow)}
          title={`${flow.label} · ${members.length ? '成员动作的状态转换' : '局部状态切片'}`}
          current={edge}
          onPick={(t) => pick(t.uid)}
          more={members.length ? <span>所属动作 · {ids(active.owners)}</span> : null}
        />
      ) : (
        <p className="erp-model-note">
          {members.length ? '本组成员没有登记直接转换。' : '本节点没有直接登记的状态转换。'}
          {facts.length > 0 && `另有 ${facts.length} 类关联事实，可在「事实与技术」查阅。`}
        </p>
      )}
      {!!states.before.length && <TextRow title="办理前提">{labelStates(states.before)}</TextRow>}
      {!!states.after.length && <TextRow title="结果状态">{labelStates(states.after)}</TextRow>}
      {!active && !states.before.length && !states.after.length && (
        <TextRow title="核对对象">
          {model.source?.label || node.label} · 按所属动作核对，不能从相邻节点推断转换。
        </TextRow>
      )}
    </>
  )
}

export function Facts({ detail }) {
  const { model, members, facts, ports, actions } = detail
  const { node, entry, purchase, action } = model
  const limits = [
    ...new Set(
      actions
        .map((part) => part.entry.contract.boundary)
        .filter(Boolean)
        .map(describeFactBoundary)
    ),
  ]
  return (
    <>
      <Slice title="记录与入账边界">
        {purchase && (
          <>
            <TextRow title="确认对象">{purchase.scope}</TextRow>
            <TextRow title="本步形成">{purchase.result}</TextRow>
          </>
        )}
        {members.length > 0 && (
          <TextRow title="关联结果">{ports[1].join('、') || node.output || '按成员分别查看'}</TextRow>
        )}
        {!purchase && action && <TextRow title="办理结果">{node.output || model.ports[1]}</TextRow>}
        {!!limits.length && (
          <TextRow title={members.length ? '成员边界' : '结果边界'}>{limits.join('、')}</TextRow>
        )}
        {action && <TextRow title="执行约束">{entry.contract.fiveTuple.commit.at(-1)}</TextRow>}
        {members.length > 0 && <p>分组本身不写入业务记录。办理结果和过账凭据由各成员动作负责。</p>}
        {!members.length && !action && <CarrierBoundary node={node} />}
      </Slice>
      {facts.map(({ value: f, owners }) => (
        <Slice key={f.factKey} title={f.label}>
          <Owners items={owners} />
          <TextRow title="发生条件">{f.occurrenceCondition}</TextRow>
          <TextRow title="核对凭据">{f.voucher}</TextRow>
        </Slice>
      ))}
      {!facts.length && (
        <p className="erp-model-note">
          未登记直接关联的业务事实。单据审批或任务完成本身不能证明库存、财务已入账。
        </p>
      )}
    </>
  )
}

function Access({ part }) {
  return part.access.map((a) => (
    <TextRow key={a.action} title={a.label}>
      {[
        a.anyOf.length ? `任选 ${a.anyOf.map(permissionName).join('、')}` : '',
        a.required.length ? `必需 ${a.required.map(permissionName).join('、')}` : '',
        a.condition,
      ]
        .filter(Boolean)
        .join('。') || '按该动作核验权限'}
    </TextRow>
  ))
}

export function Roles({ detail }) {
  const { model, members } = detail
  const { role, action, permissions, node } = model
  return (
    <Slice title="岗位与任务分工">
      {members.length ? (
        <MemberTable members={members} />
      ) : (
        <>
          <TextRow title={action ? '负责岗位' : '关联岗位'}>{role}</TextRow>
          {action && <TextRow title="办理任务">{node.label}</TextRow>}
          {action && (
            <TextRow title="所需权限">
              {permissions.length
                ? permissions.map((p) => (
                  <p key={p}>
                    {permissionName(p)} <code>{p}</code>
                  </p>
                  ))
                : node.type === 'system'
                  ? '系统自动处理'
                  : '未单列，按实际入口核对'}
            </TextRow>
          )}
          <Access part={model} />
        </>
      )}
      {members
        .filter((m) => m.access.length)
        .map((m) => (
          <Slice key={m.ref.id} title={titleOf(m)}>
            <Access part={m} />
          </Slice>
        ))}
      <TextRow title="协同边界">
        {action || members.length
          ? '任务进度和正式业务结果分别核对。完成协同任务不会自动产生过账事实。'
          : '业务载体本身没有独立办理动作。'}
      </TextRow>
      <NodeReferences uses={model.entry.uses} />
    </Slice>
  )
}

export function Exceptions({ detail }) {
  const { model, actions, members, rejections, stops, facts, changes } = detail
  const { purchase } = model
  const post =
    purchase?.command &&
    changes
      .find((x) => x.value.flow.key === 'fact.purchase_receipt')
      ?.value.flow.actionRules?.find((rule) => rule.key === 'post')
  return (
    <>
      <Slice title="异常处理">
        {!!post && (
          <>
            <TextRow title="阻断原因">{post.blocked}</TextRow>
            <TextRow title="恢复方式">{post.recovery}</TextRow>
          </>
        )}
        {purchase?.blocked && <TextRow title="后续处置">{purchase.blocked}</TextRow>}
        {(stops.length > 0 || rejections.length > 0) && (
          <div className="erp-dev-tool-table-wrap">
            <table
              aria-label="阻断与恢复"
              data-table-lines="appearance"
              className="erp-dev-tool-table erp-archive-members"
            >
              <thead>
                <tr>
                  <th>处理方</th>
                  <th>阻断或退回</th>
                  <th>恢复方式</th>
                </tr>
              </thead>
              <tbody>
                {stops.map((stop) => (
                  <tr key={stop.reason}>
                    <th scope="row">{stop.owner}</th>
                    <td>
                      {stop.reason}
                      <small>{stop.result}</small>
                    </td>
                    <td>{stop.recovery}</td>
                  </tr>
                ))}
                {rejections.map(({ value: t, owners }) => (
                  <tr key={t.key + t.flow.key}>
                    <th scope="row">{[...new Set(owners.map((p) => p.role))].join('、')}</th>
                    <td>
                      {t.label}
                      <small>
                        {t.source} → {t.target.label}
                      </small>
                    </td>
                    <td>
                      {t.guard}
                      {t.target.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!post &&
          actions
            .filter((part) => ![...stops, ...rejections].some((x) => x.owners.includes(part)))
            .map((part) => (
              <TextRow key={part.node.id} title={members.length ? titleOf(part) : '办理限制'}>
                {part.states.changes.length
                  ? part.states.changes.map((t) => <p key={t.uid}>{t.guard}</p>)
                  : part.node.atomicEvidence?.condition || part.overview}
              </TextRow>
            ))}
        {!actions.length && !purchase && (
          <TextRow title="处理边界">
            {model.source
              ? `本项引用「${model.source.label}」，处理条件由原动作登记。`
              : '当前对象未单列阻断或恢复动作，按关联的办理步骤核对。'}
          </TextRow>
        )}
      </Slice>
      <div className="erp-model-stack">
        {!facts.length && (
          <TextRow title="业务纠正">未登记本步的事实纠正入口。退回与重试按上方异常处理核对。</TextRow>
        )}
        {facts.map(({ value: f, owners }) => (
          <Slice title={f.label} key={f.factKey}>
            <Owners items={owners} />
            <TextRow title="防止重复">{f.idempotencyRule}</TextRow>
            <TextRow title="事后纠正">{f.correction}</TextRow>
          </Slice>
        ))}
      </div>
    </>
  )
}

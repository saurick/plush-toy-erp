import { useMemo, useState } from 'react'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Tag } from 'antd'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { modelEntryKind, modelEntryLabels } from '../../config/devBusinessComposition.mjs'
import Tabs from '@/common/components/navigation/SlidingTabList.jsx'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import DevEvidenceRing from '../../components/DevEvidenceRing.jsx'
import { BUSINESS_RULE_GATE_LABELS, businessTestKey } from '../../config/devBusinessRules.mjs'
import { CHAIN_DESIGN_DOMAINS, CHAIN_DESIGN_TYPES } from '../../config/devBusinessChainDesign.mjs'
import { nodeAliases } from '../../config/devBusinessChainNodeCatalog.mjs'
import { ArchivePath, NodeStates, NodeTaskDiagrams } from '../../components/flow-state/BusinessChainDesignDetails.jsx'
import { businessChainNodeContext } from '../../config/devBusinessChainDesignView.mjs'
import { archiveDetail, archiveTabs, resolveArchivePane } from '../../config/devNodeArchive.mjs'
import { Inputs, Rules, States, Facts, Roles, Exceptions } from './NodeArchivePanes.jsx'
import { Slice, TextRow } from './ModelParts.jsx'
import { ModelChart, starGraph, sequenceGraph } from './ModelChart.jsx'

function SpokeBody({ detail, focus, library }) {
  const { model, members } = detail
  if (members.length && !['input', 'output', 'center'].includes(focus)) {
    if (focus === 'roles') {
      return members.map((part) => (
        <TextRow key={part.ref.id} title={part.role}>
          {part.label}
        </TextRow>
      ))
    }
    if (focus === 'tests') {
      return detail.rules.length ? (
        detail.rules.map(({ value, owners }) => (
          <TextRow key={value.id} title={value.label}>
            {value.tests.length} 项用例 · {owners.map((p) => p.label).join('、')}
          </TextRow>
        ))
      ) : (
        <span>本组没有独立登记用例。</span>
      )
    }
    if (focus === 'rules') {
      return detail.tables.length ? (
        detail.tables.map(({ value, owners }) => (
          <TextRow key={value.key} title={value.label}>
            {owners.map((p) => p.label).join('、')} · {value.rows.length} 条规则
          </TextRow>
        ))
      ) : (
        <span>本组没有独立决策表。</span>
      )
    }
    if (focus === 'api') {
      return members.map((part) => (
        <TextRow key={part.ref.id} title={part.label}>
          {part.rpc.join('、') || '未单列办理接口'}
        </TextRow>
      ))
    }
    if (focus === 'blocked') {
      return detail.rejections.length ? (
        detail.rejections.map(({ value: t }) => (
          <TextRow key={t.flow.key + t.key} title={t.label}>
            {t.guard}
            {t.target.summary}
          </TextRow>
        ))
      ) : (
        <span>各成员的阻断与恢复依据在「规则与异常」中核对。</span>
      )
    }
  }
  const { node, role, rules, tables, entry, permissions, rpc, purchase, action, facts } = model
  if (focus === 'input' || focus === 'output') {
    const incoming = focus === 'input'
    const links = incoming ? entry.incoming : entry.outgoing
    return (
      <>
        <strong>{model.ports[incoming ? 0 : 1]}</strong>
        {links.map((edge, i) => (
          <TextRow key={i} title={edge.label}>
            {library.byId.get(incoming ? edge.from : edge.to)?.label} {edge.reason}
          </TextRow>
        ))}
        {!links.length && <span>没有单独登记{incoming ? '上游来源' : '后续去向'}。</span>}
      </>
    )
  }
  if (focus === 'roles') {
    return (
      <>
        <p>{role}</p>
        {permissions.map((p) => (
          <span key={p}>
            {PermissionLabel[p] || p} <code>{p}</code>
          </span>
        ))}
        {!permissions.length && <span>没有独立登记权限，按实际办理入口核对。</span>}
      </>
    )
  }
  if (focus === 'rules') {
    return tables.length ? (
      tables.map((t) => (
        <TextRow key={t.key} title={t === model.related ? '关联命令' : '决策表'}>
          {t.label} · {t.rows.length} 条规则
        </TextRow>
      ))
    ) : (
      <p>本节点没有独立决策表。</p>
    )
  }
  if (focus === 'tests') {
    return rules.length ? (
      rules.map((r) => (
        <p key={r.id}>
          {r.label} · {r.tests.length} 项用例。{r.standard}
        </p>
      ))
    ) : (
      <p>未单独绑定具名测试。</p>
    )
  }
  if (focus === 'api') {
    return (
      <>
        <p>{rpc.join('、') || '无独立登记的办理接口'}</p>
        {model.methods.map((m) => (
          <p key={m.key}>{m.target}</p>
        ))}
      </>
    )
  }
  return (
    <>
      <p>{purchase?.blocked || node.definition || '由相应办理动作核对阻断条件。'}</p>
      {action && facts.map((f) => <p key={f.factKey}>{f.correction}</p>)}
    </>
  )
}

function NodeOverview({ detail, library, supplement }) {
  const { node, spokes, entry } = detail.model
  const [focus, setFocus] = useState('center')
  const graph = useMemo(() => starGraph(node, spokes), [node, spokes])
  const label = focus === 'center' ? (supplement ? '办理要点' : '直接关联') : spokes.find((s) => s.key === focus).label
  return (
    <>
      <ModelChart graph={graph} active={focus} select={setFocus} kind="star" />
      <div className="erp-archive-note" aria-live="polite" data-spoke-detail={focus}>
        <strong>{label}</strong>
        {focus === 'center' ? (
          <span>{supplement || `上游 ${entry.incoming.length} 条 · 下游 ${entry.outgoing.length} 条`}</span>
        ) : (
          <SpokeBody {...{ detail, focus, library }} />
        )}
      </div>
    </>
  )
}

const gateColors = {
  server: 'var(--erp-primary)',
  postgres: 'var(--erp-success-text)',
  web: 'var(--erp-warning-text)',
}
export function Evidence({ model, detail }) {
  const grouped = Boolean(detail?.members.length)
  const tests = grouped ? detail.tests.map((r) => r.value) : model.tests
  const rules = grouped ? detail.rules.map((r) => r.value) : model.rules
  const scenarios = grouped ? detail.scenarios.map((r) => r.value) : model.scenarios
  const facts = grouped ? detail.facts.map((r) => r.value) : model.facts
  const [filter, setFilter] = useState('')
  const groups = Object.entries(BUSINESS_RULE_GATE_LABELS).map(([key, label]) => ({
    key,
    label,
    count: tests.filter((t) => t.gate === key).length,
    color: gateColors[key],
  }))
  const shown = tests.filter((t) => !filter || t.gate === filter)
  return (
    <>
      {tests.length > 0 ? (
        <Slice title="验证依据构成">
          <DevEvidenceRing
            label="按证据层筛选"
            items={groups}
            selected={filter}
            onSelect={(v) => setFilter(v === filter ? '' : v)}
            unit="项"
            note="点击图例筛选具名用例。登记数量不代表通过率，实际结果须核对同版回执。"
          />
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="关联具名验证用例">
              <thead>
                <tr>
                  <th>验证场景</th>
                  {grouped && <th>关联动作</th>}
                  <th>用例名称</th>
                  <th>证据层</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={businessTestKey(t)}>
                    <td>
                      {rules
                        .filter((r) => r.tests.some((test) => businessTestKey(test) === businessTestKey(t)))
                        .map((r) => r.label)
                        .join('、')}
                    </td>
                    {grouped && (
                      <td>
                        {detail.tests
                          .find((r) => r.value === t)
                          .owners.map((p) => p.label)
                          .join('、')}
                      </td>
                    )}
                    <td>{t.name}</td>
                    <td>{BUSINESS_RULE_GATE_LABELS[t.gate]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Slice>
      ) : (
        <p className="erp-model-note">此节点未直接登记具名测试，不能据此判断实际结果。</p>
      )}
      <Slice title="验证范围与审计">
        {rules.map((r) => (
          <p key={r.id}>{r.standard}</p>
        ))}
        {!!scenarios.length && (
          <TextRow title="核对情形">{scenarios.map((s) => s.label).join('、')}</TextRow>
        )}
        {facts.map((f) => (
          <TextRow title={f.label} key={f.factKey}>
            {f.voucher}
          </TextRow>
        ))}
        <p>未读取执行批次。核验时按对象、办理人、时间、操作结果和来源凭据对照。</p>
      </Slice>
    </>
  )
}

function Technology({ model, members }) {
  const { node, flow, layers, source, action, entry } = model
  const [selected, choose] = useState('layer-0')
  const graph = useMemo(
    () => sequenceGraph(`stack:${node.id}`, `${node.label} · 六层架构映射`, layers),
    [node, layers]
  )
  return (
    <>
      <Slice title="流程版本与客户配置边界">
        <TextRow title="登记版本">
          {flow
            ? `${flow.label} · ${flow.processVersion}`
            : source
              ? `引用 ${source.label}`
              : '本节点没有单独登记流程版本'}
        </TextRow>
        <TextRow title="生效配置">
          新实例按生效的客户配置启动，在途实例使用启动时冻结的版本。当前未读取线上实例。
        </TextRow>
      </Slice>
      {members.length > 0 && (
        <Slice title="成员版本与接口">
          {members.map((part) => (
            <TextRow key={part.ref.id} title={part.label}>
              {[part.flow?.processVersion, ...part.rpc].filter(Boolean).join(' · ') || '未单独登记版本或接口'}
            </TextRow>
          ))}
        </Slice>
      )}
      <ModelChart graph={graph} kind="layers" select={choose} active={selected} />
      <div className="erp-archive-note">
        <strong>{layers.find((x) => x.key === selected).label}</strong>
        {layers.find((x) => x.key === selected).sub}
      </div>
      {layers.map((x, i) => (
        <TextRow key={x.key} title={`${i + 1} · ${x.label}`}>
          {x.sub}
        </TextRow>
      ))}
      {action && <TextRow title="正式入口">{entry.contract.fiveTuple.execution.join(' · ')}</TextRow>}
      {!!node.sourceRefs?.length && (
        <TextRow title="登记依据">
          {node.sourceRefs.map((s) => (
            <p key={s}>
              <code>{s}</code>
            </p>
          ))}
        </TextRow>
      )}
    </>
  )
}

function Events({ detail }) {
  const { actions, changes } = detail
  const handoffs = actions.flatMap(({ node, flow, label }) =>
    !flow
      ? []
      : node.source.ports.outputs.map((port) => ({
          ...port,
          node,
          label,
          target: flow.nodes.find((n) => n.key === port.to)?.label,
        }))
  )
  return (
    <Slice title="业务事件与交接凭据">
      {changes.map(({ value: t, owners }) => (
        <TextRow title={t.flow.label} key={t.uid}>
          {!!detail.members.length && <p>{owners.map((owner) => owner.label).join('、')}</p>}
          {t.label} · {t.start} → {t.end} · {t.guard}
        </TextRow>
      ))}
      {handoffs.map(({ node, label, evidence, target, to }) => (
        <TextRow key={JSON.stringify([node.id, evidence, to])} title={label || node.label}>
          {target || to} · <code>{evidence}</code>
        </TextRow>
      ))}
      <p>
        {changes.length || handoffs.length
          ? '以上为已登记的状态转换与交接条件，实际发生情况须核对对应单据的事件或回执。'
          : '本步未登记直接状态转换或流程交接凭据，未读取运行事件。'}
      </p>
    </Slice>
  )
}

function ObjectSummary({ catalog, node, entry, library }) {
  const flows = catalog.flows.filter((flow) => node.machineKeys.includes(flow.key))
  const related = [...new Set([...entry.incoming.map((e) => e.from), ...entry.outgoing.map((e) => e.to)])]
    .map((id) => library.byId.get(id))
    .filter((n) => n.processNode || modelEntryKind(n) === 'action')
  return (
    <Slice title="对象与生命周期">
      {flows.map((flow) => (
        <TextRow key={flow.key} title={flow.label}>
          {flow.states.map((s) => s.label).join('、')}
        </TextRow>
      ))}
      {!flows.length && <TextRow title="生命周期">未单独登记状态机</TextRow>}
      {related.length > 0 && (
        <TextRow title="直接关联">
          {related.map((n) => (
            <p key={n.id}>
              {n.label}
              {n.variantLabel && ` · ${n.variantLabel}`}
            </p>
          ))}
        </TextRow>
      )}
    </Slice>
  )
}

export default function NodeReader({
  entry,
  composition,
  catalog,
  library,
  position,
  total,
  move,
  plan,
  variants,
  onVariant,
  pane,
  onPane,
}) {
  const detail = useMemo(
    () => archiveDetail(catalog, library, composition, entry),
    [catalog, library, composition, entry]
  )
  const { model, members } = detail
  const { node } = entry
  const { overview } = model
  const kind = modelEntryKind(node)
  const responsibility = kind === 'object'
    ? overview === node.chainLabel ? '' : overview
    : overview.match(/^[^。]+。/u)?.[0] || overview
  const context = useMemo(() => businessChainNodeContext(library, node.id), [library, node.id])
  const aliases = nodeAliases(node)
  const hasActions = detail.actions.length > 0
  const tabs = archiveTabs(detail)
  const activePane = resolveArchivePane(pane, detail)
  const active = tabs.find((t) => t.value === activePane)
  return (
    <section className="erp-archive-reader" data-selected-node={node.id} aria-label="建模档案">
      <div className="erp-model-row erp-model-apart">
        <div>
          <h2>{node.label}</h2>
          <span className="erp-model-muted">
            {CHAIN_DESIGN_DOMAINS[node.domain]} · {CHAIN_DESIGN_TYPES[node.type]} ·{' '}
            {node.variantLabel || node.chainLabel}
          </span>
        </div>
        <div className="erp-model-row">
          {plan}
          <span className="erp-model-muted">
            {position + 1} / {total}
          </span>
          <Button
            icon={<LeftOutlined />}
            aria-label="上一节点"
            disabled={!position}
            onClick={() => move(-1)}
          />
          <Button
            icon={<RightOutlined />}
            aria-label="下一节点"
            disabled={position + 1 >= total}
            onClick={() => move(1)}
          />
        </div>
      </div>
      <div className="erp-archive-role">
        <strong>{entry.actionSource ? `引用动作 · ${model.node.label}` : variants ? '标准动作' : modelEntryLabels[kind]}</strong>
        <span>{responsibility}</span>
        <code title={node.id}>{node.id}</code>
      </div>
      {variants?.length > 1 && (
        <FixedFilterPicker
          label={variants.some((item) => item.representedBy) ? '适用流程' : '流程变体'}
          value={node.id}
          options={variants.map((item) => ({
            value: item.id,
            label: item.variantLabel || library.byId.get(item.parentId)?.label || item.chainLabel,
          }))}
          onChange={onVariant}
        />
      )}
      <Tabs boxed horizontalScroll aria-label="节点内容" options={tabs} value={activePane} onChange={onPane} />
      <div
        key={activePane}
        id={active.panelId}
        className="erp-model-stack"
        role="tabpanel"
        aria-labelledby={active.tabId}
      >
        {!!members.length && (
          <div className="erp-model-row erp-archive-summary">
            <Tag color="blue">流程分组 · {members.length} 个成员</Tag>
            <span>
              {members.map((part) => part.label).join('、')}
            </span>
            <small>各项按成员归属汇总，共用依据只计一次。</small>
          </div>
        )}
        {activePane === 'impact' && (
          <>
            {hasActions && (
              <NodeOverview detail={detail} library={library} supplement={overview.slice(responsibility.length)} />
            )}
            {!!aliases.length && <TextRow title="常用说法">{aliases.join('、')}</TextRow>}
            {model.source && <TextRow title="引用来源">{model.source.label}</TextRow>}
            {kind === 'object' && <ObjectSummary {...{ catalog, node, entry, library }} />}
            <ArchivePath catalog={catalog} library={library} entry={model.entry} />
            <Inputs detail={detail} />
          </>
        )}
        {activePane === 'conditions' && (
          <>
            <Rules detail={detail} />
            <Exceptions detail={detail} />
          </>
        )}
        {activePane === 'states' && (
          <>
            {hasActions && <States detail={detail} />}
            <NodeStates catalog={catalog} node={node} context={context} />
            <Roles detail={detail} />
            <NodeTaskDiagrams catalog={catalog} library={library} node={node} context={context} archive />
            {hasActions && <Events detail={detail} />}
          </>
        )}
        {activePane === 'facts' && (
          <>
            <Facts detail={detail} />
            <Technology model={model} members={members} />
          </>
        )}
        {activePane === 'uses' && <Evidence model={model} detail={detail} />}
      </div>
    </section>
  )
}

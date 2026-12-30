import { useMemo, useState } from 'react'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Tag } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import Tabs from '@/common/components/navigation/SlidingTabList.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { classifyBusinessNodeRole, modelEntryKind, modelEntryLabels } from '../../config/devBusinessComposition.mjs'
import { directoryCanvasLocation, directoryUseURL, groupMemberLabel } from '../../config/devModelWorkspace.mjs'
import { devFlowExplorerChainURL } from '../../config/devRoutes.mjs'
import { approvalDefinitionURL, stateRuleURL } from '../devFlowStateQuery.mjs'
import { DevReferenceLink } from '../../components/DevReadingNavigation.jsx'
import { dimensions, contractGraph, carrierRelations } from '../../config/devContractGraph.mjs'
import FormulaRefBadge from '../../components/FormulaRefBadge.jsx'
import { dimensionText } from '../../config/devModelFormulas.mjs'
import ErpBindingTable from './ErpBindingTable.jsx'
import { BUSINESS_RULE_GATE_LABELS, businessTestKey } from '../../config/devBusinessRules.mjs'
import { CHAIN_DESIGN_DOMAINS, CHAIN_DESIGN_TYPES } from '../../config/devBusinessChainDesign.mjs'
import { nodeAliases } from '../../config/devBusinessChainNodeCatalog.mjs'
import { NodeReferences, NodeRelations } from '../../components/flow-state/BusinessNodeFlow.jsx'
import { businessChainNodeContext, CHAIN_DISPLAY_OPTIONS } from '../../config/devBusinessChainDesignView.mjs'
import { archiveLabel, archiveSubtitle, archiveTabs, resolveArchivePane } from '../../config/devNodeArchive.mjs'
import { Inputs, Rules, States, Facts, Roles, Exceptions, NodeLinks } from './NodeArchivePanes.jsx'
import { LinkRow, Slice, TextRow } from './ModelParts.jsx'
import { ModelChart, sequenceGraph } from './ModelChart.jsx'

function NodeOverview({ detail, supplement, focus, select, onSelectNode }) {
  const { model, actions, portNodes, tables, tests } = detail
  const graph = useMemo(() => contractGraph(model.entry.node), [model])
  const index = focus === 'input' ? 0 : 1
  return (
    <>
      <ModelChart graph={graph} active={focus} select={select} kind="contract" />
      <div className="erp-archive-note" aria-live="polite" data-contract-detail={focus}>
        <strong>{dimensions.find((item) => item.key === focus).label}</strong>
        {focus === 'input' && supplement && <span>{supplement}</span>}
        {actions.map((part) => (
          <TextRow key={part.entry.node.id} title={part.label || part.role}>
            {dimensionText(part.entry.contract, focus)}
            {focus === 'execution' && !!detail.members.length && part.layers.map((layer) => (
              <p key={layer.key}>{archiveLabel(layer.label, layer.sub)}</p>
            ))}
            {focus === 'guard' && part.purchase?.blocked && <p>阻断与退回 · {part.purchase.blocked}</p>}
            {focus === 'commit' && part.facts.map((fact) => <p key={fact.factKey}>{fact.label} · {fact.correction}</p>)}
          </TextRow>
        ))}
        {focus === 'execution' && <Technology model={model} members={detail.members} />}
        {['input', 'output'].includes(focus) && (
          <TextRow title={index ? '下游去向' : '上游来源'}>
            {portNodes[index].length ? <NodeLinks nodes={portNodes[index]} onSelectNode={onSelectNode} /> : '未登记直接关联'}
          </TextRow>
        )}
        {focus === 'guard' && tables.map(({ value }) => (
          <TextRow key={value.key} title="决策表">{value.label} · {value.rows.length} 条规则</TextRow>
        ))}
        {focus === 'guard' && <span>阻断与退回见「准入规则」，{tests.length} 项依据见「验证依据」。</span>}
      </div>
    </>
  )
}

function CarrierOverview({ entry, portNodes, onSelectNode }) {
  const [focus, select] = useState('center')
  const { graph, relations } = useMemo(() => {
    const relations = carrierRelations(portNodes)
    const side = (key, label) => {
      const items = relations[key]
      return items.length ? { key, label, sub: `${items.length} 项 · ${items[0].label}` } : null
    }
    const nodes = [
      side('input', '上游产出动作'),
      { key: 'center', label: entry.node.label, sub: '只读载体', tone: 'center' },
      side('output', '下游消费动作'),
    ].filter(Boolean)
    const graph = sequenceGraph(`carrier:${entry.node.id}`, '产出与消费关系图', nodes, 218)
    graph.labels = { main: '产出与消费' }
    return { graph, relations }
  }, [entry, portNodes])
  if (!graph.edges.length) return <p>只读载体，未登记直接产出或消费动作，不独立写入。</p>
  return (
    <>
      <ModelChart graph={graph} active={focus} select={select} kind="carrier" />
      <div className="erp-archive-note" aria-live="polite">
        {Object.entries(relations).map(([key, items]) => items.length > 0 && (focus === 'center' || focus === key) && (
          <TextRow key={key} title={key === 'input' ? '上游产出' : '下游消费'}>
            <NodeLinks nodes={items} onSelectNode={onSelectNode} />
          </TextRow>
        ))}
      </div>
    </>
  )
}

export function Evidence({ model, detail }) {
  const grouped = Boolean(detail?.members.length)
  const tests = grouped ? detail.tests.map((r) => r.value) : model.tests
  const rules = grouped ? detail.rules.map((r) => r.value) : model.rules
  const scenarios = grouped ? detail.scenarios.map((r) => r.value) : model.scenarios
  const facts = grouped ? detail.facts.map((r) => r.value) : model.facts
  const [filter, setFilter] = useState('')
  const groups = Object.entries(BUSINESS_RULE_GATE_LABELS)
    .map(([value, label]) => ({
      value,
      label,
      count: tests.filter((t) => t.gate === value).length,
    }))
    .filter((group) => group.count)
  const shown = tests.filter((t) => !filter || t.gate === filter)
  const controls = tests.length > 0 && (
    <FilterChipGroup
      aria-label="按证据层筛选"
      options={[{ value: '', label: '全部', count: tests.length }, ...groups]}
      value={filter}
      onChange={setFilter}
    />
  )
  const cases =
    tests.length > 0 ? (
      <>
        <span className="erp-model-muted">登记数量不代表通过率，实际结果须核对同版回执。</span>
        <div className="erp-dev-tool-table-wrap">
          <AppReadTable className="erp-dev-tool-table" aria-label="关联具名验证用例">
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
          </AppReadTable>
        </div>
      </>
    ) : (
      <p className="erp-model-note">此节点未直接登记具名测试，不能据此判断实际结果。</p>
    )
  const audit = (
    <Slice title="验证范围与审计">
      {rules.map((r) => (
        <p key={r.id}>{r.standard}</p>
      ))}
      {!!scenarios.length && <TextRow title="核对情形">{scenarios.map((s) => s.label).join('、')}</TextRow>}
      {facts.map((f) => (
        <TextRow title={f.label} key={f.factKey}>
          {f.voucher}
        </TextRow>
      ))}
      <p>未读取执行批次。核验时按对象、办理人、时间、操作结果和来源凭据对照。</p>
    </Slice>
  )
  return (
    <>
      {controls}
      {cases}
      {audit}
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
      <div className="erp-archive-note" aria-live="polite">
        <strong>{layers.find((x) => x.key === selected).label}</strong>
        {layers.find((x) => x.key === selected).sub}
      </div>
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

function ObjectSummary({ catalog, node, detail, onSelectNode }) {
  const flows = catalog.flows.filter((flow) => node.machineKeys.includes(flow.key))
  const related = [...new Map(detail.portNodes.flat().map((item) => [item.id, item])).values()]
    .filter((n) => n.processNode || classifyBusinessNodeRole(n) === 'action')
  return (
    <Slice title="对象与生命周期">
      {flows.map((flow) => (
        <TextRow key={flow.key} title={flow.label}>
          {flow.states.map((s) => s.label).join('、')}
          <p><DevReferenceLink underline to={stateRuleURL(flow.key)}>规则与事实 · 状态流转 · {flow.label}</DevReferenceLink></p>
        </TextRow>
      ))}
      {!flows.length && <TextRow title="生命周期">未单独登记状态机</TextRow>}
      {related.length > 0 && (
        <TextRow title="直接关联">
          <NodeLinks nodes={related} onSelectNode={onSelectNode} />
        </TextRow>
      )}
    </Slice>
  )
}

function Overview({ detail, catalog, node, entry, pane, kind, supplement, onSelectNode }) {
  const { model, actions } = detail
  const aliases = nodeAliases(node)
  const [focus, select] = useState(pane === 'technology' || pane === 'version' ? 'execution' : 'input')
  return (
    <>
      {actions.length ? (
        <NodeOverview {...{ detail, supplement, focus, select, onSelectNode }} />
      ) : (
        <CarrierOverview entry={entry} portNodes={detail.portNodes} onSelectNode={onSelectNode} />
      )}
      <ErpBindingTable
        binding={model.binding}
        members={detail.members}
        node={node}
        contract={model.entry.contract}
      />
      {!!aliases.length && <TextRow title="常用说法">{aliases.join('、')}</TextRow>}
      {kind === 'object' && <ObjectSummary {...{ catalog, node, detail, onSelectNode }} />}
      <Inputs detail={detail} onSelectNode={onSelectNode} />
    </>
  )
}

function ApprovalDefinitions({ detail }) {
  if (!detail.approvals.length) return null
  return (
    <Slice title="关联审批定义">
      {detail.approvals.map(({ flow, step }) => (
        <p key={`${flow.key}:${step.key}`}>
          <DevReferenceLink underline to={approvalDefinitionURL(flow, step.key)}>
            规则与事实 · 审批流程 · {archiveLabel(flow.label, step.label)}
          </DevReferenceLink> · {flow.processVersion}
        </p>
      ))}
    </Slice>
  )
}

const locateLabels = {
  canvasNodes: '在节点拓扑定位',
  splitGroups: '在节点拓扑定位拆解节点',
  references: '在节点拓扑定位代表节点',
  variants: '在节点拓扑定位合并步骤',
}

function CanvasLocation({ library, node, directory }) {
  const { target, mode, role } = directoryCanvasLocation(library, node, directory)
  return (
    <div className="erp-model-row erp-model-apart" data-canvas-target={target.id}>
      <span>
        L1 节点拓扑 · {target.chainLabel} · {CHAIN_DISPLAY_OPTIONS[mode].label}{mode === 'mainline' ? '即见' : '可见'}
        {role === 'splitGroups' && ` · 定位「${target.label}」`}
        {role === 'variants' && `。本流程变体在默认单链画布中合并到「${archiveLabel(target.label, target.variantLabel)}」。`}
      </span>
      <DevReferenceLink underline to={devFlowExplorerChainURL(target.chainKey, target.id, mode)}>
        {locateLabels[role]}
      </DevReferenceLink>
    </div>
  )
}

export default function NodeReader({
  directory,
  entry,
  detail,
  catalog,
  library,
  position,
  total,
  move,
  variants,
  onVariant,
  onSelectNode,
  pane,
  onPane,
}) {
  const { model, members } = detail
  const { node } = entry
  const { overview } = model
  const kind = modelEntryKind(node)
  const responsibility = kind === 'object'
    ? overview === node.chainLabel ? '' : overview
    : overview.match(/^[^。]+。/u)?.[0] || overview
  const context = useMemo(() => businessChainNodeContext(library, node.id), [library, node.id])
  const hasActions = detail.actions.length > 0
  const tabs = archiveTabs(detail)
  const activePane = resolveArchivePane(pane, detail)
  const collaboration = activePane === 'collaboration' || (!hasActions && activePane === 'states')
  const active = tabs.find((t) => t.value === activePane)
  return (
    <section className="erp-archive-reader" data-selected-node={node.id} aria-label="建模档案">
      <div className="erp-model-row erp-model-apart">
        <div>
          <h2>{node.label}</h2>
          <span className="erp-model-muted">
            {archiveSubtitle(node.label, CHAIN_DESIGN_DOMAINS[node.domain], CHAIN_DESIGN_TYPES[node.type], node.variantLabel || node.chainLabel)}
          </span>
        </div>
        <div className="erp-archive-reader__pager">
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
          {hasActions ? (
            <FormulaRefBadge modelTopic="tuple" extraTopics={['split']} label="五元组公式" />
          ) : <FormulaRefBadge modelTopic="carrier" label="只读红线" />}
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
        key={`${node.id}:${pane || activePane}`}
        id={active.panelId}
        className="erp-model-stack"
        role="tabpanel"
        aria-labelledby={active.tabId}
      >
        {activePane === 'impact' && <CanvasLocation {...{ library, node, directory }} />}
        {(activePane === 'impact' || collaboration) && (
          <NodeReferences
            uses={entry.uses}
            renderReference={(use) => (
              <DevReferenceLink underline to={directoryUseURL(use)}>{archiveLabel(use.label)}</DevReferenceLink>
          )}
          />
        )}
        {activePane === 'impact' && detail.parents.length > 0 && (
          <div className="erp-archive-summary" role="group" aria-label="所属分组">
            <strong>所属分组（{detail.parents.length}）</strong>
            {detail.parents.map((parent) => (
              <LinkRow
                key={parent.id}
                data-node-target={parent.id}
                sub={archiveSubtitle(parent.label, parent.chainLabel, library.byId.get(parent.parentId)?.label)}
                onClick={() => onSelectNode(parent.id)}
              >
                {parent.label}
              </LinkRow>
            ))}
          </div>
        )}
        {members.length > 0 && (
          <div className="erp-archive-summary" role="group" aria-label="包含节点">
            <div className="erp-model-row">
              <Tag color="purple">父级聚合分组</Tag>
              <strong>包含节点</strong>
            </div>
            <p>L1 节点拓扑已拆解本组，以下 {groupMemberLabel(node, library)}上画布，不重复绘制父框。</p>
            <small>引用和变体可共用画布节点。各项按成员归属汇总，共用依据只计一次。</small>
            {members.map(({ ref, label }) => (
              <LinkRow key={ref.id} onClick={() => onSelectNode(ref.id)}>{label}</LinkRow>
            ))}
          </div>
        )}
        {model.source && (
          <div className="erp-archive-summary" role="group" aria-label="标准定义">
            <p>本条目为跨处复用引用，L1 节点拓扑由正式节点「{model.source.label}」统一代表，不重复绘制独立框。</p>
            <LinkRow onClick={() => onSelectNode(model.source.id)}>标准定义 · {model.source.label}</LinkRow>
          </div>
        )}
        {activePane === 'impact' && detail.reusedBy.length > 0 && (
          <div className="erp-archive-summary" role="group" aria-label="复用本定义的引用条目">
            <strong>被以下引用条目复用（{detail.reusedBy.length} 处）</strong>
            {detail.reusedBy.map((ref) => (
              <LinkRow
                key={ref.id}
                data-node-target={ref.id}
                sub={archiveSubtitle(ref.label, ref.chainLabel, library.byId.get(ref.parentId)?.label)}
                onClick={() => onSelectNode(ref.id)}
              >
                {ref.label}
              </LinkRow>
            ))}
          </div>
        )}
        {activePane === 'impact' && (
          <Overview
            {...{ detail, catalog, node, entry, pane, kind, onSelectNode }}
            supplement={overview.slice(responsibility.length)}
          />
        )}
        {activePane === 'conditions' && (
          <>
            <Rules detail={detail} />
            <Exceptions detail={detail} />
          </>
        )}
        {activePane === 'states' && hasActions && (
          <>
            <States detail={detail} />
            <Events detail={detail} />
          </>
        )}
        {collaboration && (
          <>
            {!hasActions && kind === 'object' && <ObjectSummary {...{ catalog, node, detail, onSelectNode }} />}
            <Roles detail={detail} />
            <NodeRelations library={library} node={node} context={context} />
            <ApprovalDefinitions detail={detail} />
          </>
        )}
        {activePane === 'facts' && <Facts detail={detail} onSelectNode={onSelectNode} />}
        {activePane === 'uses' && <Evidence model={model} detail={detail} />}
      </div>
    </section>
  )
}

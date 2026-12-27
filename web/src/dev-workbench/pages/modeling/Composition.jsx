import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Tag } from 'antd'
import Search from '@/common/components/SearchInput.jsx'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import Seg from '@/common/components/navigation/SlidingSegmented.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'
import { BusinessMapToolbar as Toolbar } from '../../components/flow-state/BusinessMapViewSwitch.jsx'
import { ownerText as roleLabel } from '../../components/flow-state/BusinessNodeFlow.jsx'
import BusinessConnectionDiagram from '../../components/flow-state/BusinessConnectionDiagram.jsx'
import '../../components/flow-state/businessConnectionRules.css'
import {
  MAX_MODEL_ACTIONS,
  isModelAction,
  compareModelPaths,
  modelSubprocesses,
} from '../../config/devBusinessModeling.mjs'
import { businessConnectionRules as links } from '../../config/devBusinessConnectionRuleSource.mjs'
import { connectionCaption, connectionGaps } from '../../config/devBusinessComposition.mjs'
import { workspaceURL, firstReceiptAction as inbound } from '../../config/devModelWorkspace.mjs'
import { ModelTopicDirectory, Split, LinkRow, Slice, TextRow, opts, options } from './ModelParts.jsx'
import { useModelPlan } from './ModelPlan.jsx'

export function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${name}.json`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function Compose({ chain, library, scenes, catalog, composition: entries }) {
  const { ref, current: r, edit, update, undo: revert } = useModelPlan(chain, library, scenes)
  const navigate = useNavigate()
  const { state } = useLocation()
  const choices = library.nodes.filter(isModelAction)
  const label = (id) => library.byId.get(id)?.label || '—'
  const chainName = (key) => library.chainDefinitions.get(key).label
  const { path, undo } = r
  const { changes, check, error } = compareModelPaths(library, ref?.path || [], path, links)
  if (error)
    { return (
      <>
        <Toolbar surface />
        <div role="alert" className="erp-model-note">
          {error}
          <Button onClick={() => edit(ref?.path || [], 0)}>恢复初始方案</Button>
        </div>
      </>
    ) }
  const pos = Math.max(0, Math.min(r.pos ?? 0, path.length - 1))
  const edgeIndex = Math.min(pos, check.edges.length - 1)
  const edge = check.edges[edgeIndex]
    const rule = edge?.ruleCheck
  const eligible = choices.filter(
    (n) =>
      (r.all || n.chainKey === chain) &&
      [n.label, roleLabel(n), n.chainLabel, n.id]
        .join(' ')
        .toLowerCase()
        .includes((r.q || '').trim().toLowerCase())
  )
  const picked = eligible.find((n) => n.id === r.pick) || eligible[0]
  const insert = (at, id) =>
    path.length < MAX_MODEL_ACTIONS && edit([...path.slice(0, at), id, ...path.slice(at)], at)
  function move(to) {
    const next = path.slice()
    const [id] = next.splice(pos, 1)
    next.splice(to, 0, id)
    edit(next, to)
  }
  const pending = check.edges.filter((x) => !x.matched)
  const missing = check.edges.filter((x) => connectionGaps(x).length)
  const models = modelSubprocesses(library.chainDefinitions.get(chain), catalog)
  const view = r.view || 'edit'
  const full = path.length >= MAX_MODEL_ACTIONS
  const select = (i) => update({ pos: i, view: 'edit' })

  const sample = ref?.path.includes(inbound)
  const incomplete =
    !check.matched || missing.length > 0 || check.unlistedJoinInputs.length > 0 || !links.size
  return (
    <>
      <Toolbar surface>
        <Picker
          label="业务链"
          value={chain}
          options={options(scenes)}
          onChange={(key) => navigate(workspaceURL('compose', key), { state, replace: true })}
        />
        <Seg
          aria-label="编排内容"
          value={view}
          options={opts([
            ['edit', '编排步骤'],
            ['check', '接续检查'],
            ['diff', '方案对比'],
          ])}
          onChange={(view) => update({ view })}
        />
        <Button disabled={!undo.length} onClick={revert}>
          撤销
        </Button>
        <Button
          disabled={!path.length}
          onClick={() =>
            download(`建模草案-${chain}`, {
              preview: true,
              chain,
              reference: ref?.path || [],
              path,
              changes,
              check,
            })
          }
        >
          导出草案
        </Button>
      </Toolbar>
      <Split
        width={302}
        left={
          <>
            <div className="erp-model-dir-head erp-model-stack">
              <Seg
                aria-label="可选动作范围"
                value={r.all ? 'all' : 'chain'}
                options={opts([
                  ['chain', '当前链'],
                  ['all', '跨链选择'],
                ])}
                onChange={(v) => update({ all: v === 'all', pick: null })}
              />
              <Search
                aria-label="查找编排动作"
                placeholder="动作、岗位或编号"
                value={r.q || ''}
                allowClear
                onFilter={(q) => update({ q, pick: null })}
              />
            </div>
            <ModelTopicDirectory
              title="可用动作"
              value={picked?.id}
              onPick={(pick) => update({ pick })}
              items={eligible.map((n) => ({
                key: n.id,
                label: n.label,
                sub:
                  (r.all ? `${n.chainLabel} · ` : '') + roleLabel(n) + (path.includes(n.id) ? ' · 已选' : ''),
              }))}
            />
            <div className="erp-model-compose-foot">
              {picked ? (
                <>
                  <strong>{picked.label}</strong>
                  <p>{picked.definition}</p>
                  <div className="erp-model-row">
                    <Button type="primary" disabled={full} onClick={() => insert(path.length, picked.id)}>
                      追加
                    </Button>
                    <Button disabled={full || !path.length} onClick={() => insert(pos, picked.id)}>
                      插到第 {pos + 1} 步前
                    </Button>
                    <Button
                      disabled={!path.length || picked.id === path[pos]}
                      onClick={() =>
                        edit(
                          path.map((v, i) => (i === pos ? picked.id : v)),
                          pos
                        )
                      }
                    >
                      替换
                    </Button>
                  </div>
                </>
              ) : (
                <Button onClick={() => update({ q: '', all: true })}>清除筛选</Button>
              )}
            </div>
          </>
        }
      >
        <div className="erp-model-stack" aria-label="候选方案">
          <div className="erp-model-row erp-model-apart">
            <h2>{ref?.label || chainName(chain)} · 候选方案</h2>
            <div className="erp-model-row">
              <small>
                {path.length} / {MAX_MODEL_ACTIONS} 步
              </small>
              {ref && (
                <Button disabled={!changes.length} onClick={() => edit(ref.path, 0)}>
                  还原参考
                </Button>
              )}
              {sample && !changes.length && (
                <Button
                  id="skip-receive"
                  onClick={() =>
                    edit(
                      ref.path.filter((id) => id !== inbound),
                      ref.path.indexOf(inbound) - 1
                    )
                  }
                >
                  试删入库
                </Button>
              )}
              <Button disabled={!path.length} onClick={() => edit([], 0)}>
                清空
              </Button>
            </div>
          </div>
          <p className="erp-model-muted">
            {ref?.scope || '本链没有登记参考路径。可从左侧逐步放入动作，分支和子流程见链路图。'}{' '}
            草案仅在本次工作台内保留，不写入 ERP。
          </p>
          <div className="erp-model-row" role="status" data-incomplete={incomplete ? 'yes' : 'no'}>
            <Tag color={incomplete ? 'orange' : 'green'}>
              {!links.size
                ? '未读取到连线规则'
                : check.issue ||
                  `接续相符 ${check.edges.length - pending.length} / ${check.edges.length}`}
            </Tag>
            {!!pending.length && (
              <Button onClick={() => select(check.edges.indexOf(pending[0]))}>
                定位 {pending.length} 处断点
              </Button>
            )}
            {!!missing.length && (
              <Button onClick={() => select(check.edges.indexOf(missing[0]))}>
                {missing.length} 处缺依据
              </Button>
            )}
            {!!check.unlistedJoinInputs.length && (
              <Tag color="orange">{check.unlistedJoinInputs.length} 处汇合待核</Tag>
            )}
            <small>仅检查相邻动作，分支完整性、同单和权限另核。</small>
          </div>
          {view === 'edit' && (
            <>
              {path.length ? (
                <div className="erp-model-row">
                  <strong>第 {pos + 1} 步</strong>
                  <Button disabled={pos === 0} onClick={() => move(pos - 1)}>
                    前移
                  </Button>
                  <Button disabled={pos === path.length - 1} onClick={() => move(pos + 1)}>
                    后移
                  </Button>
                  <Button
                    onClick={() =>
                      edit(
                        path.filter((_, i) => i !== pos),
                        Math.max(pos - 1, 0)
                      )
                    }
                  >
                    移出
                  </Button>
                </div>
              ) : (
                <p className="erp-model-note">请从可用动作中选择一项，再点「追加」。</p>
              )}
              {path[pos] && <TextRow title={library.byId.get(path[pos]).label}>{library.byId.get(path[pos]).definition}</TextRow>}
              <div className="erp-model-flow-list">
                {path.map((id, i) => (
                  <React.Fragment key={i}>
                    <button type="button" aria-pressed={i === pos} onClick={() => select(i)}>
                      <span className="erp-model-order">{i + 1}</span>
                      <strong>{label(id)}</strong>
                      <small>
                        {entries.get(id).node.chainKey !== chain
                          ? `${entries.get(id).node.chainLabel} · `
                          : ''}
                        {roleLabel(entries.get(id).node)}
                      </small>
                    </button>
                    {check.edges[i] && (
                      <button
                        type="button"
                        className="erp-model-wire"
                        aria-current={i === edgeIndex ? 'step' : undefined}
                        data-warn={!check.edges[i].matched}
                        onClick={() => select(i)}
                      >
                        ↓ {connectionCaption(check.edges[i])} {check.edges[i].via}
                        {connectionGaps(check.edges[i]).length ? ' · 缺依据' : ''}
                      </button>
                    )}
                  </React.Fragment>
                ))}
              </div>
              {edge && (
                <Slice
                  title={`第 ${edgeIndex + 1} → ${edgeIndex + 2} 步 · ${edge.label}`}
                  more={
                    rule && (
                      <span>{rule.rule.label}规则</span>
                    )
                  }
                >
                  <p>{edge.reason}</p>
                  {rule?.checks.map((c) => (
                    <TextRow key={c.key} title={c.label}>
                      {c.value || '未登记，需补充依据'}
                    </TextRow>
                  ))}
                  {!edge.matched &&
                    ref?.path.includes(edge.from) &&
                    ref.path.indexOf(edge.to) === ref.path.indexOf(edge.from) + 2 && (
                      <Button
                        disabled={full}
                        onClick={() => insert(edgeIndex + 1, ref.path[ref.path.indexOf(edge.from) + 1])}
                      >
                        按参考补回「{label(ref.path[ref.path.indexOf(edge.from) + 1])}」
                      </Button>
                    )}
                </Slice>
              )}
            </>
          )}
          {view === 'check' && (
            <Slice title="逐段核对">
              {check.edges.map((x, i) => (
                <LinkRow
                  key={i}
                  onClick={() => select(i)}
                  sub={
                    x.reason +
                    (x.ruleCheck?.missing.length
                      ? ` 待补 ${x.ruleCheck.missing.map((f) => f.label).join('、')}`
                      : '')
                  }
                  extra={<Tag color={x.matched ? 'blue' : 'orange'}>{connectionCaption(x)}</Tag>}
                >
                  {i + 1} {label(x.from)} → {label(x.to)}
                </LinkRow>
              ))}
              {check.unlistedJoinInputs.map((x) => (
                <LinkRow key={x.index} onClick={() => select(x.index)}>
                  第 {x.index + 1} 步未列出 {x.missing.join('、')}，请核对结果载体
                </LinkRow>
              ))}
            </Slice>
          )}
          {view === 'diff' && (
            <Slice title={ref ? '与登记参考逐位对比' : '从空白方案开始'}>
              <table className="erp-model-table" data-table-lines="appearance">
                <thead>
                  <tr>
                    <th>顺序</th>
                    <th>登记参考</th>
                    <th>当前方案</th>
                    <th>变化</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(path.length, ref?.path.length || 0) }, (_, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td>{label(ref?.path[i])}</td>
                      <td>{label(path[i])}</td>
                      <td>
                        {!path[i]
                          ? '移出'
                          : !ref?.path[i]
                            ? '新增'
                            : ref.path[i] === path[i]
                              ? '一致'
                              : '不同'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Slice>
          )}
          {models.length > 0 && (
            <Slice title="引用已登记子流程">
              {models.map((d) => (
                <TextRow key={d.key} title={d.label}>{d.processVersion}</TextRow>
              ))}
            </Slice>
          )}
        </div>
      </Split>
    </>
  )
}
export function Wires({ selected }) {
  const [r, set] = React.useState({})
  const { state } = useLocation()
  const navigate = useNavigate()
  const update = (patch) => set((prev) => ({ ...prev, ...patch }))
  const rule = selected ? links.get(selected) : links.values().next().value
  if (!rule) {
    return (
      <>
        <Toolbar surface />
        <WorkbenchNotice
          title="未读取到该连线规则"
          tone="error"
          action={links.size ? <Button onClick={() => navigate(workspaceURL('connections'), { state, replace: true })}>重选连线规则</Button> : null}
        />
      </>
    )
  }
  const interaction = {
    node: r.point,
    path: rule.paths[r.wire],
    onNode: (point) => update({ point, wire: null }),
    onPath: (path) => update({ wire: rule.paths.indexOf(path), point: null }),
  }
  return (
    <>
      <Toolbar surface>
        <small>核对连接方向、条件、去向与交接对象</small>
      </Toolbar>
      <Split
        left={
          <ModelTopicDirectory
            items={[...links.values()]}
            title="关系类型"
            value={rule.key}
            onPick={(key) => {
              set({})
              navigate(workspaceURL('connections', null, key), { state, replace: true })
            }}
          />
        }
      >
        <div className="erp-model-stack">
          <h2>{rule.label}</h2>
          <p>{rule.description}</p>
          <div className="erp-model-note">
            <BusinessConnectionDiagram rule={rule} interaction={interaction} />
            <p>{rule.example}</p>
            {interaction.path ? (
              <strong>
                当前连线 {interaction.path.from} → {interaction.path.to} · {interaction.path.label}
              </strong>
            ) : interaction.node ? (
              <strong>当前对象 {interaction.node}</strong>
            ) : (
              <small>点选端点或连线可定位对应关系。</small>
            )}
          </div>
          <Slice title="连接时需说明">
            <div className="erp-model-row">
              {rule.fields.map((f) => (
                <Tag key={f.key}>{f.label}</Tag>
              ))}
            </div>
            {rule.paths.map((p, i) => (
              <LinkRow
                key={i}
                onClick={() => interaction.onPath(p)}
                aria-pressed={interaction.path === p || [p.from, p.to].includes(interaction.node)}
                sub={p.label}
              >
                {p.from} → {p.to}
              </LinkRow>
            ))}
          </Slice>
        </div>
      </Split>
    </>
  )
}

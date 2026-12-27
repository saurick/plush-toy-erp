import { useMemo, useState } from 'react'
import { Tag } from 'antd'
import SearchInput from '@/common/components/SearchInput.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import { BusinessCaseIndex } from '../../components/DevBusinessRulesPanel.jsx'
import { WorkbenchToolbar as Toolbar } from '../../components/WorkbenchPattern.jsx'
import {
  distinctResultCount,
  reviewModes,
  reviewScopes,
  reviewStatuses,
  inventoryCheck,
  reviewGaps,
} from '../../config/devModelReview.mjs'
import { firstReceiptAction } from '../../config/devModelWorkspace.mjs'
import { modelLibrary as library } from '../../config/devModelLibrary.mjs'
import { TextRow, Slice } from '../modeling/ModelParts.jsx'
import { ModelChart } from '../modeling/ModelChart.jsx'
import { useReviewEvidence } from './useReviewEvidence.mjs'
import { ClearFilter, Result, ReviewSplit, ReviewTable, NodeNames } from './ReviewParts.jsx'
import { ruleGraph } from './ReviewGraph.mjs'

const inventory = inventoryCheck()
const groups = [
  ['静态契约匹配', ['matched'], '只核对定义与接续', 'green'],
  ['当前实测通过', ['passed'], '同一具名用例计一次', 'green'],
  [
    '受阻或待重测',
    ['attention', 'blocked', 'intercept', 'failed', 'retest', 'partial'],
    '点击查受影响项',
    'red',
  ],
  ['历史或未接入', ['stale', 'unwired', 'unverified'], '与当前通过分列', 'gold'],
]
function summary(rows, keys) {
  return distinctResultCount(rows, keys)
}
function Distribution({ rows, scope, result, filter }) {
  return (
    <div className="erp-check-board">
      <div className="erp-check-summary">
        {groups.map(([label, keys, sub, tone], i) => {
          const key = `group-${i}`
          return (
            <button
              type="button"
              key={key}
              aria-pressed={result === key}
              data-tone={tone}
              onClick={() => filter({ result: result === key ? null : key })}
            >
              <span>{label}</span>
              <strong>{summary(rows, keys)} 项</strong>
              <small>{sub}</small>
            </button>
          )
        })}
      </div>
      <div role="group" aria-label="六类验证覆盖分布" className="erp-check-scopes">
        {reviewScopes.map(({ value, label }) => {
          const items = rows.filter((r) => r.scope === value)
          const count = summary(items, ['passed', 'matched', 'covered'])
          return (
            <button
              type="button"
              key={value}
              aria-pressed={scope === value}
              title={`${label} · ${items.length} 项，静态匹配、当批覆盖或实测通过 ${count} 项`}
              onClick={() => filter({ scope: scope === value ? null : value })}
            >
              <span>{label}</span>
              <b>{items.length}</b>
              <span className="erp-check-track">
                <span style={{ width: `${items.length ? (100 * count) / items.length : 0}%` }} />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
function CheckDetail({ row, mode, mappings, settings, origin }) {
  const node = row.nodes.includes(origin) ? origin : row.nodes[0]
  const configs = settings.filter((s) => s.key === row.config || s.nodes.includes(node))
  const rules = mappings.filter((m) => row.ruleIDs?.includes(m.id))
  return (
    <div className="erp-model-stack">
      <div className="erp-model-row erp-model-apart">
        <h2>
          {row.number} · {row.scopeName}
        </h2>
        <Result status={row.status} />
      </div>
      <span className="erp-model-muted">{row.layer}</span>
      <div className="erp-archive-note" role="status">
        <strong>当前推演 · {mode.label}</strong>
        {row.reason ||
          (mode.value === 'baseline' ? '按登记条件核对，未改变执行证据。' : '当前推演未涉及这一项。')}
        {row.reason && (
          <div>
            原始证据 <Result status={row.actual} />
          </div>
        )}
      </div>
      <TextRow title="验证场景">{row.label}</TextRow>
      {node && (
        <>
          <TextRow title="绑定节点">{library.byId.get(node)?.label || '引用已失效'}</TextRow>
          <TextRow title="节点编号">
            <code>{node}</code>
          </TextRow>
        </>
      )}
      <TextRow title="具名依据">
        <code>{row.basis}</code>
      </TextRow>
      <TextRow title="核心断言">{row.expected}</TextRow>
      {configs.map((config) => (
        <TextRow key={config.key} title={config.label}>{config.status} · {config.guard}</TextRow>
      ))}
      {rules.map((rule) => (
        <TextRow key={rule.id} title="关联规则">
          {rule.label}{rule.standard !== row.expected && <p>{rule.standard}</p>}
        </TextRow>
      ))}
      {row.nodes.length > 1 && (
        <Slice title="其他关联节点">
          <NodeNames ids={row.nodes.filter((id) => id !== node)} />
        </Slice>
      )}
    </div>
  )
}
function Rules({ mappings, params, update }) {
  const origin = params.get('origin')
  const rows = mappings.filter((r) => !origin || r.nodes.includes(origin)).map((r) => ({ ...r, key: r.id }))
  // 保留所有规则供查阅。只有两侧均有登记时才画线，不能从“未关联”生成来源。
  const connected = rows.filter((r) => r.nodes.length && r.tests.length)
  const active = params.has('item')
    ? rows.find((x) => x.key === params.get('item'))
    : connected.find((r) => r.nodes.includes(firstReceiptAction)) || connected[0] || rows[0]
  if (!active) return <ClearFilter onClear={() => update({ origin: null, item: null })} />
  const currentIndex = connected.indexOf(active)
  const start = Math.max(0, Math.min(currentIndex - 2, connected.length - 5))
  const graphic =
    currentIndex < 0
      ? null
      : ruleGraph(
          connected.slice(start, start + 5).map((r) => ({
            key: r.key,
            node: library.byId.get(origin || r.nodes[0]).label,
            label: r.label,
            basis: r.tests[0].name,
            status: `${r.tests.length} 项 · ${reviewStatuses[r.status][0]}`,
          }))
        )
  const choose = (row) => update({ item: row.key })
  return (
    <section data-workbench-area="content" className="erp-model-stack erp-review-sheet">
      {graphic && (
        <ModelChart
          kind="mapping"
          graph={graphic}
          active={`${active.key}-rule`}
          select={(key) => choose(rows.find((r) => r.key === graphic.nodes.find((n) => n.key === key).item))}
        />
      )}
      <div className="erp-archive-note">
        <strong>
          {active.label} · {active.tests.length} 个具名用例
        </strong>
        <span>{active.standard}</span>
      </div>
      <ReviewTable
        label="规则与用例映射"
        columns={[['规则', '22%'], ['关联节点', '24%'], ['用例与依据'], ['状态', '14%']]}
        rows={rows}
        active={active.key}
        onSelect={choose}
        render={(r) => [
          <strong key="rule">{r.label}</strong>,
          <NodeNames key="nodes" ids={r.nodes} />,
          r.tests.map((t) => (
            <div key={t.id}>
              <code>{t.name}</code>
            </div>
          )),
          <Result key="status" status={r.status} />,
        ]}
      />
    </section>
  )
}
function Gaps({ rows, mappings }) {
  const rules = new Map(mappings.map((rule) => [rule.id, rule]))
  const checks = new Map(rows.map((check) => [check.key, check]))
  const gaps = reviewGaps(rows, mappings, inventory).map((x, i) => ({ ...x, key: i }))
  return (
    <section data-workbench-area="content" className="erp-model-side erp-review-gaps">
      <h2>缺口与漂移 · {gaps.length} 项</h2>
      {gaps.length ? (
        <ReviewTable
          label="缺口与漂移"
          columns={[['编号', '9%'], ['类型', '12%'], ['缺口说明', '33%'], ['关联对象', '18%'], ['核对建议']]}
          rows={gaps}
          render={(x, i) => [
            i + 1,
            x.type,
            x.label,
            <div key="target">
              {x.target}
              {x.rule && <small>{rules.get(x.rule)?.standard}</small>}
              {x.item && <small>{checks.get(x.item)?.basis}</small>}
            </div>,
            x.advice,
          ]}
        />
      ) : (
        <span>当前没有可列出的缺口。请另查尚在读取的证据。</span>
      )}
    </section>
  )
}
export default function Verification(props) {
  const { params, update, view, reviewMode, setReviewMode, settings } = props
  const { rows, mappings, errors, loading } = useReviewEvidence(props)
  const [receipt, record] = useState(null)
  const origin = params.get('origin')
  const config = params.get('config')
  const query = params.get('query') || ''
  const scope = params.get('scope')
  const result = params.get('result')
  const mode = reviewModes.find((x) => x.value === reviewMode)
  const filter = (delta) => {
    record(null)
    update({ item: null, ...delta })
  }
  const clear = () => filter({ scope: null, result: null, origin: null, config: null, query: null })
  const selectedSetting = settings.find((x) => x.key === config)
  const source = useMemo(
    () =>
      rows.filter(
        (row) =>
          (!origin || row.nodes.includes(origin)) &&
          (!config || row.config === config || row.nodes.some((id) => selectedSetting?.nodes.includes(id))) &&
          (!query ||
            [
              row.number,
              row.label,
              row.basis,
              row.scopeName,
              ...row.nodes.map((id) => library.byId.get(id)?.label),
            ]
              .join(' ')
              .toLowerCase()
              .includes(query.toLowerCase()))
      ),
    [rows, origin, config, query, selectedSetting]
  )
  const group = groups.find((x, i) => result === `group-${i}`)
  const checks = source.filter(
    (row) =>
      (!scope || row.scope === scope) &&
      (!result || (group ? group[1].includes(row.status) : row.status === result))
  )
  const requested = params.get('item')
  const selected = requested ? checks.find((x) => x.key === requested) : checks[0]
  const matrix = view === 'matrix'
  const statusOptions = [
    { value: '', label: '全部状态' },
    ...groups.map(([label], i) => ({ value: `group-${i}`, label })),
    ...Object.entries(reviewStatuses)
      .filter(([key]) => source.some((r) => r.status === key))
      .map(([value, [label]]) => ({ value, label })),
  ]
  const activeFilters = Boolean(scope || result || origin || config || query || params.get('item'))
  const run = () =>
    record({ count: checks.length, impacted: checks.filter((r) => r.reason).length, mode: mode.label })
  return (
    <>
      <Toolbar
        surface
        view={
          matrix ? (
            <div className="erp-model-search">
              <SearchInput
                aria-label="搜索验证场景"
                placeholder="场景、节点或用例"
                allowClear
                value={query}
                onFilter={(value) => filter({ query: value })}
              />
            </div>
          ) : view === 'mapping' ? (
            <BusinessCaseIndex value="mapping" />
          ) : (
            <strong>按当前证据核对缺失、过期与未接入项</strong>
          )
        }
        actions={
          <>
            {activeFilters && <Button onClick={clear}>清除筛选</Button>}
            {matrix && (
              <Button type="primary" onClick={run} disabled={!checks.length}>
                运行推演
              </Button>
            )}
          </>
        }
      >
        {matrix && (
          <Picker
            label="状态"
            options={statusOptions}
            value={result || ''}
            onChange={(value) => filter({ result: value })}
          />
        )}
        {view !== 'mapping' && (
          <Picker
            label="联动推演"
            value={reviewMode}
            options={reviewModes}
            onChange={(m) => {
              setReviewMode(m)
              filter({ result: null })
            }}
          />
        )}
        {errors.length > 0 && (
          <span role="alert">{errors.join('、')}读取失败，请刷新视图。登记依据仍可查阅。</span>
        )}
        {origin && <Tag color="blue">{library.byId.get(origin)?.label || '来源节点已失效'}</Tag>}
        {config && <Tag color="blue">{selectedSetting?.label || '配置项已失效'}</Tag>}
      </Toolbar>
      {view === 'mapping' ? (
        <Rules {...{ mappings, params, update }} />
      ) : view === 'drift' ? (
        <Gaps rows={source} mappings={mappings} />
      ) : (
        <ReviewSplit
          ratio={0.62}
          title="六类验证矩阵"
          identity={selected?.key}
          left={
            <>
              <Distribution rows={source} scope={scope} result={result} filter={filter} />
              <div className="erp-review-count" role="status" aria-busy={loading}>
                {checks.length} / {rows.length} 项
                {receipt && (
                  <span>
                    本次推演 · {receipt.mode} · {receipt.count} 项中 {receipt.impacted} 项受影响，未执行测试
                  </span>
                )}
              </div>
              {checks.length ? (
                <ReviewTable
                  label="六类验证矩阵"
                  columns={[
                    ['编号', '13%'],
                    ['范围', '16%'],
                    ['验证场景'],
                    ['证据层', '19%'],
                    ['状态', '16%'],
                  ]}
                  rows={checks}
                  active={selected?.key}
                  onSelect={(x) => update({ item: x.key })}
                  render={(r) => [
                    <code key="id">{r.number}</code>,
                    r.scopeName,
                    <div key="name">
                      <strong>{r.label}</strong>
                      <small
                        title={r.basis}
                        className={r.testID && !r.reason ? 'erp-review-test-name' : undefined}
                      >
                        {r.reason || r.basis}
                      </small>
                    </div>,
                    r.layer,
                    <Result key="status" status={r.status} />,
                  ]}
                />
              ) : (
                <ClearFilter onClear={clear} />
              )}
            </>
          }
        >
          {selected ? (
            <CheckDetail origin={origin} row={selected} mode={mode} mappings={mappings} settings={settings} />
          ) : (
            <ClearFilter onClear={clear}>
              {requested ? '所选用例已变化或不在筛选范围内。' : '请放宽筛选条件。'}
            </ClearFilter>
          )}
        </ReviewSplit>
      )}
    </>
  )
}

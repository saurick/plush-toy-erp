import { useMemo, useState } from 'react'
import { Tag } from 'antd'
import { ReadingSwitch } from '../../components/WorkbenchReadingViews.jsx'
import AppPagination from '@/common/components/pagination/AppPagination.jsx'
import {
  createWorkCenterTablePagination,
  WORK_CENTER_DEFAULT_PAGE_SIZE,
} from '@/erp/utils/workCenterPagination.mjs'
import { filterBusinessRuleRows } from '../../config/devBusinessRules.mjs'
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
  filterReviewGaps,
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
  ['静态契约匹配', ['matched'], '只核对定义与接续'],
  ['当前实测通过', ['passed'], '同一具名用例计一次'],
  ['受阻或待重测', ['attention', 'blocked', 'intercept', 'failed', 'retest', 'partial'], '查受影响项'],
  ['历史或未接入', ['stale', 'unwired', 'unverified'], '与当前通过分列'],
]

// 状态按具名用例去重，范围保留登记项总数。两组均基于搜索结果，互相切换时分母不变。
function scopeOptions(rows) {
  return reviewScopes.map(({ value, label }) => {
    const items = rows.filter((row) => row.scope === value)
    const count = distinctResultCount(items, ['passed', 'matched', 'covered'])
    return {
      value,
      label: `${label} · ${count}/${items.length}`,
      selectedLabel: label,
      title: `${label} · ${items.length} 项，静态匹配、当批覆盖或实测通过 ${count} 项`,
    }
  })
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
// 以选中项确定页码，让图中定位、书签和证据刷新共用同一份选择。
function VerificationTable({ rows, active, onSelect, pageSizeState, ...props }) {
  const local = useState(WORK_CENTER_DEFAULT_PAGE_SIZE)
  const [pageSize, setPageSize] = pageSizeState ?? local
  const index = Math.max(0, rows.findIndex((row) => row.key === active))
  const start = Math.floor(index / pageSize) * pageSize
  const pagination = createWorkCenterTablePagination({
    current: start / pageSize + 1,
    pageSize,
    total: rows.length,
    onChange: (page, size) => {
      setPageSize(size)
      onSelect(rows[(page - 1) * size])
    },
  })
  return (
    <>
      <ReviewTable {...props} active={active} onSelect={onSelect} rows={rows.slice(start, start + pageSize)} />
      <AppPagination {...pagination} />
    </>
  )
}

function Rules({ mappings, params, update, reading }) {
  const pageSizeState = useState(WORK_CENTER_DEFAULT_PAGE_SIZE)
  const origin = params.get('origin')
  const query = params.get('query') || ''
  const rows = filterBusinessRuleRows(mappings, { query })
    .filter((r) => !origin || r.nodes.includes(origin))
    .map((r) => ({ ...r, key: r.id }))
  // 保留所有规则供查阅。只有两侧均有登记时才画线，不能从“未关联”生成来源。
  const connected = rows.filter((r) => r.nodes.length && r.tests.length)
  const active = params.has('item')
    ? rows.find((x) => x.key === params.get('item'))
    : query || origin
      ? rows[0]
      : connected.find((r) => r.nodes.includes(firstReceiptAction)) || connected[0] || rows[0]
  if (!active) return <ClearFilter onClear={() => update({ origin: null, item: null, query: null })} />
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
    <section data-workbench-area="content" className="erp-model-stack erp-review-sheet erp-review-mapping">
      {reading === 'graph' &&
        (graphic ? (
          <ModelChart
            kind="mapping"
            graph={graphic}
            active={`${active.key}-rule`}
            select={(key) => choose(rows.find((r) => r.key === graphic.nodes.find((n) => n.key === key).item))}
          />
        ) : (
          <p role="status">当前规则缺少节点或用例，暂时无法绘制完整关系。可切换到映射明细核对。</p>
        ))}
      <div className="erp-archive-note">
        <strong>
          {active.label} · {active.tests.length} 个具名用例
        </strong>
        <span>{active.standard}</span>
      </div>
      {reading === 'table' && (
        <VerificationTable
          pageSizeState={pageSizeState}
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
      )}
    </section>
  )
}
function GapDetail({ gap, ...context }) {
  const { rule, check } = gap
  return (
    <div className="erp-model-stack">
      <div className="erp-archive-note">
        <strong>{gap.type} · {gap.direction}</strong>
        <span>{gap.advice}</span>
      </div>
      {check ? (
        <CheckDetail {...context} row={check} />
      ) : (
        <>
          <h2>{gap.label}</h2>
          <TextRow title="关联对象"><code>{gap.target}</code></TextRow>
          {rule && (
            <>
              <TextRow title="规则标准">{rule.standard}</TextRow>
              <TextRow title="绑定节点"><NodeNames ids={rule.nodes} /></TextRow>
              <Slice title={`具名用例 · ${rule.tests.length} 项`}>
                {rule.tests.map((test) => (
                  <div className="erp-model-row" key={test.id}>
                    <Result status={test.status} />
                    <code>{test.name}</code>
                  </div>
                ))}
              </Slice>
            </>
          )}
        </>
      )}
    </div>
  )
}

function gapResults({ rows, mappings, query, result, origin, config }) {
  const scoped = Boolean(origin || config)
  const nodes = scoped && new Set(rows.flatMap((row) => row.nodes))
  const rules = scoped
    ? mappings.filter((rule) => rule.nodes.some((id) => nodes.has(id) && (!origin || origin === id)))
    : mappings
  const gaps = reviewGaps(rows, rules, scoped ? { missing: [], unresolved: [] } : inventory)
  return { ...filterReviewGaps(gaps, query, result), scoped }
}

function Gaps({ matches, scoped, mappings, query, result, filter, requested, loading, mode, settings, origin }) {
  const selected = requested ? matches.find((x) => x.key === requested) : matches[0]
  return (
    <ReviewSplit
      ratio={0.62}
      title="缺口与漂移"
      identity={selected?.key}
      left={
        matches.length ? (
          <VerificationTable
            label="缺口与漂移"
            columns={[['类型', '19%'], ['缺口说明'], ['关联对象', '23%'], ['核对方向', '21%']]}
            rows={matches}
            active={selected?.key}
            onSelect={(row) => filter({ item: row.key })}
            render={(gap) => [
              gap.check ? <Result key="type" status={gap.check.status} /> : gap.type,
              gap.label,
              <code key="target">{gap.target}</code>,
              gap.direction,
            ]}
          />
        ) : loading ? null : query || result || scoped ? (
          <div className="erp-review-empty" role="status">当前条件没有匹配项</div>
        ) : (
          <div className="erp-review-empty">当前没有可列出的缺口。</div>
        )
      }
    >
      {selected ? (
        <GapDetail gap={selected} {...{ mode, mappings, settings, origin }} />
      ) : requested && !loading && matches.length ? (
        <div className="erp-review-empty">
          所选缺口已变化或不在筛选范围内。
          <Button onClick={() => filter({})}>查看首项</Button>
        </div>
      ) : null}
    </ReviewSplit>
  )
}
export default function Verification(props) {
  const { params, update, view, reviewMode, setReviewMode, settings } = props
  const { rows, mappings, errors, loading } = useReviewEvidence(props)
  const [reading, setReading] = useState('table')
  const [receipt, record] = useState(null)
  const origin = params.get('origin')
  const config = params.get('config')
  const query = params.get('query') || ''
  const matrix = view === 'matrix'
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
          (!matrix || !query ||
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
    [rows, origin, config, matrix, query, selectedSetting]
  )
  const gaps = view === 'drift' ? gapResults({ rows: source, mappings, query, result, origin, config }) : null
  const group = groups.find((x, i) => result === `group-${i}`)
  const checks = source.filter(
    (row) =>
      (!scope || row.scope === scope) &&
      (!result || (group ? group[1].includes(row.status) : row.status === result))
  )
  const requested = params.get('item')
  const selected = requested ? checks.find((x) => x.key === requested) : checks[0]
  const statusOptions = [
    { value: '', label: '全部状态' },
    ...groups.map(([label, keys, title], i) => ({
      value: `group-${i}`,
      label,
      count: distinctResultCount(source, keys),
      title,
    })),
    ...Object.entries(reviewStatuses)
      .filter(([key]) => source.some((r) => r.status === key))
      .map(([value, [label]]) => ({ value, label })),
  ]
  const activeFilters = Boolean(scope || result || origin || config || query)
  const run = () =>
    record({ count: checks.length, impacted: checks.filter((r) => r.reason).length, mode: mode.label })
  return (
    <>
      <Toolbar
        surface
        view={view === 'mapping' ? <BusinessCaseIndex value="mapping" /> : null}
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
        {view === 'mapping' && (
          <ReadingSwitch
            label="映射查阅方式"
            value={reading}
            onChange={setReading}
            options={[
            { value: 'table', label: '映射明细' },
            { value: 'graph', label: '关联图' },
          ]}
          />
        )}
        <div className={gaps ? 'erp-review-gap-search' : 'erp-model-search'}>
          <SearchInput
            key={view}
            aria-label={matrix ? '搜索验证场景' : view === 'mapping' ? '搜索规则映射' : '搜索缺口'}
            placeholder={matrix ? '场景、节点或用例' : view === 'mapping' ? '规则、标准或用例' : '缺口、对象或依据'}
            allowClear
            value={query}
            onFilter={(value) => filter({ query: value })}
          />
        </div>
        {gaps && (
          <div className="erp-review-types" aria-busy={loading}>
            <Picker
              label="缺口类型"
              options={gaps.options}
              value={result || ''}
              onChange={(value) => filter({ result: value })}
            />
          </div>
        )}
        {matrix && (
          <Picker
            label="验证范围"
            value={scope || ''}
            emptyLabel="全部范围"
            options={scopeOptions(source)}
            onChange={(value) => filter({ scope: value || null })}
          />
        )}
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
      {gaps && loading && <div role="status">正在读取证据，数量尚未齐全</div>}
      {view === 'mapping' ? (
        <Rules {...{ mappings, params, update, reading }} />
      ) : view === 'drift' ? (
        <Gaps
          {...gaps}
          {...{ mappings, query, result, filter, requested, loading, mode, settings, origin }}
        />
      ) : (
        <ReviewSplit
          ratio={0.62}
          title="六类验证矩阵"
          identity={selected?.key}
          left={
            <>
              <div className="erp-review-count" role="status" aria-busy={loading}>
                {checks.length} / {rows.length} 项
                {receipt && (
                  <span>
                    本次推演 · {receipt.mode} · {receipt.count} 项中 {receipt.impacted} 项受影响，未执行测试
                  </span>
                )}
              </div>
              {checks.length ? (
                <VerificationTable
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
                <div className="erp-review-empty" role="status">当前条件没有匹配项，请放宽筛选条件。</div>
              )}
            </>
          }
        >
          {selected ? (
            <CheckDetail origin={origin} row={selected} mode={mode} mappings={mappings} settings={settings} />
          ) : requested && checks.length ? (
            <ClearFilter onClear={clear}>所选用例已变化或不在筛选范围内。</ClearFilter>
          ) : null}
        </ReviewSplit>
      )}
    </>
  )
}

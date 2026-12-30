import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Tag } from 'antd'
import { ReadingSwitch } from '../../components/WorkbenchReadingViews.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ModelChart } from '../modeling/ModelChart.jsx'
import { impactGraph } from './ReviewGraph.mjs'
import '../modeling/nodeArchive.css'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import CustomerConfigImpact from '../customer-config/CustomerConfigImpact.jsx'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import { reviewModes } from '../../config/devModelReview.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import { TextRow, Slice } from '../modeling/ModelParts.jsx'
import { useReviewEvidence } from './useReviewEvidence.mjs'
import { ClearFilter, ReviewSplit, ReviewTable, NodeNames, Result } from './ReviewParts.jsx'
import { DevPageRefresh } from '../../components/DevPageHeader.jsx'
import { useDevWorkspaceNavigation } from '../../components/DevPageNav.jsx'
import { useSettingsForOverview } from './useReviewSettings.mjs'
import '../modeling/modelWorkspace.css'
import './review.css'

const categories = { all: '全部', fixed: '固定领域规则', config: '允许配置差异', external: '外部扩展候选' }
const colors = { fixed: 'red', config: 'blue', external: 'purple' }

function LinkedChecks({ checks }) {
  // 仅合并相邻的相同说明，保留每条检查的身份、顺序与原始证据。
  const groups = []
  for (const check of checks) {
    const previous = groups.at(-1)
    if (previous && previous[0].label === check.label && previous[0].expected === check.expected) {
      previous.push(check)
    } else {
      groups.push([check])
    }
  }
  return (
    <div className="erp-review-scroll">
      <AppReadTable className="erp-review-table" aria-label="当前配置的联动检查">
        <colgroup><col style={{ width: '40%' }} /><col /><col style={{ width: '22%' }} /></colgroup>
        <thead><tr><th scope="col">检查项与预期</th><th scope="col">验证依据</th><th scope="col">结果</th></tr></thead>
        {groups.map((group) => (
          <tbody key={group[0].key}>
            {group.map((check, index) => (
              <tr key={check.key}>
                {index === 0 && (
                  <th scope="rowgroup" rowSpan={group.length}>
                    {check.label}
                    <p>{check.expected}</p>
                  </th>
                )}
                <td>{check.basis}{check.reason && <p>{check.reason}</p>}</td>
                <td>
                  <Result status={check.status} />
                  {check.reason && <small>原始证据 <Result status={check.actual} /></small>}
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </AppReadTable>
    </div>
  )
}

function SettingDetail({ route, active, checks, setReviewMode, reviewMode }) {
  const [choice, select] = useState('guard')
  const [view, setView] = useState('graph')
  const inspect = (key) => {
    select(key)
    if (key === 'tests') setView('checks')
  }
  const graph = useMemo(() => impactGraph(active, checks.length), [active, checks.length])
  const messages = {
    config: active.description,
    guard: active.guard,
    nodes: <NodeNames ids={active.nodes} />,
    tests: checks.length ? '在联动检查中核对预期和结果。推演只改变本次判断，原始证据保持不变。' : '暂无直接绑定的验证项。',
  }
  return (
    <div className="erp-model-stack" data-impact-view={view}>
      <div>
        <h2>{active.label}</h2>
        <code className="erp-model-muted">{active.path}</code>
      </div>
      <ReadingSwitch
        label="配置影响查阅方式"
        value={view}
        onChange={setView}
        options={[
          { value: 'graph', label: '影响关系' },
          { value: 'checks', label: '联动检查', count: checks.length },
          { value: 'candidate', label: '候选配置影响图' },
        ]}
      />
      {view === 'candidate' ? <CustomerConfigImpact route={route} /> : view === 'graph' ? (
        <>
          <ModelChart graph={graph} kind="impact" active={choice} select={inspect} />
          <div className="erp-archive-note" aria-live="polite">
            <strong>{graph.nodes.find((x) => x.key === choice).label}</strong>
            {messages[choice]}
          </div>
          {choice !== 'config' && <TextRow title="适用范围">{active.description}</TextRow>}
          {choice !== 'guard' && <TextRow title="领域约束">{active.guard}</TextRow>}
          {choice !== 'nodes' && (
            <TextRow title="影响节点">
              <NodeNames ids={active.nodes} />
            </TextRow>
          )}
        </>
      ) : (
        <Slice
          title="联动检查"
          more={
            active.mode &&
            reviewMode !== active.mode && (
              <Button onClick={() => setReviewMode(active.mode)}>
                {active.mode === 'readonly' ? '推演仓库只读' : '推演外部 QMS'}
              </Button>
            )
          }
        >
          {checks.length ? <LinkedChecks checks={checks} /> : <span>暂无直接绑定的验证项。</span>}
        </Slice>
      )}
    </div>
  )
}
export default function Impact({ route, controlsHost }) {
  const [revision, reload] = useState(0)
  return (
    <RuleImpact
      key={revision}
      route={route}
      controlsHost={controlsHost}
      revision={revision}
      onReload={() => reload((value) => value + 1)}
    />
  )
}

function RuleImpact({ route, controlsHost, revision, onReload }) {
  const { reviewMode, setReviewMode } = useDevWorkspaceNavigation()
  const settings = useSettingsForOverview(route.overview)
  const params = new URLSearchParams(route.canonicalSearch)
  const update = route.selectImpact
  const { rows, errors } = useReviewEvidence({ settings, reviewMode, revision })
  const scope = params.get('scope') || 'all'
  const origin = params.get('origin')
  const candidates = settings.filter((s) => !origin || s.nodes.includes(origin))
  const filtered = candidates.filter((s) => scope === 'all' || scope === s.category)
  const selected = params.get('item')
  const active = selected ? filtered.find((s) => s.key === selected) : filtered[0]
  const checks = active
    ? rows.filter((r) => r.config === active.key || r.nodes.some((id) => active.nodes.includes(id)))
    : []
  const clear = () => update({ origin: null, scope: null, item: null })
  const change = (value) => update({ item: null, scope: value === 'all' ? null : value })
  const options = Object.entries(categories).map(([value, title]) => ({
    value,
    label: `${title} (${value === 'all' ? candidates.length : candidates.filter((x) => x.category === value).length})`,
  }))
  return (
    <>
      {controlsHost && createPortal(
        <>
          <Picker label="边界分类" value={scope} options={options} onChange={change} />
          {origin && <Button onClick={clear}>清除节点筛选</Button>}
          {reviewMode !== 'baseline' && (
            <>
              <Tag color="gold">{reviewModes.find((m) => m.value === reviewMode).label}</Tag>
              <Button onClick={() => setReviewMode('baseline')}>恢复基线</Button>
            </>
          )}
          <DevPageRefresh label="刷新视图" onClick={onReload} />
          {errors.length > 0 && <span role="alert">{errors.join('、')}读取失败，可刷新视图。</span>}
          {origin && <span>{modelLibrary.byId.get(origin)?.label || '来源节点已失效'}</span>}
        </>, controlsHost
      )}
      <ReviewSplit
        ratio={0.42}
        title="配置与固定领域规则清单"
        identity={active?.key}
        left={
          <>
            <div className="erp-review-intro">
              <span>固定规则不可修改。推演仅影响本次查阅，不执行测试。</span>
            </div>
            {filtered.length ? (
              <ReviewTable
                rows={filtered}
                label="配置差异与影响"
                active={active?.key}
                onSelect={(s) => update({ item: s.key })}
                columns={[['规则或配置项', '50%'], ['类型', '24%'], ['客户包状态']]}
                render={(s) => [
                  <strong key="name">{s.label}</strong>,
                  <Tag key="type" color={colors[s.category]}>
                    {s.source}
                  </Tag>,
                  s.status,
                ]}
              />
            ) : (
              <ClearFilter onClear={clear} />
            )}
          </>
        }
      >
        {active ? (
          <SettingDetail route={route} key={active.key} reviewMode={reviewMode} setReviewMode={setReviewMode} active={active} checks={checks} />
        ) : (
          <ClearFilter onClear={clear}>当前范围没有对应配置，请检查来源节点或恢复全部。</ClearFilter>
        )}
      </ReviewSplit>
    </>
  )
}

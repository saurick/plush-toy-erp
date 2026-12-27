import { useMemo } from 'react'
import { useOutletContext } from 'react-router-dom'
import { BusinessMapToolbar as Toolbar } from '../../components/flow-state/BusinessMapViewSwitch.jsx'
import { WorkbenchSurface } from '../../components/WorkbenchPattern.jsx'
import Search from '@/common/components/SearchInput.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkflowTaskDiscoveryCatalog as tasks } from '@/common/consts/workflowTaskDiscovery.generated.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import { scenes } from '../../config/devModelIndex.mjs'
import { businessChainNodeSearchText } from '../../config/devBusinessChainNodeCatalog.mjs'
import { buildDecisionCatalog } from '../../config/devDecisionCatalog.mjs'

// 模型检索仅展示当前登记内容。功能切换由各主视图的页签负责。
function modelIndex() {
  return [
    ['节点', modelLibrary.nodes.map((n) => [
      n.label, [n.chainLabel, ...n.roleLabels].join(' · '), n.definition, businessChainNodeSearchText(n),
    ])],
    ['业务链', scenes.map((s) => [s.label, s.summary])],
    ['场景动作', scenes.flatMap((s) => s.sections.flatMap((stage) => stage.rows.map((r) => [
      r.label, [s.label, stage.title, ...r.roles].join(' · '), [r.input, r.condition, r.result].filter(Boolean).join(' → '),
    ])))],
    ['检查情形', scenes.flatMap((s) => s.checks.map((c) => [
      c.title, s.label, c.rows.map((r) => r.result).filter(Boolean).join('、'),
    ]))],
    ['流程定义', catalog.processDefinitions.map((d) => [d.label, d.processVersion, d.key])],
    ['履约环节', tasks.fulfillment_flow.map((s) => [s.label, s.role, s.result])],
    ['状态', catalog.flows.map((f) => [f.label, f.summary])],
    ['决策', buildDecisionCatalog(catalog).map((d) => [d.label, d.scope])],
    ['事实', catalog.factDefinitions.map((f) => [f.label, f.occurrenceCondition])],
  ]
}

export default function ModelDirectory() {
  const { modelSearch, setModelSearch } = useOutletContext()
  const index = useMemo(modelIndex, [])
  const { q = '', category } = modelSearch
  const query = q.trim().toLowerCase()
  const results = index.map(([title, items]) => [
    title, query ? items.filter((row) => row.join(' ').toLowerCase().includes(query)) : items,
  ]).filter(([, items]) => items.length)
  const chosen = results.find(([key]) => key === category) || results[0]
  return (
    <>
      <Toolbar surface>
        <div className="erp-model-search">
          <Search
            allowClear
            aria-label="搜索整个建模工作台"
            placeholder="搜节点、场景、岗位或依据"
            value={q}
            onFilter={(text) => setModelSearch({ q: text, category })}
          />
        </div>
        {chosen && (results.length > 1 ? (
          <FixedFilterPicker
            label="匹配分类"
            value={chosen[0]}
            options={results.map(([value, items]) => ({ label: `${value} (${items.length})`, value }))}
            onChange={(category) => setModelSearch({ q, category })}
          />
        ) : <span>{chosen[0]} ({chosen[1].length})</span>)}
      </Toolbar>
      <WorkbenchSurface>
        {chosen ? (
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="建模检索结果">
              <thead><tr><th scope="col">名称</th><th scope="col">范围与说明</th><th scope="col">登记依据</th></tr></thead>
              <tbody>
                {chosen[1].map(([label, detail, basis], i) => (
                  <tr key={i}><th scope="row">{label}</th><td>{detail || '—'}</td><td>{basis || '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p role="status">没有匹配项，请更换关键词。</p>}
      </WorkbenchSurface>
    </>
  )
}

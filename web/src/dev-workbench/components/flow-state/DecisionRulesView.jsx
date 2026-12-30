import React, { useLayoutEffect, useMemo, useRef } from 'react'
import WorkbenchReadingViews from '../WorkbenchReadingViews.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import DiagramNotationHelp from '@/common/components/diagram/DiagramNotationHelp.jsx'
import SearchInput from '@/common/components/SearchInput'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { buildDecisionCatalog, decisionDomains, filterDecisionCatalog } from '../../config/devDecisionCatalog.mjs'
import { guideURL, receiptFlowURL } from '../../config/devModeling.mjs'
import { DEV_FLOW_STATE_QUERY_KEYS as keys } from '../../pages/devFlowStateQuery.mjs'
import { DevReferenceLink } from '../DevReadingNavigation.jsx'
import { WorkbenchEmpty, WorkbenchNotice, WorkbenchReading, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import DecisionRequirements from './DecisionRequirements.jsx'
import '../../styles/dev-modeling.css'

export function DecisionTable({ entry }) {
  const { inputs, output, rows, check } = entry
  const columns = [...inputs.map((item) => item.label), output, '依据与后续']
  return (
    <section className="erp-decision-section" aria-label="决策表">
      <WorkbenchToolbar view={<h3>决策表 · {rows.length} 条规则</h3>}>
        <span>U 唯一命中 · 横线表示不限 · 同一格内满足任一项即可</span>
      </WorkbenchToolbar>
      <AppReadTable aria-label={`${entry.label}决策表`}>
        <thead>
          <tr>
            <th rowSpan={2} scope="col">{entry.policy}</th>
            <th colSpan={inputs.length} scope="colgroup">输入条件 · 同时满足</th>
            <th scope="col">输出</th>
            <th rowSpan={2} scope="col">依据与后续</th>
          </tr>
          <tr>{columns.slice(0, -1).map((label) => <th key={label} scope="col">{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index}>
              <th scope="row">{index + 1}</th>
              {cells.map((cell, i) => (
                <td key={columns[i]} data-heading={columns[i]} data-output={i === inputs.length || undefined}>
                  {cell === '*' ? <span aria-label="不限">—</span> : Array.isArray(cell) ? cell.join('、') : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </AppReadTable>
      <p>表内校验 · {check.count} 种输入组合 · 漏项 {check.gaps} · 重叠 {check.overlaps} · 输出冲突 {check.conflicts} · 无法单独命中 {check.unreachable.length}</p>
    </section>
  )
}

function RuleContents({ entry, onSelect }) {
  const { check } = entry
  if (!check.valid) {
    return <WorkbenchNotice tone="error" title={`${entry.label}未通过校验。${check.error || check.issues.join('。')}`} />
  }
  return (
    <WorkbenchSection flat title={entry.label} description={entry.scope}>
      <WorkbenchReadingViews
        label="决策查阅方式"
        options={[
          { value: 'table', label: '规则明细', content: <DecisionTable entry={entry} /> },
          { value: 'graph', label: '决策需求图', content: <DecisionRequirements entry={entry} onSelect={onSelect} /> },
        ]}
      />
      <div className="erp-model-actions">
        <strong>关联依据</strong>
        {entry.links.map((link) => <DevReferenceLink key={link.to} to={link.to}>{link.label}</DevReferenceLink>)}
        {entry.value === 'fact.purchase_receipt' && <DevReferenceLink to={receiptFlowURL}>查看入库交接图</DevReferenceLink>}
      </div>
    </WorkbenchSection>
  )
}

export default function DecisionRulesView({ catalog, params, onChange }) {
  const entries = useMemo(() => buildDecisionCatalog(catalog), [catalog])
  const domain = params.get(keys.decisionDomain) || ''
  const query = params.get(keys.decisionSearch) || ''
  const selected = params.get(keys.decision)
  const results = useMemo(() => filterDecisionCatalog(entries, domain, query), [entries, domain, query])
  const current = selected === null ? results[0] : results.find((entry) => entry.value === selected)
  const invalid = (domain && !decisionDomains.some((group) => group.value === domain)) ||
    (selected !== null && !current) || query.length > 100
  const reset = () => onChange({ [keys.decision]: null, [keys.decisionDomain]: null, [keys.decisionSearch]: null })
  const list = useRef(null)
  useLayoutEffect(() => {
    const parent = list.current
    if (!parent) return undefined
    const reveal = () => {
      const active = parent.querySelector('[aria-pressed="true"]')
      if (!active) return
      const box = parent.getBoundingClientRect()
      const row = active.getBoundingClientRect()
      if (row.top < box.top || row.bottom > box.bottom) parent.scrollTop += row.top - box.top - (box.height - row.height) / 2
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [current, invalid])
  const directory = (
    <div ref={list} className="erp-directory-list erp-decision-directory">
      {decisionDomains.map((group) => {
        const items = results.filter((entry) => entry.domain === group.value)
        return items.length > 0 && (
          <React.Fragment key={group.value}>
            <strong>{group.label} · {items.length}</strong>
            {items.map((entry) => (
              <DirectoryItem key={entry.value} aria-pressed={current === entry} onClick={() => onChange({ [keys.decision]: entry.value })}>
                {entry.label}
              </DirectoryItem>
            ))}
          </React.Fragment>
        )
      })}
    </div>
  )
  return (
    <div className="erp-workbench-stack">
      <WorkbenchToolbar
        surface
        aria-label="决策规则筛选"
        className="erp-dev-flow-definition-selector"
        view={<DiagramNotationHelp toolbar notation="decision" />}
        tools={<DevReferenceLink to={`${guideURL}&topic=dmn`}>建模规范</DevReferenceLink>}
      >
        <FixedFilterPicker
          label="业务模块"
          emptyLabel="全部模块"
          options={decisionDomains.map(({ value, label }) => ({ value, label }))}
          value={invalid ? undefined : domain || undefined}
          onChange={(value) => onChange({ [keys.decisionDomain]: value, [keys.decision]: null })}
        />
        <div className="erp-decision-search">
          <SearchInput
            allowClear
            aria-label="搜索决策规则"
            placeholder="搜索问题、条件或结果"
            value={query}
            maxLength={100}
            onFilter={(value) => onChange({ [keys.decisionSearch]: value, [keys.decision]: null })}
          />
        </div>
        <ToolbarButton onClick={reset} disabled={!query && !domain && !selected && !invalid}>清空筛选</ToolbarButton>
        <span role="status">{results.length} / {entries.length} 项</span>
      </WorkbenchToolbar>
      <WorkbenchSurface className="erp-decision-center">
        {!entries.length ? (
          <WorkbenchNotice tone="error" title="决策目录缺项或重复，请核对问题、模块与来源。" />
        ) : invalid ? (
          <WorkbenchNotice tone="error" title="所选规则或筛选条件已失效，请清空筛选后重新选择。" />
        ) : current ? (
          <WorkbenchReading catalog={directory} label="规则目录" detailLabel="决策依据">
            <RuleContents
              key={current.value}
              entry={current}
              onSelect={(value) => onChange({ [keys.decision]: value, [keys.decisionDomain]: null, [keys.decisionSearch]: null }, false)}
            />
          </WorkbenchReading>
        ) : <WorkbenchEmpty title="没有匹配的决策规则" />}
      </WorkbenchSurface>
    </div>
  )
}

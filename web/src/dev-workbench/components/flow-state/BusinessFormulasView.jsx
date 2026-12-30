import React, { useLayoutEffect, useRef, useState } from 'react'
import { Tag } from 'antd'
import { CheckOutlined } from '@ant-design/icons'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import SearchInput from '@/common/components/SearchInput'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import ModelGuide, { modelTopics } from '../../pages/modeling/ModelGuide.jsx'
import { businessFormulas, formulaDomains, formulaLayers, formulaPrinciples } from '../../config/devBusinessFormulas.mjs'
import { splitQuestions } from '../../config/devModelFormulas.mjs'
import { DEV_FLOW_STATE_QUERY_KEYS as keys } from '../../pages/devFlowStateQuery.mjs'
import { WorkbenchEmpty, WorkbenchNotice, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { FormulaChart } from './BusinessFormulaCharts.jsx'

const sections = [
  { value: 'business', label: `业务计算 (${businessFormulas.length})` },
  { value: 'model', label: '建模架构' },
]
const domains = Object.entries(formulaDomains).map(([value, label]) => ({ value, label }))
const layers = formulaLayers.map(({ value, label }) => ({ value, label }))

function Principles() {
  return (
    <div>
      <h3>四条通用铁律校验</h3>
      <ol>{formulaPrinciples.map((rule) => <li key={rule}>{rule}</li>)}</ol>
    </div>
  )
}

function RedLines({ rows }) {
  return (
    <>
      <Principles />
      <AppReadTable className="erp-dev-tool-table" aria-label="禁止推导红线">
        <thead><tr><th>名称</th><th>当前系统真实口径</th><th>严禁误读与反推红线</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.title}><th scope="row">{row.title}</th><td>{row.current}</td><td>{row.boundary}</td></tr>
          ))}
        </tbody>
      </AppReadTable>
    </>
  )
}

function FormulaDetails({ row, hidden }) {
  return (
    <section hidden={hidden} className="erp-business-formulas__details" aria-label="公式图解与边界">
      <div className="erp-business-formulas__title">
        <h2>{row.code} · {row.title}</h2>
        <Tag>{row.authorityLabel}</Tag>
        <span>{formulaDomains[row.domain]}</span>
      </div>
      <FormulaChart key={row.code} row={row} />
      <dl>
        <dt>状态集合与粒度</dt><dd>{row.granularity}</dd>
        <dt>舍入与异常边界</dt><dd>{row.roundingAndBoundary} {row.expression.includes('Round6') && 'Round6 表示在标注处四舍五入到六位小数。'}</dd>
        <dt>关联业务对象与账本</dt><dd>{row.relatedObjects.join(' · ')}</dd>
      </dl>
      <Principles />
    </section>
  )
}

export default function BusinessFormulasView({ params, onChange }) {
  const [section, setSection] = useState('business')
  const [wide, setWide] = useState(true)
  const [showList, setShowList] = useState(false)
  const [topic, setTopic] = useState('loop')
  const [answers, update] = useState(() => splitQuestions.map(() => false))
  const modeling = section === 'model'
  const domain = params.get(keys.formulaDomain) || ''
  const query = params.get(keys.formulaSearch) || ''
  const code = params.get(keys.formula)
  const layer = formulaLayers.find((item) => item.value === (params.get(keys.formulaLayer) || 'all'))
  const terms = query.toLowerCase().trim().split(/\s+/)
  const forbidden = layer.value === 'forbidden'
  const rows = layer.rows.filter((row) => {
    if (domain && domain !== row.domain) {
      return false
    }
    if (!forbidden && /^[fpwd]\d{2}$/i.test(query.trim())) {
      return row.code === query.trim().toUpperCase()
    }
    const text = [row.code, row.title, formulaDomains[row.domain], row.expression, row.granularity, row.current, row.boundary, row.relatedObjects].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
  const selected = code ? rows.find((row) => row.code === code) : rows[0]
  const list = useRef(null)
  useLayoutEffect(() => {
    const container = list.current
    const active = container?.querySelector('tr[aria-selected="true"]')
    if (!active || !container.offsetHeight) {
      return
    }
    const box = container.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    const top = box.top + container.querySelector('thead').offsetHeight
    if (row.top < top) {
      container.scrollTop += row.top - top
    } else if (row.bottom > box.bottom) {
      container.scrollTop += row.bottom - box.bottom
    }
  }, [selected, domain, query, layer, modeling, wide, showList])
  const filter = (patch) => onChange({ [keys.formula]: null, ...patch })
  const reset = () => filter({ [keys.formulaDomain]: null, [keys.formulaLayer]: null, [keys.formulaSearch]: null })
  return (
    <div className="erp-workbench-stack erp-business-formulas">
      <WorkbenchToolbar
        surface
        className="erp-dev-flow-definition-selector"
        aria-label="公式体系操作"
        actions={modeling && topic === 'split' && (
          <ToolbarButton onClick={() => update(answers.map(() => false))}>清空自测</ToolbarButton>
        )}
      >
        <div className="erp-business-formulas__filters">
          <div className="erp-business-formulas__sections">
            <SlidingSegmented aria-label="公式类别" options={sections} value={section} onChange={setSection} />
          </div>
          {modeling ? (
            <SlidingTabList boxed horizontalScroll aria-label="建模公式主题" options={modelTopics} value={topic} onChange={setTopic} />
          ) : (
            <>
              <div className="erp-business-formulas__search">
                <SearchInput
                  allowClear
                  aria-label="搜索计算公式"
                  placeholder="编号、名称、表达式"
                  value={query}
                  onFilter={(value) => filter({ [keys.formulaSearch]: value })}
                />
              </div>
              <FixedFilterPicker
                label="公式领域"
                emptyLabel="全部领域"
                options={domains}
                value={domain}
                onChange={(value) => filter({ [keys.formulaDomain]: value })}
              />
              <FixedFilterPicker
                label="公式层级"
                options={layers}
                value={layer.value}
                onChange={(value) => filter({ [keys.formulaLayer]: value === 'all' ? null : value })}
              />
              {(domain || query || layer.value !== 'all') && <ToolbarButton onClick={reset}>清空筛选</ToolbarButton>}
              <span className="erp-business-formulas__count" role="status">{rows.length} / {layer.rows.length} 项</span>
              {!wide && !forbidden && selected && (
                <ToolbarButton onClick={() => setShowList(!showList)}>
                  {showList ? '查看公式图解' : '查看公式清单'}
                </ToolbarButton>
              )}
            </>
          )}
        </div>
      </WorkbenchToolbar>
      <WorkbenchSurface>
        {modeling ? (
          <ModelGuide topic={topic} answers={answers} update={update} showBusiness={() => setSection('business')} />
        ) : code && !selected ? <WorkbenchNotice tone="error" title="所选公式不在当前范围内，请清空筛选后重新选择。" />
          : !rows.length ? <WorkbenchEmpty title="没有匹配的计算公式或禁止推导事项" />
          : forbidden ? <RedLines rows={rows} /> : (
            <SplitLayout resizable initialRatio={0.4} min={360} minOther={400} onCapacityChange={setWide} label="调整公式清单宽度">
              <div hidden={!wide && !showList} className="erp-business-formulas__list" ref={list}>
                <AppReadTable className="erp-dev-tool-table" aria-label="业务计算公式清单">
                  <thead><tr><th>编号</th><th>公式名称</th><th>领域</th><th>权威标记</th></tr></thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.code}
                        aria-selected={row === selected}
                        {...recordRowAction(() => {
                          setShowList(false)
                          onChange({ [keys.formula]: row.code }, false)
                        }, { popup: false })}
                      >
                        <th scope="row">{row.code}</th>
                        <td>{row === selected && <CheckOutlined aria-hidden="true" />} {row.title}</td><td>{formulaDomains[row.domain]}</td><td>{row.authorityLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </AppReadTable>
              </div>
              <FormulaDetails row={selected} hidden={!wide && showList} />
            </SplitLayout>
          )}
      </WorkbenchSurface>
    </div>
  )
}

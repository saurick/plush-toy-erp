import React, { useMemo } from 'react'
import { Button } from 'antd'
import AppTable from '@/common/components/table/AppTable.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { buildFactDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'
import { buildFactRuleGraph } from '../../config/devBusinessRuleGraphs.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'

function FactsView({
  catalog,
  projection,
  fact,
  onSelectFact,
  onOpenState,
  ruleTools,
}) {
  const definitions = projection
    ? projection.factDefinitions
    : catalog.factDefinitions
  const scopedCatalog = useMemo(
    () => ({ ...catalog, factDefinitions: definitions }),
    [catalog, definitions]
  )
  const options = useMemo(
    () => buildFactDefinitionSelectOptions(scopedCatalog),
    [scopedCatalog]
  )
  return (
    <div className="erp-dev-flow-view-stack">
      <WorkbenchToolbar className="erp-dev-flow-definition-selector">
        <DefinitionSelect
          id="dev-flow-fact-select"
          label="选择事实定义"
          value={fact?.factKey}
          selectedLabel={fact?.label}
          groups={options}
          onChange={onSelectFact}
        />
        {ruleTools}
        {fact ? <Button onClick={() => onOpenState(fact.machineKey)}>查看状态规则</Button> : null}
        {fact ? <Button onClick={() => onSelectFact(null)}>返回事实目录</Button> : null}
      </WorkbenchToolbar>
      {fact ? (
        <WorkbenchSection
          flat
          className="erp-dev-flow-fact-detail"
          data-selected-fact={fact.factKey}
          aria-label={fact.label}
        >
          <header className="erp-dev-rule-heading"><h2>{fact.label}</h2></header>
          <BusinessFlowDiagram
            key={fact.factKey}
            relationships
            detailed
            title="来源与纠正规则图"
            flow={buildFactRuleGraph(fact)}
            label={`${fact.label}来源与纠正规则图`}
            legend="连线说明来源、生效条件与结果，橙色虚线标出纠正路径。实际结果与纠正按所属事实记录查阅。"
          />
          <WorkbenchFacts items={[
            { label: '何时生效', value: fact.occurrenceCondition },
            { label: '业务影响', value: fact.businessImpact },
            { label: '来源单据', value: fact.sourceDocument },
            { label: '结果凭证', value: fact.voucher },
            { label: '如何纠正', value: fact.correction },
            { label: '防止重复', value: fact.idempotencyRule },
          ]}
          />

        </WorkbenchSection>
      ) : (
        <WorkbenchSection flat title={`业务事实目录 · ${definitions.length} 项`} aria-label="业务事实目录">
          <AppTable
            aria-label="业务事实目录"
            rowKey="factKey"
            dataSource={definitions}
            size="small"
            pagination={false}
            tableLayout="fixed"
            scroll={{ x: 750 }}
            columns={[
              { title: '事实', dataIndex: 'label', width: '18%' },
              { title: '何时成立', dataIndex: 'occurrenceCondition' },
              { title: '影响', dataIndex: 'businessImpact' },
              { title: '幂等与纠正', key: 'correction', render: (_, item) => <>{item.idempotencyRule}<br />{item.correction}</> },
              { title: '操作', key: 'open', width: 92, render: (_, item) => <Button type="link" size="small" aria-label={`查看${item.label}规则`} onClick={() => onSelectFact(item.factKey)}>查看规则</Button> },
            ]}
          />
        </WorkbenchSection>
      )}
    </div>
  )
}

export { FactsView }

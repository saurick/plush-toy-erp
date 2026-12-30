import React, { useMemo, useState } from 'react'
import { ReadingSwitch } from '../WorkbenchReadingViews.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import WorkbenchRecordList from '../WorkbenchRecordList.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { buildFactDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'
import { buildFactRuleGraph } from '../../config/devBusinessRuleGraphs.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import { PostingBoundary } from './RuleLineage.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'

function FactsView({
  catalog,
  projection,
  fact,
  onSelectFact,
  onOpenState,
  ruleTools,
}) {
  const [view, setView] = useState('directory')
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
  const selector = (
    <WorkbenchToolbar
      view={
        <ReadingSwitch
          label="业务事实查阅方式"
          value={view}
          onChange={(nextView) => {
            if (nextView === 'boundary' && fact) onSelectFact(null)
            setView(nextView)
          }}
          options={[
            { value: 'directory', label: '事实目录' },
            { value: 'boundary', label: '入账边界' },
          ]}
        />
      }
      className="erp-dev-flow-definition-selector"
      tools={<><span role="status">共 {definitions.length} 项</span><span data-table-scroll-toolbar /></>}
    >
      <DefinitionSelect
        id="dev-flow-fact-select"
        label="选择事实定义"
        value={fact?.factKey}
        selectedLabel={fact?.label}
        groups={options}
        onChange={(key) => {
          setView('directory')
          onSelectFact(key)
        }}
      />
      {ruleTools}
    </WorkbenchToolbar>
  )
  return (
    <WorkbenchSection flat={view === 'directory'} data-table-scroll-scope controls={selector} aria-label="业务事实目录">
      {view === 'boundary' ? <PostingBoundary /> : (
        <WorkbenchRecordList
          selectedKey={fact?.factKey}
          onOpen={(row) => onSelectFact(row.factKey)}
          actionLabel="查看事实规则"
          aria-label="业务事实目录"
          rowKey="factKey"
          dataSource={definitions}
          pagination={false}
          tableLayout="fixed"
          scroll={{ x: '100%' }}
          columns={[
            { title: '事实', dataIndex: 'label', width: '21%' },
            { title: '何时成立', dataIndex: 'occurrenceCondition' },
            { title: '影响', dataIndex: 'businessImpact' },
            { title: '幂等与纠正', key: 'correction', render: (_, item) => <>{item.idempotencyRule}<br />{item.correction}</> },
          ]}
        />
      )}
      {fact && (
        <AppPanel
          key={fact.factKey}
          open
          title={fact.label}
          sidePanel={{ purpose: 'fact-rules', initialRatio: 0.4, minOther: 672, min: 336 }}
          extra={<ToolbarButton onClick={() => onOpenState(fact.machineKey)}>查看状态规则</ToolbarButton>}
          closable={{ placement: 'end', 'aria-label': '关闭事实规则' }}
          onClose={() => onSelectFact(null)}
        >
          <WorkbenchSection
            flat
            className="erp-dev-flow-fact-detail"
            data-selected-fact={fact.factKey}
            aria-label={fact.label}
          >
            <BusinessFlowDiagram
              notation="lineage"
              directionBreakpoint={560}
              relationships
              detailed
              title="来源与纠正规则图"
              flow={buildFactRuleGraph(fact)}
              label={`${fact.label}来源与纠正规则图`}
              connectionScope={fact.factKey}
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
        </AppPanel>
      )}
    </WorkbenchSection>
  )
}

export { FactsView }

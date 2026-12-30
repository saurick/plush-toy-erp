import { useLayoutEffect, useRef, useState } from 'react'
import { Tag } from 'antd'
import { useLocation } from 'react-router-dom'
import { AppMatrixTable, AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { CHAIN_AUDIT_STATES } from '../config/devBusinessChainAudit.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { evidenceType } from '../config/devEvidenceReading.mjs'
import { EvidenceBody } from './DevEvidenceReader.jsx'
import { describeDevBusinessChainResponsibility, describeDevBusinessChainStep } from '../config/devBusinessChainProjection.mjs'
import { buildTestingScenarioCoverage, describeChainAuditRun } from '../config/devTestingOverview.mjs'
import DevTimestamp from './DevTimestamp.jsx'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { WorkbenchFacts, WorkbenchReading, WorkbenchSection, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import '../styles/dev-testing-overview.css'

const SCENARIO_TYPES = DEV_FLOW_STATE_CATALOG.businessChains[0].acceptanceScenarios
const EVIDENCE_LABELS = { contract_test: '合同检查', dataset: '隔离数据', browser: '浏览器验证' }

// 只读当前批次已登记的文件，换步或换批卸载预览并中止上次读取。
function StepEvidence({ data, items }) {
  const [file, select] = useState('')
  const files = new Set(data.files.map((entry) => entry.path))
  const available = items.filter(({ path }) => files.has(path) && evidenceType(path))
  const current = available.find((entry) => entry.path === file)
  return (
    <WorkbenchSection flat title="本步凭据" headingLevel={4}>
      {available.length > 0 && (
        <FilterChipGroup
          aria-label="查阅本步凭据"
          options={available.map(({ path, label }) => ({ value: path, label }))}
          value={file}
          onChange={select}
        />
      )}
      {items.filter((item) => !available.includes(item)).map((item) => (
        <p key={item.path}>{item.label} · {files.has(item.path) ? '无法在线预览' : '本批未登记文件'}</p>
      ))}
      {current && <EvidenceBody key={file} batch={data.batch} file={file} label={current.label} />}
    </WorkbenchSection>
  )
}

export default function DevChainScenarioMatrix({ data, chainKey, title = '链路场景覆盖矩阵', showSummary = false, loading = false, unavailable = false }) {
  const [params, setParams] = useDevTestingReportSearch()
  const { state } = useLocation()
  const focus = useWorkbenchPanelFocus()
  const cell = useRef(null)
  const chains = DEV_FLOW_STATE_CATALOG.businessChains.filter(({ key }) => !chainKey || chainKey === 'all' || key === chainKey)
  const { rows, summary } = buildTestingScenarioCoverage(chains, data, { loading, unavailable })
  const chain = rows.find(({ key }) => key === params.get('coverageChain'))
  const scenario = chain?.cells.find(({ kind }) => kind === params.get('coverageScenario'))
  const scenarioKey = scenario?.key
  const { remember } = focus
  useLayoutEffect(() => {
    if (scenarioKey && cell.current) remember(cell.current)
  }, [scenarioKey, remember])
  const reportChain = data?.report.chains.find(({ key }) => key === chain?.key)
  const reportScenario = reportChain?.scenarios.find(({ key }) => key === scenario?.key)
  const steps = scenario?.stepKeys.map((key) => chain.steps.find((step) => step.key === key)) || []
  const selectedStep = steps.find(({ key }) => key === params.get('coverageStep')) || steps[0]
  const stepDefinition = selectedStep && describeDevBusinessChainStep(DEV_FLOW_STATE_CATALOG, selectedStep)
  const stepReceipt = reportChain?.steps.find(({ key }) => key === selectedStep?.key)
  const stepStatus = stepReceipt ? CHAIN_AUDIT_STATES[stepReceipt.status]?.label : '实测待取证'
  const sourceObject = selectedStep && chain.nodes.find(({ key }) => key === selectedStep.ports.input.objectKey)
  const run = data && describeChainAuditRun(data)
  const description = run ? (
    <>
      {run.failed && <Tag color="error">本批未通过</Tag>}
      <DevTimestamp action={showSummary ? '最近实测' : ''} value={data.report.generatedAt} /> · {run.scope}
    </>
  ) : unavailable ? '链路报告读取失败，请重读报告。' : loading ? '正在读取最近一次链路实测。' : '暂无该批次的实测依据，可查看登记步骤和验证方式。'
  const select = (chosenChain, kind, trigger) => {
    if (trigger) focus.remember(trigger)
    else focus.close()
    const next = new URLSearchParams(params)
    next.delete('coverageChain')
    next.delete('coverageScenario')
    next.delete('coverageStep')
    if (chosenChain && kind) {
      next.set('coverageChain', chosenChain)
      next.set('coverageScenario', kind)
    }
    setParams(next, { state, preventScrollReset: true })
  }
  const selectStep = (key) => {
    const next = new URLSearchParams(params)
    next.set('coverageStep', key)
    setParams(next, { replace: true, state, preventScrollReset: true })
  }
  const counts = showSummary && (
    <WorkbenchFacts
      aria-label="链路与场景摘要"
      className="erp-dev-testing-scenario-summary"
      items={[
        { label: '关联步骤覆盖', value: summary.covered == null ? '待核对' : `${summary.covered}/${summary.scenarios} 组` },
        { label: '步骤失败场景', value: summary.failures ?? '暂无依据' },
        { label: '待补步骤证据', value: summary.pending ?? '待核对' },
        { label: '独立断言通过', value: summary.independent == null ? '待核对' : `${summary.independent}/${summary.scenarios} 组` },
      ]}
    />
  )
  return (
    <WorkbenchSection
      flat
      title={title}
      description={description}
      actions={(run || counts) && (
        <>
          {run && <span>{run.verified ? run.result : run.environment}</span>}
          {counts}
        </>
      )}
      className="erp-dev-testing-scenarios"
    >
      <div id="dev-chain-scenario-matrix" className="erp-dev-testing-scenario-wrap">
        <AppMatrixTable className="erp-dev-testing-scenario-matrix" data-column-align="left" aria-label="链路与场景覆盖">
          <thead>
            <tr><th scope="col">业务链路</th>{SCENARIO_TYPES.map(({ kind, label }) => <th key={kind} scope="col">{label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                {row.cells.map((entry) => (
                  <td key={entry.kind}>
                    <button
                      type="button"
                      className="erp-dev-testing-scenario-cell"
                      data-matrix-action=""
                      data-result={entry.independent ? 'independent' : entry.status}
                      aria-label={`查看 ${row.label} ${entry.label}`}
                      aria-haspopup="dialog"
                      aria-expanded={scenario?.key === entry.key}
                      ref={scenario?.key === entry.key ? cell : undefined}
                      onClick={(event) => select(row.key, entry.kind, event.currentTarget)}
                    >
                      <span>{entry.independent ? '独立断言通过' : entry.statusLabel}</span>
                      <small>
                        {entry.failed ? `${entry.failed} 步失败 · ${entry.passed}/${entry.total} 步通过`
                          : entry.passed ? `${entry.passed}/${entry.total} 步通过` : `${entry.total} 个关联步骤`}
                      </small>
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </AppMatrixTable>
      </div>
      <AppPanel
        title="链路场景与执行依据"
        width="min(760px, 100vw)"
        open={Boolean(scenario)}
        onClose={() => select('', '')}
        afterOpenChange={focus.afterOpenChange}
        destroyOnHidden
      >
        {scenario ? (
          <WorkbenchSection
            flat
            title={chain.label}
            headingLevel={2}
          >
            <FilterChipGroup
              aria-label="办理场景"
              value={scenario.kind}
              options={chain.cells
                .filter(({ kind }) => ['happy_path', 'interruption_recovery', scenario.kind].includes(kind))
                .map(({ kind, label }) => ({
                  value: kind,
                  label: kind === 'happy_path' ? '正常办理' : kind === 'interruption_recovery' ? '异常恢复' : label,
                }))}
              onChange={(kind) => select(chain.key, kind, cell.current)}
            />
            <WorkbenchFacts items={[
              { label: '验证场景', value: scenario.label },
              { label: '登记验证方式', value: scenario.evidenceModes.map((key) => EVIDENCE_LABELS[key] || key).join('、') },
              { label: '关联步骤覆盖', value: scenario.statusLabel },
              { label: '核对依据与下一步', value: scenario.reason },
              { label: '场景独立结论', value: scenario.independent || '暂无可采信的独立断言' },
              ...(reportChain ? [{ label: '实测批次', value: data.batch }, { label: '该批整链结果', value: reportChain.statusLabel }] : []),
              ...(reportScenario ? [{ label: '该批次覆盖范围', value: reportScenario.result }] : []),
            ]}
            />
            {selectedStep ? (
              <WorkbenchReading
                label="办理节点"
                detailLabel="节点详情"
                items={steps.map(({ key, label }, index) => ({ value: key, label: `${index + 1}. ${label}` }))}
                value={selectedStep.key}
                onChange={selectStep}
              >
                <WorkbenchSection flat title={selectedStep.label} headingLevel={3} tools={<Tag>{stepReceipt ? '原批次 · ' : ''}{stepStatus}</Tag>}>
                  <WorkbenchFacts
                    layout="rows"
                    items={[
                      { label: '办理岗位', value: describeDevBusinessChainResponsibility(selectedStep.responsibility) },
                      { label: '来源对象', value: sourceObject?.label || '未登记来源对象' },
                      { label: '办理条件', value: stepDefinition.condition || stepDefinition.preconditions.join('；') || '按场景登记条件核对' },
                      { label: '预期业务结果', value: stepDefinition.results.join('；') || '按执行结果核对' },
                      { label: '执行读回', value: stepReceipt?.observed || '未取得这一步的业务实测读回' },
                    ]}
                  />
                  <WorkbenchSection flat title="数量与金额核对" headingLevel={4}>
                    <div className="erp-dev-tool-table-wrap">
                      <AppReadTable className="erp-dev-tool-table" aria-label="数量与金额核对">
                        <thead><tr><th scope="col">核对项目</th><th scope="col">依据</th></tr></thead>
                        <tbody>
                          <tr><th scope="row">数量</th><td>按实测原单、检验结果及库存流水核对。</td></tr>
                          <tr><th scope="row">金额</th><td>按有权读取的应收应付和过账回执核对。</td></tr>
                        </tbody>
                      </AppReadTable>
                    </div>
                  </WorkbenchSection>
                  {stepReceipt?.evidence?.length ? (
                    <StepEvidence key={`${data.batch}:${selectedStep.key}`} data={data} items={stepReceipt.evidence} />
                  ) : null}
                </WorkbenchSection>
              </WorkbenchReading>
            ) : <p>该场景尚未登记办理节点或执行证据。</p>}
          </WorkbenchSection>
        ) : null}
      </AppPanel>
    </WorkbenchSection>
  )
}

import { useLayoutEffect, useRef } from 'react'
import { Button, Space } from 'antd'
import { useLocation } from 'react-router-dom'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { chainStepAuditURL } from '../config/devBusinessChainVerification.mjs'
import { DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection, useWorkbenchDrawerFocus } from './WorkbenchPattern.jsx'

const SCENARIO_TYPES = DEV_FLOW_STATE_CATALOG.businessChains[0].acceptanceScenarios
const EVIDENCE_LABELS = { contract_test: '合同检查', dataset: '隔离数据', browser: '浏览器验证' }

export default function DevChainScenarioMatrix({ data, chainKey }) {
  const [params, setParams] = useDevTestingReportSearch()
  const { pathname, state } = useLocation()
  const focus = useWorkbenchDrawerFocus()
  const cell = useRef(null)
  const chains = DEV_FLOW_STATE_CATALOG.businessChains.filter(({ key }) => !chainKey || chainKey === 'all' || key === chainKey)
  const chain = chains.find(({ key }) => key === params.get('coverageChain'))
  const scenario = chain?.acceptanceScenarios.find(({ kind }) => kind === params.get('coverageScenario'))
  const { remember } = focus
  useLayoutEffect(() => {
    if (scenario && cell.current) remember(cell.current)
  }, [scenario, remember])
  const reportChain = data?.report.chains.find(({ key }) => key === chain?.key)
  const reportScenario = reportChain?.scenarios.find(({ key }) => key === scenario?.key)
  const select = (chosenChain, kind, trigger) => {
    if (trigger) focus.remember(trigger)
    else focus.close()
    const next = new URLSearchParams(params)
    next.delete('coverageChain')
    next.delete('coverageScenario')
    if (chosenChain && kind) {
      next.set('coverageChain', chosenChain)
      next.set('coverageScenario', kind)
    }
    setParams(next, { state, preventScrollReset: true })
  }
  return (
    <WorkbenchSection flat title="链路场景覆盖矩阵" description="按正式场景查适用步骤。当前报告的场景结论按独立回执核对。">
      <div className="erp-dev-testing-coverage-domain-table-wrap">
        <table className="erp-dev-testing-coverage-domain-table" data-table-lines="appearance" aria-label="链路与场景覆盖">
          <thead>
            <tr><th scope="col">业务链路</th>{SCENARIO_TYPES.map(({ kind, label }) => <th key={kind} scope="col">{label}</th>)}</tr>
          </thead>
          <tbody>
            {chains.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                {row.acceptanceScenarios.map((entry) => (
                  <td key={entry.kind}>
                    <Button
                      size="small"
                      type="link"
                      aria-label={`查看 ${row.label} ${entry.label}`}
                      aria-haspopup="dialog"
                      ref={scenario?.key === entry.key ? cell : undefined}
                      onClick={(event) => select(row.key, entry.kind, event.currentTarget)}
                    >
                      查依据
                    </Button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AppDrawer
        title="链路场景与执行依据"
        width="min(760px, 100vw)"
        open={Boolean(scenario)}
        onClose={() => select('', '')}
        afterOpenChange={focus.afterOpenChange}
        destroyOnHidden
      >
        {scenario ? (
          <>
            <WorkbenchFacts items={[
              { label: '业务链路', value: chain.label },
              { label: '验证场景', value: scenario.label },
              { label: '登记验证方式', value: scenario.evidenceModes.map((key) => EVIDENCE_LABELS[key] || key).join('、') },
              { label: '场景独立结论', value: '未单独采集' },
              ...(reportScenario ? [{ label: '该批次覆盖范围', value: reportScenario.result }] : []),
            ]}
            />
            <h3>关联动作与实测</h3>
            <ul>
              {scenario.stepKeys.map((key) => {
                const action = chain.steps.find((step) => step.key === key)
                const executed = reportChain?.steps.find((step) => step.key === key)
                return (
                  <li key={key}>
                    <Space wrap>
                      <DevReadingLink to={chainStepAuditURL(chain.key, key, data?.batch)} fromLabel={pathname === DEV_TESTING_ROUTE ? '业务覆盖' : '链路场景'}>
                        {action.label}
                      </DevReadingLink>
                      <span>{executed?.statusLabel || '步骤结果待核对'}</span>
                    </Space>
                  </li>
                )
              })}
            </ul>
          </>
        ) : null}
      </AppDrawer>
    </WorkbenchSection>
  )
}

import React, { useEffect, useState } from 'react'
import { Flex } from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { requestWorkbenchJson } from '../../config/devWorkbenchRequest.mjs'
import { CYCLE_ACTION, FLOW_API } from '../../config/devFlowProposal.mjs'
import { productionCycleExamples } from '../../config/devProductionCycleEvidence.mjs'

import BusinessFlowProposal from './BusinessFlowProposal.jsx'

function LocalRuns({ scene }) {
  const [reading, read] = useState(false)
  const [runs, setRuns] = useState(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    requestWorkbenchJson(fetch, `${FLOW_API}/${CYCLE_ACTION}`, { method: 'GET', signal })
      .then(({ runs }) => {
        if (!signal.aborted) setRuns(runs)
      })
      .catch((err) => {
        if (signal.aborted) return
        setError(err.status === 403 ? '试跑记录仅限本机独立控制台查阅。' : '暂时无法读取本机试跑清单。')
      })
    return () => controller.abort()
  }, [attempt])
  if (error) {
    return (
      <div role="alert">
        {error}
        <ToolbarButton onClick={() => retry(attempt + 1)}>重新读取</ToolbarButton>
      </div>
    )
  }
  if (!runs) return <span role="status">正在查找本机试跑记录…</span>
  if (!runs.length) return <span role="status">本机近期没有可核对的整单试跑记录。</span>
  const current = runs.find(({ run }) => run === selected) || runs[0]
  return (
    <>
      <div className="erp-proposal__tools">
        <AppSelect
          aria-label="本机整单试跑"
          label="本机试跑"
          allowClear={false /* 不可清空：回执必须对应一批试跑。 */}
          value={current.run}
          onChange={(value) => {
            setSelected(value)
            read(false)
          }}
          options={runs.map(({ run, finishedAt }) => ({
            value: run,
            label: new Date(finishedAt).toLocaleString('zh-CN', { hour12: false }),
          }))}
        />
        <ToolbarButton type="primary" aria-expanded={reading} onClick={() => read(!reading)}>
          {reading ? '收起整单回执' : '核对整单回执'}
        </ToolbarButton>
      </div>
      {reading && (
        <BusinessFlowProposal key={current.run} scene={scene} plan={current.plan} run={current.run} />
      )}
    </>
  )
}

export default function ProductionCycleCase({ scene }) {
  const [active, pick] = useState(0)
  return (
    <Flex vertical gap="small">
      <LocalRuns scene={scene} />
      <span>选择步骤可在本行核对交接与办理条件。</span>
      <TableScrollRegion
        className="erp-scene__scroll erp-proposal__table"
        role="region"
        tabIndex={0}
        aria-label="100 只熊整单步骤"
      >
        <table className="erp-scene__grid" data-table-lines="appearance">
          <thead>
            <tr>
              {['顺序', '办理动作与岗位', '模拟用例 · 预期结果'].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {productionCycleExamples(scene).map(({ section, row, expected }, index) => (
              <tr
                key={section.key + row.id}
                aria-selected={active === index}
                {...recordRowAction(() => pick(index), { title: `核对${row.label}的办理条件`, popup: false })}
              >
                <td>{index + 1}</td>
                <th scope="row">
                  {row.label}
                  <small>{row.roles.join('、')}</small>
                </th>
                <td>
                  {expected}
                  {active === index && (
                    <>
                      <p>输入 · {row.input}</p>
                      <p>条件 · {row.condition}</p>
                      <p>结果 · {row.result}</p>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScrollRegion>
    </Flex>
  )
}

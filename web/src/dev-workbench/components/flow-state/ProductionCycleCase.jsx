import React, { useEffect, useState } from 'react'
import { Button, Flex } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { requestWorkbenchJson } from '../../config/devWorkbenchRequest.mjs'
import { CYCLE_ACTION, FLOW_API } from '../../config/devFlowProposal.mjs'
import { productionCycleExamples } from '../../config/devProductionCycleEvidence.mjs'
import SceneVerification from './SceneVerification.jsx'

function LocalRuns({ onRead }) {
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
        setError(err.status === 403
          ? '试跑记录仅限本机独立工作台查阅。'
          : '暂时无法读取本机试跑清单。')
      })
    return () => controller.abort()
  }, [attempt])
  if (error) return <div role="alert">{error}<Button type="link" onClick={() => retry(attempt + 1)}>重新读取</Button></div>
  if (!runs) return <span role="status">正在查找本机试跑记录…</span>
  if (!runs.length) return <span role="status">本机近期没有可核对的整单试跑记录。</span>
  const current = runs.find(({ run }) => run === selected) || runs[0]
  return (
    <div className="erp-proposal__tools">
      <AppSelect
        aria-label="本机整单试跑"
        label="本机试跑"
        allowClear={false /* 不可清空：回执必须对应一批试跑。 */}
        value={current.run}
        onChange={setSelected}
        options={runs.map(({ run, finishedAt }) => ({
          value: run, label: new Date(finishedAt).toLocaleString('zh-CN', { hour12: false }),
        }))}
      />
      <Button type="primary" onClick={() => onRead(current)}>核对整单回执</Button>
      <span>打开后核对受测版本和实际结果</span>
    </div>
  )
}

export default function ProductionCycleCase({ scene, onLocate, onRead, onOpenVerification }) {
  return (
    <Flex vertical gap="small">
      <LocalRuns onRead={onRead} />
      <span>点动作回到地图查交接，点「规则与验证」查办理条件和具名用例。</span>
      <TableScrollRegion className="erp-scene__scroll erp-proposal__table" role="region" tabIndex={0} aria-label="100 只熊整单步骤">
        <table className="erp-scene__grid" data-table-lines="appearance">
          <thead>
            <tr>{['顺序', '办理动作与岗位', '模拟用例 · 预期结果', '核对依据'].map((label) => <th key={label} scope="col">{label}</th>)}</tr>
          </thead>
          <tbody>
            {productionCycleExamples(scene).map(({ section, row, expected }, index) => (
              <tr key={section.key + row.id}>
                <td>{index + 1}</td>
                <th scope="row">
                  <button type="button" className="erp-scene__pick" onClick={() => onLocate(section, row)}>
                    {row.label}<small>{row.roles.join('、')}</small>
                  </button>
                </th>
                <td>{expected}</td>
                <td><SceneVerification row={row} from={scene.label} onOpenVerification={onOpenVerification} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScrollRegion>
    </Flex>
  )
}

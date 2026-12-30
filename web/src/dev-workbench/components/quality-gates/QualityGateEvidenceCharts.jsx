import React from 'react'
import { Space, Tag, Typography } from 'antd'
import { AppMatrixTable } from '@/common/components/table/AppReadTable.jsx'
import { buildQualityGateCoverageMatrix } from '../../config/devQualityGates.mjs'
import { COVERAGE_STATUS } from '../../config/qualityGatePresentation.mjs'

const { Text, Title } = Typography

export function QualityGateCoverageMatrix({ categories, stale = false, selectedKey, selectedGate, onSelect }) {
  const select = (event, key, gate) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    onSelect(key, gate)
  }
  const matrix = buildQualityGateCoverageMatrix(categories)
  const relations = matrix.rows.reduce((count, row) => count + row.cells.filter((cell) => cell.status !== 'not_applicable').length, 0)
  if (matrix.gates.length === 0 || matrix.rows.length === 0) return null
  return (
    <section
      className="erp-dev-quality-coverage"
      aria-labelledby="quality-coverage-title"
    >
      <div className="erp-dev-quality-section-heading">
        <Title id="quality-coverage-title" level={2}>风险 × 门禁覆盖矩阵</Title>
        <Text type="secondary">
          {stale ? '上次读取 · 当前状态待核实' : `${matrix.rows.length} 类风险 · ${matrix.gates.length} 项门禁 · ${relations} 个适用关系`} · — 不适用
        </Text>
      </div>
      <div className="erp-dev-quality-coverage__table-wrap">
        <AppMatrixTable aria-label={stale ? '上次读取的风险与门禁覆盖关系，当前状态待核实' : '当前筛选范围内的风险与门禁覆盖关系'}>
          <thead>
            <tr>
              <th scope="col">风险</th>
              {matrix.gates.map((gate) => (
                <th scope="col" data-related={gate.key === selectedGate} key={gate.key}>
                  {gate.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.key} data-current={row.key === selectedKey}>
                <th scope="row">
                  <Space size={6} wrap>
                    <a
                      href={`#quality-risk-${row.key}`}
                      aria-current={row.key === selectedKey ? 'true' : undefined}
                      onClick={(event) => select(event, row.key)}
                    >
                      {row.label}
                    </a>
                    {row.highRisk ? <Tag color="error">高风险</Tag> : null}
                  </Space>
                </th>
                {row.cells.map((cell, index) => {
                  const status = COVERAGE_STATUS[cell.status] || COVERAGE_STATUS.not_applicable
                  if (status === COVERAGE_STATUS.not_applicable) {
                    return <td key={cell.gateKey} aria-label="不适用" className="erp-dev-quality-coverage__na">—</td>
                  }
                  const label = stale ? `上次 · ${status.label}` : status.label
                  return (
                    <td key={cell.gateKey} data-related={cell.gateKey === selectedGate} data-check={matrix.gates[index].label}>
                      <a
                        onClick={(event) => select(event, row.key, cell.gateKey)}
                        aria-current={selectedKey === row.key && cell.gateKey === selectedGate ? 'true' : undefined}
                        href={`#quality-risk-${row.key}`}
                        aria-label={`${row.label} · ${matrix.gates[index].label} · ${label}`}
                        className="erp-dev-quality-coverage__status"
                        data-tone={stale ? 'neutral' : status.tone}
                      >
                        {label}
                      </a>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </AppMatrixTable>
      </div>
    </section>
  )
}

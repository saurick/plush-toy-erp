import React, { useLayoutEffect, useMemo, useRef } from 'react'
import { Alert, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import {
  DEV_TESTING_STRATEGY_SOURCE_PATH,
  parseDevTestingStrategyGuide,
} from '../config/devTesting.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import '../styles/dev-testing-strategy-guide.css'

function StrategyTable({ table, label, topic }) {
  const [params] = useDevTestingReportSearch()
  const selected = params.get('testingDetail')
  const selectedRow = useRef(null)
  useLayoutEffect(() => {
    selectedRow.current?.scrollIntoView({ block: 'nearest' })
    selectedRow.current?.focus({ preventScroll: true })
  }, [selected])
  if (!table.rows.length) {
    return (
      <Alert
        type="warning"
        showIcon
        message={`${label}暂不可读，请查看正式测试策略。`}
      />
    )
  }
  return (
    <div className="erp-dev-tool-table-wrap">
      <table
        data-table-lines="appearance"
        className={topic === 'tools' ? 'erp-dev-tool-table erp-dev-testing-simple-table' : 'erp-dev-tool-table'}
        aria-label={label}
      >
        <thead>
          <tr>
            {table.headers.map((header) => (
              <th key={header} scope="col">{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(([labelCell, ...cells]) => (
            <tr key={labelCell} ref={selected === `guide-${topic}-${labelCell}` ? selectedRow : undefined} tabIndex={-1}>
              <th scope="row">{labelCell}</th>
              {cells.map((cell, index) => (
                <td key={table.headers[index + 1]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DevTestingStrategyGuide({ source, evidence = false, topic = 'methods', title }) {
  const tables = useMemo(() => parseDevTestingStrategyGuide(source), [source])
  const topics = {
    methods: { label: '自动化测试方式', anchor: 'test-methods', note: '按改动选择测试方式；入口说明不代表执行结果。' },
    tools: { label: '工具与证据对照', anchor: 'test-tools', note: '按验证用途查看工具和证据。实际执行结果见对应回执。' },
    devices: { label: '真机回归场景范围', anchor: 'real-device-regression', note: '手机视口与 WebKit 检查不能代替真实设备结果。' },
    growth: { label: '增长、并发与事务验证', anchor: 'growth-and-correctness', note: '按影响选择验证；容量结论绑定实际数据、负载、资源和源码。' },
  }
  if (!evidence) {
    const selected = topics[topic]
    return (
      <WorkbenchSection
        className="erp-dev-testing-strategy-guide erp-dev-testing-strategy-guide--topic"
        title={title || selected.label}
        description={selected.note}
        tools={<Link to={buildDevDocsLocation({ path: DEV_TESTING_STRATEGY_SOURCE_PATH, headingId: selected.anchor })}>查看正式测试策略</Link>}
      >
        <StrategyTable table={tables[topic]} label={selected.label} topic={topic} />
      </WorkbenchSection>
    )
  }

  return (
    <section className="erp-dev-reading-section erp-dev-testing-disclosure erp-dev-testing-strategy-guide">
      <h3>如何区分证据环境</h3>
      <Typography.Paragraph>
        分类说明不代表执行结果。报告须明确实际环境；未记录的范围保留未证明。
      </Typography.Paragraph>
      <StrategyTable table={tables.evidence} label="测试证据分类" />
    </section>
  )
}

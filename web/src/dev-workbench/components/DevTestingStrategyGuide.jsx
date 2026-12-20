import React, { useLayoutEffect, useRef } from 'react'
import { Alert, Button, Typography } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { DEV_TESTING_STRATEGY_SOURCE_PATH } from '../config/devTesting.mjs'
import { DeviceWalkthrough, GrowthWalkthrough } from './DevTestingWalkthrough.jsx'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import '../styles/dev-testing-strategy-guide.css'

function StrategyTable({ table, label, topic }) {
  const [params] = useDevTestingReportSearch()
  const selected = params.get('testingDetail')
  const selectedRow = useRef(null)
  useLayoutEffect(() => {
    const disclosure = selectedRow.current?.closest('details')
    if (disclosure) disclosure.open = true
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

function MethodMatrix({ table, guide: { choice, selection, change, update } }) {
  if (!selection) return <Alert type="warning" showIcon message="方式和工具的关联不完整，请核对正式测试策略。" />
  const method = choice.method || change.methods[0]
  const row = table.rows.find(([label]) => label === method)
  const [name, scope, entry, boundary] = row || table.rows[0]
  const { uses, proof } = selection.byMethod.get(name)
  const choose = (option, value) => update({ change: option.label, method: value, tool: null })
  return (
    <>
      <WorkbenchToolbar tools={<span>● 建议匹配 · 按影响补充</span>}>
        <strong>{change.label}</strong>
        <span>{change.methods.length} 种建议方式</span>
        <span>{change.hint}</span>
      </WorkbenchToolbar>
      <div className="erp-dev-test-matrix-wrap">
        <table data-table-lines="fixed" className="erp-dev-test-matrix" aria-label="改动与测试方式匹配矩阵">
          <thead>
            <tr>
              <th scope="col">测试方式</th>
              {selection.options.map((option) => (
                <th key={option.label} scope="col">
                  <button type="button" aria-label={option.label} aria-pressed={option === change} onClick={() => choose(option, option.methods[0])}>
                    {option.short}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map(([label]) => (
              <tr key={label} data-current={label === name}>
                <th scope="row">
                  <button type="button" aria-pressed={label === name} onClick={() => choose(change, label)}>{label}</button>
                </th>
                {selection.options.map((option) => (
                  <td key={option.label} data-current={change === option}>
                    {option.methods.includes(label) ? (
                      <button
                        type="button"
                        aria-label={`${option.label} · ${label}，建议匹配`}
                        aria-pressed={change === option && label === name}
                        onClick={() => choose(option, label)}
                      >●
                      </button>
                    ) : <span aria-label="按影响补充">·</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <WorkbenchSection title={name} headingLevel={3} description={change.methods.includes(name) ? '建议匹配' : '按影响补充'}>
        <div className="erp-dev-test-relation" aria-live="polite">
          <div><strong>适用场景</strong>{scope}</div>
          <ArrowRightOutlined aria-hidden="true" />
          <div><strong>验证入口</strong>{entry}</div>
          <ArrowRightOutlined aria-hidden="true" />
          <div><strong>取得回执后可核对</strong>{proof}</div>
        </div>
        <div className="erp-dev-test-boundary"><strong>结果边界</strong> {boundary}</div>
        <WorkbenchToolbar>
          {uses.map((tool, index) => (
            <Button type="link" key={tool} onClick={() => update({ tool, method: name }, 'tools')}>
              {index ? `另查${tool}` : '查看工具与证据'}<ArrowRightOutlined aria-hidden="true" />
            </Button>
          ))}
        </WorkbenchToolbar>
      </WorkbenchSection>
    </>
  )
}

function ToolRelations({ table, guide: { choice, update } }) {
  const current = table.rows.find(([label]) => label === choice.tool) || table.rows[0]
  return (
    <>
      <div className="erp-dev-test-tools" role="group" aria-label="用途、工具与证据路径">
        <div className="erp-dev-test-relation erp-dev-test-tools__labels">
          <strong>{table.headers[0]}</strong><span /><strong>{table.headers[1]}</strong><span /><strong>{table.headers[2]}</strong>
        </div>
        {table.rows.map((row) => (
          <button
            key={row[0]}
            type="button"
            className="erp-dev-test-relation"
            aria-pressed={current === row}
            onClick={() => update({ tool: row[0] })}
          >
            <span className="erp-dev-test-tool-cell">{row[0]}</span>
            <ArrowRightOutlined aria-hidden="true" />
            <span className="erp-dev-test-tool-cell">{row[1]}</span>
            <ArrowRightOutlined aria-hidden="true" />
            <span className="erp-dev-test-tool-cell">{row[2]}</span>
          </button>
        ))}
      </div>
      <WorkbenchToolbar>
        <strong>{current[0]}</strong>
        <span aria-live="polite">查证据 · {current[2]}</span>
      </WorkbenchToolbar>
    </>
  )
}

export default function DevTestingStrategyGuide({ tables, evidence = false, topic, title, guide, onRead }) {
  const topics = {
    methods: { View: MethodMatrix, label: '自动化测试方式', anchor: 'test-methods', note: '选列查看改动，点方式或圆点查看证据边界。' },
    tools: { View: ToolRelations, label: '工具与证据对照', anchor: 'test-tools', note: '点选一行查看查证路径，执行结果以实际回执为准。' },
    devices: { View: DeviceWalkthrough, label: '真机回归场景范围', anchor: 'real-device-regression', note: '操作示意，未连接设备。手机视口与 WebKit 检查不能代替真机取证。' },
    growth: { View: GrowthWalkthrough, label: '增长、并发与事务验证', anchor: 'growth-and-correctness', note: '容量结论限于实测数据、负载、资源和受测版本。' },
  }
  if (!evidence) {
    const { View, label, anchor, note } = topics[topic]
    const table = tables[topic]
    const expanded = Boolean(guide.choice.tables?.[topic])
    return (
      <WorkbenchSection
        className="erp-dev-testing-strategy-guide erp-dev-testing-strategy-guide--topic"
        key={topic}
        title={title}
        description={note}
        tools={<Link to={buildDevDocsLocation({ path: DEV_TESTING_STRATEGY_SOURCE_PATH, headingId: anchor })}>查看正式测试策略</Link>}
      >
        {table.rows.length ? (
          <>
            <View table={table} guide={guide} onRead={onRead} />
            <details className="erp-dev-test-source" open={expanded}>
              <summary
                onClick={(event) => {
                  // 点击时保存同一历史项，延迟的 toggle 事件可能在后退之后才到达。
                  event.preventDefault()
                  guide.update({ tables: { ...guide.choice.tables, [topic]: !event.currentTarget.parentElement.open } })
                }}
              >
                完整对照表 · {table.rows.length} 项
              </summary>
              <StrategyTable table={table} label={label} topic={topic} />
            </details>
          </>
        ) : <StrategyTable table={table} label={label} topic={topic} />}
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

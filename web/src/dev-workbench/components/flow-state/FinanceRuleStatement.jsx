import React, { useState } from 'react'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import {
  DEFAULT_FINANCE_STATEMENT_EXAMPLE,
  FINANCE_STATEMENT_EXAMPLE_PERIODS,
  FINANCE_STATEMENT_EXAMPLES,
} from './financeRuleStatementExample.mjs'

const STATEMENT_VIEWS = [
  { value: 'chart', label: '余额变化' },
  { value: 'table', label: '逐笔明细' },
]

const signs = { positive: '+', negative: '−' }
const tone = (value) => value > 0 ? 'positive' : value < 0 ? 'negative' : undefined
const net = (value) => value < 0 ? `−${Math.abs(value)}` : String(value)
const signed = (value) => `${signs[tone(value)] ?? ''}${Math.abs(value)}`

const chartBalances = Object.values(FINANCE_STATEMENT_EXAMPLES).flatMap(
  ({ opening, rows }) => [0, opening, ...rows.map(({ balance }) => balance)]
)
const axisStep = 20
const axisTop = Math.ceil(Math.max(...chartBalances) / axisStep) * axisStep
const axisBottom = Math.floor(Math.min(...chartBalances) / axisStep) * axisStep
const ticks = Array.from({ length: (axisTop - axisBottom) / axisStep + 1 }, (_, i) => axisTop - i * axisStep)
const percent = (value) => (axisTop - value) / (axisTop - axisBottom) * 100

function barStyle(before, after) {
  return {
    '--finance-rule-bar-top': `${percent(Math.max(before, after))}%`,
    '--finance-rule-bar-size': `${Math.abs(percent(after) - percent(before))}%`,
  }
}

export function FinanceRuleStatementPreview() {
  const { opening, increase, decrease, closing } = FINANCE_STATEMENT_EXAMPLES[DEFAULT_FINANCE_STATEMENT_EXAMPLE.period]
  const afterIncrease = opening + increase
  const bars = [
    ['期初', 0, opening, 'total'],
    ['增加', opening, afterIncrease, 'positive'],
    ['减少', afterIncrease, afterIncrease - decrease, 'negative'],
    ['期末', 0, closing, 'total'],
  ]
  return (
    <span className="erp-dev-finance-rules__mini-chart">
      <span className="erp-dev-finance-rules__mini-zero" style={{ insetBlockStart: `calc((100% - 1.1rem) * ${percent(0) / 100})` }} />
      {bars.map(([label, before, after, variant]) => (
        <span key={label} className="erp-dev-finance-rules__mini-column">
          <span className="erp-dev-finance-rules__chart-track">
            <span className="erp-dev-finance-rules__bar" style={barStyle(before, after)} data-tone={variant} />
          </span>
          <span>{label}</span>
        </span>
      ))}
    </span>
  )
}

function StatementEquation({ model }) {
  const terms = [
    ['期初净余额', net(model.opening), ''],
    ['本期增加', model.increase, '+', 'positive'],
    ['本期减少', model.decrease, '−', 'negative'],
    ['期末净余额', net(model.closing), '=', 'total'],
  ]
  return (
    <div className="erp-dev-finance-rules__equation" aria-label="期末净余额 = 期初净余额 + 本期增加 − 本期减少" aria-live="polite">
      {terms.map(([label, amount, operator, variant]) => (
        <div className="erp-dev-finance-rules__term" key={label}>
          <span className="erp-dev-finance-rules__operator" aria-hidden="true">{operator}</span>
          <div className="erp-dev-finance-rules__term-value" data-tone={variant}>
            <span>{label}</span>
            <strong>{amount}</strong>
          </div>
        </div>
      ))}
    </div>
  )
}

function StatementWaterfall({ model, inspect }) {
  const columns = [
    { id: 'opening', label: '期初', before: 0, balance: model.opening, amount: model.opening, total: true },
    ...model.rows,
    { id: 'closing', label: '期末', before: 0, balance: model.closing, amount: model.closing, total: true },
  ]
  return (
    <figure className="erp-dev-finance-rules__waterfall" data-finance-statement-chart aria-label="余额变化瀑布图">
      <figcaption className="erp-dev-finance-rules__chart-caption">
        <span>累计净余额（人民币元） · 实线为零线</span>
        <span className="erp-dev-finance-rules__legend">
          {[['positive', '增加'], ['negative', '减少'], ['total', '期初 / 期末']].map(([variant, label]) => (
            <span key={variant} data-tone={variant}>{label}</span>
          ))}
        </span>
      </figcaption>
      <div className="erp-dev-finance-rules__plot" style={{ '--finance-rule-column-count': columns.length }}>
        <div className="erp-dev-finance-rules__axis" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} data-zero={tick === 0 || undefined} style={{ insetBlockStart: `${percent(tick)}%` }}>
              <span>{net(tick)}</span>
            </span>
          ))}
        </div>
        {columns.map((column, index) => {
          const { id, total, before, balance, amount, label, shortLabel = label } = column
          const Column = total ? 'div' : 'button'
          return (
            <Column
              className="erp-dev-finance-rules__column"
              key={id}
              {...(!total ? { type: 'button', ...inspect(column) } : {})}
            >
              <span className="erp-dev-finance-rules__chart-track" aria-hidden="true">
                <span className="erp-dev-finance-rules__bar" data-tone={total ? 'total' : tone(amount)} style={barStyle(before, balance)} />
                {index < columns.length - 1 ? (
                  <span className="erp-dev-finance-rules__chart-connector" style={{ insetBlockStart: `${percent(balance)}%` }} />
                ) : null}
              </span>
              <span>{shortLabel}</span>
              <strong data-tone={!total ? tone(amount) : undefined}>{total ? net(amount) : signed(amount)}</strong>
              <small>{total ? '净余额' : `余额 ${net(balance)}`}</small>
            </Column>
          )
        })}
      </div>
    </figure>
  )
}

function StatementTable({ model, inspect }) {
  return (
    <div className="erp-dev-finance-rules__statement-table">
      <table data-table-lines="fixed" aria-label="模拟期间逐笔明细（人民币元）">
        <thead>
          <tr>
            <th scope="col">入账或冲回日期</th>
            <th scope="col">来源事件</th>
            <th scope="col">增减（元）</th>
            <th scope="col">累计净余额（元）</th>
          </tr>
        </thead>
        <tbody>
          <tr><th scope="row">期初</th><td>{model.openingSource}</td><td>—</td><td>{net(model.opening)}</td></tr>
          {model.rows.map((row) => (
            <tr key={row.id} {...inspect(row, true)}>
              <td><time dateTime={row.date}>{row.date}</time></td>
              <th scope="row">{row.label}</th>
              <td data-tone={tone(row.amount)}>{signed(row.amount)}</td>
              <td>{net(row.balance)}</td>
            </tr>
          ))}
          <tr><th scope="row">期末</th><td>期间净余额</td><td>—</td><td>{net(model.closing)}</td></tr>
        </tbody>
      </table>
    </div>
  )
}

export default function FinanceRuleStatement({ state, setState }) {
  const { period, view, selected } = state
  const [previewId, setPreviewId] = useState(null)
  const model = FINANCE_STATEMENT_EXAMPLES[period]
  const currentEvent = model.rows.find(({ id }) => id === (previewId ?? selected[period]))
  const changeView = (patch) => {
    setPreviewId(null)
    setState((current) => ({ ...current, ...patch }))
  }
  const select = (id) => setState((current) => ({ ...current, selected: { ...current.selected, [period]: id } }))
  const inspect = ({ id, label, amount, balance }, table = false) => {
    const handlers = table ? recordRowAction(() => select(id), { popup: false }) : {
      'aria-label': `${label}，变动 ${signed(amount)} 元，累计余额 ${net(balance)} 元`,
      'aria-pressed': selected[period] === id,
      onClick: () => select(id),
    }
    return {
      ...handlers,
      'aria-current': table && selected[period] === id || undefined,
      'data-finance-statement-event': id,
      onMouseEnter: () => setPreviewId(id),
      onMouseLeave: () => setPreviewId(null),
      onFocus: () => setPreviewId(id),
      onBlur: () => setPreviewId(null),
      onKeyDown: (event) => {
        handlers.onKeyDown?.(event)
        if (event.key === 'Escape') {
          event.stopPropagation()
          setPreviewId(null)
          select(null)
        }
      },
    }
  }
  const { billed, allocated, adjusted, outstanding, unallocatedAdvance } = model.comparison
  return (
    <div className="erp-dev-finance-rules__statement">
      <StatementEquation model={model} />
      <p className="erp-dev-finance-rules__scope">
        <span><b data-tone="positive">＋ 增加</b> 账款入账、调增、反方向退款</span>
        <span><b data-tone="negative">− 减少</b> 收付款（含预收预付）、调减、取消账款</span>
        <span><b>冲回</b> 原方向取反。核销只分配款项。</span>
      </p>
      <div className="erp-dev-finance-rules__statement-controls">
        <span>
          模拟客户 · CNY / 元 · {model.period.from}{model.period.from !== model.period.to ? ` 至 ${model.period.to}` : ''} · 北京时间
        </span>
        <div className="erp-dev-finance-rules__controls">
          <SlidingSegmented aria-label="演示期间" value={period} options={FINANCE_STATEMENT_EXAMPLE_PERIODS} onChange={(next) => changeView({ period: next })} />
          <SlidingSegmented aria-label="演示视图" value={view} options={STATEMENT_VIEWS} onChange={(next) => changeView({ view: next })} />
        </div>
      </div>
      {view === 'chart' ? <StatementWaterfall model={model} inspect={inspect} /> : <StatementTable model={model} inspect={inspect} />}
      <div className="erp-dev-finance-rules__readout" data-finance-statement-detail role="status">
        {currentEvent ? (
          <>
            <div>
              <strong>{currentEvent.label}</strong>
              <time dateTime={`${currentEvent.date}T${currentEvent.time}:00+08:00`}>{currentEvent.date} {currentEvent.time}（北京时间）</time>
              <span>变动 <b data-tone={tone(currentEvent.amount)}>{signed(currentEvent.amount)} 元</b></span>
              <span>净余额 {net(currentEvent.before)} → {net(currentEvent.balance)} 元</span>
            </div>
            <p>{currentEvent.note}</p>
          </>
        ) : <p>选择一笔来源事件，查看入账或冲回时间与余额变化。</p>}
      </div>
      <div className="erp-dev-finance-rules__balance-comparison" aria-label="区分两种余额">
        <div><span>单笔应收未核销</span><strong>{billed} − {allocated} − {adjusted} = {outstanding} 元</strong></div>
        <div><span>往来净余额</span><strong>{outstanding} − {unallocatedAdvance} = {net(model.closing)} 元</strong></div>
      </div>
      <p className="erp-dev-finance-rules__scope">单笔应收跟踪可核销金额。往来净余额包含未分配预收预付，正数表示应收或应付净额，负数表示预收或预付净额。</p>
    </div>
  )
}

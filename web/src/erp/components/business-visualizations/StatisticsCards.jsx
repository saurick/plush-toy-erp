import React from 'react'

function StatisticsFields({ columns, row, renderValue }) {
  return (
    <dl className="erp-statistics-card-fields">
      {columns.map((column) => (
        <div key={column.key ?? column.dataIndex} data-statistics-field={column.key ?? column.dataIndex}>
          <dt>{column.title}</dt>
          <dd>{renderValue(row, column)}</dd>
        </div>
      ))}
    </dl>
  )
}

function statisticsField(row, { key, dataIndex, render }) {
  const value = row[dataIndex ?? key]
  if (render) return render(value, row)
  return value == null || value === '' ? '—' : value
}

export default function StatisticsCards({ columns, rows, primary, totals, renderTotal, source, report }) {
  const [identity, ...fields] = columns
  const headline = primary.map((key) => fields.find((column) => (column.key ?? column.dataIndex) === key)).filter(Boolean)
  const secondary = fields.filter((column) => !primary.includes(column.key ?? column.dataIndex))
  return (
    <div className="erp-statistics-cards" data-report={report}>
      <ul aria-label={source ? '来源记录' : '统计汇总'}>
        {rows.map((row) => (
          <li key={source ? row.id : row.key} className="erp-statistics-card">
            <h3>{statisticsField(row, identity)}</h3>
            <StatisticsFields columns={headline} row={row} renderValue={statisticsField} />
            {!!secondary.length && (
              <section data-statistics-fields={source ? undefined : row.key}>
                <h3>{source ? '来源明细' : '其余统计项'}</h3>
                <StatisticsFields columns={secondary} row={row} renderValue={statisticsField} />
              </section>
            )}
          </li>
        ))}
      </ul>
      {totals && (
        <section className="erp-statistics-card" data-statistics-fields="totals">
          <h3>筛选结果合计</h3>
          <StatisticsFields columns={fields} row={totals} renderValue={renderTotal} />
        </section>
      )}
    </div>
  )
}

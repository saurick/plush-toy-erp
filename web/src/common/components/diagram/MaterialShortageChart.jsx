import React from 'react'
import './quantityCharts.css'

export default function MaterialShortageChart({ rows, restricted }) {
  if (!rows.length) return null
  return (
    <section className="erp-material-shortage" aria-label="物料齐套缺口图">
      <strong>物料齐套缺口图 · 按计划需求对比</strong>
      {restricted
        ? <div role="status">无库存查看权限（仅展示计划与已领）</div>
        : (
          <div className="erp-material-shortage__legend">
            <span>计划内已领</span>
            <span>库存可覆盖</span>
            <span>净缺口</span>
            库存最多计至还需领量
          </div>
        )}
      <div className="erp-material-shortage__rows" role="group" aria-label="按物料核对需求">
        {rows.map(({ key, name, unit, planned, issued, issuable, shortage, remaining, weights }) => (
          <div className="erp-material-shortage__item" key={key}>
            <strong>{name} · {unit}</strong>
            <div>
              计划 {planned} · 已领 {issued}
              {!restricted && <> · 还需领 {remaining} · 可发 {issuable} · <b data-short={Number(shortage) > 0}>净缺口 {shortage} {unit}</b></>}
            </div>
            {!restricted && weights && (
              <div className="erp-material-shortage__track" aria-hidden="true">
                <i style={{ flexGrow: weights.issued }} />
                <i style={{ flexGrow: weights.available }} />
                <i style={{ flexGrow: weights.shortage }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

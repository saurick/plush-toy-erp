import React from 'react'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'

const REQUIREMENT_LABELS = {
  required: '必需',
  default: '默认',
  optional: '可选',
  conditional: '有条件',
}

export default function DevControlUsageTable({
  rows,
  id,
  title = '用法要求',
  label = title,
  hint,
  activeTarget,
  locationKey,
  onLocate,
  dialogTargets,
  children,
}) {
  return (
    <section className="erp-control-usage" aria-label={label} id={id} tabIndex={id ? -1 : undefined}>
      <div className="erp-control-usage-heading">
        <h3 className="erp-control-usage-title">{title}</h3>
        {hint && <span>{hint}</span>}
      </div>
      <div className="erp-control-table-scroll">
        <AppReadTable className="erp-control-table erp-control-usage-table">
          <thead>
            <tr>
              <th scope="col" className="erp-control-usage-item">检查项</th>
              <th scope="col">要求</th>
              <th scope="col">使用规则</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([item, requirement, description, target]) => {
              const canLocate = Boolean(target && onLocate)
              const selected = Boolean(target && activeTarget === target)
              const opensDialog = dialogTargets?.includes(target)
              return (
                <tr
                  key={item}
                  data-usage-location={locationKey}
                  data-usage-target={target}
                  data-usage-selected={selected ? '' : undefined}
                  aria-current={canLocate ? selected : undefined}
                  {...(canLocate && recordRowAction((trigger) => onLocate(target, trigger), {
                    title: '定位样例',
                    popup: Boolean(opensDialog),
                  }))}
                >
                  <th scope="row" className="erp-control-usage-row-heading">{item}</th>
                  <td>
                    <span className="erp-control-usage-kind" data-requirement={requirement}>
                      {REQUIREMENT_LABELS[requirement]}
                    </span>
                  </td>
                  <td>{description}</td>
                </tr>
              )
            })}
          </tbody>
        </AppReadTable>
      </div>
      {children}
    </section>
  )
}

import React from 'react'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'

export default function Grid({ headings, rows }) {
  return (
    <div className="cost-review-grid">
      <AppReadTable>
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i}>
              {cells.map((cell, k) => (
                <td key={headings[k]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
}

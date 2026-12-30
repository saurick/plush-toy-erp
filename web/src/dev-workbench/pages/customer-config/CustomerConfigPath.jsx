import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'

export function CustomerConfigPath({ label, items }) {
  return (
    <div className="erp-dev-tool-table-wrap">
      <AppReadTable className="erp-dev-tool-table erp-dev-customer-release-checklist" aria-label={label}>
        <thead>
          <tr><th scope="col">交接项</th><th scope="col">状态</th><th scope="col">核对内容与入口</th></tr>
        </thead>
        <tbody>
          {items.map(({ title, status, detail, action }) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              <td>{status}</td>
              <td>{detail}{action}</td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
}

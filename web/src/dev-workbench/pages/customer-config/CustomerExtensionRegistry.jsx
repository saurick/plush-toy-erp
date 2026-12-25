import { useState } from 'react'
import { Typography } from 'antd'
import { configRecordRow, CustomerConfigRecord } from './CustomerConfigRecord.jsx'
import { customerPackageTraceForItem } from '../../../../../config/schemas/customerPackageFieldTrace.mjs'
import { WorkbenchEmpty, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { CustomerConfigTrace } from './CustomerConfigTrace.jsx'
import { StatusTag } from './presentation.jsx'

const { Text } = Typography

export function CustomerExtensionRegistry({ summary }) {
  const [selectedIndex, select] = useState(null)
  const { extensionRegistryChecks } = summary
  const close = () => select(null)
  const current = extensionRegistryChecks[selectedIndex]
  const empty = extensionRegistryChecks[0]?.status === 'controlled_empty'
  return (
    <WorkbenchSection
      flat
      className="erp-dev-customer-panel erp-dev-customer-panel--wide"
      title="本包扩展登记"
    >
      {empty ? (
        <WorkbenchEmpty
          title="暂无扩展登记"
          description={<><code>extensionPoints: []</code><p>{extensionRegistryChecks[0].note}</p></>}
        />
      ) : (
        <div className="erp-dev-tool-table-wrap">
          <table className="erp-dev-tool-table erp-dev-customer-choice-table" data-table-lines="appearance" aria-label="客户包扩展登记">
            <thead><tr><th scope="col">扩展候选</th><th scope="col">声明与用途</th></tr></thead>
            <tbody>
              {extensionRegistryChecks.map((item, index) => (
                <tr key={`${item.key}:${index}`} {...configRecordRow(index === selectedIndex, () => select(index), close)}>
                  <th scope="row">
                    <span>{item.label}</span>
                    <div className="erp-dev-customer-field-ref">扩展标识 <code>{item.key}</code></div>
                  </th>
                  <td>
                    <StatusTag status={item.status} />
                    <div className="erp-dev-customer-field-ref">
                      状态 <code>{item.declaration?.status}</code> · 运行时 <code>{JSON.stringify(item.declaration?.runtimeEnabled) ?? '未声明'}</code>
                    </div>
                    <Text>{item.note}</Text>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CustomerConfigRecord title={current?.label} onClose={close}>
        {current && (
          <>
            <div><StatusTag status={current.status} /> <code>{current.key}</code></div>
            <Text className="erp-workbench-record-context">{current.note}</Text>
            <CustomerConfigTrace trace={customerPackageTraceForItem('extensionPoints', selectedIndex)} />
          </>
        )}
      </CustomerConfigRecord>
    </WorkbenchSection>
  )
}

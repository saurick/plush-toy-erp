import { lazy, Suspense, useState } from 'react'
import { Typography } from 'antd'
import { configRecordRow, CustomerConfigRecord } from './CustomerConfigRecord.jsx'
import { customerPackageTraceForItem } from '../../../../../config/schemas/customerPackageFieldTrace.mjs'
import { WorkbenchEmpty, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { CustomerConfigTrace } from './CustomerConfigTrace.jsx'
import { StatusTag } from './presentation.jsx'

const CustomerExtensionBoundary = lazy(() => import('./CustomerExtensionBoundary.jsx'))

const { Text } = Typography

const boundaries = [
  ['对内 ①', '配置包声明收窄', '限定模块、菜单、角色模板、字段显示与必填、审批阈值和打印模板。', '已启用'],
  ['对内 ②', '客户私有仓隔离', '真实样表、原件与敏感清单保留在客户的兄弟私有仓。', '已启用'],
  ['对内 ③', '受控流程与策略变体', '至少两家客户的共性需求纳入产品核心允许的变体。新流程使用生效版本（ActiveRevision），在途流程保留冻结定义。', '已支持'],
  ['对内 ④', '单客私有部署红线', '禁止运行时 tenant_id，禁止动态脚本直写数据库。', '硬门禁'],
]

export function CustomerExtensionRegistry({ summary }) {
  return (
    <>
      <PackageExtensions summary={summary} />
      <Suspense fallback={<p role="status">正在读取外部接入边界…</p>}>
        <CustomerExtensionBoundary />
      </Suspense>
      <WorkbenchSection
        flat
        className="erp-dev-customer-panel erp-dev-customer-panel--wide"
        title="对内配置收窄边界"
        description="对内由配置包收窄产品能力，实际声明以上方登记为准。对外接入请查上方受控 API 与 SDK 边界。"
      >
        <div className="erp-dev-tool-table-wrap">
          <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="对内配置收窄边界">
            <thead><tr>{['层级', '扩展方式', '责任与限制', '支持情况'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>
              {boundaries.map(([level, method, scope, status]) => (
                <tr key={level}>
                  <th scope="row">{level}</th><td>{method}</td><td>{scope}</td><td>{status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WorkbenchSection>
    </>
  )
}

function PackageExtensions({ summary }) {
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
      {!extensionRegistryChecks.length ? (
        <WorkbenchEmpty title="无法核对扩展登记" description="扩展清单缺失或格式不正确，请核对配置包。" />
      ) : empty ? (
        <p role="status">
          <strong>暂无扩展登记</strong> · {extensionRegistryChecks[0].note}
        </p>
      ) : (
        <div className="erp-dev-tool-table-wrap">
          <table className="erp-dev-tool-table erp-dev-customer-choice-table" data-table-lines="appearance" aria-label="客户包扩展登记">
            <thead><tr><th scope="col">扩展候选</th><th scope="col">声明与用途</th></tr></thead>
            <tbody>
              {extensionRegistryChecks.map((item, index) => (
                <tr key={`${item.key}:${index}`} {...configRecordRow(index === selectedIndex, () => select(index), close)}>
                  <th scope="row">
                    <span>{item.label}</span>
                  </th>
                  <td>
                    <StatusTag status={item.status} />
                    <div className="erp-dev-customer-field-ref">
                      声明状态 · {item.declarationStatusLabel}，执行开关 · {item.runtimeEnabledLabel}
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
            <p>声明状态 · {current.declarationStatusLabel}，执行开关 · {current.runtimeEnabledLabel}</p>
            <Text className="erp-workbench-record-context">{current.note}</Text>
            <CustomerConfigTrace trace={customerPackageTraceForItem('extensionPoints', selectedIndex)} />
          </>
        )}
      </CustomerConfigRecord>
    </WorkbenchSection>
  )
}

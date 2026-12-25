import React from 'react'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { DEV_INTEGRATION_ROUTE } from '../config/devRoutes.mjs'
import { integrationOperations, integrationPageFlows, operationSearch } from '../config/devIntegrationOperations.mjs'
import { databaseDictionaryTable } from '../config/devDatabaseDictionary.mjs'

export function OperationLink({ operation, graph, action = false, fromLabel = '接口合同', children, captureReading }) {
  const params = new URLSearchParams(operationSearch(operation, graph))
  const to = `${DEV_INTEGRATION_ROUTE}?${params}`
  return (
    <DevReadingLink buttonType={action ? 'default' : undefined} to={to} fromLabel={fromLabel} directoryDestination={(href) => href === to} captureSourceContext={captureReading}>
      {children}
    </DevReadingLink>
  )
}

export function ScenarioOperations({ methods }) {
  const operations = integrationOperations.filter(({ rpc }) => methods.includes(rpc))
  return operations.length ? (
    <div className="erp-dev-integration__source">
      {operations.map((op) => <OperationLink key={op.rpc} operation={op} fromLabel="接入验证">{op.label}</OperationLink>)}
    </div>
  ) : '未关联时序'
}

export function IntegrationRelations({ entry, operation, permissions }) {
  const flows = integrationPageFlows(entry.method)
  const pages = [...new Set(permissions.flatMap((item) => item.pages))]
  if (!flows.length && !pages.length && !operation) return null
  const tables = (names) => names.map((name) => databaseDictionaryTable(name).title).join('、')
  return (
    <>
      {flows.length || pages.length ? (
        <section>
          <h2>关联页面</h2>
          {flows.map(({ key, from, to }) => <p key={key}>{from === to ? `${from} · 页内办理` : `${from} → ${to}`}</p>)}
          {pages.map((page) => <p key={page}><strong>权限入口</strong> {page}</p>)}
          <p className="erp-dev-integration__note">按业务动作和权限登记展示，不代表实际调用记录。</p>
        </section>
      ) : null}
      {operation ? (
        <section>
          <h2>{operation.label}</h2>
          <p><strong>主要读取</strong> {tables(operation.read)}</p>
          <p><strong>主要写入</strong> {tables(operation.write)}</p>
          {operation.guard ? <p><strong>办理条件</strong> {operation.guard}</p> : null}
          <p><strong>业务结果</strong> {operation.result}</p>
          {operation.recover ? <p><strong>异常核对</strong> {operation.recover}</p> : null}
          <div className="erp-dev-integration__source" role="group" aria-label="当前操作的数据关系">
            <OperationLink action operation={operation} graph="entities">查看实体关系</OperationLink>
            <OperationLink action operation={operation} graph="lineage">定位数据血缘</OperationLink>
            <OperationLink action operation={operation}>在业务链路中查看时序</OperationLink>
          </div>
        </section>
      ) : null}
    </>
  )
}

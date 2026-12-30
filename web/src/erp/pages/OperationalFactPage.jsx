import React from 'react'
import { getBusinessModule, getBusinessDocumentTitle } from '../config/businessModules.mjs'
import { OperationalFactWorkspace } from './OperationalFactsPage.jsx'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { listAllFinanceFacts } from '../api/operationalFactApi.mjs'
import { financeAccountPage } from '../utils/financeWorkspaceViews.mjs'
import { BusinessPageStateScopeProvider } from '../hooks/useBusinessPageState.js'
import FinanceWorkspace from '../components/finance/FinanceWorkspace.jsx'

const PAGE_CONFIGS = Object.freeze({
  'production-progress': {
    initialActiveKey: 'production',
    enabledViews: ['production'],
    viewOverrides: {
      production: {
        title: getBusinessDocumentTitle('production_fact'),
      },
    },
  },
  receivables: {
    initialActiveKey: 'finance',
    enabledViews: ['finance'],
    viewOverrides: {
      finance: {
        title: '应收记录',
        selectionBoundaryText:
          '本页不直接结清应收；结清状态只会根据正式收款核销、红冲或冲正结果更新，且不代表税控或总账已经完成。',
        listParams: { fact_type: 'RECEIVABLE' },
        readPermissions: [PermissionCode.FINANCE_RECEIVABLE_READ],
      },
    },
  },
  payables: {
    initialActiveKey: 'finance',
    enabledViews: ['finance'],
    viewOverrides: {
      finance: {
        title: '应付记录',
        selectionBoundaryText:
          '本页不直接结清应付；结清状态只会根据正式付款核销、红冲或冲正结果更新，且不代表总账已经完成。',
        listParams: { fact_type: 'PAYABLE' },
        readPermissions: [PermissionCode.FINANCE_PAYABLE_READ],
      },
    },
  },
  invoices: {
    initialActiveKey: 'finance',
    enabledViews: ['finance'],
    viewOverrides: {
      finance: {
        title: '发票记录',
        selectionBoundaryText:
          '取消当前业务发票记录不等于税控红冲、作废、查验、纳税或总账处理。',
        listParams: { fact_type: 'INVOICE' },
        readPermissions: [PermissionCode.FINANCE_INVOICE_READ],
      },
    },
  },
})

function reconciliationRecords(partyType) {
  const matches = (row) => row.counterparty_type === partyType
  const list = async (params, options) => {
    const query = { ...params }
    delete query.status
    delete query.include_status_counts
    const result = await listAllFinanceFacts(query, options)
    const { rows, ...summary } = financeAccountPage(result.finance_facts, matches, params)
    return { ...summary, finance_facts: rows }
  }
  return {
    initialActiveKey: 'finance',
    enabledViews: ['finance'],
    viewOverrides: {
      finance: {
        title: '对账记录',
        selectionBoundaryText:
          '完成核对只关闭当前对账记录，不自动生成付款、发票、总账或凭证。',
        listParams: { fact_type: 'RECONCILIATION' },
        readPermissions: [PermissionCode.FINANCE_RECONCILIATION_READ],
        partyType,
        list,
        listAll: list,
      },
    },
  }
}

const RECONCILIATION_RECORDS = {
  receivables: reconciliationRecords('CUSTOMER'),
  payables: reconciliationRecords('SUPPLIER'),
}

export default function OperationalFactPage({ moduleKey }) {
  const moduleItem = getBusinessModule(moduleKey)
  const renderRecords = (config, key) => (
    <OperationalFactWorkspace
      key={key}
      pageTitle={moduleItem?.title || config.viewOverrides?.finance?.title}
      toolbarModuleKey={moduleKey}
      initialActiveKey={config.initialActiveKey}
      enabledViews={config.enabledViews}
      viewOverrides={config.viewOverrides}
    />
  )
  const records = renderRecords(PAGE_CONFIGS[moduleKey], moduleKey)
  if (!['receivables', 'payables'].includes(moduleKey)) return records
  return (
    <FinanceWorkspace
      moduleKey={moduleKey}
      reconciliationRecords={(
        <BusinessPageStateScopeProvider value="finance-records">
          {renderRecords(RECONCILIATION_RECORDS[moduleKey], `${moduleKey}-records`)}
        </BusinessPageStateScopeProvider>
      )}
    >
      {records}
    </FinanceWorkspace>
  )
}

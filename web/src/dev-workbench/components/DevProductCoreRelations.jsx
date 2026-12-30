import { Space, Typography } from 'antd'
import {
  PRODUCT_CAPABILITY_EVIDENCE,
  productCapabilitiesForChain,
} from '../config/devProductCoreRelations.mjs'
import { devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import { DevDocumentReferenceLink, DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchToolbar } from './WorkbenchPattern.jsx'

const { Title } = Typography

export function ChainCapabilityLinks({ chainKey, fromLabel = '流程探索', report = false }) {
  const names = productCapabilitiesForChain(chainKey)
  if (!names.length) return null
  return (
    <section aria-label="关联产品能力" data-chain-capabilities={chainKey}>
      <WorkbenchToolbar
        tools={(
          <Space wrap role="group" aria-label="关联能力操作">
            <DevDocumentReferenceLink buttonType="default" {...PRODUCT_CAPABILITY_EVIDENCE} fromLabel={fromLabel}>产品能力核验依据</DevDocumentReferenceLink>
            {report ? <DevReadingLink buttonType="default" to={devFlowExplorerChainURL(chainKey)} fromLabel={fromLabel}>在流程探索中查看当前链路</DevReadingLink> : null}
          </Space>
        )}
      >
        <Title level={4}>{report ? '当前定义关联的产品能力' : '关联产品能力'}</Title>
      </WorkbenchToolbar>
      <p>{names.join('、')}</p>
      {report ? <p>本批次是否覆盖该链路，以报告记录为准。</p> : null}
    </section>
  )
}

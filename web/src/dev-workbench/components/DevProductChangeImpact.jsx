import { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Space } from 'antd'
import AppSelect from '@/common/components/select/AppSelect'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { chainStepAuditURL } from '../config/devBusinessChainVerification.mjs'
import {
  isProductCoreReadingDestination,
  PRODUCT_CORE_CHAIN_REFERENCES,
  PRODUCT_CORE_RELEASE_EVIDENCE_URL,
  productCoreCapabilityURL,
} from '../config/devProductCoreRelations.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_PRODUCT_CORE_ROUTE, devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
import DevSourceReferences from './DevSourceReferences.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const { businessChains, businessChainOverview } = DEV_FLOW_STATE_CATALOG
const chainLabels = new Map(businessChains.map(({ key, label }) => [key, label]))
const abilityOptions = PRODUCT_CORE_CHAIN_REFERENCES.map(({ capability }) => ({ value: capability, label: capability }))
const purchaseCapability = PRODUCT_CORE_CHAIN_REFERENCES.find(({ chainKeys }) => chainKeys.includes('purchase_quality_disposition')).capability

function changeReference(record, selectedCapability) {
  const source = record?.source && isProductCoreReadingDestination(record.source) ?
    new URL(record.source, 'https://workbench.invalid') : null
  const capability = (source?.pathname === DEV_PRODUCT_CORE_ROUTE && source.searchParams.get('capability')) ||
    (record ? record.feature : selectedCapability)
  const matched = PRODUCT_CORE_CHAIN_REFERENCES.find((item) => item.capability === capability)
  if (source?.pathname === DEV_FLOW_EXPLORER_ROUTE && source.searchParams.has('chain')) {
    return { capability: matched?.capability, direct: [source.searchParams.get('chain')] }
  }
  return { capability: matched?.capability, direct: matched?.chainKeys || [] }
}

function impactModel(record, selectedCapability) {
  const { capability, direct } = changeReference(record, selectedCapability)
  const edges = businessChainOverview.relations.filter(({ fromChainKey }) => direct.includes(fromChainKey))
  const chains = [...new Set([...direct, ...edges.map(({ toChainKey }) => toChainKey)])]
  if (!chains.length) return { direct }
  const graph = buildBusinessFlowMermaid({
    direction: 'LR',
    nodes: [
      { key: 'source', label: capability || '登记的来源链路' },
      ...chains.map((key) => ({ key, label: chainLabels.get(key), summary: direct.includes(key) ? '直接关联' : '一跳下游' })),
    ],
    edges: [
      ...direct.map((key) => ({ from: 'source', to: key, label: '直接关联' })),
      ...edges.map(({ fromChainKey, toChainKey, label, key }) => ({ from: fromChainKey, to: toChainKey, label, key })),
    ],
  })
  return { direct, chains, capability, graph, relations: edges }
}

export default function DevProductChangeImpact({ record, captureSourceContext }) {
  const restored = useLocation().state?.flowRestoreFrame?.sourceContext?.changeImpact
  const [capability, setCapability] = useState(restored?.capability || purchaseCapability)
  const [selected, select] = useState(restored?.selectedChain || '')
  const [selectedRelation, selectRelation] = useState(restored?.relationKey || '')
  const model = useMemo(() => impactModel(record, capability), [record, capability])
  const selectedChain = model.chains?.includes(selected) ? selected : model.direct[0]
  const relation = model.relations?.find(({ key }) => key === selectedRelation)
  const edge = model.graph?.edges.find(({ key }) => key === selectedRelation)
  const inspect = (id) => {
    const selection = model.graph.edges.find((item) => item.id === id)
    selectRelation(selection?.key || '')
    select(selection?.to || model.graph.nodes.find((node) => node.id === id)?.key)
  }
  const jump = (to, children) => (
    <DevReadingLink
      to={to}
      fromLabel="需求变更"
      captureSourceContext={() => ({ ...captureSourceContext?.(), changeImpact: { capability, selectedChain, relationKey: selectedRelation } })}
    >
      {children}
    </DevReadingLink>
  )
  return (
    <WorkbenchSection
      flat
      title="变更影响关系"
      tools={!record ? (
        <AppSelect aria-label="核对影响的产品能力" value={capability} options={abilityOptions} onChange={(value) => setCapability(value || purchaseCapability)} />
      ) : null}
    >
      {model.graph ? (
        <>
          <p>按能力台账和一跳下游交接查影响。验收以变更决定和同范围的执行回执为准。</p>
          <DevVisualizationMermaid
            chart={model.graph.chart}
            label="能力与业务链路依赖"
            interactiveNodes={model.graph.nodes}
            interactiveEdges={model.graph.edges.map((item) => ({ ...item, selectId: item.id }))}
            selectedNodeId={edge?.id || model.graph.ids.get(selectedChain)}
            onNodeSelect={inspect}
          />
          <p role="status">{chainLabels.get(selectedChain)} · {model.direct.includes(selectedChain) ? '直接关联' : '一跳下游'}</p>
          {relation ? (
            <section aria-label="所选跨链交接">
              <p>{chainLabels.get(relation.fromChainKey)} → {chainLabels.get(relation.toChainKey)} · {relation.label}</p>
              <Space wrap>
                {jump(devFlowExplorerChainURL(relation.fromChainKey, relation.fromNodeKey), '查看交接来源')}
                {jump(devFlowExplorerChainURL(relation.toChainKey, relation.toNodeKey), '查看接收节点')}
              </Space>
              <DevSourceReferences references={relation.sourceRefs} />
            </section>
          ) : null}
          <Space wrap>
            {jump(devFlowExplorerChainURL(selectedChain), '流程与动作合同')}
            {jump(chainStepAuditURL(selectedChain, ''), '链路实测报告')}
            {model.capability ? jump(productCoreCapabilityURL(model.capability), '打开能力台账') : null}
            {jump(PRODUCT_CORE_RELEASE_EVIDENCE_URL, '版本发布记录')}
          </Space>
        </>
      ) : <p>这条变更还没有指向已登记的产品能力或业务链路。可从详情核对来源与验收范围。</p>}
    </WorkbenchSection>
  )
}

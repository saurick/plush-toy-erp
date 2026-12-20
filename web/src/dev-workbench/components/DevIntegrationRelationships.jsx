import React, { useEffect, useRef } from 'react'
import { Descriptions, Tag } from 'antd'
import { useNavigate } from 'react-router-dom'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import BusinessFlowDiagram from './flow-state/BusinessFlowDiagram.jsx'
import { isDocumentReadingClick } from './useDevDocumentReading.js'
import { DEV_DOCS_ROUTE } from '../config/devRoutes.mjs'
import { resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'

const resolveBoundaryHref = (href) => resolveDevDocsReaderHref(href, 'server/docs/api.md')

export function DevIntegrationAccess({ boundary, method = false, guide }) {
  const boundaryRef = useRef(null)
  const navigate = useNavigate()
  useEffect(() => {
    const container = boundaryRef.current
    if (!container) return undefined
    const followLink = (event) => {
      if (!isDocumentReadingClick(event)) return
      const anchor = event.target?.closest?.('a[href]')
      if (!anchor || !container.contains(anchor) || (anchor.target && anchor.target !== '_self')) return
      const href = anchor.getAttribute('href')
      if (!href.startsWith(`${DEV_DOCS_ROUTE}?path=`)) return
      event.preventDefault()
      navigate(href)
    }
    container.addEventListener('click', followLink)
    return () => container.removeEventListener('click', followLink)
  }, [boundary, navigate])
  return (
    <section className="erp-dev-integration__access" aria-label="接入关系">
      <div className="erp-dev-integration__section-heading">
        <h2>{method ? '接入关系' : '实际接入关系'}</h2>
        <Tag>当前接口合同</Tag>
      </div>
      {method ? (
        <Descriptions
          size="small"
          column={1}
          items={[
            { key: 'role', label: '接口职责', children: '内部 JSON-RPC 业务接口' },
            { key: 'mode', label: '接入方式', children: '按正式合同鉴权' },
            { key: 'external', label: '外部开放', children: '尚未开放' },
            {
              key: 'adapter',
              label: '关联适配器',
              children: '当前正式合同未关联实际适配器',
            },
          ]}
        />
      ) : (
        <div className="erp-dev-integration__current-relation">
          <div>
            <h3>外部业务接入尚未开放</h3>
            <p className="erp-dev-integration__note">当前正式合同未关联实际第三方业务接入与适配器。</p>
          </div>
        </div>
      )}
      {boundary ? <div className="erp-dev-integration__note" ref={boundaryRef}><WorkbenchMarkdown source={boundary} resolveLinkHref={resolveBoundaryHref} /></div> : (
        <p role="status">接入边界说明缺失，请核对正式接口文档。</p>
      )}
      {method && guide ? (
        <section className="erp-dev-reading-section erp-dev-integration__guide-notes">
          <h3>接入方式与规则</h3>
          {guide.choiceTableSource ? <WorkbenchMarkdown source={guide.choiceTableSource} /> : null}
        </section>
      ) : null}
    </section>
  )
}

export default function DevIntegrationRelationshipExamples({ examples, value, onChange }) {
  const selected = examples?.rows.find((row) => row.label === value) ||
    examples?.rows[0]
  return (
    <section
      className="erp-dev-reading-section erp-dev-integration__table erp-dev-integration__relationships"
      aria-label="接入关系展示示例"
      open
    >
      <h3>
        <span>接入关系展示示例</span>
        <Tag color="warning">设计示例 · 未实施</Tag>
      </h3>
      {selected ? (
        <div className="erp-dev-integration__relationship-content">
          <SlidingSegmented
            aria-label="接入关系示例"
            hierarchy="secondary"
            value={selected.label}
            options={examples.rows.map((row) => row.label)}
            onChange={onChange}
          />
          <BusinessFlowDiagram
            key={selected.label}
            relationships
            label={`${selected.label}，未实施示例`}
            flow={{ direction: 'LR', nodes: selected.steps.map((step, index) => ({ key: String(index), label: step.title, summary: step.description })), edges: selected.steps.slice(1).map((step, index) => ({ from: String(index), to: String(index + 1), label: '示例衔接', condition: step.description })) }}
            legend="仅为接入关系展示示例，不表示当前已经开放外部接入。"
          />
          <p className="erp-dev-integration__note" aria-live="polite">{selected.note}</p>
        </div>
      ) : (
        <p role="status">尚未登记接入关系展示说明。</p>
      )}
    </section>
  )
}

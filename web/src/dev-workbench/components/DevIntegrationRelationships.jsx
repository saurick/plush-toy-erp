import React, { useEffect, useRef } from 'react'
import { Tag } from 'antd'
import { useNavigate } from 'react-router-dom'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import { isDocumentReadingClick } from './useDevDocumentReading.js'
import { DEV_DOCS_ROUTE } from '../config/devRoutes.mjs'
import { resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'

const resolveBoundaryHref = (href) => resolveDevDocsReaderHref(href, 'server/docs/api.md')

export function DevIntegrationAccess({ boundary }) {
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
        <h2>实际接入关系</h2>
        <Tag>当前接口合同</Tag>
      </div>
      {boundary ? <div className="erp-dev-integration__note" ref={boundaryRef}><WorkbenchMarkdown source={boundary} resolveLinkHref={resolveBoundaryHref} /></div> : (
        <p role="status">接入边界说明缺失，请核对正式接口文档。</p>
      )}
    </section>
  )
}

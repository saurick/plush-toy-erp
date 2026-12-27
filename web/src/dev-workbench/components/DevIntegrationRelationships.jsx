import React from 'react'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import { DevDocumentReferenceLink } from './DevReadingNavigation.jsx'
import { INTEGRATION_API_DOCUMENT, INTEGRATION_GUIDE_DOCUMENT } from '../config/devIntegration.mjs'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import { resolveDevDocsMarkdownHref } from '../pages/devDocsNavigation.mjs'

function boundaryReference(link) {
  const reference = resolveDevDocsMarkdownHref(link.props.href, INTEGRATION_API_DOCUMENT)
  return reference ? (
    <DevDocumentReferenceLink underline fromLabel="接入指引" {...reference}>{link.props.children}</DevDocumentReferenceLink>
  ) : link
}

export function DevIntegrationAccess({ boundary }) {
  return (
    <WorkbenchSection title="当前接入范围" className="erp-dev-integration__access">
      {boundary ? <div className="erp-dev-integration__note"><WorkbenchMarkdown source={boundary} renderLink={boundaryReference} /></div> : (
        <p role="status">接入边界说明缺失，请核对正式接口文档。</p>
      )}
      <nav className="erp-dev-integration__source" aria-label="接入依据">
        <DevDocumentReferenceLink underline fromLabel="接入指引" path={INTEGRATION_GUIDE_DOCUMENT} headingId="接入方式选择--integration-selection">接入方式与实施条件</DevDocumentReferenceLink>
        <DevDocumentReferenceLink underline fromLabel="接入指引" path={INTEGRATION_API_DOCUMENT} headingId="代表性接口合同与系统接入边界">接口与重试合同</DevDocumentReferenceLink>
        <DevDocumentReferenceLink underline fromLabel="接入指引" path={INTEGRATION_GUIDE_DOCUMENT} headingId="接入关系展示--integration-relationships">未实施的接入设计示例</DevDocumentReferenceLink>
      </nav>
    </WorkbenchSection>
  )
}

import { DevDocumentReferenceLink } from '../DevReadingNavigation.jsx'
import { businessConnectionRules } from '../../config/devBusinessConnectionRuleSource.mjs'
import { BUSINESS_CONNECTION_RULES_PATH } from '../../config/devBusinessConnectionRules.mjs'
import BusinessConnectionDiagram from './BusinessConnectionDiagram.jsx'
import './businessConnectionRules.css'

export function RuleSource({ anchor, children }) {
  return (
    <DevDocumentReferenceLink path={BUSINESS_CONNECTION_RULES_PATH} headingId={anchor}>
      {children}
    </DevDocumentReferenceLink>
  )
}

export function ProductionHandoffDiagram() {
  if (!businessConnectionRules.size) return <p role="status">包装移交图暂不可读，请核对收仓与质量放行规则。</p>
  return (
    <div className="erp-production-handoff" role="group" aria-label="质检入库与包材确认后包装">
      <div className="erp-production-handoff__route">
        <BusinessConnectionDiagram rule={businessConnectionRules.get('parallel')} />
        <svg className="erp-production-handoff__links" viewBox="0 0 28 100" aria-hidden="true">
          <path className="erp-rule-example__stem" d="M-2 24 H29 M-2 76 H29" />
          <path fill="currentColor" d="M20 20 L29 24 L20 28 Z M20 72 L29 76 L20 80 Z" />
        </svg>
        <BusinessConnectionDiagram rule={businessConnectionRules.get('join')} />
      </div>
    </div>
  )
}

import { DevDocumentReferenceLink } from '../DevReadingNavigation.jsx'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import { businessConnectionRules } from '../../config/devBusinessConnectionRuleSource.mjs'
import { BUSINESS_CONNECTION_RULES_ANCHOR, BUSINESS_CONNECTION_RULES_PATH } from '../../config/devBusinessConnectionRules.mjs'
import BusinessConnectionDiagram from './BusinessConnectionDiagram.jsx'
import './businessConnectionRules.css'

function RuleSource({ anchor, children }) {
  return (
    <DevDocumentReferenceLink path={BUSINESS_CONNECTION_RULES_PATH} headingId={anchor} target="_blank" rel="noreferrer">
      {children}
    </DevDocumentReferenceLink>
  )
}

export function BusinessConnectionRuleList({ gallery = false }) {
  return (
    <section className="erp-connection-rule-list" aria-label="连线规则" data-gallery={gallery || undefined}>
      <header>
        <strong>连线规则{businessConnectionRules.size ? ` · ${businessConnectionRules.size} 类示例` : ''}</strong>
        <RuleSource anchor={BUSINESS_CONNECTION_RULES_ANCHOR}>业务节点驱动规范</RuleSource>
      </header>
      {businessConnectionRules.size ? (
        <dl>
          {[...businessConnectionRules.values()].map((rule) => (
            <div key={rule.key}>
              <dt data-connection-rule={rule.key}><RuleSource anchor={rule.anchor}>{rule.label}</RuleSource></dt>
              <dd>
                <BusinessConnectionDiagram rule={rule} />
                {!gallery && (
                  <details>
                    <summary>核对项 · {rule.fields.map((field) => field.label).join('、')}</summary>
                    <div>{rule.description}</div>
                  </details>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : <p role="status">连线规则暂不可读，请查看规则原文。</p>}
    </section>
  )
}

export function ProductionHandoffDiagram() {
  if (!businessConnectionRules.size) return <p role="status">包装移交图暂不可读，请核对收仓与质量放行规则。</p>
  return (
    <div className="erp-production-handoff" role="group" aria-label="收仓与检验的分流和汇合">
      <div className="erp-production-handoff__route">
        <BusinessConnectionDiagram rule={businessConnectionRules.get('parallel')} />
        <svg className="erp-production-handoff__links" viewBox="0 0 28 100" aria-hidden="true">
          <path className="erp-rule-example__stem" d="M0 24 H27 M20 20 L27 24 L20 28 M0 76 H27 M20 72 L27 76 L20 80" />
        </svg>
        <BusinessConnectionDiagram rule={businessConnectionRules.get('join')} />
      </div>
    </div>
  )
}

export function BusinessConnectionRuleDetails({ check, omit = [] }) {
  if (!check) return null
  const { rule, checks, missing } = check
  const visible = checks.filter(({ key, value }) => value && !omit.includes(key))
  return (
    <section className="erp-connection-rule-details" aria-label="连线规则与依据">
      <p><strong>连线规则</strong> <RuleSource anchor={rule.anchor}>{rule.label}</RuleSource> · 示例</p>
      <BusinessConnectionDiagram rule={rule} />
      {visible.length > 0 && <WorkbenchFacts layout="rows" items={visible} />}
      {missing.length > 0 && <p role="status" className="erp-connection-rule-gap">规则缺项 · {missing.map(({ label }) => label).join('、')}</p>}
    </section>
  )
}

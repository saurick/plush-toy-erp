import React, { useLayoutEffect, useRef } from 'react'
import guideSource from '../../../../docs/engineering/跨层公共契约与生成规范.md?raw'
import { INTEGRATION_GUIDE_DOCUMENT, readIntegrationGuide } from '../config/devIntegration.mjs'
import { DevDocumentReferenceLink } from './DevReadingNavigation.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const steps = readIntegrationGuide(guideSource)

export default function DevIntegrationGuide({ stepKey }) {
  const selected = useRef(null)
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [stepKey])
  return (
    <WorkbenchSection
      className="erp-dev-integration__surface"
      title="接入核对清单"
      actions={<DevDocumentReferenceLink buttonType="default" path={INTEGRATION_GUIDE_DOCUMENT} headingId="系统接入边界--integration-boundary" fromLabel="接入指引">查看接入规范</DevDocumentReferenceLink>}
    >
      {!steps ? <p role="alert">接入核对清单缺失或不完整，请查看接入规范。</p> : (
        <ol className="erp-dev-integration__guide-steps">
          {steps.map((item) => (
            <li key={item.key} ref={item.key === stepKey ? selected : null} aria-current={item.key === stepKey ? 'step' : undefined}>
              <div>
                <strong>{item.title}</strong>
                <p>{item.scope}</p>
                <p>证明材料 · {item.materials}</p>
                <p>完成标准 · {item.done}</p>
              </div>
              <DevDocumentReferenceLink {...item.target} aria-label={`正式资料 · ${item.title}`} fromLabel="接入指引">正式资料</DevDocumentReferenceLink>
            </li>
          ))}
        </ol>
      )}
    </WorkbenchSection>
  )
}

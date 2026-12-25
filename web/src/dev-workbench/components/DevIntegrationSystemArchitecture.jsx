import React, { useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import {
  buildIntegrationSystemDiagram,
  INTEGRATION_SYSTEM_QUESTIONS,
  INTEGRATION_SYSTEM_VIEWS,
  integrationSystemHref,
  resolveIntegrationSystemView,
} from '../config/devIntegrationSystemViews.mjs'
import { DEV_INTEGRATION_ROUTE } from '../config/devRoutes.mjs'
import { PURCHASE_INTEGRATION_CHAIN } from '../config/devIntegrationChainDiagrams.mjs'
import { DEV_SYSTEM_ARCHITECTURE_SOURCES } from '../config/devSystemArchitecture.mjs'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'
import { DevDocumentReferenceLink, DevReadingLink } from './DevReadingNavigation.jsx'
import DevTaskNav from './DevTaskNav.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const modeOptions = [
  { value: 'layers', label: '按架构层级' },
  { value: 'questions', label: '按问题定位' },
]

const purchaseLinks = [
  ['entities', '采购 ERD 实体关系'],
  ['lineage', '采购数据血缘'],
  ['sequence', '采购入库请求时序'],
]

function ArchitectureReadingLink({ to, captureReading, children, ...props }) {
  return (
    <DevReadingLink
      {...props}
      to={to}
      fromLabel="系统架构"
      directoryDestination={(href) => href === to}
      captureSourceContext={captureReading}
    >
      {children}
    </DevReadingLink>
  )
}

function PurchaseChainLinks({ captureReading, context }) {
  return purchaseLinks.map(([graph, label]) => {
    const params = new URLSearchParams({ view: 'architecture', chain: PURCHASE_INTEGRATION_CHAIN, architecture: graph })
    return (
      <ArchitectureReadingLink
        key={graph}
        to={`${DEV_INTEGRATION_ROUTE}?${params}`}
        aria-label={context ? `${label} · ${context}` : undefined}
        captureReading={captureReading}
      >
        {label}
      </ArchitectureReadingLink>
    )
  })
}

function ArchitectureSources({ keys, captureReading }) {
  return keys?.map((key) => {
    const source = DEV_SYSTEM_ARCHITECTURE_SOURCES[key]
    return source.route ? (
      <ArchitectureReadingLink key={key} to={source.route} captureReading={captureReading}>{source.label}</ArchitectureReadingLink>
    ) : (
      <DevDocumentReferenceLink key={key} {...source} fromLabel="系统架构" captureSourceContext={captureReading}>{source.label}</DevDocumentReferenceLink>
    )
  })
}

export default function DevIntegrationSystemArchitecture({ params, presentations, onPatch, systemReadingReturn }) {
  const location = useLocation()
  const { view, reading, node } = resolveIntegrationSystemView(params)
  const primary = reading === 'layers'
  const diagram = useMemo(() => buildIntegrationSystemDiagram(view), [view])
  if (!presentations.has(diagram.key)) presentations.set(diagram.key, { current: null })
  const presentation = presentations.get(diagram.key)
  const frame = location.state?.flowReturnFrames?.at(-1)
  const entryIdentity = node ? `${node}/${frame?.sourceContext?.systemEntry || 'direct'}` : ''
  const capturePresentation = () => ({ integrationDiagram: presentation.current })
  const jump = (captureReading) => () => ({ ...captureReading(), systemEntry: location.key })
  const changeView = (value) => {
    if (value === view) return
    if (systemReadingReturn && value === resolveIntegrationSystemView(systemReadingReturn.params).view) {
      systemReadingReturn.restore()
      return
    }
    onPatch({ systemView: value === 'overview' ? '' : value, systemNode: '' })
  }

  const renderItemActions = (item, captureReading) => (item.drilldown || item.purchaseLinks || item.sourceKeys?.length) && (
    <>
      {item.drilldown || item.purchaseLinks ? (
        <div className="erp-integration-diagram__detail-links">
          {item.drilldown ? (
            <ArchitectureReadingLink to={integrationSystemHref(params, item.drilldown)} captureReading={jump(captureReading)}>
              {item.drilldown.label}
            </ArchitectureReadingLink>
          ) : null}
          {item.purchaseLinks ? <PurchaseChainLinks context={item.label} captureReading={captureReading} /> : null}
        </div>
      ) : null}
      {item.sourceKeys?.length ? (
        <section aria-label="节点依据">
          <h4>节点依据</h4>
          <div className="erp-integration-diagram__detail-links">
            <ArchitectureSources keys={item.sourceKeys} captureReading={captureReading} />
          </div>
        </section>
      ) : null}
    </>
  )

  return (
    <div className="erp-integration-system" data-system-view={view} data-system-reading={reading}>
      <WorkbenchSection
        className="erp-dev-integration__surface erp-integration-system__organizer"
        aria-label="架构阅读入口"
      >
        <div className="erp-integration-system__mode">
          <span>阅读方式</span>
          <SlidingSegmented
            aria-label="架构阅读方式"
            size="small"
            hierarchy="secondary"
            options={modeOptions}
            value={reading}
            onChange={(value) => onPatch({ systemReading: value === 'questions' ? value : '' }, true)}
          />
        </div>
        {reading === 'layers' ? (
          <div className="erp-integration-system__layers">
            <DevTaskNav
              ariaLabel="架构层级"
              idPrefix="dev-integration-system"
              items={INTEGRATION_SYSTEM_VIEWS}
              value={view}
              wrap
              onChange={changeView}
            />
          </div>
        ) : (
          <nav className="erp-integration-system__questions" aria-label="常见架构问题">
            {INTEGRATION_SYSTEM_QUESTIONS.map((question) => (
              <ArchitectureReadingLink
                key={question.node}
                to={integrationSystemHref(params, question)}
                buttonType="default"
                size="small"
                aria-current={view === question.view && node === question.node ? 'location' : undefined}
                captureReading={jump(capturePresentation)}
              >
                {question.label}
              </ArchitectureReadingLink>
            ))}
          </nav>
        )}
      </WorkbenchSection>
      <div
        id={primary ? `dev-integration-system-panel-${view}` : undefined}
        role={primary ? 'tabpanel' : undefined}
        aria-labelledby={primary ? `dev-integration-system-tab-${view}` : undefined}
      >
        <DiagramViewer
          renderer={DevIntegrationDiagram}
          key={`${diagram.key}/${entryIdentity}`}
          diagram={diagram}
          presentation={presentation}
          entryItem={node}
          entryIdentity={entryIdentity}
          renderItemActions={renderItemActions}
          renderSourceActions={(info, captureReading) => (
            <div className="erp-integration-diagram__detail-links">
              <ArchitectureSources keys={info.sourceKeys} captureReading={captureReading} />
            </div>
          )}
          renderFooterActions={diagram.purchaseLinks || diagram.evidence ? (captureReading) => (
            <nav className="erp-integration-system__related" aria-label={diagram.purchaseLinks ? '采购链路图形' : '版本与恢复证据'}>
              {diagram.purchaseLinks ? <PurchaseChainLinks captureReading={captureReading} /> : null}
              <ArchitectureSources keys={diagram.evidence} captureReading={captureReading} />
            </nav>
          ) : undefined}
        />
      </div>
    </div>
  )
}

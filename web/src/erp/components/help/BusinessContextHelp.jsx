import React, { useRef, useState } from 'react'
import { InfoCircleOutlined } from '@ant-design/icons'
import { Button, Tag, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import BusinessLink from '../business-list/BusinessLink.jsx'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import { BusinessLineageFlow } from './BusinessLineage.jsx'
import PurchaseReceiptPageGuide from './PurchaseReceiptPageGuide.jsx'
import {
  BUSINESS_HELP_TYPE_PRESENTATION,
  BUSINESS_HELP_TYPES,
  getBusinessHelpItem,
  getBusinessUsabilityEntry,
} from '../../config/businessUsabilityCatalog.mjs'

const { Text, Title } = Typography

export { BusinessLineageBar, BusinessLineageFlow, BusinessLineageEmptyState } from './BusinessLineage.jsx'

// 只展示调用方已核准的去向。未提供去向时，单号保留为可读文本。
export function BusinessSourceDocument({ label, number, to, onClick }) {
  return (
    <>
      {label && <Tag>{label}</Tag>}
      {to ? (
        <BusinessLink
          className="erp-source-document-link"
          to={to}
          onClick={(event) => {
          event.stopPropagation()
          onClick?.(event)
        }}
        >{number}
        </BusinessLink>
      ) : number}
    </>
  )
}

function ExplanationDetails({ item, showHeading = true }) {
  if (!item) return null

  const isFormula = item.type === BUSINESS_HELP_TYPES.FORMULA
  const details = [
    item.source ? { label: '数据来源', value: item.source } : null,
    item.updateRule ? { label: '变化时注意', value: item.updateRule } : null,
    item.example ? { label: '举个例子', value: item.example } : null,
    item.effect ? { label: '会影响什么', value: item.effect } : null,
  ].filter(Boolean)

  return (
    <div className={isFormula ? 'erp-business-help-explanation erp-business-help-explanation--formula' : 'erp-business-help-explanation'}>
      {showHeading ? (
        <div className="erp-business-help-explanation__heading">
          {isFormula ? null : (
            <Tag>{BUSINESS_HELP_TYPE_PRESENTATION[item.type]?.label || '说明'}</Tag>
          )}
          <strong>{item.title}</strong>
        </div>
      ) : null}
      {isFormula ? (
        <div className="erp-business-help-formula" role="group" aria-label="计算口径">
          <p>{item.explanation}</p>
        </div>
      ) : <p>{item.explanation}</p>}
      {details.length > 0 ? (
        <dl>
          {details.map((detail) => (
            <React.Fragment key={detail.label}>
              <dt>{detail.label}</dt>
              <dd>{detail.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

function GuideTable({ title, columns, rows }) {
  return (
    <section className="erp-business-page-help__table">
      <Title level={5}>{title}</Title>
      <TableScrollRegion>
        <AppReadTable aria-label={title}>
          <thead>
            <tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(([label, ...values]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {values.map((value, index) => <td key={columns[index + 1]}>{value}</td>)}
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      </TableScrollRegion>
    </section>
  )
}

function PageGuideContent({ entry }) {
  return (
    <div className="erp-business-page-help">
      <p>{entry.task}</p>

      {entry.lookup && (
        <GuideTable title="这里可以查什么？" columns={['操作来源', '常见问题']} rows={entry.lookup.sources} />
      )}

      <section
        className="erp-business-page-help__flow"
        aria-labelledby={`${entry.key}-page-flow`}
      >
        <Title level={5} id={`${entry.key}-page-flow`}>
          {entry.flowTitle || '办理顺序'}
        </Title>
        <ol>
          {entry.flowSteps.map((step, index) => (
            <li key={step}>
              <span aria-hidden="true">{index + 1}</span>
              <p>{step}</p>
            </li>
          ))}
        </ol>
      </section>

      {entry.lookup ? (
        <GuideTable title="变更前后对照示例" columns={['操作', '变更前', '变更后']} rows={entry.lookup.changes} />
      ) : (
        <div className="erp-business-page-help__outcomes">
          <section>
            <Text type="secondary">做到什么算完成</Text>
            <p>{entry.completion}</p>
          </section>
          <section>
            <Text type="secondary">完成后交给谁</Text>
            <p>{entry.handoff}</p>
          </section>
        </div>
      )}

      {entry.items.length > 0 ? (
        <section
          className="erp-business-page-help__explanations"
          aria-labelledby={`${entry.key}-page-explanations`}
        >
          <Title level={5} id={`${entry.key}-page-explanations`}>
            容易弄错的地方
          </Title>
          <div>
            {entry.items.map((item) => (
              <section className="erp-business-page-help__item" key={item.key}>
                <h3>{item.title}</h3>
                <ExplanationDetails
                  item={item}
                  showHeading={false}
                />
              </section>
            ))}
          </div>
        </section>
      ) : null}

      <section className="erp-business-page-help__boundary">
        <h3>使用限制</h3>
        <p>{entry.boundary}</p>
      </section>
    </div>
  )
}

export function BusinessPageHelpTrigger({ pageKey = '', viewKey = '', onParent }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef(null)
  const leaving = useRef(false)
  const entry = getBusinessUsabilityEntry(pageKey, viewKey)
  if (!entry?.hasPageHelp) return null

  return (
    <>
      <Button
        ref={trigger}
        type="text"
        size="small"
        className="erp-supplemental-help-trigger"
        icon={<InfoCircleOutlined aria-hidden="true" />}
        title={`查看${entry.viewTitle || entry.title}使用说明与数据来源`}
        aria-label={`查看${entry.title}页面说明`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          leaving.current = false
          setOpen(true)
        }}
      />
      <BusinessModal
        centered
        destroyOnHidden
        focusTriggerAfterClose={false}
        keyboard
        maskClosable
        className="erp-business-page-help-modal"
        size="localAction"
        open={open}
        title={`${entry.title}怎么用`}
        onCancel={() => setOpen(false)}
        afterClose={() => { if (!leaving.current) trigger.current?.focus({ preventScroll: true }) }}
        footer={[
          <Button key="done" type="primary" onClick={() => setOpen(false)}>
            我知道了
          </Button>,
        ]}
      >
        <BusinessLineageFlow
          entry={entry}
          onParent={onParent}
          onNavigate={() => {
            leaving.current = true
            setOpen(false)
          }}
        />
        {entry.sourceHint && <p>数据来源：{entry.sourceHint}</p>}
        {entry.key === 'inbound' && viewKey === 'purchase'
          ? <><p>{entry.task}</p><PurchaseReceiptPageGuide /><p>{entry.boundary}</p></>
          : <PageGuideContent entry={entry} />}
      </BusinessModal>
    </>
  )
}

export function BusinessHelpLabel({ label, pageKey = '', itemKey = '', description = '', iconOnly = false, renderContent, width = 420 }) {
  const item = getBusinessHelpItem(pageKey, itemKey)
  if (!item && !description && !renderContent) return iconOnly ? null : label
  return (
    <span className="erp-business-help-label">
      {iconOnly ? null : <span>{label}</span>}
      <SupplementalHelp
        label={label}
        aria-label={`查看${label}说明`}
        width={width}
        className="erp-business-inline-help-trigger"
        popoverClassName="erp-business-inline-help-popover"
        renderContent={(closeHelp) => renderContent ? renderContent(closeHelp) : description ? <p>{description}</p> : <ExplanationDetails item={item} />}
      />
    </span>
  )
}

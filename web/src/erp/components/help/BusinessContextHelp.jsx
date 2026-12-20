import React, { useRef, useState } from 'react'
import { ArrowRightOutlined } from '@ant-design/icons'
import { Button, Tag, Typography } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import BusinessModal from '@/erp/components/business-list/BusinessModal.jsx'
import PurchaseReceiptPageGuide from './PurchaseReceiptPageGuide.jsx'
import {
  BUSINESS_HELP_TYPE_PRESENTATION,
  BUSINESS_HELP_TYPES,
  getBusinessHelpItem,
  getBusinessUsabilityEntry,
} from '../../config/businessUsabilityCatalog.mjs'

const { Text, Title } = Typography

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
        <table data-table-lines="appearance" aria-label={title}>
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
        </table>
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

export function BusinessPageHelpTrigger({ pageKey = '', viewKey = '' }) {
  const [open, setOpen] = useState(false)
  const returnToHint = useRef(null)
  const entry = getBusinessUsabilityEntry(pageKey)

  if (!entry?.hasPageHelp) return null

  const restoreTrigger = () => {
    // 由气泡恢复焦点，避免键盘返回图标时再次展开说明。
    returnToHint.current?.()
    returnToHint.current = null
  }

  return (
    <>
      <BusinessHelpLabel
        key={entry.key}
        label={`${entry.title}页面`}
        iconOnly
        width={360}
        renderContent={(closeHint) => (
          <div className="erp-business-page-help-preview">
            <p>{entry.task}</p>
            <Button
              type="link"
              size="small"
              aria-haspopup="dialog"
              onClick={() => {
                closeHint({ restoreFocus: false })
                returnToHint.current = closeHint
                setOpen(true)
              }}
            >
              这页怎么用 <ArrowRightOutlined aria-hidden="true" />
            </Button>
          </div>
        )}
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
        afterClose={restoreTrigger}
        footer={[
          <Button key="done" type="primary" onClick={() => setOpen(false)}>
            我知道了
          </Button>,
        ]}
      >
        {entry.key === 'inbound' && viewKey === 'purchase'
          ? <PurchaseReceiptPageGuide />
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

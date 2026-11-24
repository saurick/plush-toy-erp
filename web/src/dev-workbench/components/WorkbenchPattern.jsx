import React, { useId } from 'react'
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  LoadingOutlined,
} from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import '../styles/dev-workbench-pattern.css'

// The catalogue stays mounted while its reader changes, so peers remain directly reachable.
export function WorkbenchReading({ items = [], catalog, value, onChange, label = '目录', detailLabel, detailVisible = true, children, className = '' }) {
  const title = label.endsWith('目录') ? label : `${label}目录`
  return (
    <div className={`erp-workbench-reading${catalog ? ' erp-workbench-reading--custom-catalog' : ''}${detailVisible ? '' : ' erp-workbench-reading--catalog-only'} ${className}`}>
      <Directory className="erp-workbench-reading__catalog" aria-label={label} title={catalog ? null : <strong>{title}</strong>}>
        {catalog || (
          <div className="erp-directory-list">
            {items.map((item) => (
              <DirectoryItem key={item.value} aria-pressed={value === item.value} onClick={() => onChange(item.value)}>
                {item.label}
              </DirectoryItem>
            ))}
          </div>
        )}
      </Directory>
      {detailVisible ? <section className="erp-workbench-reading__body" aria-label={detailLabel}>{children}</section> : null}
    </div>
  )
}

// Page families compose these parts; data identity, permissions and operations stay with the caller.
export function WorkbenchSection({
  title,
  titleId,
  headingLevel = 2,
  description,
  actions,
  tools,
  footer,
  flat = false,
  className = '',
  children,
  ...props
}) {
  const generatedId = useId()
  const id = titleId || generatedId
  const Heading = `h${headingLevel}`
  return (
    <section
      aria-labelledby={title && !props['aria-label'] ? id : undefined}
      {...props}
      className={`erp-workbench-section${flat ? ' erp-workbench-section--flat' : ''} ${className}`}
    >
      {title || actions || tools ? (
        <header className="erp-workbench-section__heading">
          <div className="erp-workbench-section__title">
            {title ? <Heading id={id}>{title}</Heading> : null}
            {description ? (
              <div className="erp-workbench-section__description">
                {description}
              </div>
            ) : null}
          </div>
          {actions ? (
            <div className="erp-workbench-section__actions">{actions}</div>
          ) : null}
          {tools ? (
            <div className="erp-workbench-section__tools">{tools}</div>
          ) : null}
        </header>
      ) : description ? (
        <div className="erp-workbench-section__description">{description}</div>
      ) : null}
      {children}
      {footer ? (
        <footer className="erp-workbench-section__footer">{footer}</footer>
      ) : null}
    </section>
  )
}

export function WorkbenchToolbar({
  children,
  actions,
  tools,
  className = '',
  ...props
}) {
  return (
    <div {...props} className={`erp-workbench-toolbar ${className}`}>
      <div className="erp-workbench-toolbar__controls">
        {children}
        {actions ? (
          <div className="erp-workbench-toolbar__actions">{actions}</div>
        ) : null}
      </div>
      {tools ? (
        <div className="erp-workbench-toolbar__tools">{tools}</div>
      ) : null}
    </div>
  )
}

export function WorkbenchFacts({ items, className = '', ...props }) {
  return (
    <dl {...props} className={`erp-workbench-facts ${className}`}>
      {items.map(({ key, label, value }) => (
        <div key={key || label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const NOTICE_ICONS = {
  success: CheckCircleOutlined,
  warning: ExclamationCircleOutlined,
  error: CloseCircleOutlined,
  info: InfoCircleOutlined,
  loading: LoadingOutlined,
}

export function WorkbenchNotice({
  title,
  description,
  tone = 'info',
  action,
  details,
  detailsLabel = '判断依据与边界',
  className = '',
  ...props
}) {
  const Icon = NOTICE_ICONS[tone] || InfoCircleOutlined
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      {...props}
      className={`erp-workbench-notice ${className}`}
      data-tone={tone}
    >
      <div className="erp-workbench-notice__summary">
        <Icon aria-hidden="true" />
        <div className="erp-workbench-notice__copy">
          <strong>{title}</strong>
          {description ? <div>{description}</div> : null}
        </div>
        {action ? (
          <div className="erp-workbench-notice__action">{action}</div>
        ) : null}
      </div>
      {details ? (
        <details className="erp-workbench-notice__details">
          <summary>{detailsLabel}</summary>
          <div>{details}</div>
        </details>
      ) : null}
    </div>
  )
}

export function WorkbenchEmpty({ title, description, action, className = '' }) {
  return (
    <Empty className={`erp-workbench-empty ${className}`.trim()} description={title} detail={description}>
      {action || null}
    </Empty>
  )
}

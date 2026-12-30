import React, { useCallback, useId, useLayoutEffect, useRef } from 'react'
import { Progress, Tooltip } from 'antd'
import { Link } from 'react-router-dom'
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  LoadingOutlined,
} from '@ant-design/icons'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import '../styles/dev-workbench-pattern.css'

// 页头由 DevPageHeader 提供。只给独立的操作、内容分区绘制表面，内部控件保留自身布局。
function Surface({
  as: Element = 'div', kind = 'content', flush = false, className = '', children, ...props
}, ref) {
  return (
    <Element
      {...props}
      ref={ref}
      data-workbench-area={kind}
      data-workbench-flush={flush || undefined}
      className={`erp-workbench-surface${flush ? ' erp-workbench-surface--flush' : ''} ${className}`.trim()}
    >
      {children}
    </Element>
  )
}

export const WorkbenchSurface = React.forwardRef(Surface)

// The catalogue stays mounted while its reader changes, so peers remain directly reachable.
export function WorkbenchReading({ items = [], catalog, value, onChange, label = '目录', detailLabel, detailVisible = true, children, className = '' }) {
  const catalogId = useId()
  const title = label.endsWith('目录') ? label : `${label}目录`
  return (
    <SplitLayout
      className={`erp-workbench-reading ${className}`}
      resizable
      label={`调整${title}宽度`}
      controls={catalogId}
      storageKey={`plush_dev_reading_width_${label}`}
      min={catalog ? 216 : 150}
      minOther={480}
      stackAt={688}
    >
      <Directory id={catalogId} className="erp-workbench-reading__catalog" aria-label={label} title={catalog ? null : <strong>{title}</strong>}>
        {catalog || (
          <div className="erp-directory-list">
            {items.map((item) => item.to ? (
              <Link key={item.value} to={item.to} className="erp-directory-item">{item.label}</Link>
            ) : (
              <DirectoryItem key={item.value} aria-pressed={value === item.value} onClick={() => onChange(item.value)}>
                {item.label}
              </DirectoryItem>
            ))}
          </div>
        )}
      </Directory>
      {detailVisible ? <section className="erp-workbench-reading__body" aria-label={detailLabel}>{children}</section> : null}
    </SplitLayout>
  )
}

// 分隔线不参与排版。按实际同排关系判断，兼顾自动外边距、隐藏组和分栏缩放。
function observeGroupRow(row, boundary = '*') {
  const groups = [...row.children]
  const measure = () => {
    const boxes = groups.map((item) => item.getBoundingClientRect())
    const divided = boxes.map((box, i) => groups[i].matches(boundary) && box.width > 0 && boxes.some((other) =>
      other.width > 0 && other.right < box.left && other.top < box.bottom && box.top < other.bottom
    ))
    groups.forEach((group, index) => group.toggleAttribute('data-workbench-divider', divided[index]))
  }
  if (groups.length < 2) {
    groups[0]?.removeAttribute('data-workbench-divider')
    return
  }
  const resize = new ResizeObserver(measure)
  resize.observe(row)
  groups.forEach((item) => resize.observe(item))
  measure()
  return () => resize.disconnect()
}

export function WorkbenchGroups({ as: Element = 'div', children, ...props }) {
  const row = useRef(null)
  useLayoutEffect(() => {
    if (!row.current.closest('[data-workbench-area="operations"], [data-demo-workbench-area="operations"]')) return
    return observeGroupRow(row.current)
  }, [children])
  return <Element {...props} ref={row} data-workbench-groups="">{children}</Element>
}

// 列表沿用 ERP 查询和工具插槽，仅在控制台接入分组。
export function useWorkbenchListGroups(scope) {
  useLayoutEffect(() => {
    const row = scope.current?.querySelector('.erp-business-operation-panel__command')
    if (!row) return
    row.setAttribute('data-workbench-list', '')
    return observeGroupRow(row, '.erp-business-operation-panel__toolbar, .erp-business-operation-panel__search, .erp-dev-integration__filters')
  })
}

// Page families compose these parts; data identity, permissions and operations stay with the caller.
export function WorkbenchSectionHeading({ title, titleId, headingLevel = 2, description, actions, tools }) {
  const Heading = `h${headingLevel}`
  return title || actions || tools ? (
    <WorkbenchGroups as="header" data-workbench-heading="" className="erp-workbench-section__heading">
      <div className="erp-workbench-section__title">
        {title ? <Heading id={titleId}>{title}</Heading> : null}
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
    </WorkbenchGroups>
  ) : description ? (
    <div className="erp-workbench-section__description">{description}</div>
  ) : null
}

export function WorkbenchSection({
  title,
  titleId,
  headingLevel = 2,
  description,
  actions,
  tools,
  footer,
  separate = false,
  controls,
  flat = false,
  className = '',
  children,
  ...props
}) {
  const generatedId = useId()
  const id = titleId || generatedId
  const split = separate || Boolean(controls)
  const heading = <WorkbenchSectionHeading title={title} titleId={id} headingLevel={headingLevel} description={description} actions={actions} tools={tools} />
  const body = (
    <>
      {children}
      {footer ? <footer className="erp-workbench-section__footer">{footer}</footer> : null}
    </>
  )
  // 已有独立表格或图形容器时使用 flat，避免外层白底覆盖分区间距。
  return (
    <section
      data-workbench-area={flat || split ? undefined : 'content'}
      aria-labelledby={title && !props['aria-label'] ? id : undefined}
      {...props}
      className={`erp-workbench-section${flat || split ? ' erp-workbench-section--flat' : ''} ${className}`}
    >
      {split ? (
        <WorkbenchSurface kind="operations">
          {heading}
          {controls}
        </WorkbenchSurface>
      ) : heading}
      {split && !flat ? <WorkbenchSurface className="erp-workbench-stack">{body}</WorkbenchSurface> : body}
    </section>
  )
}

export function WorkbenchToolbar({
  children,
  surface = false,
  view,
  actions,
  tools,
  className = '',
  ...props
}) {
  const Bar = surface ? WorkbenchSurface : 'div'
  return (
    <WorkbenchGroups as={Bar} {...props} {...(surface ? { kind: 'operations' } : {})} data-workbench-toolbar="" className={`erp-workbench-toolbar ${className}`}>
      {view && <div className="erp-workbench-toolbar__view">{view}</div>}
      <div className="erp-workbench-toolbar__controls">{children}</div>
      {actions && <div className="erp-workbench-toolbar__actions">{actions}</div>}
      {tools ? (
        <div className="erp-workbench-toolbar__tools">{tools}</div>
      ) : null}
    </WorkbenchGroups>
  )
}

export function WorkbenchFacts({ items, className = '', layout, ...props }) {
  return (
    <dl {...props} data-layout={layout} className={`erp-workbench-facts ${className}`}>
      {items.map(({ key, label, value, inSource }) => (
        <div key={key || label} className={inSource ? 'erp-workbench-record-context' : undefined}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const stepMarks = { passed: '✓', failed: '×', running: '▶', pending: '…', blocked: '!', drift: '△', not_proven: '?' }

// 编号取自各自的批次或阶段，筛选后仍可对照原始记录。
export function WorkbenchStepStrip({ label, items, value, onChange, opensDialog = false }) {
  return (
    <div className="erp-workbench-step-strip" role="group" aria-label={label}>
      {items.map(({ key, status, title, number }) => (
        <Tooltip title={title} key={key} trigger={['hover', 'focus']}>
          <button
            type="button"
            data-status={status}
            aria-label={title}
            aria-haspopup={opensDialog ? 'dialog' : undefined}
            aria-pressed={opensDialog ? undefined : key === value}
            onClick={() => onChange(key)}
          >
            <span aria-hidden="true">{stepMarks[status] || '–'}</span>
            {number}
          </button>
        </Tooltip>
      ))}
    </div>
  )
}

export function WorkbenchExecutionTrack({ items, value, onChange, label }) {
  const track = useRef(null)
  const selected = useRef(null)
  useLayoutEffect(() => {
    if (!selected.current || !track.current) return
    const viewport = track.current.getBoundingClientRect()
    const item = selected.current.getBoundingClientRect()
    if (item.left < viewport.left) track.current.scrollLeft += item.left - viewport.left
    else if (item.right > viewport.right) track.current.scrollLeft += item.right - viewport.right
  }, [value])

  return (
    <ol ref={track} className="erp-workbench-execution-track" aria-label={label}>
      {items.map(({ key, label: stepLabel, evidence, disconnected }) => (
        <li key={key} ref={value === key ? selected : undefined} data-disconnected={disconnected || undefined}>
          <DirectoryItem aria-pressed={value === key} onClick={() => onChange(key)}>
            <strong>{stepLabel}</strong>
            <span>{evidence}</span>
          </DirectoryItem>
        </li>
      ))}
    </ol>
  )
}

export function WorkbenchEvidenceMeter({ percent, children }) {
  return (
    <div className="erp-workbench-evidence-meter">
      {Number.isFinite(percent) ? (
        <span aria-hidden="true"><Progress percent={percent} size="small" status="normal" showInfo={false} /></span>
      ) : null}
      <span>{children}</span>
    </div>
  )
}

export function useWorkbenchPanelFocus() {
  const selection = useRef(null)
  const remember = useCallback((trigger) => { selection.current = { trigger, entered: false, closing: false } }, [])
  useLayoutEffect(() => () => { selection.current = null }, [])
  const restore = (entry) => window.requestAnimationFrame(() => {
    if (selection.current !== entry) return
    selection.current = null
    // ERP 固定表头会重建表格行，按原按钮的唯一标识找回同一条记录。
    const target = entry.trigger.isConnected ? entry.trigger : entry.trigger.id && document.getElementById(entry.trigger.id)
    if (target) target.focus({ preventScroll: true })
  })
  return {
    remember,
    close: () => {
      const entry = selection.current
      if (!entry) return
      entry.closing = true
      // 首次挂载前关闭时，直接恢复入口焦点。
      if (!entry.entered) restore(entry)
    },
    afterOpenChange: (open) => {
      const entry = selection.current
      if (!entry) return
      if (open) entry.entered = true
      else if (entry.closing) restore(entry)
    },
  }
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
        <section className="erp-workbench-notice__details">
          <h3>{detailsLabel}</h3>
          <div>{details}</div>
        </section>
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

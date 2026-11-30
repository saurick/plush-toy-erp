import React, { forwardRef, useId } from 'react'
import './directory.css'

const defaultTitle = <strong>目录</strong>

export function DirectoryHeader({ children = defaultTitle, actions, className = '' }) {
  return (
    <div className={`erp-directory-header ${className}`.trim()}>
      {children}
      {actions ? <div className="erp-directory-header__actions">{actions}</div> : null}
    </div>
  )
}

const Directory = forwardRef(({
  as: Root = 'nav', title = defaultTitle, actions, headerClassName, className = '', children, ...props
}, ref) => (
  <Root {...props} ref={ref} className={`erp-directory ${className}`.trim()}>
    {title || actions ? (
      <DirectoryHeader className={headerClassName} actions={actions}>{title}</DirectoryHeader>
    ) : null}
    {children}
  </Root>
))
Directory.displayName = 'Directory'

export default Directory

export function DirectoryItem({ className = '', href, expanded, children, ...props }) {
  const Element = href ? 'a' : 'button'

  return (
    <Element
      {...props}
      type={href ? undefined : 'button'}
      href={href}
      className={`erp-directory-item ${className}`.trim()}
      aria-expanded={expanded ?? props['aria-expanded']}
    >
      {expanded !== undefined ? <span className="erp-directory-disclosure" aria-hidden="true" /> : null}
      {children}
    </Element>
  )
}

export function DirectoryGroup({
  as: Group = 'div', branchAs: Branch = 'div', className = '', label, itemProps,
  expanded = true, onToggle, children, ...props
}) {
  const branchId = useId()
  const { className: labelClass = '', ...labelProps } = itemProps ?? {}
  const collapsed = Boolean(onToggle && !expanded)

  return (
    <Group {...props} className={`erp-directory-group ${className}`.trim()}>
      {onToggle ? (
        <DirectoryItem
          {...labelProps}
          className={`erp-directory-group__toggle ${labelClass}`.trim()}
          expanded={expanded}
          aria-controls={branchId}
          onClick={onToggle}
        >
          {label}
        </DirectoryItem>
      ) : (
        <div {...labelProps} className={`erp-directory-group__label ${labelClass}`.trim()}>{label}</div>
      )}
      <Branch className="erp-directory-branch" id={onToggle ? branchId : undefined} hidden={collapsed}>
        {collapsed ? null : children}
      </Branch>
    </Group>
  )
}

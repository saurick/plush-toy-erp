import React from 'react'
import './businessCard.css'

// 整卡入口与正文、独立操作互为兄弟，图片和关联清单可以保留自己的按钮与焦点。
export default function BusinessCard({
  as: Component = 'div',
  children,
  className = '',
  contentClassName = '',
  compact = false,
  selected = false,
  label,
  onOpen,
  openButtonProps = {},
  actions,
  ...props
}) {
  return (
    <Component
      {...props}
      className={`erp-business-card${compact ? ' erp-business-card--compact' : ''} ${className}`}
      data-selected={selected || undefined}
    >
      {onOpen && (
        <button
          {...openButtonProps}
          type="button"
          className={`erp-business-card__open ${openButtonProps.className || ''}`}
          aria-label={label}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            onOpen()
          }}
        />
      )}
      <div className={`erp-business-card__content ${contentClassName}`}>{children}</div>
      {actions && <div className="erp-business-card__actions">{actions}</div>}
    </Component>
  )
}

// 分区可单独组合在已有的图文摘要中，避免为表格和卡片维护两套关联信息。
BusinessCard.Heading = function Heading({ as: Element = 'div', className = '', ...props }) {
  return <Element {...props} className={`erp-business-card__heading ${className}`} />
}

BusinessCard.Body = function Body({ as: Element = 'div', className = '', ...props }) {
  return <Element {...props} className={`erp-business-card__body ${className}`} />
}

BusinessCard.Footer = function Footer({ className = '', ...props }) {
  return <div {...props} className={`erp-business-card__footer ${className}`} />
}

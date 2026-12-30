import React from 'react'
import { theme } from 'antd'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'

export default function DevTaskNav({
  ariaLabel,
  items,
  value,
  onChange,
  onReselect,
  disabled = false,
  compact = false,
  boxed = false,
  horizontalScroll = false,
  wrap = false,
  level = 'secondary',
  className = '',
  idPrefix = '',
}) {
  const { token } = theme.useToken()

  if (boxed) {
    return (
      <SlidingTabList
        boxed={boxed}
        horizontalScroll={horizontalScroll}
        className={className}
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        disabled={disabled}
        value={value}
        onChange={onChange}
        onReselect={onReselect}
        options={items.map((item) => ({
          value: item.value,
          label: <span title={item.description}>{item.label}</span>,
          tabId: idPrefix ? `${idPrefix}-tab-${item.value}` : undefined,
          panelId: idPrefix ? `${idPrefix}-panel-${item.value}` : undefined,
        }))}
      />
    )
  }

  return (
    <SlidingTabList
      className={[
        'erp-dev-task-nav',
        level === 'primary' ? 'erp-dev-task-nav--primary' : '',
        compact ? 'erp-navigation-tabs erp-dev-task-nav--compact' : '',
        wrap ? 'erp-dev-task-nav--wrap' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-orientation="horizontal"
      aria-label={ariaLabel}
      style={{
        '--dev-task-border': token.colorBorder,
        '--dev-task-bg': token.colorBgContainer,
        '--dev-task-active-border': token.colorPrimary,
        '--dev-task-active-bg': token.colorPrimaryBg,
        '--dev-task-secondary': token.colorTextSecondary,
      }}
    >
      {items.map((item) => {
        const isActive = item.value === value
        return (
          <button
            type="button"
            role="tab"
            key={item.value}
            className={
              isActive
                ? 'erp-dev-task-nav__item erp-dev-task-nav__item--active'
                : 'erp-dev-task-nav__item'
            }
            aria-selected={isActive}
            id={idPrefix ? `${idPrefix}-tab-${item.value}` : undefined}
            aria-controls={
              idPrefix ? `${idPrefix}-panel-${item.value}` : undefined
            }
            title={
              compact && typeof item.description === 'string'
                ? item.description
                : undefined
            }
            disabled={disabled}
            onClick={() => onChange(item.value)}
          >
            {item.englishLabel ? (
              <span className="erp-dev-task-nav__label-with-anchor">
                <span>{item.label}</span>
                <small className="erp-dev-task-nav__english-label" lang="en">
                  {item.englishLabel}
                </small>
              </span>
            ) : (
              <span>{item.label}</span>
            )}
            {item.description && !compact ? (
              <small>{item.description}</small>
            ) : null}
          </button>
        )
      })}
    </SlidingTabList>
  )
}

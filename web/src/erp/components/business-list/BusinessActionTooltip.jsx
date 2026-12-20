import { Tooltip } from 'antd'

export default function BusinessActionTooltip({
  children,
  disabled = false,
  disabledReason = '',
}) {
  return (
    <Tooltip
      title={disabled && disabledReason ? disabledReason : null}
      trigger={['hover', 'focus', 'click']}
    >
      {/* Disabled Ant buttons cannot receive focus; this stable wrapper exposes the reason to keyboard users. */}
      {/* eslint-disable jsx-a11y/no-noninteractive-tabindex */}
      <span
        className="erp-business-action-tooltip-anchor"
        tabIndex={disabled && disabledReason ? 0 : undefined}
        aria-disabled={disabled && disabledReason ? true : undefined}
        aria-label={disabled && disabledReason ? disabledReason : undefined}
      >
        {children}
      </span>
      {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
    </Tooltip>
  )
}

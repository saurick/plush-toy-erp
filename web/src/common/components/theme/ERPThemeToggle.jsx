import React, { useEffect, useId, useRef, useState } from 'react'
import { CheckCircleFilled, CheckOutlined, DesktopOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons'
import { Alert, Button } from 'antd'
import Modal from '@/common/components/modal/AppModal'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { ERP_THEME_MODE_LABELS } from '@/common/theme/erpThemeMode.mjs'
import { ERP_THEME_MODE, useERPTheme } from '@/common/theme/erpTheme'
import { ERP_ACCENTS, ERP_FORM_DISPLAY_OPTIONS, ERP_LIST_OPERATION_LAYOUT_OPTIONS } from '@/common/theme/erpAppearance.mjs'
import ERPAppearanceHelp from './ERPAppearanceHelp'

const themeOptions = [
  {
    label: (
      <span className="erp-theme-toggle__option">
        <DesktopOutlined aria-hidden="true" />
        <span>{ERP_THEME_MODE_LABELS[ERP_THEME_MODE.SYSTEM]}</span>
      </span>
    ),
    value: ERP_THEME_MODE.SYSTEM,
  },
  {
    label: (
      <span className="erp-theme-toggle__option">
        <SunOutlined aria-hidden="true" />
        <span>{ERP_THEME_MODE_LABELS[ERP_THEME_MODE.LIGHT]}</span>
      </span>
    ),
    value: ERP_THEME_MODE.LIGHT,
  },
  {
    label: (
      <span className="erp-theme-toggle__option">
        <MoonOutlined aria-hidden="true" />
        <span>{ERP_THEME_MODE_LABELS[ERP_THEME_MODE.DARK]}</span>
      </span>
    ),
    value: ERP_THEME_MODE.DARK,
  },
]

// 明暗切换只改变颜色，弹窗各区域保持相同间距。
const appearanceModalStyles = {
  content: { padding: 'var(--erp-appearance-dialog-padding, 20px 24px)', border: 0 },
  header: { padding: 0, margin: '0 0 8px', borderBottom: 0 },
  body: { padding: 0 },
  footer: { padding: 0, margin: '12px 0 0', borderTop: 0 },
}

export function ERPAppearanceIcon({ className }) {
  return (
    <svg
      className={className}
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3a9 9 0 1 0 9 9c0-1.1-.9-2-2-2h-2.2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2H12Z" />
      <circle cx="7.5" cy="10" r=".7" />
      <circle cx="9.5" cy="6.5" r=".7" />
      <circle cx="7.5" cy="14" r=".7" />
    </svg>
  )
}

export default function ERPThemeToggle({
  className = '',
  size = 'middle',
  variant = 'button',
  showLabel = false,
  showDensity = true,
  showFormDisplay = true,
  showListOperationLayout = false,
  open: controlledOpen,
  onOpenChange,
  afterClose,
}) {
  const {
    themeMode,
    setThemeMode,
    appearance,
    setAppearance,
    appearanceSaving,
    appearanceSaveError,
    retryAppearanceSave,
  } = useERPTheme()
  const groupName = useId()
  const [internalOpen, setInternalOpen] = useState(false)
  const [activeHelp, setActiveHelp] = useState(null)
  const appearanceOpen = controlledOpen ?? internalOpen
  const setAppearanceOpen = onOpenChange ?? setInternalOpen
  const appearanceTitle = showDensity ? '外观与密度' : '外观设置'
  const fullAppearanceDialog = variant === 'dialog' && showDensity
  const helpGroupRef = useRef(null)
  useEffect(() => {
    if (!appearanceOpen) setActiveHelp(null)
  }, [appearanceOpen])
  const help = (kind) => (
    <ERPAppearanceHelp
      kind={kind}
      open={appearanceOpen && activeHelp === kind}
      onOpenChange={(nextOpen) => setActiveHelp((current) => nextOpen ? kind : current === kind ? null : current)}
      triggerGroupRef={fullAppearanceDialog ? helpGroupRef : undefined}
    />
  )
  const closeAppearance = () => {
    setActiveHelp(null)
    setAppearanceOpen(false)
  }
  const saveStatus = (
    <span
      className="erp-appearance-save-status"
      role="status"
      aria-hidden={!appearanceSaving}
    >
      {appearanceSaving ? '正在保存外观设置…' : null}
    </span>
  )
  const modeControl = (
    <fieldset className="erp-appearance-settings__full-row">
      <legend>明暗模式</legend>
      {variant === 'settings' ? (
        <div className="mobile-appearance-modes" role="radiogroup" aria-label="主题模式">
          {themeOptions.map(({ label, value }) => (
            <label key={value}>
              <input
                type="radio"
                name={groupName}
                className="erp-sr-only"
                checked={value === themeMode}
                onChange={() => setThemeMode(value)}
              />
              {label}
              {value === themeMode && <CheckCircleFilled aria-hidden="true" />}
            </label>
          ))}
        </div>
      ) : (
        <Segmented
          block
          className="erp-theme-toggle"
          aria-label="主题模式"
          value={themeMode}
          options={themeOptions}
          onChange={setThemeMode}
        />
      )}
    </fieldset>
  )
  const settings = (
    <div
      ref={fullAppearanceDialog ? helpGroupRef : undefined}
      className={`erp-appearance-settings${variant === 'settings' ? ' erp-appearance-settings--mobile' : showDensity ? ' erp-appearance-settings--with-help' : ''}`}
    >
      {variant === 'settings' ? modeControl : null}
      <fieldset className="erp-appearance-settings__full-row">
        <legend>主题色</legend>
        <div className="erp-appearance-swatches">
          {Object.entries(ERP_ACCENTS).map(([key, item]) => (
            <button
              key={key}
              type="button"
              aria-pressed={appearance.accent === key}
              onClick={() => setAppearance({ accent: key })}
            >
              <i style={{ background: item.primary }} aria-hidden="true">
                {variant === 'settings' && appearance.accent === key && <CheckOutlined />}
              </i>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {variant !== 'settings' ? modeControl : null}
      {variant !== 'settings' && showDensity ? (
        <>
          <fieldset>
            <legend><span>表格密度</span>{help('density')}</legend>
            <Segmented
              block
              aria-label="表格密度"
              value={appearance.density}
              options={[
                { value: 'standard', label: '标准' },
                { value: 'compact', label: '紧凑' },
              ]}
              onChange={(density) => setAppearance({ density })}
            />
          </fieldset>
          <fieldset>
            <legend><span>表格线条</span>{help('lines')}</legend>
            <Segmented
              block
              aria-label="表格线条"
              value={appearance.tableLines}
              options={[
                { value: 'simple', label: '简洁' },
                { value: 'grid', label: '网格' },
              ]}
              onChange={(tableLines) => setAppearance({ tableLines })}
            />
          </fieldset>
          {showFormDisplay ? (
            <fieldset>
              <legend><span>单据分区导航</span>{help('display')}</legend>
              <Segmented
                block
                aria-label="单据分区导航"
                value={appearance.formDisplay}
                options={ERP_FORM_DISPLAY_OPTIONS}
                onChange={(formDisplay) => setAppearance({ formDisplay })}
              />
            </fieldset>
          ) : null}
          {showListOperationLayout ? (
            <fieldset>
              <legend><span>列表操作区</span>{help('listOperationLayout')}</legend>
              <Segmented
                block
                aria-label="列表操作区"
                value={appearance.listOperationLayout}
                options={ERP_LIST_OPERATION_LAYOUT_OPTIONS}
                onChange={(listOperationLayout) => setAppearance({ listOperationLayout })}
              />
            </fieldset>
          ) : null}
        </>
      ) : null}
      {variant === 'settings' ? saveStatus : null}
      {appearanceSaveError ? (
        <Alert
          className="erp-appearance-settings__full-row"
          type="error"
          message={appearanceSaveError}
          action={
            <Button size="small" onClick={retryAppearanceSave}>
              重试
            </Button>
          }
        />
      ) : null}
    </div>
  )
  const appearanceDialog = (
    <Modal
      open={appearanceOpen}
      title={appearanceTitle}
      rootClassName={fullAppearanceDialog ? 'erp-appearance-dialog' : undefined}
      width={fullAppearanceDialog ? 'var(--erp-appearance-dialog-width)' : 470}
      styles={appearanceModalStyles}
      onCancel={closeAppearance}
      afterClose={() => {
        setActiveHelp(null)
        afterClose?.()
      }}
      footer={
        <div className="erp-appearance-footer">
          {saveStatus}
          <Button
            type="primary"
            disabled={appearanceSaving}
            onClick={closeAppearance}
          >
            关闭
          </Button>
        </div>
      }
    >
      {settings}
    </Modal>
  )

  if (variant === 'settings') return settings
  if (variant === 'dialog') return appearanceDialog

  return (
    <>
      <Button
        aria-label={appearanceTitle}
        aria-haspopup="dialog"
        aria-expanded={appearanceOpen}
        title={appearanceTitle}
        className={`erp-appearance-trigger ${className}`.trim()}
        icon={<ERPAppearanceIcon />}
        size={size}
        onClick={() => setAppearanceOpen(true)}
      >
        {showLabel ? (
          <span className="erp-appearance-trigger__label">
            {appearanceTitle}
          </span>
        ) : null}
      </Button>
      {appearanceDialog}
    </>
  )
}

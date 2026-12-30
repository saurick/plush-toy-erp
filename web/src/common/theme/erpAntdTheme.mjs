import { theme } from 'antd'
import { layoutSpacing, tableCellBlock } from './erpLayoutSpacing.mjs'
import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE, getERPAccentTokens, getERPSurfaceTokens } from './erpThemePalette.mjs'

// Entry points and isolated previews share this baseline; their providers own preferences.
export function createERPAntdTheme({ isDark, accent, density, mobile = false, workbench = false }) {
  const phone = mobile && !workbench
  const cellPaddingBlock = tableCellBlock(density)
  const palette = isDark ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
  const overlaySurface = isDark ? palette.surfaceRaised : palette.surface
  const fieldTokens = {
    colorBgContainer: isDark ? palette.field : palette.surface,
    colorTextPlaceholder: palette.textSubtle,
    // 录入边界与表格分隔线分别取色，组合输入只在外层绘制一次。
    colorBorder: palette.fieldBorder,
    hoverBorderColor: isDark ? palette.textSubtle : accent.strong,
  }
  return {
    algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    components: {
      // Ant Design 的 Tag 用第七档预设色和 colorError 作正文，暗色下改用控制台的文字色。
      ...(workbench && isDark ? {
        Tag: {
          colorError: palette.danger,
          purple7: 'var(--erp-visual-closed-text)',
          geekblue7: palette.info,
        },
      } : {}),
      Input: fieldTokens,
      InputNumber: fieldTokens,
      DatePicker: fieldTokens,
      Checkbox: { colorBorder: palette.fieldBorder },
      Radio: { colorBorder: palette.fieldBorder },
      Switch: {
        colorTextQuaternary: palette.fieldBorder,
        colorTextTertiary: palette.textSubtle,
        handleBg: isDark ? palette.onAccent : palette.surface,
      },
      Select: { ...fieldTokens, selectorBg: fieldTokens.colorBgContainer },
      Modal: {
        contentBg: overlaySurface,
        headerBg: overlaySurface,
        footerBg: overlaySurface,
        titleColor: palette.text,
      },
      Message: { contentBg: isDark ? palette.surfaceRaised : palette.surfaceSoft },
      Notification: { colorBgElevated: isDark ? palette.surfaceRaised : palette.surfaceSoft },
      Popover: { colorBgElevated: palette.surfaceRaised },
      Tooltip: {
        colorBgSpotlight: isDark ? palette.surfaceRaised : 'rgba(0, 0, 0, 0.85)',
        colorTextLightSolid: isDark ? palette.text : '#ffffff',
      },
      Button: {
        controlHeight: phone ? 44 : layoutSpacing.control,
        paddingInline: 12,
        paddingInlineSM: 12,
        paddingInlineLG: 16,
        primaryColor: isDark ? ERP_DARK_PALETTE.onAccent : accent.onPrimary,
      },
      Pagination: {
        itemBg: 'transparent',
        itemActiveBg: 'var(--erp-interactive-bg-active)',
      },
      Table: {
        margin: 0, // The shared pagination footer owns its spacing.
        cellPaddingBlock,
        cellPaddingBlockMD: cellPaddingBlock,
        cellPaddingBlockSM: cellPaddingBlock,
        cellPaddingInline: layoutSpacing.smallCellInline,
        cellPaddingInlineMD: layoutSpacing.smallCellInline,
        cellPaddingInlineSM: layoutSpacing.smallCellInline,
        headerBg: palette.surfaceSoft,
        headerColor: palette.textMuted,
        rowSelectedBg: 'var(--erp-primary-softer)',
        rowSelectedHoverBg: 'var(--erp-primary-soft)',
        rowHoverBg: 'var(--erp-surface-bg-soft)',
      },
    },
    token: {
      ...getERPAccentTokens(isDark, accent),
      ...getERPSurfaceTokens(isDark),
      colorInfo: isDark ? '#75b9ff' : '#3275c7',
      borderRadius: 8,
      fontSize: phone ? 16 : 14,
      fontSizeSM: phone ? 14 : 12,
      controlHeight: phone ? 46 : layoutSpacing.control,
      controlHeightSM: phone ? 44 : 28,
      controlHeightLG: phone ? 48 : 40,
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    },
  }
}

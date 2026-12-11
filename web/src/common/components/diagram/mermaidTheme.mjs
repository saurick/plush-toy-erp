import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE } from '../../theme/erpThemePalette.mjs'

const fontFamily = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

export function usesDetailedMermaidStyle({ direction, detailed, interactive, printSize }) {
  return Boolean(direction && !printSize && (detailed ?? interactive))
}

// Ordinary rules/relations are neutral. Selection uses the interface accent;
// actual results use the shared semantic palette, independently of that accent.
export function getMermaidTheme({ mode, detailed = false }) {
  const palette = mode === 'dark' ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
  return {
    theme: 'base',
    themeVariables: {
      darkMode: mode === 'dark',
      primaryColor: palette.surfaceSoft,
      primaryTextColor: palette.text,
      textColor: palette.text,
      edgeLabelBackground: palette.surface,
      primaryBorderColor: palette.textMuted,
      lineColor: palette.textMuted,
      secondaryColor: palette.surfaceSoft,
      tertiaryColor: palette.surface,
      fontFamily,
    },
    // Mermaid measures these labels before layout and embeds the styles in the SVG.
    themeCSS: `
      .edgeLabel rect.background { fill: ${palette.surface}; fill-opacity: 1; opacity: 1; }
      .edgeLabel text { fill: ${palette.text}; }
      ${detailed ? `
        .nodeLabel p, .nodes .node .label .text-inner-tspan { font-weight: 600; }
        .nodeLabel .erp-mermaid-node-caption {
          color: ${palette.textMuted};
          font-size: .8125em;
          font-weight: 400;
        }
        .edgeLabel p {
          padding: 2px 5px;
          color: ${palette.text};
          background: ${palette.surface};
          border: 1px solid ${palette.borderStrong};
          border-radius: 5px;
          font-size: .875em;
        }
        .edgeLabel rect.background {
          stroke: ${palette.borderStrong};
          stroke-width: 1px;
          rx: 5px;
          ry: 5px;
        }
      ` : ''}
    `,
  }
}

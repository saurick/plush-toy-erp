import { CONNECTIONS } from './diagramConnections.mjs'
import { ERP_DARK_PALETTE, ERP_LIGHT_PALETTE } from '../../theme/erpThemePalette.mjs'

const fontFamily = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

export function usesDetailedMermaidStyle({ direction, detailed, interactive, printSize }) {
  return Boolean(direction && !printSize && (detailed ?? interactive))
}

// Ordinary rules/relations are neutral. Selection uses the interface accent;
// actual results use the shared semantic palette, independently of that accent.
export function getMermaidTheme({ mode, detailed = false, workbenchFlow = false, fanOut = false }) {
  const palette = mode === 'dark' ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
  return {
    theme: 'base',
    themeVariables: {
      darkMode: mode === 'dark',
      primaryColor: workbenchFlow ? palette.surface : palette.surfaceSoft,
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
      .edgeLabel rect.background { fill: var(--erp-wire-bg, ${palette.surface}); fill-opacity: 1; opacity: 1; }
      .edgeLabel text, .messageText { text-rendering: geometricPrecision; }
      .edgeLabel text { fill: var(--erp-wire-text, ${palette.text}); }
      path[data-graph-wire][data-connection-focus='lit'],
      path[data-graph-wire][data-edge-active]:not([data-connection-focus]) { stroke-width: var(--erp-wire-width); }
      .edgeLabel p {
        color: var(--erp-wire-text, ${palette.text});
        background: var(--erp-wire-bg, ${palette.surface});
      }
      ${detailed || workbenchFlow ? `
        .nodeLabel p, .nodes .node .label .text-inner-tspan { font-weight: 600; }
        .nodeLabel .erp-mermaid-node-caption {
          color: ${palette.textMuted};
          font-size: ${fanOut ? '1em' : '.8125em'};
          font-weight: 400;
        }
        .edgeLabel p {
          line-height: 1.5;
          padding: 2px 5px;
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
      ${workbenchFlow ? `
        .node rect.label-container:not([rx]) { rx: 6px; ry: 6px; }
        .edgePaths .edge-thickness-normal { stroke-width: 1.5px; stroke-linecap: round; stroke-linejoin: round; }
        .edgePaths .edge-pattern-dotted { stroke-dasharray: 4 3; }
        .edgeLabel[data-flow-wire-role='condition'] :is(rect.background, p) { border-color: ${palette.warning}; }
        .edgeLabel[data-flow-wire-role='condition'] rect.background { stroke: ${palette.warning}; }
        ${['correction', 'reference'].map((kind) => `
          .edgeLabel[data-flow-wire-role='${kind}'] :is(rect.background, p) { border-color: ${palette[CONNECTIONS[kind].tone]}; }
          .edgeLabel[data-flow-wire-role='${kind}'] rect.background { stroke: ${palette[CONNECTIONS[kind].tone]}; }
        `).join('')}
        .edgeLabel[data-flow-exception] :is(rect.background, p) { border-color: ${palette.danger}; }
        .edgeLabel[data-flow-exception] rect.background { stroke: ${palette.danger}; }
        .edgeLabel[data-flow-wire-role='return'] :is(rect.background, p) { border-color: ${palette.success}; }
        .edgeLabel[data-flow-wire-role='return'] rect.background { stroke: ${palette.success}; }
      ` : ''}
    `,
  }
}

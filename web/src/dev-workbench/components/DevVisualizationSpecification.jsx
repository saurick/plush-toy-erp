import React, { useState } from 'react'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { readVisualizationGuideIntro } from '../config/devVisualization.mjs'
import { VISUALIZATION_DOCUMENT } from '../config/devWorkspaceDocumentViews.mjs'
import { resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'

const sections = [
  { label: '阅读方向', anchor: 'diagram-direction' },
  { label: '图形语义', anchor: 'visual-semantics' },
  { label: '交互', anchor: 'visual-interaction' },
  { label: '验收', anchor: 'visual-validation' },
].map((section) => ({ ...section, intro: readVisualizationGuideIntro(source, section.anchor) }))

const resolveVisualizationReference = (href) => resolveDevDocsReaderHref(href, VISUALIZATION_DOCUMENT)
export const isVisualizationReference = (href) => href === '/__dev' || href?.startsWith('/__dev/')
export const specificationLabel = ({ label }) => `查看规范 · ${label}`

export function useVisualizationSpecification(captureSourceContext) {
  const [selection, setSelection] = useState(null)
  const focus = useWorkbenchPanelFocus()
  return {
    open: (entry, trigger) => {
      focus.remember(trigger)
      // 窄屏打开侧栏后目录会被隐藏，届时再读 scrollLeft 会得到零。
      setSelection({ entry, sourceContext: captureSourceContext() })
    },
    drawer: {
      entry: selection?.entry,
      sourceContext: selection?.sourceContext,
      close: () => {
        focus.close()
        setSelection(null)
      },
      afterOpenChange: focus.afterOpenChange,
    },
  }
}

export default function DevVisualizationSpecification({ entry, sourceContext, close, afterOpenChange, reading }) {
  const linkProps = entry ? {
    ...reading,
    captureSourceContext: () => sourceContext,
    onFollow: close,
    returnFocusLabel: specificationLabel(entry),
  } : reading
  const renderLink = (link) => {
    const { href, children } = link.props
    return isVisualizationReference(href) ? <DevReadingLink {...linkProps} to={href}>{children}</DevReadingLink> : link
  }
  return (
    <AppPanel
      title={entry ? (
        <div className="erp-dev-visualization__specification-title">
          <strong>{entry.label}</strong>
          <span>{entry.question}</span>
        </div>
      ) : null}
      open={Boolean(entry)}
      width="min(490px, 100vw)"
      closable={{ placement: 'end', 'aria-label': '关闭规范' }}
      classNames={{ header: 'erp-dev-visualization__specification-header' }}
      styles={{
        header: { padding: 16 },
        body: { padding: 16 },
        footer: { padding: '12px 16px', background: 'var(--erp-surface-bg-soft)' },
      }}
      destroyOnHidden
      onClose={close}
      afterOpenChange={afterOpenChange}
      footer={entry ? (
        <DevReadingLink {...linkProps} to={entry.links[0].to} buttonType="primary">打开实际图形</DevReadingLink>
      ) : null}
    >
      {entry ? (
        <div className="erp-dev-visualization__specification">
          <p>{entry.interaction}</p>
          {entry.presentation ? (
            <p className="erp-dev-visualization__form-label">
              结构关系 · <DevReadingLink {...linkProps} to={resolveVisualizationReference(`#${entry.presentation.anchor}`)}>{entry.presentation.label}</DevReadingLink> · {entry.presentation.variant}
            </p>
          ) : null}
          <dl>
            {sections.map(({ label, anchor, intro }) => (
              <div key={anchor} className="erp-dev-visualization__specification-row">
                <dt><DevReadingLink {...linkProps} to={resolveVisualizationReference(`#${anchor}`)}>{label}</DevReadingLink></dt>
                <dd>{intro}</dd>
              </div>
            ))}
          </dl>
          <section data-reading-group>
            <h3>依据与查证</h3>
            <div className="erp-dev-visualization__specification-sources">
              <WorkbenchMarkdown source={entry.note} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} />
              {entry.forms.map(({ value, label, rule }) => (
                <div key={value}>
                  <DevReadingLink {...linkProps} to={resolveVisualizationReference(`#visual-form-${value}`)}>{label}</DevReadingLink>
                  <WorkbenchMarkdown source={rule} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} />
                </div>
              ))}
              <div className="erp-dev-visualization__source-links">
                {entry.links.slice(1).map(({ name, to }) => (
                  <DevReadingLink key={to} {...linkProps} to={resolveVisualizationReference(to)}>{name}</DevReadingLink>
                ))}
                <DevReadingLink {...linkProps} to={resolveVisualizationReference('#workbench-visualization-entries')}>正式控制台入口登记</DevReadingLink>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </AppPanel>
  )
}

import React, { useState } from 'react'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import { Markdown } from '@/common/components/markdown'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { readVisualizationGuideIntro } from '../config/devVisualization.mjs'
import { VISUALIZATION_DOCUMENT } from '../config/devWorkspaceDocumentViews.mjs'
import { resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { useWorkbenchDrawerFocus } from './WorkbenchPattern.jsx'

const sections = [
  { label: '阅读方向', anchor: 'diagram-direction' },
  { label: '图形语义', anchor: 'visual-semantics' },
  { label: '交互', anchor: 'visual-interaction' },
  { label: '验收', anchor: 'visual-validation' },
].map((section) => ({ ...section, intro: readVisualizationGuideIntro(source, section.anchor) }))

export const resolveVisualizationReference = (href) => resolveDevDocsReaderHref(href, VISUALIZATION_DOCUMENT)
export const isVisualizationReference = (href) => href === '/__dev' || href?.startsWith('/__dev/')
const specificationLabel = ({ label }) => `规范 ${label}`

export function renderVisualizationReference(link, reading) {
  const { href, children } = link.props
  return isVisualizationReference(href) ? <DevReadingLink {...reading} to={href}>{children}</DevReadingLink> : link
}

export function useVisualizationSpecification() {
  const [entry, setEntry] = useState(null)
  const focus = useWorkbenchDrawerFocus()
  return {
    trigger: (entry) => ({
      'aria-haspopup': 'dialog',
      'aria-label': specificationLabel(entry),
      onClick: (event) => {
        focus.remember(event.currentTarget)
        setEntry(entry)
      },
    }),
    drawer: {
      entry,
      close: () => {
        focus.close()
        setEntry(null)
      },
      afterOpenChange: focus.afterOpenChange,
    },
  }
}

export default function DevVisualizationSpecification({ entry, close, afterOpenChange, reading }) {
  const linkProps = entry ? { ...reading, returnFocusLabel: specificationLabel(entry) } : reading
  const renderLink = (link) => renderVisualizationReference(link, linkProps)
  return (
    <AppDrawer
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
        mask: { background: 'color-mix(in srgb, var(--erp-text) 14%, transparent)' },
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
          <details>
            <summary>依据与查证</summary>
            <div className="erp-dev-visualization__specification-sources">
              <Markdown source={entry.note} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} />
              {entry.forms.map(({ value, label, rule }) => (
                <div key={value}>
                  <DevReadingLink {...linkProps} to={resolveVisualizationReference(`#visual-form-${value}`)}>{label}</DevReadingLink>
                  <Markdown source={rule} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} />
                </div>
              ))}
              <div className="erp-dev-visualization__source-links">
                {entry.links.slice(1).map(({ name, to }) => (
                  <DevReadingLink key={to} {...linkProps} to={resolveVisualizationReference(to)}>{name}</DevReadingLink>
                ))}
                <DevReadingLink {...linkProps} to={resolveVisualizationReference('#workbench-visualization-entries')}>正式工作台入口登记</DevReadingLink>
              </div>
            </div>
          </details>
        </div>
      ) : null}
    </AppDrawer>
  )
}

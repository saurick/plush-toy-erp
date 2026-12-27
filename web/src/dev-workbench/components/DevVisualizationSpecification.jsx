import React, { useState } from 'react'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { readVisualizationGuideIntro } from '../config/devVisualization.mjs'
import { VISUALIZATION_DOCUMENT } from '../config/devWorkspaceDocumentViews.mjs'
import { resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'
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

export function useVisualizationSpecification() {
  const [selection, setSelection] = useState(null)
  const focus = useWorkbenchPanelFocus()
  return {
    open: (entry, trigger) => {
      focus.remember(trigger)
      setSelection(entry)
    },
    drawer: {
      entry: selection,
      close: () => {
        focus.close()
        setSelection(null)
      },
      afterOpenChange: focus.afterOpenChange,
    },
  }
}

export default function DevVisualizationSpecification({ entry, close, afterOpenChange }) {
  const renderLink = ({ props }) => props.children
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
        }}
      destroyOnHidden
      onClose={close}
      afterOpenChange={afterOpenChange}
    >
      {entry ? (
        <div className="erp-dev-visualization__specification">
          <p>{entry.interaction}</p>
          {entry.presentation ? (
            <p className="erp-dev-visualization__form-label">
              结构关系 · {entry.presentation.label} · {entry.presentation.variant}
            </p>
          ) : null}
          <dl>
            {sections.map(({ label, anchor, intro }) => (
              <div key={anchor} className="erp-dev-visualization__specification-row">
                <dt>{label}</dt>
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
                  <strong>{label}</strong>
                  <WorkbenchMarkdown source={rule} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} />
                </div>
              ))}
              {entry.links.length > 1 && (
                <p>关联资料 · {entry.links.slice(1).map(({ name }) => name).join('、')}</p>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </AppPanel>
  )
}

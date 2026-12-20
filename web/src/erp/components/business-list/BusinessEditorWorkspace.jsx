import React, { useMemo } from 'react'
import { BusinessEditorPaneContext } from './BusinessFormPageContext.js'

export function BusinessEditorPane({ value, label, active, autoFocus = false, children }) {
  const presentation = useMemo(() => ({ active, value, autoFocus }), [active, value, autoFocus])
  return (
    <BusinessEditorPaneContext.Provider value={presentation}>
      <section aria-label={label} hidden={!active} data-business-editor-pane={value}>
        {children}
      </section>
    </BusinessEditorPaneContext.Provider>
  )
}

// Contextual entries open complete editors; inactive editors retain their drafts.
export default function BusinessEditorWorkspace({ open, toolbar, children }) {
  return (
    <div className="erp-business-editor-workspace" data-business-editor-workspace data-has-toolbar={Boolean(toolbar)} hidden={!open}>
      {toolbar ? (
        <div className="erp-business-editor-workspace__navigation" data-business-editor-navigation>
          {toolbar}
        </div>
      ) : null}
      <div className="erp-business-editor-workspace__content">{children}</div>
    </div>
  )
}

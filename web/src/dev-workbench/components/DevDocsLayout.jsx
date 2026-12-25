import React, { useLayoutEffect, useRef, useState } from 'react'
import SplitDivider, { useSplitWidth } from '@/common/components/layout/SplitDivider.jsx'

const SIDEBAR_WIDTH_KEY = 'plush_erp_dev_docs_sidebar_width'
const SIDEBAR_MIN_WIDTH = 200
const READER_MIN_WIDTH = 480
const DIVIDER_WIDTH = 12

export default function DevDocsLayout({ children, readerOnly }) {
  const [sidebar, reader] = children
  if (readerOnly) return reader
  return <DocumentColumns sidebar={sidebar} reader={reader} />
}

function DocumentColumns({ sidebar, reader }) {
  const shellRef = useRef(null)
  const [containerWidth, setContainerWidth] = useState(0)

  useLayoutEffect(() => {
    const shell = shellRef.current
    const measure = () => setContainerWidth(shell.getBoundingClientRect().width)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(shell)
    return () => observer.disconnect()
  }, [])

  const size = useSplitWidth({
    storageKey: SIDEBAR_WIDTH_KEY,
    initial: Math.round((containerWidth - DIVIDER_WIDTH) * 0.25),
    min: SIDEBAR_MIN_WIDTH,
    max: containerWidth - DIVIDER_WIDTH - READER_MIN_WIDTH,
  })

  return (
    <main
      ref={shellRef}
      className="erp-dev-docs-shell"
      data-workbench-columns=""
      style={{
        '--dev-docs-sidebar-min': `${SIDEBAR_MIN_WIDTH}px`,
        '--dev-docs-divider-width': `${DIVIDER_WIDTH}px`,
        '--dev-docs-reader-min': `${READER_MIN_WIDTH}px`,
        '--app-split-width': `${size.value}px`,
      }}
    >
      {sidebar}
      <SplitDivider
        className="erp-dev-docs-divider"
        size={size}
        label="调整文档列表宽度"
        controls={sidebar.props.id}
      />
      {reader}
    </main>
  )
}

import React from 'react'
import DevUIDesignDocument from '../components/DevUIDesignDocument.jsx'
import { designRuleGuides, getUIDesignTopics, readUIDesignChapters } from '../config/devUIDesignReading.mjs'
import specification from '../../../../docs/design/ui-design/交互设计说明.md?raw'
import rationale from '../../../../docs/design/ui-design/设计依据.md?raw'

const documents = Object.fromEntries([
  ['specification', '设计说明', '交互设计说明.md', specification],
  ['rationale', '设计依据', '设计依据.md', rationale],
].map(([view, label, file, source]) => {
  const chapters = readUIDesignChapters(source)
  const topics = getUIDesignTopics(view, chapters)
  return [view, { label, file, chapters, topics, guides: designRuleGuides(view, chapters, topics) }]
}))

export default function DevUIDesignReading({ view, active, children }) {
  return <DevUIDesignDocument documents={documents} view={view} active={active}>{children}</DevUIDesignDocument>
}

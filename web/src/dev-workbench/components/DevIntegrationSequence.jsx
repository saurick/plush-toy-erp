import React, { useMemo } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { operationDiagram } from '../config/devIntegrationOperations.mjs'
import { buildCallSequence } from '../config/devIntegrationArchitecture.mjs'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'

export default function DevIntegrationSequence({ entry, operation, readingKey, presentation }) {
  const diagram = useMemo(() => operation ? operationDiagram(operation) : buildCallSequence(entry), [entry, operation])
  return (
    <DiagramViewer
      renderer={DevIntegrationDiagram}
      diagram={diagram}
      contractRpc={entry?.key}
      readingKey={readingKey || `contract/${entry.key}`}
      presentation={presentation}
    />
  )
}

import React from 'react'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import { DEV_STATUS_FLOWS_ROUTE } from '../../config/devRoutes.mjs'

// Only registered objects are valid node parameters. A step, action, or process
// is a reading reference, never a task identifier or a guessed source object.
export function NodeCheckLink({ node, onMap = false }) {
  const object = node.id.startsWith('node:')
  return (
    <FlowCheckLink
      chainKey={node.chainKey}
      nodeKey={object ? node.source.key : undefined}
      reference={object ? undefined : [node.variantLabel, node.label].filter(Boolean).join(' / ')}
      selection={onMap ? { nodeId: node.id } : undefined}
      fromLabel={node.label}
    >
      从此节点按单核对
    </FlowCheckLink>
  )
}

export default function FlowCheckLink({ chainKey, nodeKey, reference, selection, fromLabel = '业务地图', children }) {
  if (!chainKey || chainKey === 'all') return null
  const query = new URLSearchParams({ view: 'tracking', chain: chainKey })
  if (nodeKey) query.set('node', nodeKey)
  return (
    <DevReadingLink
      to={`${DEV_STATUS_FLOWS_ROUTE}?${query}`}
      buttonType={children ? undefined : 'default'}
      fromLabel={fromLabel}
      explorerPurpose={selection}
      captureSourceContext={reference ? () => ({ flowCheck: { chainKey, reference } }) : undefined}
    >
      {children || '按单核对'}
    </DevReadingLink>
  )
}

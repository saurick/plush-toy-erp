import React, { useContext } from 'react'
import { ReferenceRecordsContext } from './ReferenceRecordsContext.jsx'
import { canReadReference, remoteReferences } from '../utils/remoteReferences.mjs'
import { showPageLoadError } from './PageLoadFeedback.jsx'
import RemoteReferencePickerControl from './RemoteReferencePickerControl.jsx'

export default function RemoteReferencePicker({ referenceType, params, ...props }) {
  const { adminProfile } = useContext(ReferenceRecordsContext) ?? {}
  // A different account or candidate scope cannot reuse the prior selection.
  const scopeKey = JSON.stringify([adminProfile || null, referenceType, params || {}])
  return (
    <RemoteReferencePickerControl
      {...props}
      key={scopeKey}
      referenceType={referenceType}
      params={params}
      descriptor={remoteReferences[referenceType]}
      canRead={canReadReference(adminProfile, referenceType)}
      reportReadError={showPageLoadError}
    />
  )
}

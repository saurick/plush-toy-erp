import { forwardRef } from 'react'
import * as attachmentApi from '../../api/attachmentApi.mjs'
import { BusinessAttachmentPanelView } from './BusinessAttachmentPanelView.jsx'

const BusinessAttachmentPanel = forwardRef((props, ref) => (
  <BusinessAttachmentPanelView {...props} ref={ref} transport={attachmentApi} />
))

export default BusinessAttachmentPanel

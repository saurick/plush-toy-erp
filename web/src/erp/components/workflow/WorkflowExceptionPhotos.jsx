import React, { useState } from 'react'
import { PictureOutlined } from '@ant-design/icons'
import Select from '@/common/components/select/AppSelect.jsx'
import BusinessAttachmentPanel from '../business-list/BusinessAttachmentPanel.jsx'

export default function WorkflowExceptionPhotos({ sources, desktop = false }) {
  const [selectedID, setSelectedID] = useState(null)
  const source = sources.find(({ id }) => id === selectedID) || sources[0]
  if (!source) return null
  return (
    <section className="workflow-exceptions__photos">
      {desktop ? (
        <div className="tracking-reading__section">
          <h3><PictureOutlined aria-hidden />质检照片</h3>
        </div>
      ) : <h3>质检照片</h3>}
      {sources.length > 1 ? (
        <Select aria-label="质检记录" value={source.id} options={sources.map(({ id, number }) => ({ value: id, label: number }))} onChange={setSelectedID} />
      ) : null}
      <BusinessAttachmentPanel
        key={source.id}
        ownerType="quality_inspection"
        ownerId={source.id}
        title={source.number}
        description="本次异常所关联检验记录中的照片"
        canUpload={false}
        canWithdraw={false}
        imagesOnly
        variant="inline"
        compact
      />
    </section>
  )
}

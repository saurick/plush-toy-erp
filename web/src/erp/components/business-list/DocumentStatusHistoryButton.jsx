import React, { useState } from 'react'
import { Button } from 'antd'
import BusinessFormModal from './BusinessFormModal.jsx'
import DocumentStatusHistory from './DocumentStatusHistory.jsx'

export default function DocumentStatusHistoryButton({ type, id, number }) {
  const [readingID, setReadingID] = useState(null)
  if (!Number.isSafeInteger(id) || id < 1) return null
  const close = () => setReadingID(null)
  return (
    <>
      <Button size="small" onClick={() => setReadingID(id)}>状态记录</Button>
      <BusinessFormModal
        open={readingID === id}
        title="状态记录"
        size="recordDetails"
        destroyOnHidden
        onCancel={close}
        footer={<Button onClick={close}>返回详情</Button>}
      >
        <DocumentStatusHistory type={type} id={id} number={number} />
      </BusinessFormModal>
    </>
  )
}

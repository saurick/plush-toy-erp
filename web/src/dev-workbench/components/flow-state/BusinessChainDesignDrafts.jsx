import React, { useRef, useState } from 'react'
import { Button } from 'antd'
import { DownloadOutlined, PlusOutlined, RedoOutlined, UndoOutlined } from '@ant-design/icons'
import BusinessChainDesignExport from './BusinessChainDesignExport.jsx'

export default function BusinessChainDesignDrafts({
  editingView, onNew, onUndo, onRedo, exportDisabled, getGraph, onNotice,
}) {
  const exportTrigger = useRef(null)
  const [exportOpen, setExportOpen] = useState(false)
  return (
    <>
      {editingView ? (
        <>
          <Button icon={<PlusOutlined aria-hidden="true" />} onClick={onNew}>新建空白视图</Button>
          <Button icon={<UndoOutlined aria-hidden="true" />} disabled={!onUndo} onClick={onUndo}>撤销</Button>
          <Button icon={<RedoOutlined aria-hidden="true" />} disabled={!onRedo} onClick={onRedo}>重做</Button>
        </>
      ) : null}
      <Button
        ref={exportTrigger}
        icon={<DownloadOutlined aria-hidden="true" />}
        aria-label="导出当前范围"
        disabled={exportDisabled}
        onClick={() => setExportOpen(true)}
      >
        导出
      </Button>
      <BusinessChainDesignExport open={exportOpen} onClose={() => setExportOpen(false)} triggerRef={exportTrigger} getGraph={getGraph} onNotice={onNotice} />
    </>
  )
}

import { Alert, Spin } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'

export default function DevProjectSkillsState({ title, description, onReload }) {
  if (!onReload) {
    return (
      <WorkbenchSurface data-workbench-empty>
        <div className="erp-dev-skills__state" role="status" aria-busy="true">
          <Spin tip={title}><div /></Spin>
        </div>
      </WorkbenchSurface>
    )
  }
  return (
    <>
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar><ToolbarButton onClick={onReload}>重新读取</ToolbarButton></WorkbenchToolbar>
      </WorkbenchSurface>
      <WorkbenchSurface><Alert type="error" showIcon message={title} description={description} /></WorkbenchSurface>
    </>
  )
}

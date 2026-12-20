import { useEffect, useState } from 'react'
import { getWorkflowTaskProcessContext } from '../api/workflowApi.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'
import { isSourceActionPermissionDenied } from '../utils/sourceActionAccess.mjs'

export default function useWorkflowTaskProcessContext(task, profile) {
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)
  const taskID = task?.id
  const processID = task?.process_instance_id
  const nodeID = task?.process_node_instance_id
  const key = taskID && processID && !profile?.disabled
    ? JSON.stringify([adminAccessRequestIdentity(profile), taskID, task.version, processID, nodeID,
        task.source_type, task.source_id, task.source_no, revision])
    : null

  useEffect(() => {
    setResult(null)
    if (!key) return undefined
    const controller = new AbortController()
    getWorkflowTaskProcessContext(taskID, { signal: controller.signal }).then(
      (context) => {
        if (controller.signal.aborted) return
        const matches = context.process_instance.id === processID && (!nodeID || context.linked_node?.id === nodeID)
        setResult(matches ? { key, state: 'ready', context } : { key, state: 'error' })
      },
      (error) => {
        if (!controller.signal.aborted) setResult({ key, state: isSourceActionPermissionDenied(error) ? 'denied' : 'error' })
      }
    )
    return () => controller.abort()
  }, [key, taskID, processID, nodeID])

  // 切换账号、来源和版本时，首次渲染也不能沿用上一任务的审批表单或轨迹。
  const current = result?.key === key ? result : null
  return {
    processContext: current?.context || null,
    processContextState: current?.state || (key ? 'loading' : processID ? 'denied' : 'idle'),
    onRetryProcess: () => setRevision((value) => value + 1),
  }
}

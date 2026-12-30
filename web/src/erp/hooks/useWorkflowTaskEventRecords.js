import { useCallback, useEffect, useState } from 'react'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { listWorkflowTaskEvents } from '../api/workflowApi.mjs'
import {
  workflowTaskActionAccessRequestIdentity,
} from '../utils/workflowTaskActionAccess.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'

const EMPTY_ITEMS = Object.freeze([])
const emptyPage = (status = 'loading') => ({
  items: EMPTY_ITEMS,
  status,
  truncated: false,
  loadingMore: false,
  pageError: false,
})

function useEventPage(taskID, identity, scope) {
  const initial = () => ({ identity, cursor: 0, attempt: 0, page: emptyPage(identity ? 'loading' : 'idle') })
  const [state, setState] = useState(initial)
  // 切换任务或权限后，旧页和游标必须一起失效。
  const current = state.identity === identity ? state : initial()
  if (current !== state) setState(current)
  const { cursor, attempt, page } = current
  useEffect(() => {
    if (!identity) return undefined
    const controller = new AbortController()
    listWorkflowTaskEvents(taskID, {
      scope,
      beforeEventId: cursor,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return
        setState((previous) => {
          if (previous.identity !== identity) return previous
          const items = cursor
            ? [
                ...new Map(
                  [...previous.page.items, ...data.items].map((item) => [
                    item.id,
                    item,
                  ])
                ).values(),
              ]
            : data.items
          return {
            ...previous,
            page: { ...emptyPage('ready'), items, truncated: data.truncated },
          }
        })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState((previous) =>
            previous.identity === identity
              ? {
                  ...previous,
                  page: cursor && !isReadAccessDenied(error)
                    ? { ...previous.page, loadingMore: false, pageError: true }
                    : emptyPage('error'),
                }
              : previous
          )
        }
      })
    return () => controller.abort()
  }, [identity, taskID, scope, cursor, attempt])
  const retry = useCallback(() => {
    setState((previous) => previous.identity !== identity ? previous : {
      ...previous, cursor: 0, attempt: previous.attempt + 1, page: emptyPage(),
    })
  }, [identity])
  const loadOlder = useCallback(() => {
    setState((previous) => {
      const { page } = previous
      if (previous.identity !== identity || !page.truncated || page.loadingMore || !page.items.length) return previous
      return {
        ...previous,
        cursor: page.items.at(-1).id,
        attempt: previous.attempt + 1,
        page: { ...page, loadingMore: true, pageError: false },
      }
    })
  }, [identity])
  return { ...page, retry, loadOlder }
}

export default function useWorkflowTaskEventRecords({ task, profile }) {
  const { taskID, requestKey: taskKey } =
    workflowTaskActionAccessRequestIdentity(task)
  const adminKey = adminAccessRequestIdentity(profile)
  const identity = taskKey
    ? `${taskKey}|${adminKey}|${task.source_type}:${task.source_id}:${task.process_instance_id || ''}`
    : ''
  const currentPage = useEventPage(taskID, identity, 'task')
  const flowPage = useEventPage(taskID, identity, 'flow')
  const [selection, setSelection] = useState({ identity: '', value: 'task' })
  const scope = selection.identity === identity ? selection.value : 'task'
  const changeScope = useCallback(
    (value) => {
      if (value === 'task' || value === 'flow') {
        setSelection({ identity, value })
      }
    },
    [identity]
  )
  const selectedPage = scope === 'flow' ? flowPage : currentPage
  return {
    task: currentPage,
    flow: flowPage,
    scope,
    changeScope,
    retry: selectedPage.retry,
    loadOlder: selectedPage.loadOlder,
  }
}

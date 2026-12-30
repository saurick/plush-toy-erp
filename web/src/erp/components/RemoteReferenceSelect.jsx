import React, {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Alert, Button } from 'antd'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { showPageLoadError, usePageLoadFeedback } from './PageLoadFeedback.jsx'
import { REFERENCE_RECORDS_CHANGED } from '../utils/referenceRecordChanges.mjs'
import { ReferenceRecordsContext } from './ReferenceRecordsContext.jsx'
import {
  remoteReferences,
  loadReferenceIDs,
  canReadReference,
} from '../utils/remoteReferences.mjs'
import RemoteReferenceSelectControl from './RemoteReferenceSelectControl.jsx'

export { ReferenceRecordsContext } from './ReferenceRecordsContext.jsx'

export function ReferenceRecordsProvider({
  component: Component,
  handlers,
  adminProfile,
  children,
  ...props
}) {
  const scopeKey = JSON.stringify(adminProfile || null)
  const handlerTypesKey = Object.keys(handlers || {})
    .filter((type) => typeof handlers[type] === 'function')
    .sort().join('|')
  const latest = useRef(null)
  latest.current = { handlers, adminProfile, scopeKey }
  const requests = useRef(new Map())
  const failures = useRef(new Map())
  const retryRequest = useRef(null)
  const [refreshError, setRefreshError] = useState(null)
  const [retrying, setRetrying] = useState(false)
  const feedbackHosts = useRef(new Set())
  const [hasFeedbackHost, setHasFeedbackHost] = useState(false)
  const registerFeedbackHost = useCallback((id) => {
    feedbackHosts.current.add(id)
    setHasFeedbackHost(true)
    return () => {
      feedbackHosts.current.delete(id)
      setHasFeedbackHost(feedbackHosts.current.size > 0)
    }
  }, [])
  const refreshRecord = useCallback(async (referenceType, id) => {
    const { current } = latest
    if (
      current.scopeKey !== scopeKey ||
      !Object.hasOwn(remoteReferences, referenceType) ||
      !Object.hasOwn(current.handlers || {}, referenceType) ||
      typeof current.handlers[referenceType] !== 'function' ||
      !canReadReference(current.adminProfile, referenceType)
    ) return
    const key = `${referenceType}:${id}`
    requests.current.get(key)?.abort()
    const controller = new AbortController()
    requests.current.set(key, controller)
    try {
      const data = await loadReferenceIDs(referenceType, [id], { signal: controller.signal })
      if (
        controller.signal.aborted ||
        latest.current.scopeKey !== scopeKey ||
        requests.current.get(key) !== controller
      ) return
      latest.current.handlers[referenceType]?.(data[referenceType])
      failures.current.delete(key)
      setRefreshError(failures.current.values().next().value?.error || null)
    } catch (error) {
      if (!isRpcAbortError(error) && !controller.signal.aborted && latest.current.scopeKey === scopeKey) {
        failures.current.set(key, { referenceType, id, error })
        setRefreshError(error)
      }
    } finally {
      if (requests.current.get(key) === controller) requests.current.delete(key)
    }
  }, [scopeKey])
  const retry = useCallback(() => {
    if (retryRequest.current) return retryRequest.current
    setRetrying(true)
    const request = Promise.allSettled([...failures.current.values()].map(
      ({ referenceType, id }) => refreshRecord(referenceType, id)
    )).finally(() => {
      retryRequest.current = null
      setRetrying(false)
    })
    retryRequest.current = request
    return request
  }, [refreshRecord])
  const feedback = usePageLoadFeedback({
    error: refreshError,
    retry,
    priority: hasFeedbackHost ? 30 : 20,
  })
  useEffect(() => {
    const pending = requests.current
    failures.current.clear()
    setRefreshError(null)
    const changed = ({ detail }) => {
      if (Number.isSafeInteger(detail?.id) && detail.id > 0) {
        refreshRecord(detail.referenceType, detail.id)
      }
    }
    window.addEventListener(REFERENCE_RECORDS_CHANGED, changed)
    return () => {
      window.removeEventListener(REFERENCE_RECORDS_CHANGED, changed)
      pending.forEach((controller) => controller.abort())
      pending.clear()
    }
  }, [scopeKey, handlerTypesKey, refreshRecord])
  const referenceFeedback = useMemo(() => feedback.visible ? (
    <Alert
      type="warning"
      showIcon
      message="关联资料更新失败"
      description={`${getPageLoadErrorMessage(refreshError, '更新可选资料')}；当前输入已保留，重试只读取资料。`}
      action={<Button loading={retrying || feedback.retrying} onClick={feedback.retry}>重试读取</Button>}
    />
  ) : null, [feedback.visible, feedback.retrying, feedback.retry, refreshError, retrying])
  const value = useMemo(() => ({
    ...handlers, adminProfile, referenceFeedback, registerFeedbackHost,
  }), [handlers, adminProfile, referenceFeedback, registerFeedbackHost])
  return (
    <ReferenceRecordsContext.Provider value={value}>
      <Component {...props}>
        {!hasFeedbackHost ? referenceFeedback : null}
        {children}
      </Component>
    </ReferenceRecordsContext.Provider>
  )
}

const RemoteReferenceSelect = forwardRef(({ referenceType, adminProfile: suppliedProfile, ...props }, ref) => {
  const page = useBusinessPageContext()
  const references = useContext(ReferenceRecordsContext)
  const adminProfile = suppliedProfile || references?.adminProfile || page?.adminProfile
  return (
    <RemoteReferenceSelectControl
      {...props}
      ref={ref}
      referenceType={referenceType}
      descriptor={remoteReferences[referenceType]}
      readByIDs={loadReferenceIDs}
      unreadable={!canReadReference(adminProfile, referenceType)}
      scopeKey={JSON.stringify(adminProfile || null)}
      reportReadError={showPageLoadError}
    />
  )
})

export default RemoteReferenceSelect

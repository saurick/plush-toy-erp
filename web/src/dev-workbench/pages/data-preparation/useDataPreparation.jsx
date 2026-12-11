import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import useDevCustomerScope from '../../hooks/useDevCustomerScope.mjs'
import {
  DEV_DATA_PREPARATION_PROFILE_KEYS,
  DEV_DATA_PREPARATION_TARGET_KEYS,
  DEV_DATA_PREPARATION_TARGET_QUERY_KEY,
  createDevDataPreparationClient,
  resolveDataPreparationAvailability,
  resolveDataPreparationExecutionConfirmation,
  resolveDataPreparationPrepareIntent,
  selectRecoverableDataPreparationOperation,
} from '../../config/devDataPreparation.mjs'

export const DATA_VIEW_ITEMS = [
  { value: 'scope', label: '准备数据' },
  { value: 'receipts', label: '执行记录' },
]

const DATA_GUIDES = new Set(['accounts', 'environment', 'cleanup'])

function isWriting(operation) {
  return operation.status === 'launching' || operation.status === 'running'
}

function scenarioTarget(search) {
  return search.get(DEV_DATA_PREPARATION_TARGET_QUERY_KEY) === DEV_DATA_PREPARATION_TARGET_KEYS.customerTrial133
    ? DEV_DATA_PREPARATION_TARGET_KEYS.customerTrial133
    : DEV_DATA_PREPARATION_TARGET_KEYS.localDevelopment
}

export function useDataPreparation() {
  const profileKey = DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo
  const [searchParams, setSearchParams] = useSearchParams()
  const { state } = useLocation()
  const viewParam = searchParams.get('view')
  const guideParam = searchParams.get('dataGuide')
  const dataView = viewParam === 'receipts' ? 'receipts' : viewParam === 'coverage' || guideParam === 'coverage' ? 'coverage' : 'scope'
  const dataGuide = dataView === 'scope' && DATA_GUIDES.has(guideParam) ? guideParam : ''
  const selectedTargetKey = scenarioTarget(searchParams)
  const customerScope = useDevCustomerScope({ searchParams, setSearchParams })
  const selectedChainKey = searchParams.get('planChain') || ''

  const patchQuery = (changes, options) => setSearchParams((current) => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    return next
  }, { state, ...options })

  const client = useMemo(() => createDevDataPreparationClient(), [])
  const mounted = useRef(false)
  const refreshAbort = useRef(null)
  const mutation = useRef(false)
  const prepareIntent = useRef(null)
  const checkRevision = useRef(0)
  const pendingTargetCheck = useRef('')
  const [summary, setSummary] = useState(null)
  const [trackedId, setTrackedId] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [requiredChecks, setRequiredChecks] = useState({})
  const [pollError, setPollError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [executing, setExecuting] = useState(false)
  const [confirmOperationId, setConfirmOperationId] = useState('')

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const requireCheck = useCallback((targetKey) => {
    const revision = ++checkRevision.current
    setRequiredChecks((current) => ({ ...current, [targetKey]: revision }))
  }, [])

  const refresh = useCallback(async ({ force = false, targetKey } = {}) => {
    refreshAbort.current?.abort()
    const controller = new AbortController()
    refreshAbort.current = controller
    const revision = checkRevision.current
    setLoading(true)
    setLoadError('')
    try {
      const summaryClient = createDevDataPreparationClient({
        fetchImpl: (input, init) => globalThis.fetch(input, { ...init, signal: controller.signal }),
      })
      const next = await summaryClient.summary({ force })
      if (!controller.signal.aborted) {
        setSummary(next)
        if (force && checkRevision.current === revision) setActionError('')
        if (force && targetKey) {
          setRequiredChecks((current) => {
            if (!current[targetKey] || current[targetKey] > revision) return current
            const nextChecks = { ...current }
            delete nextChecks[targetKey]
            return nextChecks
          })
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(getActionErrorMessage(error, '检查数据环境'))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const force = pendingTargetCheck.current === selectedTargetKey
    pendingTargetCheck.current = ''
    refresh({ force, targetKey: selectedTargetKey })
    return () => refreshAbort.current?.abort()
  }, [refresh, selectedTargetKey])

  const updateOperation = useCallback((operation) => {
    setSummary((current) => current ? {
      ...current,
      currentOperations: [operation, ...current.currentOperations.filter(({ id }) => id !== operation.id)],
    } : current)
  }, [])
  const operations = summary?.currentOperations || []
  const writingId = operations.find(isWriting)?.id
  const hasActiveOperation = Boolean(writingId) || (summary?.unresolvedOperations || []).some(isWriting)

  useEffect(() => {
    if (!writingId) return undefined
    let cancelled = false
    let timer
    const poll = async () => {
      let delay = 1500
      try {
        const operation = await client.operation(writingId)
        if (cancelled) return
        setPollError('')
        updateOperation(operation)
        if (operation.terminal) {
          if (operation.status !== 'passed') requireCheck(operation.targetSummary.targetKey)
          return
        }
      } catch (error) {
        if (cancelled) return
        setPollError(getActionErrorMessage(error, '刷新执行结果'))
        delay = 3000
      }
      timer = window.setTimeout(poll, delay)
    }
    timer = window.setTimeout(poll, 1500)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [writingId, client, updateOperation, requireCheck])

  const currentOperation = selectRecoverableDataPreparationOperation(operations, trackedId, profileKey, selectedTargetKey)
  const availability = resolveDataPreparationAvailability(summary, profileKey, selectedTargetKey)
  const needsCheck = Boolean(requiredChecks[selectedTargetKey])
  const canPrepare = customerScope.status === 'ready' && !availability.blockers.length && !hasActiveOperation &&
    !loading && !loadError && !needsCheck && !preparing && !executing
  const canExecute = canPrepare && currentOperation?.status === 'ready' &&
    !currentOperation.issues.some((issue) => issue.severity === 'blocked')
  const confirmOpen = Boolean(currentOperation?.status === 'ready' && confirmOperationId === currentOperation.id)
  const executionConfirmation = confirmOpen ? resolveDataPreparationExecutionConfirmation(currentOperation) : ''

  function closeConfirm() {
    setConfirmOperationId('')
  }

  function selectTarget(targetKey, recheck = false) {
    if (mutation.current) return
    if (targetKey === selectedTargetKey) {
      if (recheck) {
        patchQuery({ view: '', dataGuide: '' }, { preventScrollReset: true })
        refresh({ force: true, targetKey })
      }
      return
    }
    refreshAbort.current?.abort()
    setLoading(true)
    setTrackedId('')
    prepareIntent.current = null
    setActionError('')
    closeConfirm()
    if (recheck) pendingTargetCheck.current = targetKey
    patchQuery({
      [DEV_DATA_PREPARATION_TARGET_QUERY_KEY]: targetKey,
      ...(recheck ? { view: '', dataGuide: '' } : {}),
    }, { replace: !recheck })
  }

  function belongsToCurrentTarget() {
    return mounted.current && scenarioTarget(new URLSearchParams(window.location.search)) === selectedTargetKey
  }

  async function handlePrepare() {
    if (!canPrepare || mutation.current) return
    if (canExecute && !actionError) {
      setConfirmOperationId(currentOperation.id)
      return
    }
    mutation.current = true
    setPreparing(true)
    setActionError('')
    try {
      const intent = resolveDataPreparationPrepareIntent(prepareIntent.current, profileKey, selectedTargetKey)
      prepareIntent.current = intent
      const { operation } = await client.prepare(profileKey, selectedTargetKey, intent.idempotencyKey)
      if (!mounted.current) return
      updateOperation(operation)
      if (!belongsToCurrentTarget()) return
      setTrackedId(operation.id)
      prepareIntent.current = null
      if (operation.status === 'ready' && !operation.issues.some((issue) => issue.severity === 'blocked')) {
        setConfirmOperationId(operation.id)
      }
    } catch (error) {
      if (belongsToCurrentTarget()) setActionError(getActionErrorMessage(error, '准备手测数据'))
    } finally {
      mutation.current = false
      if (mounted.current) setPreparing(false)
    }
  }

  async function handleExecute() {
    if (!confirmOpen || !canExecute || mutation.current || executionConfirmation !== currentOperation.confirmationRequired) return
    mutation.current = true
    setExecuting(true)
    setActionError('')
    try {
      const { operation } = await client.execute(currentOperation.id, executionConfirmation)
      if (!mounted.current) return
      updateOperation(operation)
      if (operation.terminal && operation.status !== 'passed') requireCheck(operation.targetSummary.targetKey)
      if (belongsToCurrentTarget()) closeConfirm()
    } catch (error) {
      if (mounted.current) requireCheck(selectedTargetKey)
      if (belongsToCurrentTarget()) {
        closeConfirm()
        const recovery = '请先重新检查并核对执行记录。'
        const message = getActionErrorMessage(error, '补齐手测数据', { suffix: recovery })
        setActionError(message.includes(recovery) ? message : `${message} ${recovery}`)
      }
    } finally {
      mutation.current = false
      if (mounted.current) setExecuting(false)
    }
  }

  function selectView(view) {
    if (view === dataView) return
    const changes = { view: view === 'scope' ? '' : view }
    if (view === 'scope' && guideParam === 'coverage') changes.dataGuide = ''
    patchQuery(changes, { preventScrollReset: true })
  }

  return {
    actionError,
availability,
canPrepare,
canExecute,
confirmOpen,
    currentOperation,
customerScope,
    dataView,
    dataGuide,
executing,
executionConfirmation,
    handleExecute,
handlePrepare,
hasActiveOperation,
loading,
loadError,
    needsCheck,
pollError,
    preparing,
refresh,
selectedChainKey,
selectedTargetKey,
summary,
    closeConfirm,
    selectTarget: (value) => selectTarget(value),
    recheckTarget: (value) => selectTarget(value, true),
    operationId: searchParams.get('dataReceipt'),
    recordTarget: searchParams.get('dataRecordTarget') || '',
    selectDataView: selectView,
    selectDataGuide: (value) => patchQuery({ view: '', dataGuide: value }, { preventScrollReset: true }),
    selectReceipt: (value) => patchQuery({ view: 'receipts', dataReceipt: value, dataEvent: '' }, { preventScrollReset: true }),
    selectRecordTarget: (value) => patchQuery({ dataRecordTarget: value }, { replace: true, preventScrollReset: true }),
    setSelectedChainKey: (value) => {
      if (value !== selectedChainKey) patchQuery({ planChain: value })
    },
  }
}

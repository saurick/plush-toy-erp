import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DEV_TESTING_AVAILABLE_ACTIONS,
  createDevTestingOperationClient,
  isDevTestingOperationActive,
} from '../config/devTestingOperation.mjs'

export const EMPTY_TESTING_OPERATIONS = Object.freeze(Object.fromEntries(
  DEV_TESTING_AVAILABLE_ACTIONS.map(({ key }) => [key, null])
))

export default function useDevTestingOperations({ client } = {}) {
  const testingSummaryRequestSequence = useRef(0)
  const handledTestingTerminals = useRef(new Set())
  const testingOperationClient = useMemo(
    () => client || createDevTestingOperationClient(),
    [client]
  )
  const [testingSummaryReloadKey, setTestingSummaryReloadKey] = useState(0)
  const [testingSummary, setTestingSummary] = useState(null)
  const [testingSummaryError, setTestingSummaryError] = useState('')
  const testingOperations =
    testingSummary?.operations || EMPTY_TESTING_OPERATIONS
  const testingActiveOperations = Object.values(testingOperations).filter(
    isDevTestingOperationActive
  )
  const testingActiveOperationIds = testingActiveOperations
    .map((operation) => operation.id)
    .sort()
    .join(',')
  const testingHasActive = testingActiveOperations.length > 0
  const testingBusy = testingSummary?.busy || {
    active: false,
    kind: '',
    profile: '',
  }

  useEffect(() => {
    const controller = new AbortController()
    const requestSequence = testingSummaryRequestSequence.current + 1
    testingSummaryRequestSequence.current = requestSequence

    const loadTestingSummary = async () => {
      try {
        const nextSummary = await testingOperationClient.summary({
          signal: controller.signal,
        })
        if (
          controller.signal.aborted ||
          requestSequence !== testingSummaryRequestSequence.current
        ) {
          return
        }
        setTestingSummary(nextSummary)
        setTestingSummaryError('')
      } catch (_error) {
        if (
          controller.signal.aborted ||
          requestSequence !== testingSummaryRequestSequence.current
        ) {
          return
        }
        setTestingSummaryError('固定验证状态读取失败，请检查当前控制台服务。')
      }
    }

    loadTestingSummary()
    return () => controller.abort()
  }, [testingOperationClient, testingSummaryReloadKey])

  const handleTestingTerminal = useCallback((operation) => {
    if (!operation || isDevTestingOperationActive(operation)) return
    const terminalKey = `${operation.id}:${operation.revision}`
    if (handledTestingTerminals.current.has(terminalKey)) return
    handledTestingTerminals.current.add(terminalKey)
    setTestingSummaryReloadKey((current) => current + 1)
  }, [])

  useEffect(() => {
    if (!testingActiveOperationIds || testingSummaryError) return undefined
    const operationIds = testingActiveOperationIds.split(',')
    const controller = new AbortController()
    let timer = null

    const poll = async () => {
      try {
        const nextOperations = await Promise.all(
          operationIds.map((operationId) =>
            testingOperationClient.read(operationId, {
              signal: controller.signal,
            })
          )
        )
        if (controller.signal.aborted) return
        setTestingSummary((current) => {
          if (!current) return current
          const operations = { ...current.operations }
          for (const operation of nextOperations) {
            const previous = operations[operation.action]
            if (
              previous?.id === operation.id && previous.revision <= operation.revision
            ) {
              operations[operation.action] = operation
            }
          }
          return { ...current, operations }
        })
        setTestingSummaryError('')
        for (const operation of nextOperations) {
          handleTestingTerminal(operation)
        }
        if (nextOperations.some(isDevTestingOperationActive)) {
          timer = window.setTimeout(poll, 1200)
        }
      } catch (_error) {
        if (controller.signal.aborted) return
        setTestingSummaryError(
          '固定验证进度读取暂时失败，后台任务可能仍在执行。'
        )
      }
    }

    timer = window.setTimeout(poll, 800)
    return () => {
      controller.abort()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [handleTestingTerminal, testingActiveOperationIds, testingOperationClient, testingSummaryError])

  const reloadTestingSummary = useCallback(() => {
    setTestingSummaryError('')
    setTestingSummaryReloadKey((current) => current + 1)
  }, [])

  return {
    testingSummary,
    testingSummaryError,
    testingOperations,
    testingBusy,
    testingHasActive,
    reloadTestingSummary,
  }
}

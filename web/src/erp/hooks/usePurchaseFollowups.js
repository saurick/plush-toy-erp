import { useEffect, useState, useCallback } from 'react'
import useLatestRequestCoordinator from './useLatestRequestCoordinator.js'
import { listPurchaseFollowups } from '../api/masterDataOrderApi.mjs'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

export default function usePurchaseFollowups({ enabled, params }) {
  const begin = useLatestRequestCoordinator()
  const requestKey = JSON.stringify(params)
  const [state, setState] = useState({
    key: '',
    board: null,
    loading: false,
    error: '',
  })
  const reload = useCallback(async () => {
    const request = begin('purchase-followup')
    if (!enabled) {
      request.finish()
      return null
    }
    setState({ key: requestKey, board: null, loading: true, error: '' })
    try {
      const board = await listPurchaseFollowups(JSON.parse(requestKey), { signal: request.signal })
      if (!request.isCurrent()) return null
      setState({ key: requestKey, board, loading: false, error: '' })
      return true
    } catch (error) {
      if (!request.isCurrent() || isRpcAbortError(error)) return null
      setState({
        key: requestKey,
        board: null,
        loading: false,
        error: getActionErrorMessage(error, '加载采购跟进'),
      })
      return false
    } finally {
      request.finish()
    }
  }, [begin, enabled, requestKey])
  useEffect(() => { reload() }, [reload])
  return {
    ...state,
    board: state.key === requestKey ? state.board : null,
    error: state.key === requestKey ? state.error : '',
    loading: enabled && (state.key !== requestKey || state.loading),
    reload,
  }
}

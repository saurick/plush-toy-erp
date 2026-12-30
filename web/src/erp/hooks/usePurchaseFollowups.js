import { useEffect, useState, useCallback } from 'react'
import useLatestRequestCoordinator from './useLatestRequestCoordinator.js'
import { listPurchaseFollowups } from '../api/masterDataOrderApi.mjs'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

export default function usePurchaseFollowups({ enabled, params, profile }) {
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
      // 再次进入时等候本次读取，旧行不能短暂恢复操作或消耗返回定位。
      setState({ key: '', board: null, loading: false, error: '' })
      request.finish()
      return null
    }
    setState({ profile, key: requestKey, board: null, loading: true, error: '' })
    try {
      const board = await listPurchaseFollowups(JSON.parse(requestKey), { signal: request.signal })
      if (!request.isCurrent()) return null
      setState({ profile, key: requestKey, board, loading: false, error: '' })
      return true
    } catch (error) {
      if (!request.isCurrent() || isRpcAbortError(error)) return null
      setState({
        profile,
        key: requestKey,
        board: null,
        loading: false,
        error: getActionErrorMessage(error, '读取采购与收货明细'),
      })
      return false
    } finally {
      request.finish()
    }
  }, [begin, enabled, requestKey, profile])
  useEffect(() => { reload() }, [reload])
  return {
    ...state,
    board: enabled && state.profile === profile && state.key === requestKey ? state.board : null,
    error: enabled && state.profile === profile && state.key === requestKey ? state.error : '',
    loading: enabled && (state.profile !== profile || state.key !== requestKey || state.loading),
    reload,
  }
}

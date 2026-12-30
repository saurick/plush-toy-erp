import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { listMySessions, revokeOtherSessions } from '@/common/api/accountSessions.mjs'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth.js'
import { getActionErrorMessage } from '@/common/utils/errorMessage.js'
import { isMutationResultUnknown } from '../../utils/mutationAttempt.mjs'

export default function useMobileLoginSessions(accountID, inspecting) {
  const revision = useRef(0)
  const [state, setState] = useState(null)
  const verifiedToken = useRef(null)
  const writing = useRef(false)
  const [saving, setSaving] = useState(false)
  const [outcome, setOutcome] = useState(null)

  const refresh = useCallback(async () => {
    if (!accountID || writing.current) return
    const token = getToken(AUTH_SCOPE.ADMIN)
    const request = ++revision.current
    const current = () => request === revision.current && token === getToken(AUTH_SCOPE.ADMIN)
    const sameSession = token && verifiedToken.current === token
    setState((previous) => ({
      accountID,
      refreshing: true,
      sessions: sameSession && previous?.accountID === accountID ? previous.sessions : undefined,
    }))
    try {
      const sessions = await listMySessions()
      if (!current()) return
      verifiedToken.current = token
      setState({ accountID, sessions, request })
    } catch (error) {
      if (!current()) return
      if (isReadAccessDenied(error)) verifiedToken.current = null
      setState((previous) => ({
        accountID,
        sessions: isReadAccessDenied(error) ? undefined : previous?.sessions,
        error: getActionErrorMessage(error, '读取登录设备'),
      }))
    }
  }, [accountID])

  useLayoutEffect(() => {
    setOutcome(null)
    setState(null)
    if (accountID) refresh()
    return () => { revision.current += 1 }
  }, [refresh, accountID, inspecting])

  useEffect(() => {
    if (!accountID) return undefined
    const resume = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [accountID, refresh])

  const data = state?.accountID === accountID ? state : null
  const sessions = verifiedToken.current === getToken(AUTH_SCOPE.ADMIN) ? data?.sessions : undefined
  const verified = Boolean(sessions && data.request === revision.current)
  const revoke = async () => {
    if (writing.current || !inspecting || !verified || data.request !== revision.current ||
      verifiedToken.current !== getToken(AUTH_SCOPE.ADMIN) || !(sessions?.length > 1)) return false
    writing.current = true
    setSaving(true)
    setOutcome(null)
    const token = getToken(AUTH_SCOPE.ADMIN)
    const request = ++revision.current
    const current = () => request === revision.current && token === getToken(AUTH_SCOPE.ADMIN)
    try {
      const count = await revokeOtherSessions()
      if (!current()) return false
      setOutcome({ message: count ? `已退出 ${count} 个其他登录，本次登录已保留。` : '已无其他有效登录。' })
    } catch (error) {
      if (!current()) return false
      setOutcome({
        warning: true,
        message: isMutationResultUnknown(error)
          ? '未能确认退出结果，请核对最新的登录列表。'
          : getActionErrorMessage(error, '退出其他登录'),
      })
    } finally {
      writing.current = false
      setSaving(false)
      // 无论响应是否送达，都以重新读取的登录为准，不按旧列表推断哪些登录已退出。
      if (current()) {
        verifiedToken.current = null
        refresh()
      }
    }
    return true
  }
  return { sessions, verified, error: data?.error, loading: !data || Boolean(data.refreshing), refresh, saving, outcome, revoke }
}

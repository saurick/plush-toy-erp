import { useLayoutEffect, useRef, useState } from 'react'
import { sameRecordVersion } from '../utils/businessListSelection.mjs'

// 预检可以被换行或刷新中断。旧请求返回时不能关掉新请求的忙碌状态。
export default function useSelectionPrecheck(record, customerKey, blocked) {
  const pending = useRef(null)
  const [checking, setChecking] = useState(false)
  useLayoutEffect(() => {
    setChecking(false)
    return () => { pending.current = null }
  }, [record?.id, record?.version, customerKey, blocked])

  function begin() {
    if (blocked || pending.current || !record?.id) return null
    const token = {}
    pending.current = token
    setChecking(true)
    return {
      current: () => pending.current === token,
      accepts: (result) => pending.current === token && sameRecordVersion(record, result),
      finish() {
        if (pending.current !== token) return
        pending.current = null
        setChecking(false)
      },
    }
  }
  return { checking, begin }
}

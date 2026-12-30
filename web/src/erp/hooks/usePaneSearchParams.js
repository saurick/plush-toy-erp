import { useCallback, useLayoutEffect, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'

// 连续操作可能早于路由渲染。每栏独立保留最后一次写入，前进和返回时以路由为准。
export default function usePaneSearchParams() {
  const location = useLocation()
  const [params, navigate] = useSearchParams()
  const latest = useRef(location.search)
  useLayoutEffect(() => {
    latest.current = location.search
  }, [location.key, location.search])
  const read = useCallback(() => new URLSearchParams(latest.current), [])
  const update = useCallback((value, options) => {
    const next = new URLSearchParams(typeof value === 'function' ? value(read()) : value)
    latest.current = next.toString()
    navigate(next, options)
  }, [navigate, read])
  return [params, update, read]
}

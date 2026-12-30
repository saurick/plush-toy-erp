import React, { useCallback, useMemo, useState } from 'react'
import { Alert, Button, Space } from 'antd'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'

import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'

const EMPTY_ROWS = []

export function useOrderQueryScope(profile, id, sourceOnly, params, pagination, keyword, search, sort) {
  const identity = useMemo(() => adminAccessRequestIdentity(profile), [profile])
  const source = `${identity}/${id || ''}/${sourceOnly ? 'task' : 'list'}`
  return useMemo(() => ({
    params,
    pagination,
    source,
    keyword,
    search,
    sort,
    key: JSON.stringify([source, params, pagination]),
  }), [params, pagination, source, keyword, search, sort])
}

// Keep the last successful scope with its rows. A failed request never adopts them.
export function failedOrderQuery(previous, scope, error, action) {
  const denied = isReadAccessDenied(error)
  const keep = !denied && previous && previous.source === scope.source
  return {
    previous: keep ? previous : null,
    message: getPageLoadErrorMessage(error, action),
    changed: Boolean(keep && previous.key !== scope.key),
  }
}

// 只有同一权限和来源下的上次结果可以留在屏幕上，失败或换条件时不参与办理。
export function useBusinessQuerySnapshot(profile, source, params, pagination, loading) {
  const scope = useOrderQueryScope(profile, source, false, params, pagination)
  const [result, setResult] = useState(null)
  const commit = useCallback(({ records, total }) => {
    setResult({ scope, records, total, failure: null })
  }, [scope])
  const fail = useCallback((error, action) => {
    setResult((previous) => {
      const failure = failedOrderQuery(previous?.scope, scope, error, action)
      return failure.previous ? { ...previous, failure } : { failedSource: scope.source, failure }
    })
  }, [scope])
  const page = result?.scope?.source === scope.source ? result : null
  const queryFailure = result?.failedSource === scope.source ? result.failure : page?.failure
  return {
    commit,
    fail,
    records: page?.records ?? EMPTY_ROWS,
    total: page?.total ?? 0,
    displayedPagination: page?.scope.pagination ?? pagination,
    queryFailure,
    blocked: loading || Boolean(queryFailure) || page?.scope.key !== scope.key,
  }
}

export default function OrderQueryFeedback({ failure, loading, onRetry, onRestore }) {
  if (!failure) return null
  const { previous, changed } = failure
  const label = previous?.params.keyword ? `“${previous.params.keyword}”` : '原条件'
  return (
    <Alert
      type="error"
      showIcon
      message={failure.message}
      description={previous && (changed
        ? `下方是上次${label}第 ${previous.pagination.current} 页的结果，仅供查看，已暂停记录操作。`
        : '刷新未完成，已保留上次结果，重新查询后可继续办理。')}
      action={
        <Space wrap>
          <Button loading={loading} onClick={onRetry}>重新查询</Button>
          {changed && onRestore && <Button disabled={loading} onClick={() => onRestore(previous)}>恢复上次条件</Button>}
        </Space>
      }
    />
  )
}

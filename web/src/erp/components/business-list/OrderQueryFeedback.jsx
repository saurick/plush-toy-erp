import React, { useMemo } from 'react'
import { Alert, Button, Space } from 'antd'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'

import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'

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
          {changed && <Button disabled={loading} onClick={() => onRestore(previous)}>恢复上次条件</Button>}
        </Space>
      }
    />
  )
}

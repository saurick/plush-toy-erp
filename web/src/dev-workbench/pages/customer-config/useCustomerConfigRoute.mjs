import { useEffect, useMemo, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  buildCustomerConfigDevOverviewFromSearch,
  DEV_CUSTOMER_CONFIG_QUERY_KEY,
} from '../../config/devCustomerConfig.mjs'
import {
  customerConfigTaskSearch,
  DETAIL_RELATIONS,
  REVIEW_FIELDS,
  REVIEW_FLOW,
  REVIEW_TASK,
  REVIEW_IMPACT,
  REVIEW_EXTENSIONS,
  resolveCustomerConfigLocation,
} from './navigation.mjs'

export function useCustomerConfigRoute() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const search = params.toString()
  const route = useMemo(() => resolveCustomerConfigLocation(search), [search])
  const lastImpactSection = useRef(REVIEW_IMPACT)
  const customerSearch = new URLSearchParams(
    params.getAll(DEV_CUSTOMER_CONFIG_QUERY_KEY).map((value) => [DEV_CUSTOMER_CONFIG_QUERY_KEY, value])
  ).toString()
  const overview = useMemo(
    () => buildCustomerConfigDevOverviewFromSearch(customerSearch),
    [customerSearch]
  )
  useEffect(() => {
    if (route.canonicalSearch !== search) {
      setParams(route.canonicalSearch, { replace: true, state })
    }
  }, [route.canonicalSearch, search, setParams, state])

  const update = (key, value, options) => {
    const next = new URLSearchParams(search)
    // 显式搜索或换范围结束字段直达，避免原定位行绕过新条件。
    if (key === 'fieldScope' || key === 'fieldQuery') next.delete('field')
    if (value) next.set(key, value)
    else next.delete(key)
    const normalized = resolveCustomerConfigLocation(next).canonicalSearch
    if (normalized !== search) setParams(normalized, { ...options, state })
  }
  const selectSection = (section) => {
    const next = customerConfigTaskSearch(search, REVIEW_TASK, section)
    if (next !== search) setParams(next, { state })
  }
  return {
    ...route,
    overview,
    selectSection,
    selectView: (view) => {
      if (route.activeSection !== REVIEW_EXTENSIONS) lastImpactSection.current = route.activeSection
      selectSection(view === REVIEW_EXTENSIONS ? REVIEW_EXTENSIONS : lastImpactSection.current)
    },
    navigate: (task) => selectSection(task === REVIEW_TASK ? REVIEW_FIELDS : task),
    selectCustomer: (key) => {
      const next = new URLSearchParams(search)
      next.set('customer', key)
      lastImpactSection.current = REVIEW_IMPACT
      next.delete('release')
      next.delete('field')
      next.delete('fieldQuery')
      next.delete('origin')
      next.delete('item')
      next.delete('scope')
      if (next.get('baseline') === key) next.delete('baseline')
      setParams(next, { state })
    },
    selectImpact: (changes) => {
      const next = new URLSearchParams(search)
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      setParams(resolveCustomerConfigLocation(next).canonicalSearch, { replace: true, state, preventScrollReset: true })
    },
    selectBaseline: (key) => update('baseline', key),
    selectReviewChain: (key, step) => {
      const next = new URLSearchParams(search)
      next.set('reviewChain', key)
      if (step) next.set('reviewStep', step)
      else next.delete('reviewStep')
      setParams(resolveCustomerConfigLocation(next).canonicalSearch, { state, preventScrollReset: true })
    },
    selectReviewStep: (key) => update('reviewStep', key, { preventScrollReset: true }),
    selectFieldScope: (scope) => update('fieldScope', scope, { replace: true }),
    searchFields: (query) => update('fieldQuery', query, { replace: true }),
    selectField: (field, section = route.activeSection) => {
      const next = new URLSearchParams(customerConfigTaskSearch(search, REVIEW_TASK, section))
      if (section === REVIEW_FLOW) next.set('detail', DETAIL_RELATIONS)
      if (field) next.set('field', field)
      else next.delete('field')
      if (next.toString() !== search) setParams(next, { state })
    },
    selectDetail: (detail) => update('detail', detail, { replace: true }),
    selectReleaseBatch: (batch, options) => update('release', batch, options),
  }
}

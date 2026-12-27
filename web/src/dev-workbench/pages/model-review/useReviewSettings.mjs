import { useMemo } from 'react'
import {
  buildCustomerConfigDevOverviewFromSearch,
  resolveDevCustomerConfigPackage,
} from '../../config/devCustomerConfig.mjs'
import { reviewSettings } from '../../config/devModelReview.mjs'

export function useReviewSettings(customer = '') {
  const overview = useMemo(() => buildCustomerConfigDevOverviewFromSearch(customer), [customer])
  const settings = useSettingsForOverview(overview)
  return { overview, settings }
}

export function useSettingsForOverview(overview) {
  return useMemo(
    () =>
      overview.status === 'ready'
        ? reviewSettings(
            overview.customerPackageSummary,
            resolveDevCustomerConfigPackage(overview.customerKey).packageConfig.customerPackage.roleProfiles
          )
        : [],
    [overview]
  )
}

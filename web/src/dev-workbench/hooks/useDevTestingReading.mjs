import { createContext, useContext } from 'react'
import { useSearchParams } from 'react-router-dom'

export const DevTestingReadingContext = createContext(null)

export function useDevTestingReading() {
  return useContext(DevTestingReadingContext)
}

export function useDevTestingReportSearch() {
  const reading = useDevTestingReading()
  const route = useSearchParams()
  return reading || route
}

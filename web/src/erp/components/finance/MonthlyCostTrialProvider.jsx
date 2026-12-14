import React, { createContext, useContext, useMemo, useState } from 'react'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { isReviewMonth } from '../../utils/monthlyCostTrial.mjs'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'

const MonthlyCostTrialContext = createContext(null)
const emptyTrials = []

export default function MonthlyCostTrialProvider({ children }) {
  const [trialsByMonth, setTrialsByMonth] = useState({})
  const value = useMemo(() => ({
    trialsByMonth,
    applyTrial(month, trial) {
      setTrialsByMonth((current) => {
        const trials = current[month] || emptyTrials
        const next = trials.some(({ id }) => id === trial.id)
          ? trials.map((item) => item.id === trial.id ? trial : item)
          : [...trials, trial]
        return { ...current, [month]: next }
      })
    },
    removeTrial(month, id) {
      setTrialsByMonth((current) => ({
        ...current,
        [month]: (current[month] || emptyTrials).filter((trial) => trial.id !== id),
      }))
    },
  }), [trialsByMonth])
  return (
    <MonthlyCostTrialContext.Provider value={value}>
      {children}
    </MonthlyCostTrialContext.Provider>
  )
}

export function useMonthlyCostTrial() {
  const { trialsByMonth, applyTrial, removeTrial } = useContext(MonthlyCostTrialContext)
  const [params, setParams] = useBusinessSearchParams()
  const requested = params.get('month')
  const month = isReviewMonth(requested) ? requested : currentBusinessDate().slice(0, 7)
  return {
    month,
    trials: trialsByMonth[month] || emptyTrials,
    applyTrial,
    removeTrial,
    selectMonth(next) {
      if (!isReviewMonth(next) || next === month) return
      setParams((current) => {
        const updated = new URLSearchParams(current)
        updated.set('month', next)
        return updated
      })
    },
  }
}

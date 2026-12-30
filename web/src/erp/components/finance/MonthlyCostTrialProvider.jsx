import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { listCostReviews } from '../../api/productionOrderApi.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { isReviewMonth } from '../../utils/monthlyCostTrial.mjs'
import { canReviewCosts, loadMonthlyReviews, trialFromCost } from '../../utils/productionCost.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'

const MonthlyCostTrialContext = createContext(null)
const emptyMonth = { saved: [], edits: new Map() }

export default function MonthlyCostTrialProvider({ children }) {
  const [{ months, epoch }, setCache] = useState({ months: {}, epoch: 0 })
  const begin = useLatestRequestCoordinator()
  const accessEpoch = useRef(0)
  const update = useCallback((month, change) => {
    setCache((current) => ({
      ...current,
      months: { ...current.months, [month]: change(current.months[month] || emptyMonth, current.epoch) },
    }))
  }, [])

  // 全仓读取权对账号生效。历史、试算与列表任一读取被拒，都要撤下其他月份和分栏的旧金额。
  const revoke = useCallback((expected) => {
    if (accessEpoch.current !== expected) return
    const next = expected + 1
    accessEpoch.current = next
    setCache((current) => ({
      epoch: next,
      months: Object.fromEntries(Object.entries(current.months).map(([key, state]) => [key, {
        restricted: true,
        status: 'denied',
        saved: [],
        edits: new Map([...state.edits].filter(([, row]) => row && !row.costReceipt)),
      }])),
    }))
  }, [])

  // 弹窗和手动试算沿用发起时的权限状态，跨月旧请求不能在权限恢复后再次撤销新版。
  const denyRead = useCallback(() => revoke(epoch), [epoch, revoke])
  const load = useCallback(async (month) => {
    const expected = accessEpoch.current
    // 同一月份再次进入或手动刷新时，旧请求不能盖过新版本。
    const req = begin(month)
    update(month, (state) => ({ ...state, status: 'loading', error: '' }))
    try {
      const saved = await loadMonthlyReviews(month, listCostReviews, req.signal)
      if (!req.isCurrent() || accessEpoch.current !== expected) return null
      update(month, (state, active) => {
        if (active !== expected || state.status !== 'loading') return state
        // 分页期间本会话也可能带回或保存了更新的版本。
        const latest = new Map(saved.map((trial) => [trial.id, trial]))
        for (const trial of state.saved) {
          if ((latest.get(trial.id)?.costReceipt.revision ?? 0) < trial.costReceipt.revision) {
            latest.set(trial.id, trial)
          }
        }
        return { ...state, saved: [...latest.values()], status: 'ready', restricted: false }
      })
      return true
    } catch (error) {
      if (!req.isCurrent() || accessEpoch.current !== expected) return null
      if (isSourceActionPermissionDenied(error)) {
        revoke(expected)
      } else {
        update(month, (state, active) => active !== expected || state.status !== 'loading' ? state : ({
          ...state,
          status: 'failed',
          error: getPageLoadErrorMessage(error, '查询成本核对记录'),
        }))
      }
      return false
    } finally {
      req.finish()
    }
  }, [begin, update, revoke])

  const value = useMemo(() => ({
    months,
    epoch,
    denyRead,
    load,
    applyTrial(month, trial) {
      update(month, (state, active) => epoch !== active || (state.restricted && trial.costReceipt)
        ? state : { ...state, edits: new Map(state.edits).set(trial.id, trial) })
    },
    mergeCostReceipt(month, record) {
      if (month !== record.period) return
      const trial = trialFromCost(record)
      update(month, (state, active) => {
        if (active !== epoch || state.restricted) return state
        const saved = new Map(state.saved.map((item) => [item.id, item]))
        if (saved.get(trial.id)?.costReceipt.revision > record.revision) return state
        saved.set(trial.id, trial)
        const edits = new Map(state.edits)
        edits.delete(trial.id)
        return { ...state, saved: [...saved.values()], edits }
      })
    },
    removeTrial(month, id) {
      // 仅移出本次试算，月末检查仍按完整的已保存清单计数。
      update(month, (state) => ({ ...state, edits: new Map(state.edits).set(id, null) }))
    },
  }), [months, epoch, denyRead, load, update])
  return (
    <MonthlyCostTrialContext.Provider value={value}>
      {children}
    </MonthlyCostTrialContext.Provider>
  )
}

export function useMonthlyCostTrial(adminProfile, visible = true) {
  const { months, epoch, denyRead, load, applyTrial, mergeCostReceipt, removeTrial } = useContext(MonthlyCostTrialContext)
  const [params, setParams] = useBusinessSearchParams()
  const requested = params.get('month')
  const month = isReviewMonth(requested) ? requested : currentBusinessDate().slice(0, 7)
  const { saved, edits, status, restricted, error } = months[month] || emptyMonth
  const enabled = visible && canReviewCosts(adminProfile)
  const allowed = enabled && status === 'ready'
  useEffect(() => {
    if (enabled) load(month)
  }, [enabled, load, month])
  const retry = useCallback(() => load(month), [load, month])
  const trials = useMemo(() => {
    const merged = new Map(allowed ? saved.map((trial) => [trial.id, trial]) : [])
    for (const [id, edit] of edits) {
      if (!edit) {
        merged.delete(id)
        continue
      }
      if (!allowed && edit.costReceipt) continue
      // 手工试算保留原始依据，不能把更新的核对版号套在旧金额上。
      const latest = merged.get(id)
      merged.set(id, {
        ...edit,
        latestRevision: latest?.costReceipt.revision,
        sourceChanged: latest?.sourceChanged ?? edit.sourceChanged,
      })
    }
    return [...merged.values()]
  }, [allowed, saved, edits])
  return {
    month,
    epoch,
    denyRead,
    trials,
    saved: allowed ? saved : emptyMonth.saved,
    reviewsReady: allowed,
    restricted: enabled && Boolean(restricted),
    loading: enabled && (!status || status === 'loading'),
    error: enabled && error,
    retry: enabled ? retry : null,
    applyTrial,
    mergeCostReceipt,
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

export function resolveBusinessActionAvailability({
  authorized = false,
  selected = false,
  relevant = true,
  completed = false,
  applicable = true,
  busy = false,
  selectionReason = '请先选择一条记录',
  unavailableReason = '当前记录状态暂不支持此操作',
  busyReason = '当前操作完成后可继续',
} = {}) {
  if (!authorized) {
    return {
      visible: false,
      disabled: true,
      disabledReason: '',
    }
  }

  if (!selected) {
    return {
      visible: true,
      disabled: true,
      disabledReason: selectionReason,
    }
  }

  if (!relevant || completed || !applicable) {
    return {
      visible: true,
      disabled: true,
      disabledReason: unavailableReason,
    }
  }

  if (busy) {
    return {
      visible: true,
      disabled: true,
      disabledReason: busyReason,
    }
  }

  return {
    visible: true,
    disabled: false,
    disabledReason: '',
  }
}

export function resolveBusinessLifecycleActions({
  actions = [],
  selected = false,
  busy = false,
  hasPermission = () => false,
  canRun = () => false,
  isPrimary = (action) => action?.danger !== true && action?.key !== 'cancel',
  selectionReason = '请先选择一条记录',
  busyReason = '当前操作完成后可继续办理',
  getUnavailableReason = (action) =>
    `当前记录状态不能${action?.label || '执行此操作'}`,
} = {}) {
  const authorizedActions = actions.filter((action) => hasPermission(action))
  const availableActions = selected
    ? authorizedActions.filter((action) => canRun(action))
    : []
  // Lifecycle predicates describe legal transitions, independently of transient loading.
  const primaryAction =
    authorizedActions.find((action) => isPrimary(action)) || null
  const secondaryActions = authorizedActions.filter(
    (action) => action.key !== primaryAction?.key
  )
  const actionStates = Object.fromEntries(
    authorizedActions.map((action) => {
      const available = selected && canRun(action)
      const unavailableReason =
        getUnavailableReason(action) ||
        `当前记录状态不能${action?.label || '执行此操作'}`
      const disabledReason = !selected
        ? selectionReason
        : !available
          ? unavailableReason
          : busy
            ? busyReason
            : ''
      return [
        action.key,
        {
          available,
          disabled: !available || busy,
          disabledReason,
        },
      ]
    })
  )

  return {
    hasCapability: authorizedActions.length > 0,
    showPrimarySlot: Boolean(primaryAction),
    authorizedActions,
    availableActions,
    primaryAction,
    secondaryActions,
    actionStates,
  }
}

const INLINE_ACTION_LIMIT = 10
const INLINE_GROUP_LIMITS = Object.freeze({
  collaboration: 1,
  business: 4,
  query: 3,
  output: 2,
  lifecycle: 2,
  other: 0,
})

// 先确定宽屏下的固定入口。组合按钮占用实际按钮数，保留或收纳时不拆开。
function inlineCandidates(actions, buttonCounts) {
  const used = new Map()
  let total = 0
  return actions
    .filter((item) => !item.moreOnly)
    .sort((left, right) =>
      Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) ||
      (right.score ?? 0) - (left.score ?? 0) ||
      left.index - right.index
    )
    .filter((item) => {
      const group = item.group ?? 'business'
      const limit = INLINE_GROUP_LIMITS[group] ?? INLINE_GROUP_LIMITS.other
      const count = buttonCounts[item.index] || 1
      const next = (used.get(group) || 0) + count
      if (next > limit || total + count > INLINE_ACTION_LIMIT) return false
      used.set(group, next)
      total += count
      return true
    })
}

export function selectStableBusinessActionIndexes(
  descriptors = [],
  { availableWidth = Infinity, moreWidth = 0, gap = 8, groupGap = gap, groupMinWidths = {}, buttonCounts = {} } = {}
) {
  const allActions = descriptors.filter((item) => item?.actionable && item.width > 0)
  const candidates = inlineCandidates(allActions, buttonCounts)
  const grouped = new Set(allActions.map((item) => item.group || '')).size > 1
  const widthOf = (items) => {
    const widths = new Map()
    for (const item of items) {
      const key = item.group || ''
      widths.set(key, (widths.has(key) ? widths.get(key) + gap : 0) + item.width)
    }
    return [...widths].reduce((total, [key, width]) => total +
      Math.max(width, grouped ? groupMinWidths[key] || 0 : 0), 0) +
      Math.max(0, widths.size - 1) * groupGap
  }
  if (candidates.length === allActions.length && widthOf(allActions) <= availableWidth) {
    return allActions.map((item) => item.index)
  }

  // 更多入口本身也占宽度。缩窄时仅从宽屏候选中选取，避免低优先级按钮补位。
  const selected = []
  for (const item of candidates) {
    const nextWidth = widthOf([...selected, item]) + gap + moreWidth
    if (item.pinned || nextWidth <= availableWidth) selected.push(item)
  }
  return selected.map((item) => item.index)
}

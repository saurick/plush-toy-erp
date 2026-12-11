import { useEffect, useRef, useState } from 'react'

const searchText = (value) => String(value ?? '')
const submittedText = (value) => searchText(value).trim()

// Acknowledging a submitted query must not overwrite newer, unsubmitted typing.
export default function useSubmittedSearch({ value = '', initialDraft, onSearch, onFilter, resetKey, submitOnClear = false }) {
  const normalize = onFilter ? searchText : submittedText
  const [draft, setDraft] = useState(() => String(initialDraft ?? value ?? ''))
  const composing = useRef(false)
  const submitted = useRef(normalize(value))
  const pending = useRef()
  const previousResetKey = useRef(resetKey)
  const previousValue = useRef(value)

  useEffect(() => {
    const next = String(value ?? '')
    const normalized = normalize(next)
    const reset = previousResetKey.current !== resetKey
    previousResetKey.current = resetKey
    if (!reset && previousValue.current === value) return
    previousValue.current = value
    if (
      !reset &&
      pending.current !== undefined &&
      pending.current === normalized
    ) {
      pending.current = undefined
      setDraft((current) =>
        normalize(current) === normalized ? next : current
      )
      return
    }
    pending.current = undefined
    submitted.current = normalized
    composing.current = false
    setDraft(next)
  }, [value, resetKey, normalize])

  const commit = (next) => {
    const normalized = normalize(next)
    setDraft(normalized)
    if (normalized !== submitted.current) {
      submitted.current = normalized
      pending.current = normalized
      const notify = onFilter || onSearch
      notify?.(normalized)
    }
  }

  const updateDraft = (next, isComposing) => {
    if (!isComposing && (onFilter || (submitOnClear && !submittedText(next)))) {
      commit(next)
    } else {
      setDraft(next)
    }
  }

  return {
    value: draft,
    composing,
    onChange: (event) => {
      // Native search cancellation can omit compositionend; the next ordinary input ends it.
      if (event.nativeEvent?.isComposing === false) composing.current = false
      const next = event.currentTarget.value
      updateDraft(next, composing.current || event.nativeEvent?.isComposing)
    },
    onCompositionStart: () => {
      composing.current = true
    },
    onCompositionEnd: (event) => {
      composing.current = false
      updateDraft(event.currentTarget.value, false)
    },
    cancel: () => {
      const changed = draft !== submitted.current
      composing.current = false
      setDraft(submitted.current)
      return changed
    },
    clear: () => {
      composing.current = false
      commit('')
    },
    submit: (next, event) => {
      if (
        composing.current ||
        event?.nativeEvent?.isComposing ||
        event?.nativeEvent?.keyCode === 229
      ) {
        return false
      }
      commit(next)
      return true
    },
  }
}

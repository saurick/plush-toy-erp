import React, { forwardRef, useId, useState } from 'react'
import {
  ArrowLeftOutlined,
  CloseCircleFilled,
  SearchOutlined,
} from '@ant-design/icons'
import { Button, Input, Popover } from 'antd'
import useSubmittedSearch from '@/common/hooks/useSubmittedSearch'

function joinClassNames(...items) {
  return items.filter(Boolean).join(' ')
}

function isComposing(event) {
  return event?.nativeEvent?.isComposing || event?.nativeEvent?.keyCode === 229
}

export const SEARCH_ICON = <SearchOutlined aria-hidden="true" />

const SearchInput = forwardRef(
  (
    {
      allowClear = false,
      defaultValue,
      initialDraft,
      className = '',
      placeholder = '搜索关键词',
      searchHint,
      showSearchScope = true,
      onSearch,
      onFilter,
      onSubmitted,
      onCancel,
      showCancel = false,
      requireKeyword = false,
      resetKey,
      submitOnClear = false,
      ...restProps
    },
    ref
  ) => {
    const search = useSubmittedSearch({
      value: restProps.value ?? defaultValue,
      initialDraft,
      onSearch,
      onFilter,
      resetKey,
      submitOnClear,
    })
    const accessibleLabel = restProps['aria-label'] || searchHint || placeholder
    const title = restProps.title || undefined
    const hintID = useId()
    const [focused, setFocused] = useState(false)
    const hasSearchScope = Boolean(showSearchScope && searchHint && searchHint !== placeholder)
    const emptyKeyword = requireKeyword && !search.value.trim()
    const showHint = Boolean(
      hasSearchScope && focused && !restProps.disabled
    )
    const cancel = () => {
      const changed = search.cancel()
      setFocused(false)
      onCancel?.()
      return changed
    }
    const submit = (event) => {
      event?.stopPropagation()
      if (emptyKeyword) {
        if (!isComposing(event) && !search.composing.current) event?.preventDefault()
        return
      }
      if (!search.submit(search.value, event)) return
      if (event?.key === 'Enter') event.preventDefault()
      setFocused(false)
      onSubmitted?.(search.value.trim())
    }

    const input = (
      <Input
        {...restProps}
        value={search.value}
        onChange={search.onChange}
        role={restProps.role || (onFilter ? 'searchbox' : undefined)}
        onPressEnter={onFilter ? undefined : submit}
        suffix={
          <>
            {allowClear && (search.value || restProps.value) ? (
              <button
                type="button"
                className="ant-input-clear-icon erp-search-clear"
                aria-label="清除搜索"
                disabled={restProps.disabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={search.clear}
              >
                <CloseCircleFilled aria-hidden="true" />
              </button>
            ) : null}
            {onFilter ? null : (
              <Button
                icon={SEARCH_ICON}
                className="erp-icon-action erp-search-submit"
                type="primary"
                disabled={restProps.disabled || emptyKeyword}
                onMouseDown={(event) => event.preventDefault()}
                onClick={submit}
              >
                搜索
              </Button>
            )}
          </>
        }
        onCompositionStart={(event) => {
          search.onCompositionStart()
          restProps.onCompositionStart?.(event)
        }}
        onCompositionEnd={(event) => {
          search.onCompositionEnd(event)
          restProps.onCompositionEnd?.(event)
        }}
        ref={ref}
        allowClear={false}
        className={joinClassNames(
          'erp-search-input',
          onFilter ? 'erp-search-input--filter' : 'erp-search-input--submitted',
          className
        )}
        prefix={
          showCancel ? (
            <button
              type="button"
              className="erp-search-cancel"
              aria-label="取消搜索"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation()
                cancel()
              }}
            >
              <ArrowLeftOutlined aria-hidden="true" />
            </button>
          ) : SEARCH_ICON
        }
        placeholder={placeholder}
        aria-label={accessibleLabel}
        title={title}
        aria-describedby={
          showHint
            ? [restProps['aria-describedby'], hintID]
                .filter(Boolean)
                .join(' ')
            : restProps['aria-describedby']
        }
        onFocus={(event) => {
          setFocused(true)
          restProps.onFocus?.(event)
        }}
        onBlur={(event) => {
          setFocused(false)
          restProps.onBlur?.(event)
        }}
        onKeyDown={(event) => {
          if (search.composing.current || isComposing(event)) {
            if (event.key === 'Escape' || event.key === 'Enter') event.stopPropagation()
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            if (cancel() || onCancel) event.stopPropagation()
          }
          restProps.onKeyDown?.(event)
        }}
      />
    )

    if (!hasSearchScope) return input

    return (
      <Popover
        open={showHint}
        trigger={[]}
        placement="bottomLeft"
        transitionName=""
        autoAdjustOverflow={{ shiftX: true }}
        align={{ dynamicInset: false }}
        styles={{
          root: {
            // Constrain width while the trigger moves and the popup realigns.
            position: 'fixed',
            right: 0,
            width: 'fit-content',
            maxWidth: 'min(384px, calc(100vw - 64px))',
            pointerEvents: 'none',
          },
        }}
        content={
          <div id={hintID} style={{ overflowWrap: 'anywhere' }}>
            {searchHint}
          </div>
        }
      >
        {input}
      </Popover>
    )
  }
)

export default SearchInput

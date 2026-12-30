import React, { forwardRef, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import Select from '@/common/components/select/AppSelect'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { RpcErrorCode } from '@/common/consts/errorCodes.js'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { REFERENCE_RECORDS_CHANGED } from '../utils/referenceRecordChanges.mjs'
import { ReferenceRecordsContext } from './ReferenceRecordsContext.jsx'
import {
  createProductionOrderReferenceRequestGate,
  mergeProductionOrderReferenceOptions,
  nextProductionOrderReferencePage,
  PRODUCTION_ORDER_REFERENCE_PAGE_SIZE,
} from '../utils/productionOrderReferencePagination.mjs'

const RemoteReferenceSelectControl = forwardRef(
  (
    {
      referenceType,
      descriptor,
      readByIDs,
      unreadable,
      scopeKey,
      reportReadError,
      params = {},
      component: Component = Select,
      options: initialOptions = [],
      value,
      disabled,
      onOpenChange,
      onSearch,
      onRecords,
      mapOption,
      listHeight = 256,
      popupRender,
      emptyDescription = '暂无可选资料',
      filteredEmptyDescription = '没有符合条件的可选资料',
      ...props
    },
    ref
  ) => {
    const context = useContext(ReferenceRecordsContext)
    disabled = disabled || unreadable
    const readPage = descriptor.list
    const [options, setOptions] = useState([])
    const [selectedOptions, setSelectedOptions] = useState([])
    const [loading, setLoading] = useState(false)
    const [candidateError, setCandidateError] = useState(null)
    const [searchKeyword, setSearchKeyword] = useState('')
    const controlledOpen = props.open
    const state = useRef({
      gate: createProductionOrderReferenceRequestGate(),
      nextOffset: null,
      loading: false,
      keyword: '',
      inputKeyword: '',
      open: false,
    })
    const controller = useRef(null)
    const timer = useRef(null)
    const paramsKey = JSON.stringify(params)
    const callbacks = useRef(null)
    callbacks.current = {
      context,
      onRecords,
      scopeKey,
      mapOption: mapOption || descriptor.option,
      disabled,
      controlledOpen,
    }
    const accept = useCallback(
      (records) => {
        callbacks.current.context?.[referenceType]?.(records)
        callbacks.current.onRecords?.(records)
        return records.map((record) => ({
          ...callbacks.current.mapOption(record),
          record,
        }))
      },
      [referenceType]
    )
    const load = useCallback(
      async (keyword, offset, generation) => {
        state.current.loading = true
        setLoading(true)
        setCandidateError(null)
        const abort = new AbortController()
        controller.current = abort
        try {
          const data = await readPage(
            {
              ...(descriptor.active ? { active_only: true } : {}),
              ...JSON.parse(paramsKey),
              keyword,
              offset,
              limit: PRODUCTION_ORDER_REFERENCE_PAGE_SIZE,
            },
            { signal: abort.signal }
          )
          if (
            !state.current.gate.isCurrent(generation) ||
            callbacks.current.scopeKey !== scopeKey
          ) {
            return
          }
          if (
            !Array.isArray(data?.[referenceType]) ||
            data.offset !== offset ||
            data.limit !== PRODUCTION_ORDER_REFERENCE_PAGE_SIZE ||
            !Number.isSafeInteger(data.total) ||
            (data[referenceType].length === 0 && offset < data.total)
          ) {
            throw new Error('服务器返回的可选资料不完整，请重试')
          }
          const incoming = accept(data[referenceType])
          setOptions((current) =>
            offset === 0
              ? incoming
              : mergeProductionOrderReferenceOptions(current, incoming)
          )
          state.current.nextOffset = nextProductionOrderReferencePage({
            ...data,
            options: incoming,
          })
        } catch (error) {
          if (
            !isRpcAbortError(error) &&
            state.current.gate.isCurrent(generation)
          ) {
            setCandidateError(error)
          }
        } finally {
          if (state.current.gate.isCurrent(generation)) {
            state.current.loading = false
            setLoading(false)
          }
        }
      },
      [readPage, descriptor, referenceType, paramsKey, accept, scopeKey]
    )
    const search = useCallback(
      (keyword = '', debounce = true) => {
        clearTimeout(timer.current)
        controller.current?.abort()
        const generation = state.current.gate.next()
        state.current.keyword = keyword
        state.current.nextOffset = null
        state.current.loading = true
        setLoading(true)
        setCandidateError(null)
        setOptions([])
        timer.current = setTimeout(
          () => load(keyword, 0, generation),
          debounce && keyword ? 220 : 0
        )
      },
      [load]
    )
    callbacks.current.search = search
    useEffect(() => {
      const changed = ({ detail }) => {
        const { current } = callbacks
        const open = typeof current.controlledOpen === 'boolean'
          ? current.controlledOpen : state.current.open
        if (
          detail?.referenceType === referenceType &&
          Number.isSafeInteger(detail.id) && detail.id > 0 &&
          !current.disabled && open
        ) {
          current.search(state.current.inputKeyword, false)
        }
      }
      window.addEventListener(REFERENCE_RECORDS_CHANGED, changed)
      return () => window.removeEventListener(REFERENCE_RECORDS_CHANGED, changed)
    }, [referenceType])
    useEffect(() => {
      const requestState = state.current
      requestState.gate.next()
      controller.current?.abort()
      clearTimeout(timer.current)
      requestState.loading = false
      requestState.inputKeyword = ''
      if (typeof callbacks.current.controlledOpen === 'boolean') requestState.open = false
      setLoading(false)
      setCandidateError(null)
      setSearchKeyword('')
      setOptions([])
      return () => {
        requestState.gate.next()
        controller.current?.abort()
        clearTimeout(timer.current)
      }
    }, [referenceType, paramsKey, disabled, scopeKey])
    const updateOpen = useCallback((open) => {
      if (state.current.open === open) return
      state.current.open = open
      // The input can receive text before the popup opens.
      if (open) search(state.current.inputKeyword)
      else {
        state.current.inputKeyword = ''
        setSearchKeyword('')
      }
    }, [search])
    useEffect(() => {
      if (typeof controlledOpen === 'boolean') updateOpen(controlledOpen && !disabled)
    }, [controlledOpen, disabled, updateOpen])
    // Lookup does not apply the active-only candidate filter: an existing source
    // can retain a disabled historical reference without making it a new choice.
    const selectionKey = JSON.stringify((Array.isArray(value) ? value : [value]).map(Number).filter((id) => id > 0))
    const selectedIDs = useMemo(() => JSON.parse(selectionKey), [selectionKey])
    const missingKey = JSON.stringify(selectedIDs.filter((id) =>
      !initialOptions.some((option) => Number(option.value) === id)))
    useEffect(() => {
      setSelectedOptions([])
      if (missingKey === '[]' || disabled) return undefined
      const abort = new AbortController()
      readByIDs(referenceType, JSON.parse(missingKey), { signal: abort.signal })
        .then((data) => {
          if (!abort.signal.aborted) {
            setSelectedOptions(accept(data[referenceType]))
          }
        })
        .catch((error) => {
          if (!isRpcAbortError(error) && !abort.signal.aborted) {
            reportReadError?.(error, '加载已选资料')
          }
        })
      return () => abort.abort()
    }, [readByIDs, reportReadError, referenceType, missingKey, disabled, accept, scopeKey])
    const displayOptions = useMemo(() => {
      const known = new Map(
        initialOptions.map((option) => [option.value, option])
      )
      return [
        ...initialOptions.filter((option) => !Number(option.value)),
        ...mergeProductionOrderReferenceOptions(
          options.map((option) => ({ ...option, ...known.get(option.value) })),
          unreadable ? selectedIDs.map((id) => ({ value: id, label: '已关联，暂无查看权限' })) : selectedOptions,
          initialOptions.filter((option) => selectedIDs.includes(Number(option.value)))
        ),
      ]
    }, [options, selectedOptions, initialOptions, selectedIDs, unreadable])
    const candidateDenied = candidateError?.code === RpcErrorCode.PERMISSION_DENIED
    const retryCandidates = useCallback(() => search(state.current.inputKeyword, false), [search])
    const clearCandidateSearch = () => {
      state.current.inputKeyword = ''
      setSearchKeyword('')
      search('', false)
      onSearch?.('')
    }
    const readFeedback = useMemo(() => candidateError ? (
      <Empty
        variant="compact"
        state={candidateDenied ? 'denied' : 'error'}
        description={getPageLoadErrorMessage(candidateError, '加载可选资料')}
        detail={candidateDenied ? '请联系管理员核对权限。' : undefined}
      >
        {!candidateDenied ? <Button onMouseDown={(event) => event.preventDefault()} onClick={retryCandidates}>重试读取</Button> : null}
      </Empty>
    ) : null, [candidateError, candidateDenied, retryCandidates])
    const hasCandidateOptions = displayOptions.length > 0
    const renderPopup = useCallback((menu) => {
      // 加载、搜索和空结果沿用候选列表高度，避免浮层重新选择展开方向。
      const content = (
        <div style={{ minHeight: listHeight }}>
          {candidateDenied ? readFeedback : (
            <>
              {candidateError && hasCandidateOptions ? (
                <Alert type="error" showIcon message="可选资料读取失败" description="已保留原有候选和当前输入。" action={<Button onMouseDown={(event) => event.preventDefault()} onClick={retryCandidates}>重试读取</Button>} />
              ) : null}
              {menu}
            </>
          )}
        </div>
      )
      return popupRender ? popupRender(content) : content
    }, [listHeight, popupRender, candidateDenied, readFeedback, candidateError, hasCandidateOptions, retryCandidates])
    return (
      <Component
        {...props}
        ref={ref}
        value={value}
        placeholder={unreadable ? '暂无查看权限' : props.placeholder}
        disabled={disabled}
        options={displayOptions}
        listHeight={listHeight}
        popupRender={renderPopup}
        loading={loading}
        searchValue={searchKeyword}
        notFoundContent={loading ? <Empty variant="compact" state="loading" description="正在读取可选资料…" /> : readFeedback || props.notFoundContent || (
          <Empty variant="compact" description={searchKeyword.trim() ? filteredEmptyDescription : emptyDescription}>
            {searchKeyword.trim() ? <Button onMouseDown={(event) => event.preventDefault()} onClick={clearCandidateSearch}>清除搜索</Button> : null}
          </Empty>
        )}
        showSearch
        filterOption={false}
        onOpenChange={(open) => {
          if (typeof controlledOpen !== 'boolean') updateOpen(open && !disabled)
          onOpenChange?.(open)
        }}
        onSearch={(keyword) => {
          state.current.inputKeyword = keyword
          setSearchKeyword(keyword)
          search(keyword)
          onSearch?.(keyword)
        }}
        onPopupScroll={(event) => {
          const target = event.currentTarget
          if (
            target.scrollHeight - target.scrollTop - target.clientHeight > 32 ||
            state.current.loading ||
            state.current.nextOffset === null
          ) {
            return
          }
          load(
            state.current.keyword,
            state.current.nextOffset,
            state.current.gate.next()
          )
        }}
      />
    )
  }
)

export default RemoteReferenceSelectControl

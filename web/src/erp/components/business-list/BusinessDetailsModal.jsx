import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RedoOutlined } from '@ant-design/icons'
import { Alert, Button, Spin } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'

import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import BusinessFormModal from './BusinessFormModal.jsx'
import DocumentStatusHistory from './DocumentStatusHistory.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import BusinessDetailsPagination, {
  BUSINESS_DETAILS_PAGE_SIZE,
} from './BusinessDetailsPagination.jsx'
import BusinessRowItemCards from './BusinessRowItemCards.jsx'
import BusinessRecordDetails from './BusinessRecordDetails.jsx'
import BusinessFormSection from './BusinessFormSection.jsx'
import BusinessDetailItemGroups from './BusinessDetailItemGroups.jsx'
import BusinessDetailsReading from './BusinessDetailsReading.jsx'

const EMPTY_LINE_ITEMS = Object.freeze([])

function normalizeLineItems(result) {
  const items = Array.isArray(result) ? result : result?.items
  if (!Array.isArray(items)) throw new Error('返回的明细数据无效')
  return items
}

function useBusinessLineItems(config, open, record) {
  const { items: embeddedItems, load: loadItems } = config || {}
  const [loadState, setLoadState] = useState({
    status: 'idle',
    items: EMPTY_LINE_ITEMS,
  })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(BUSINESS_DETAILS_PAGE_SIZE)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    setPage(1)
    setPageSize(BUSINESS_DETAILS_PAGE_SIZE)
    if (!open || !record) {
      setLoadState({ status: 'idle', items: EMPTY_LINE_ITEMS })
      return undefined
    }
    if (Array.isArray(embeddedItems)) {
      setLoadState({ status: 'success', record, items: embeddedItems })
      return undefined
    }
    if (typeof loadItems !== 'function') {
      setLoadState({ status: 'success', record, items: EMPTY_LINE_ITEMS })
      return undefined
    }

    const controller = new AbortController()
    setLoadState({ status: 'loading', record, items: EMPTY_LINE_ITEMS })
    Promise.resolve(loadItems(record, { signal: controller.signal }))
      .then(normalizeLineItems)
      .then((items) => {
        if (!controller.signal.aborted) {
          setLoadState({ status: 'success', record, items })
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted && !isRpcAbortError(error)) {
          setLoadState({ status: 'error', record, error, items: EMPTY_LINE_ITEMS })
        }
      })

    return () => controller.abort()
  }, [embeddedItems, loadItems, open, record, retryKey])

  const pageStart = (page - 1) * pageSize
  const pageItems = loadState.items.slice(pageStart, pageStart + pageSize)

  return {
    loadState,
    page,
    pageSize,
    changePage: (nextPage, nextPageSize) => {
      setPage(nextPage)
      setPageSize(nextPageSize)
    },
    pageStart,
    pageItems,
    updateItem: (patch) => setLoadState((previous) => {
      if (previous.record !== record || previous.status !== 'success') return previous
      return {
        ...previous,
        items: previous.items.map((item) => (item.id === patch.id ? { ...item, ...patch } : item)),
      }
    }),
    retry: () => setRetryKey((value) => value + 1),
  }
}

function BusinessLineItems({ config, record, state, contentRef }) {
  const {
    emptyDescription = '当前记录暂无明细',
    getItemFields,
    getItemKey,
    getItemLabel,
    getItemSummary,
    title = '完整明细',
  } = config
  const { loadState, pageItems, pageStart, retry } = state
  const grouped = typeof config.getItemGroup === 'function' && loadState.items.length > 1
  const sectionTitle = loadState.status === 'success' && loadState.items.length > 0
    ? `${title}（共 ${loadState.items.length} 条）`
    : title
  return (
    <BusinessFormSection
      title={sectionTitle}
      navigationTitle={title}
      sectionRef={contentRef}
      showHeading={!grouped}
      layout="content"
    >
      {loadState.status === 'success' && loadState.items.length === 0 ? (
        <Empty description={emptyDescription} />
      ) : null}
      {loadState.status === 'loading' || loadState.status === 'idle' ? (
        <div className="erp-business-detail-items__loading">
          <Spin size="small" />
          <span>正在加载明细…</span>
        </div>
      ) : null}
      {loadState.status === 'error' ? (
        <Alert
          action={
            <Button
              size="small"
              className="erp-business-retry-button"
              icon={<RedoOutlined aria-hidden="true" />}
              onClick={retry}
            >
              重试
            </Button>
          }
          message={getActionErrorMessage(loadState.error, '加载明细失败')}
          showIcon
          type="error"
        />
      ) : null}
      {loadState.status === 'success' && pageItems.length > 0 ? (
        grouped ? (
          <BusinessDetailItemGroups
            config={config}
            items={pageItems}
            record={record}
            startIndex={pageStart}
            title={sectionTitle}
            total={loadState.items.length}
          />
        ) : (
          <div className="erp-business-detail-items__items">
            <BusinessRowItemCards
              getItemFields={getItemFields}
              getItemKey={getItemKey}
              getItemLabel={getItemLabel}
              getItemSummary={getItemSummary}
              items={pageItems}
              record={record}
              startIndex={pageStart}
            />
          </div>
        )
      ) : null}
    </BusinessFormSection>
  )
}

export default function BusinessDetailsModal({
  children,
  extraActions,
  renderExtraActions,
  columns = [],
  description,
  descriptionInHelp = false,
  lineItems,
  onClose,
  open,
  record,
  renderAfterSummary,
  subview: providedSubview,
  documentType,
  documentNumber,
  summaryTitle = '单据信息',
  documentID = record?.id,
  title = '记录详情',
}) {
  const lineItemsState = useBusinessLineItems(lineItems, open, record)
  const lineItemsRef = useRef(null)
  const readingRef = useRef(null)
  const [navigation, setNavigation] = useState(null)
  const [detailFooterHeight, setDetailFooterHeight] = useState(0)
  const [historyKey, setHistoryKey] = useState(null)
  const identity = open && documentType && Number.isSafeInteger(documentID) && documentID > 0
    ? `${documentType}/${documentID}` : null
  useLayoutEffect(() => setHistoryKey(null), [identity])
  const subview = providedSubview || (identity && identity === historyKey ? {
    key: 'document-history',
    title: '状态记录',
    fitContent: true,
    content: <DocumentStatusHistory type={documentType} id={documentID} number={documentNumber} />,
    onBack: () => setHistoryKey(null),
  } : null)
  const openHistory = identity && !providedSubview ? (trigger) => {
    readingRef.current?.capturePosition(trigger)
    setDetailFooterHeight(trigger?.closest('.ant-modal-footer')?.offsetHeight || 0)
    setHistoryKey(identity)
  } : undefined
  const visibleTitle = subview ? `${title} · ${subview.title}` : title
  const actions = renderExtraActions
    ? renderExtraActions({
        items: lineItemsState.loadState.record === record ? lineItemsState.loadState.items : EMPTY_LINE_ITEMS,
        pageItems: lineItemsState.loadState.record === record ? lineItemsState.pageItems : EMPTY_LINE_ITEMS,
        updateItem: lineItemsState.updateItem,
        capturePosition: (trigger) => {
          readingRef.current?.capturePosition(trigger)
          setDetailFooterHeight(trigger?.closest('.ant-modal-footer')?.offsetHeight || 0)
        },
      })
    : extraActions
  const showPagination = lineItems && lineItemsState.loadState.status === 'success' &&
    lineItemsState.loadState.items.length > 0 &&
    (!navigation?.visibleSection || navigation.visibleSection === lineItemsRef.current?.id)
  const detailFooter = (
    <>
      {actions}
      {showPagination ? (
        <BusinessDetailsPagination
          current={lineItemsState.page}
          pageSize={lineItemsState.pageSize}
          total={lineItemsState.loadState.items.length}
          onChange={lineItemsState.changePage}
          contentRef={lineItemsRef}
        />
      ) : null}
      {openHistory ? (
        <Button key="history" onClick={(event) => openHistory(event.currentTarget)}>状态记录</Button>
      ) : null}
      <Button key="close" onClick={onClose}>
        关闭
      </Button>
    </>
  )
  const body = (
    <>
      {record || lineItems ? (
        <BusinessFormSection title={summaryTitle} layout="content">
          {!descriptionInHelp && description ? <p className="erp-business-inline-note">{description}</p> : null}
          <BusinessRecordDetails columns={columns} record={record} />
        </BusinessFormSection>
      ) : null}
      {renderAfterSummary?.(
        lineItemsState.loadState.record === record
          ? lineItemsState.loadState
          : { status: 'loading', items: EMPTY_LINE_ITEMS }
      )}
      {lineItems ? (
        <BusinessLineItems
          config={lineItems}
          record={record}
          state={lineItemsState}
          contentRef={lineItemsRef}
        />
      ) : null}
      {children}
    </>
  )

  return (
    <BusinessFormModal
      className="erp-business-details-modal"
      destroyOnHidden
      closable={!subview?.busy}
      maskClosable={!subview}
      footer={
        <>
          {renderExtraActions || identity ? (
            <div className="erp-business-details-modal__detail-actions" hidden={Boolean(subview)}>{detailFooter}</div>
          ) : detailFooter}
          {subview ? (
            <>
              <Button onClick={subview.onBack} disabled={subview.busy}>{subview.backLabel || '返回详情'}</Button>
              {subview.actions}
            </>
          ) : null}
        </>
      }
      open={open}
      title={descriptionInHelp ? <BusinessHelpLabel label={visibleTitle} description={description} /> : <span>{visibleTitle}</span>}
      styles={subview && detailFooterHeight ? { footer: { minBlockSize: detailFooterHeight } } : undefined}
      size={navigation?.showNavigation ? 'lineItems' : 'recordDetails'}
      onCancel={subview ? (subview.busy ? undefined : subview.onBack) : onClose}
    >
      <BusinessDetailsReading
        key={identity || record?.id}
        ref={readingRef}
        open={open}
        subview={subview}
        onNavigationChange={setNavigation}
      >
        {body}
      </BusinessDetailsReading>
    </BusinessFormModal>
  )
}

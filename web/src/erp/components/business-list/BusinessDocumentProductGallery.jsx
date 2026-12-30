import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { RpcErrorCode } from '@/common/consts/errorCodes'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { getTaskOverviewProducts, getWorkflowTaskIdentity } from '../../utils/workflowTaskIdentity.mjs'
import { canReadDocumentProductGallery, createDocumentProductPreviewLoader, DOCUMENT_PRODUCT_GALLERY_COLUMN, DOCUMENT_PRODUCT_SOURCES } from '../../utils/businessProductGallery.mjs'
import { listDocumentProductPreviews } from '../../api/attachmentApi.mjs'
import { loadDocumentGalleryProducts } from '../../api/documentProductGalleryApi.mjs'
import BusinessProductGallery from '../media/BusinessProductGallery.jsx'
import BusinessCellStack from './BusinessCellStack.jsx'
import ProductIdentity, { ProductThumbnail } from '../master-data/ProductIdentity.jsx'

const loaders = new WeakMap()
function previewLoader(profile, accessKey) {
  const previous = loaders.get(profile)
  if (previous?.accessKey === accessKey) return previous.read
  const read = createDocumentProductPreviewLoader(listDocumentProductPreviews)
  loaders.set(profile, { accessKey, read })
  return read
}

function galleryThumbnail(product) {
  return <ProductThumbnail productId={product.productID} name={product.name} code={product.code} preview={false} />
}

function DocumentProductImages({ products, productCount, title, loadProducts, compact }) {
  return (
    <BusinessProductGallery products={products} productCount={productCount} title={title} loadProducts={loadProducts} compact={compact} renderThumbnail={galleryThumbnail}>
      {galleryThumbnail(products[0])}
    </BusinessProductGallery>
  )
}

function supplementaryProductContent(products, preview, overview, showIdentity, title) {
  const images = products
    .filter((product) => !overview.get(product.productID)?.hasImage)
    .map((product) => ({
      ...product,
      code: overview.get(product.productID)?.numbers.has(product.code?.trim()) ? '' : product.code,
    }))
  const extra = products.flatMap((product) => {
    const known = overview.get(product.productID)
    const cover = preview.product_id === product.productID
    const code = product.code?.trim()
    const style = cover ? preview.style_no?.trim() : ''
    const customerStyle = cover ? preview.customer_style_no?.trim() : ''
    const fields = [
      known?.hasImage && !known.names.has(product.name?.trim()) && product.name,
      (known?.hasImage || cover) && code && code !== style && !known?.numbers.has(code) && `产品编号 ${code}`,
      style && !known?.numbers.has(style) && `内部款号 ${style}`,
      customerStyle && !known?.numbers.has(customerStyle) && `客户款号 ${customerStyle}`,
    ].filter(Boolean)
    if (!fields.length) return []
    const label = products.length > 1 && !fields.includes(product.name) ? product.name : ''
    return [{ id: product.productID, text: [label, ...fields].filter(Boolean).join(' · ') }]
  })
  if (!images.length && !extra.length) return null
  return (
    <>
      {images.length ? <DocumentProductImages products={images} title={title} compact={showIdentity} /> : null}
      {extra.map((item) => <div key={item.id}>{item.text}</div>)}
    </>
  )
}

function GalleryCell({ source, documentID, version, revision, title, read, showIdentity, taskProduct }) {
  const target = useRef(null)
  const [{ preview, products }, setPreview] = useState({ preview: null, products: null })
  const [state, setState] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const overview = taskProduct?.overview
  const compare = Boolean(overview?.size)
  const salesTask = taskProduct?.salesTask
  const loadProducts = useCallback((options) => loadDocumentGalleryProducts(source, documentID, { ...options, expectedVersion: version }), [source, documentID, version])
  useEffect(() => {
    if (!target.current) return undefined
    const controller = new AbortController()
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      read(source, documentID, revision).then(async (row) => {
        if (controller.signal.aborted) return
        let resolved = null
        if (compare && row.product_count > 0) {
          const salesProduct = row.product_count === 1 && salesTask
            ? getWorkflowTaskIdentity(salesTask).items.find((item) => item.productID === row.product_id)
            : undefined
          if (row.product_count > 1 || (source === DOCUMENT_PRODUCT_SOURCES.SALES_ORDER && !salesProduct)) {
            resolved = await loadProducts({ signal: controller.signal })
            if (resolved.length !== row.product_count) throw new Error('单据产品数据不完整，请重新读取')
          } else if (salesProduct) {
            resolved = [salesProduct]
          }
        }
        if (controller.signal.aborted) return
        setPreview({ preview: row, products: resolved })
        setState('ready')
      }).catch((error) => {
        if (!controller.signal.aborted) setState(Number(error?.code) === RpcErrorCode.PERMISSION_DENIED ? 'denied' : 'failed')
      })
    }, { rootMargin: '120px' })
    observer.observe(target.current)
    return () => { controller.abort(); observer.disconnect() }
  }, [source, documentID, revision, read, attempt, compare, salesTask, loadProducts])
  const product = preview ? { productID: preview.product_id, name: preview.product_name, code: preview.product_code } : null
  const supplementary = compare && state === 'ready' && product?.productID > 0
  let content
  if (supplementary) {
    content = supplementaryProductContent(products || [product], preview, overview, showIdentity, title)
    if (!content) return null
  } else if (state === 'ready' && product?.productID > 0) {
    const gallery = (
      <DocumentProductImages products={[product]} productCount={preview.product_count} title={title} loadProducts={loadProducts} compact={showIdentity} />
    )
    if (showIdentity) {
      const styleNumbers = [
        preview.style_no && `内部款号：${preview.style_no}`,
        preview.customer_style_no && `客户款号：${preview.customer_style_no}`,
      ].filter(Boolean).join(' · ')
      content = (
        <ProductIdentity name={product.name} thumbnail={gallery}>
          <BusinessCellStack primary={product.name || product.code} secondary={styleNumbers || (product.name ? product.code : '')} />
          {preview.product_count > 1 ? <small>共 {preview.product_count} 款产品</small> : null}
        </ProductIdentity>
      )
    } else {
      content = gallery
    }
  } else if (state === 'failed') {
    content = <button data-business-cell-interaction="preview" type="button" className="erp-product-gallery__retry" onClick={(event) => { event.stopPropagation(); setState('loading'); setAttempt((value) => value + 1) }} onDoubleClick={(event) => event.stopPropagation()}><ReloadOutlined aria-hidden="true" />重试图片</button>
  } else if (state === 'ready') {
    content = <span className="erp-document-product-gallery__empty">暂无关联产品</span>
  } else {
    content = <span className="erp-document-product-gallery__empty" role="status">{state === 'denied' ? '无产品读取权限' : '正在读取产品'}</span>
  }
  const cell = supplementary
    ? <div data-gallery-state={state}>{content}</div>
    : <span ref={compare ? undefined : target} className="erp-document-product-gallery" data-gallery-state={state}>{content}</span>
  return taskProduct ? (
    <section ref={compare ? target : undefined} className="mobile-task-facts__product-details">
      <h3>单据产品资料</h3>
      {cell}
    </section>
  ) : cell
}

export default function BusinessDocumentProductGallery({ source, record, title, showIdentity = false, taskProduct }) {
  const { adminProfile } = useBusinessPageContext() || {}
  if (!canReadDocumentProductGallery(adminProfile, source)) return null
  const accessKey = adminAccessRequestIdentity(adminProfile)
  const revision = `${record.version || ''}:${record.updated_at || ''}`
  return <GalleryCell key={`${accessKey}:${source}:${record.id}:${revision}:${taskProduct?.id ?? ''}`} source={source} documentID={record.id} version={record.version} revision={revision} title={title} read={previewLoader(adminProfile, accessKey)} showIdentity={showIdentity} taskProduct={taskProduct} />
}

export function documentProductGalleryColumn(source, profile, { showIdentity = false } = {}) {
  if (!canReadDocumentProductGallery(profile, source)) return []
  const renderGallery = (record, taskProduct) => (
    <BusinessDocumentProductGallery source={source} record={record} title={record.order_no || record.outsourcing_order_no || '单据产品'} showIdentity={showIdentity} taskProduct={taskProduct} />
  )
  return [{
    ...DOCUMENT_PRODUCT_GALLERY_COLUMN,
    ...(showIdentity ? { title: '产品与款号', align: 'left', width: 320, widthGrow: 2 } : {}),
    className: showIdentity ? 'erp-product-identity-cell' : 'erp-product-gallery-cell',
    taskDetailRole: 'media',
    detailLabel: () => '单据产品资料',
    render: (_value, record) => renderGallery(record),
    taskDetailValue: (record, task, overviewTask) => {
      const overview = getTaskOverviewProducts(overviewTask, source, record.id)
      const current = getTaskOverviewProducts(task, source, record.id)
      if (!overview.size && !current.size) return renderGallery(record)
      // Sales galleries use line snapshots, while the cover query uses current master data.
      return renderGallery(record, {
        id: (overviewTask || task).id,
        overview,
        salesTask: source === DOCUMENT_PRODUCT_SOURCES.SALES_ORDER && current.size ? task : undefined,
      })
    },
  }]
}

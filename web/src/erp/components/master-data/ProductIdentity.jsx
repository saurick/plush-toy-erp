import React, { useEffect, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import SearchMatch from '@/common/components/SearchMatch'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'

import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { RpcErrorCode } from '@/common/consts/errorCodes'
import { listProductImageReferences } from '@/common/api/attachmentReadApi.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import {
  createProductImageReferenceLoader,
  PRODUCT_IMAGES_CHANGED,
} from '../../utils/productImageReferences.mjs'
import ProductAttachmentThumbnail from '../media/ProductAttachmentThumbnail.jsx'
import BusinessProductGallery from '../media/BusinessProductGallery.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import './productIdentity.css'

const loaders = new WeakMap()
function referenceLoader(profile, accessKey) {
  const existing = loaders.get(profile)
  if (existing?.accessKey === accessKey) return existing.read
  const read = createProductImageReferenceLoader(listProductImageReferences)
  loaders.set(profile, { accessKey, read })
  return read
}

function ProductPicture({ productID, name, code, read, preview }) {
  const target = useRef(null)
  const [revision, setRevision] = useState(0)
  const [image, setImage] = useState({ id: 0, state: 'loading' })
  useEffect(() => {
    let active = true
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        read(productID)
          .then((id) => {
            if (active) setImage({ id, state: 'empty' })
          })
          .catch((error) => {
            if (active) setImage({ id: 0, state: Number(error?.code) === RpcErrorCode.PERMISSION_DENIED ? 'denied' : 'failed' })
          })
      },
      { rootMargin: '120px' }
    )
    observer.observe(target.current)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [productID, read, revision])
  useEffect(() => {
    const changed = (event) => {
      if (event.detail !== 0 && event.detail !== productID) return
      read.invalidate(productID)
      setImage({ id: 0, state: 'loading' })
      setRevision((value) => value + 1)
    }
    window.addEventListener(PRODUCT_IMAGES_CHANGED, changed)
    return () => window.removeEventListener(PRODUCT_IMAGES_CHANGED, changed)
  }, [productID, read])
  return (
    <span ref={target} className="erp-product-identity__picture">
      <ProductAttachmentThumbnail
        item={{
          kind: 'product',
          productID,
          imageAttachmentID: image.id,
          name,
          code,
        }}
        state={image.state}
        preview={preview}
      />
      {image.state === 'failed' && preview ? (
        <button
          data-business-cell-interaction="preview"
          type="button"
          className="erp-product-identity__retry"
          aria-label={`重试${name || '产品'}图片`}
          title="图片加载失败，点击重试"
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => { if (event.key !== 'Escape') event.stopPropagation() }}
          onClick={(event) => {
            event.stopPropagation()
            setImage({ id: 0, state: 'loading' })
            setRevision((value) => value + 1)
          }}
        >
          <ReloadOutlined aria-hidden="true" />
        </button>
      ) : null}
    </span>
  )
}

export function ProductThumbnail({ productId, name, code, preview = true }) {
  const { adminProfile } = useBusinessPageContext() || {}
  const [pictureRevision, setPictureRevision] = useState(0)
  const productID = Number(productId || 0)
  const allowed =
    Number.isSafeInteger(productID) &&
    productID > 0 &&
    hasActionPermission(adminProfile, PermissionCode.PRODUCT_READ)
  const accessKey = allowed
    ? adminAccessRequestIdentity(adminProfile)
    : ''
  const picture = allowed ? (
    <ProductPicture
      key={`${accessKey}:${productID}:${pictureRevision}`}
      productID={productID}
      name={name}
      code={code}
      read={referenceLoader(adminProfile, accessKey)}
      preview={false}
    />
  ) : (
    <span className="erp-product-identity__picture">
      <ProductAttachmentThumbnail item={{ kind: 'product', productID, name }} preview={preview} />
    </span>
  )
  return preview && allowed ? (
    <BusinessProductGallery products={[{ productID, name: name || '产品', code }]} title={name || '产品'} compact onClose={() => setPictureRevision((value) => value + 1)}>
      {picture}
    </BusinessProductGallery>
  ) : picture
}

export default function ProductIdentity({
  productId,
  name,
  code,
  copyCode,
  children,
  compact = false,
  preview = true,
  className = '',
  thumbnail,
}) {
  const { taskOverviewProducts } = useBusinessPageContext() || {}
  const overviewProduct = taskOverviewProducts?.get(Number(productId))
  const showCode = code && !overviewProduct?.numbers.has(String(code).trim())
  return (
    <span
      className={`erp-product-identity${compact ? ' erp-product-identity--compact' : ''}${className ? ` ${className}` : ''}`}
    >
      {thumbnail ?? (overviewProduct?.hasImage ? null : <ProductThumbnail
        productId={productId}
        name={name}
        code={code}
        preview={preview}
      />)}
      <span className="erp-product-identity__text">
        <SearchMatch>{children || name || '产品'}</SearchMatch>
        {showCode ? (
          <small>
            {copyCode ? (
              <BusinessCopyField label={copyCode.label} value={code}><SearchMatch>{code}</SearchMatch></BusinessCopyField>
            ) : <SearchMatch>{code}</SearchMatch>}
          </small>
        ) : null}
      </span>
    </span>
  )
}

export function renderProductOption(option) {
  return (
    <ProductIdentity
      productId={option.value}
      name={option.label}
      compact
      preview={false}
    />
  )
}

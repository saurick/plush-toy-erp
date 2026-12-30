import React, { useEffect, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'

import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { RpcErrorCode } from '@/common/consts/errorCodes'
import { downloadBusinessAttachment } from '@/common/api/attachmentReadApi.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { createProductImageLoader } from '../../utils/productImageLoader.mjs'
import BusinessImagePreview from './BusinessImagePreview.jsx'
import { isUsableImageDimensions } from '../../utils/imageDisplay.mjs'
import BusinessImagePlaceholder, { ImagePlaceholder } from './BusinessImagePlaceholder.jsx'
import BusinessProductGallery from './BusinessProductGallery.jsx'

// A profile's cache becomes unreachable on logout; permission changes use a new loader.
const profileLoaders = new WeakMap()
function profileLoader(profile, accessKey) {
  const previous = profileLoaders.get(profile)
  if (previous?.accessKey === accessKey) return previous.load
  const load = createProductImageLoader(downloadBusinessAttachment)
  profileLoaders.set(profile, { accessKey, load })
  return load
}

function ProductImage({ item, load, loadAlbum, preview }) {
  const target = useRef(null)
  const trigger = useRef(null)
  const [thumbnail, setThumbnail] = useState('')
  const [failed, setFailed] = useState(false)
  const [denied, setDenied] = useState(false)
  const [revision, setRevision] = useState(0)
  const [opened, setOpened] = useState(false)

  useEffect(() => {
    let active = true
    const read = () =>
      load({ productID: item.productID, attachmentID: item.imageAttachmentID })
        .then((src) => {
          if (active) setThumbnail(src)
        })
        .catch((error) => {
          if (!active) return
          if (Number(error?.code) === RpcErrorCode.PERMISSION_DENIED) setDenied(true)
          else setFailed(true)
        })
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          read()
        }
      },
      { rootMargin: '120px' }
    )
    observer.observe(target.current)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [item.productID, item.imageAttachmentID, load, revision])

  const picture = thumbnail ? (
    <img
      src={thumbnail}
      alt={`${item.name || '产品'}主图`}
      width="64"
      height="64"
      onLoad={(event) => {
        if (!isUsableImageDimensions(event.currentTarget)) setFailed(true)
      }}
      onError={() => setFailed(true)}
    />
  ) : (
    <ImagePlaceholder item={item} state="loading" />
  )
  const imageState = denied ? 'denied' : failed ? 'failed' : thumbnail ? 'ready' : 'loading'
  return (
    <>
      <span
        ref={target}
        className={`erp-business-image-thumbnail${imageState !== 'ready' ? ' erp-business-image-thumbnail--placeholder' : ''}`}
        data-image-state={imageState}
      >
        {denied ? (
          <ImagePlaceholder item={item} state="denied" />
        ) : failed && preview ? (
          <button
            data-business-cell-interaction="preview"
            type="button"
            className="erp-business-image-thumbnail__retry"
            aria-label={`重试${item.name || '产品'}图片`}
            onDoubleClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => { if (event.key !== 'Escape') event.stopPropagation() }}
            onClick={(event) => {
              event.stopPropagation()
              load.invalidate({ productID: item.productID, attachmentID: item.imageAttachmentID })
              setFailed(false)
              setThumbnail('')
              setRevision((value) => value + 1)
            }}
          >
            <ReloadOutlined aria-hidden="true" /><span>重试图片</span>
          </button>
        ) : failed ? (
          <ImagePlaceholder item={item} state="failed" />
        ) : thumbnail && preview ? (
          <button
            data-business-cell-interaction="preview"
            ref={trigger}
            type="button"
            aria-label={`查看${item.name || '产品'}大图`}
            aria-haspopup="dialog"
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onTouchStart={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => { if (event.key !== 'Escape') event.stopPropagation() }}
            onClick={(event) => {
              event.stopPropagation()
              if (!event.currentTarget.closest('[role="option"]')) {
                event.currentTarget.focus({ preventScroll: true })
              }
              setOpened(true)
            }}
          >
            {picture}
          </button>
        ) : (
          picture
        )}
      </span>
      {opened ? (
        <BusinessImagePreview
          item={item}
          thumbnail={thumbnail}
          load={load}
          loadAlbum={loadAlbum}
          onClose={({ restoreFocus = true } = {}) => {
            setOpened(false)
            if (restoreFocus) trigger.current?.focus({ preventScroll: true })
          }}
        />
      ) : null}
    </>
  )
}

export default function ProductAttachmentThumbnail({
  item = {},
  preview = true,
  state = 'empty',
  load,
  loadAlbum,
}) {
  const { adminProfile } = useBusinessPageContext() || {}
  const denied = item.kind !== 'material' && item.productID > 0 && !hasActionPermission(adminProfile, PermissionCode.PRODUCT_READ)
  if (preview && item.kind === 'product' && item.productID > 0 && !item.imageAttachmentID && item.hasProductImages && !denied) {
    return (
      <BusinessProductGallery
        products={[item]}
        title={item.name}
        triggerLabel={`查看产品图：${item.name || '产品'}`}
        compact
      >
        <BusinessImagePlaceholder item={item} state="album" />
      </BusinessProductGallery>
    )
  }
  if (
    item.kind === 'material' ||
    !item.productID ||
    !item.imageAttachmentID ||
    denied
  ) {
    const placeholder = denied ? 'denied' : item.kind === 'product' && !(item.productID > 0) ? 'unlinked' : state
    return (
      <BusinessImagePlaceholder item={item} state={placeholder} />
    )
  }
  const accessKey = adminAccessRequestIdentity(adminProfile)
  return (
    <ProductImage
      key={`${accessKey}:${item.productID}:${item.imageAttachmentID}`}
      item={item}
      preview={preview}
      load={load ?? profileLoader(adminProfile, accessKey)}
      loadAlbum={loadAlbum}
    />
  )
}
